// Time values: read an entity value as a length of time, or as a moment in
// time measured from now, and express it in a unit of your choosing. Pure
// (no React, no `@/` imports) so the gauges, the Entity Value "Time" transform
// and the Countdown share one parser, and the unit tests can import it directly.
//
// Formats seen from Home Assistant, all accepted by parseDuration:
//   timer.*  duration / remaining   "0:20:20", "0:00:01.500000", "1 day, 2:03:04"
//   appliances                      "00:20:20" (Home Connect-style), "1:05" (LG, H:MM → hint 'hh:mm'),
//                                   integer seconds, minutes with unit "min" (Miele)
//   sensors with device_class duration: a number plus unit_of_measurement from
//                                   HA's UnitOfTime (μs ms s min h d w m y — note bare "m" is MONTHS there)
//   free text                       "1d 2h 3m 20s", "20 min" (here "m" is minutes)
//   ISO 8601                        "PT20M20S", "P1DT2H"
// Moments (parseInstant): ISO with offset, input_datetime's "2026-12-10 14:05:00"
// (local), date-only (local midnight), epoch seconds (< 1e11) or milliseconds.

export type TimeUnit = 'ms' | 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'years';
export type TimeValueMode = 'none' | 'duration' | 'since' | 'until';
/** How to read a bare number: from the entity's unit ('auto'), a fixed unit, or "H:MM" for two-part clocks. */
export type TimeSourceUnit = 'auto' | TimeUnit | 'hh:mm';

/** Milliseconds per unit. Months and years are fixed averages (30.436875 d, 365.25 d). */
export const UNIT_MS: Record<TimeUnit, number> = {
  ms: 1,
  seconds: 1_000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
  weeks: 604_800_000,
  months: 2_629_746_000,
  years: 31_557_600_000,
};

export const TIME_UNIT_OPTIONS: { value: TimeUnit; label: string; abbr: string }[] = [
  { value: 'ms', label: 'Milliseconds', abbr: 'ms' },
  { value: 'seconds', label: 'Seconds', abbr: 's' },
  { value: 'minutes', label: 'Minutes', abbr: 'min' },
  { value: 'hours', label: 'Hours', abbr: 'h' },
  { value: 'days', label: 'Days', abbr: 'd' },
  { value: 'weeks', label: 'Weeks', abbr: 'wk' },
  { value: 'months', label: 'Months', abbr: 'mo' },
  { value: 'years', label: 'Years', abbr: 'yr' },
];

export const TIME_VALUE_MODE_OPTIONS: { value: TimeValueMode; label: string; hint: string }[] = [
  { value: 'none', label: 'Number', hint: 'The value is used as it is.' },
  { value: 'duration', label: 'A length of time', hint: 'The value is a duration ("00:20:20", "1h 5m", 1230 s) and is shown in the unit you pick.' },
  { value: 'since', label: 'Time since a moment (counts up)', hint: 'The value is a point in time; the gauge shows how long ago it was and keeps counting.' },
  { value: 'until', label: 'Time until a moment (counts down)', hint: 'The value is a point in time; the gauge shows how long until it arrives and keeps counting.' },
];

export const timeUnitAbbr = (unit: TimeUnit): string => TIME_UNIT_OPTIONS.find(o => o.value === unit)?.abbr ?? unit;

const NON_VALUES = new Set(['', 'unavailable', 'unknown', 'none', 'null', 'nan']);

/** Unit tokens as Home Assistant's unit_of_measurement spells them (bare "m" is months). */
const HA_UNIT_FACTORS: Record<string, number> = {
  'μs': 0.001, 'µs': 0.001, 'us': 0.001,
  ms: 1, msec: 1, millisecond: 1, milliseconds: 1,
  s: UNIT_MS.seconds, sec: UNIT_MS.seconds, secs: UNIT_MS.seconds, second: UNIT_MS.seconds, seconds: UNIT_MS.seconds,
  min: UNIT_MS.minutes, mins: UNIT_MS.minutes, minute: UNIT_MS.minutes, minutes: UNIT_MS.minutes,
  h: UNIT_MS.hours, hr: UNIT_MS.hours, hrs: UNIT_MS.hours, hour: UNIT_MS.hours, hours: UNIT_MS.hours,
  d: UNIT_MS.days, day: UNIT_MS.days, days: UNIT_MS.days,
  w: UNIT_MS.weeks, wk: UNIT_MS.weeks, week: UNIT_MS.weeks, weeks: UNIT_MS.weeks,
  m: UNIT_MS.months, mo: UNIT_MS.months, month: UNIT_MS.months, months: UNIT_MS.months,
  y: UNIT_MS.years, yr: UNIT_MS.years, year: UNIT_MS.years, years: UNIT_MS.years,
};
/** Inside free text ("1h 20m") a bare "m" means minutes. */
const TEXT_UNIT_FACTORS: Record<string, number> = { ...HA_UNIT_FACTORS, m: UNIT_MS.minutes };

/** Milliseconds per one of `hint`, or null when the hint is not a time unit. */
export const unitHintFactor = (hint: string | null | undefined): number | null => {
  if (!hint) return null;
  const key = String(hint).trim().toLowerCase();
  if (key in UNIT_MS) return UNIT_MS[key as TimeUnit];
  return HA_UNIT_FACTORS[key] ?? null;
};

const TIMEDELTA = /^(?:(\d+)\s+days?,\s*)?(\d+):(\d{2}):(\d{2})(?:\.(\d+))?$/;
const TWO_PART = /^(\d+):(\d{2})(?:\.(\d+))?$/;
const ISO_DURATION = /^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i;
const TEXT_TOKEN = /(\d+(?:\.\d+)?)\s*([a-zµμ]+)/g;

const fraction = (digits: string | undefined): number => (digits ? Number('0.' + digits) : 0);

/**
 * A length of time in milliseconds, signed, or null when the value is not one.
 * `hint` is the entity's unit_of_measurement for bare numbers (default seconds),
 * or 'hh:mm' to read a two-part clock as hours:minutes instead of minutes:seconds.
 */
export function parseDuration(raw: unknown, hint?: string | null): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  const numberFactor = hint === 'hh:mm' ? UNIT_MS.seconds : (unitHintFactor(hint) ?? UNIT_MS.seconds);
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw * numberFactor : null;
  if (typeof raw !== 'string') return null;

  let text = raw.trim().toLowerCase();
  if (NON_VALUES.has(text)) return null;
  let sign = 1;
  if (text.startsWith('-')) { sign = -1; text = text.slice(1).trim(); }
  else if (text.startsWith('+')) { text = text.slice(1).trim(); }

  let m = TIMEDELTA.exec(text);
  if (m) {
    const [, days, h, min, s, frac] = m;
    return sign * ((Number(days ?? 0) * UNIT_MS.days) + Number(h) * UNIT_MS.hours + Number(min) * UNIT_MS.minutes + (Number(s) + fraction(frac)) * UNIT_MS.seconds);
  }
  m = TWO_PART.exec(text);
  if (m) {
    const [, a, b, frac] = m;
    return hint === 'hh:mm'
      ? sign * (Number(a) * UNIT_MS.hours + (Number(b) + fraction(frac)) * UNIT_MS.minutes)
      : sign * (Number(a) * UNIT_MS.minutes + (Number(b) + fraction(frac)) * UNIT_MS.seconds);
  }
  m = ISO_DURATION.exec(text);
  if (m && text.length > 1) {
    const [, y, mo, w, d, h, min, s] = m;
    const n = (v: string | undefined) => (v ? Number(v) : 0);
    return sign * (n(y) * UNIT_MS.years + n(mo) * UNIT_MS.months + n(w) * UNIT_MS.weeks + n(d) * UNIT_MS.days + n(h) * UNIT_MS.hours + n(min) * UNIT_MS.minutes + n(s) * UNIT_MS.seconds);
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) return sign * Number(text) * numberFactor;

  // Free text: every token must be a number with a known unit; only separators may remain.
  let total = 0; let tokens = 0;
  const rest = text.replace(TEXT_TOKEN, (_all, num: string, unit: string) => {
    const factor = TEXT_UNIT_FACTORS[unit];
    if (factor === undefined) { tokens = -1_000_000; return 'x'; }
    total += Number(num) * factor; tokens += 1; return '';
  });
  if (tokens > 0 && /^[\s,;]*(?:and[\s,;]*)?$/.test(rest)) return sign * total;
  return null;
}

/** A moment in time as epoch milliseconds, or null when the value is not one. */
export function parseInstant(raw: unknown): number | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw < 1e11 ? raw * 1000 : raw;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (NON_VALUES.has(text.toLowerCase())) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) return parseInstant(Number(text));
  let dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dm) return new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])).getTime();
  // input_datetime writes "YYYY-MM-DD HH:MM:SS" in local time; Date.parse wants a T.
  const normalised = /^\d{4}-\d{2}-\d{2} \d/.test(text) ? text.replace(' ', 'T') : text;
  const ms = Date.parse(normalised);
  return Number.isNaN(ms) ? null : ms;
}

export const convertDuration = (ms: number, unit: TimeUnit): number => ms / UNIT_MS[unit];

export interface ResolveTimeValueOptions {
  /** unit_of_measurement of the entity (used for bare numbers in duration mode), or a TimeSourceUnit override. */
  unitHint?: string | null;
  outputUnit: TimeUnit;
  nowMs: number;
}

/**
 * The number a gauge shows for `raw` under `mode`, in `outputUnit`: signed and
 * unclamped (a moment in the past under 'until' is negative). Null when the
 * value cannot be read; callers keep their existing "no value" behaviour.
 */
export function resolveTimeValue(mode: TimeValueMode | undefined, raw: unknown, opts: ResolveTimeValueOptions): number | null {
  switch (mode) {
    case 'duration': {
      const ms = parseDuration(raw, opts.unitHint);
      return ms === null ? null : convertDuration(ms, opts.outputUnit);
    }
    case 'since':
    case 'until': {
      const at = parseInstant(raw);
      if (at === null) return null;
      const ms = mode === 'since' ? opts.nowMs - at : at - opts.nowMs;
      return convertDuration(ms, opts.outputUnit);
    }
    default: {
      const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
      return Number.isFinite(n) ? n : null;
    }
  }
}

/** The unit hint to hand parseDuration for a widget's source-unit setting. */
export const sourceUnitHint = (sourceUnit: TimeSourceUnit | undefined, entityUnit: string | null | undefined): string | null =>
  !sourceUnit || sourceUnit === 'auto' ? (entityUnit ?? null) : sourceUnit;

/** The three config fields a widget stores for a time value. */
export interface TimeValueFields {
  valueTimeMode?: TimeValueMode;
  valueTimeUnit?: TimeUnit;
  valueTimeSourceUnit?: TimeSourceUnit;
}

export const DEFAULT_TIME_VALUE_UNIT: TimeUnit = 'minutes';
export const hasTimeMode = (mode: TimeValueMode | undefined): boolean => !!mode && mode !== 'none';
export const isLiveTimeMode = (mode: TimeValueMode | undefined): boolean => mode === 'since' || mode === 'until';

/** The number a gauge shows: today's numeric parse, or the time value when a mode is set. */
export function resolveWidgetNumber(cfg: TimeValueFields, raw: unknown, entityUnit: string | null | undefined, nowMs: number): number | null {
  return resolveTimeValue(cfg.valueTimeMode, raw, {
    unitHint: sourceUnitHint(cfg.valueTimeSourceUnit, entityUnit),
    outputUnit: cfg.valueTimeUnit ?? DEFAULT_TIME_VALUE_UNIT,
    nowMs,
  });
}

/** Tick cadence for useNow: only live modes tick. */
export const timeValueTick = (cfg: TimeValueFields, decimals: number): number | null =>
  isLiveTimeMode(cfg.valueTimeMode) ? timeTickMs(cfg.valueTimeUnit ?? DEFAULT_TIME_VALUE_UNIT, decimals) : null;

/** The default unit label in a time mode ("min", "h"), null otherwise. */
export const timeValueUnitLabel = (cfg: TimeValueFields): string | null =>
  hasTimeMode(cfg.valueTimeMode) ? timeUnitAbbr(cfg.valueTimeUnit ?? DEFAULT_TIME_VALUE_UNIT) : null;

/**
 * "1h 20m", "45s", "3d 2h": the largest `maxParts` non-zero units, seconds
 * rounded down. Negative durations get a leading minus. Zero is "0s".
 */
export function formatDurationCompact(ms: number, maxParts = 2): string {
  const sign = ms < 0 ? '-' : '';
  let rest = Math.floor(Math.abs(ms) / 1000);
  const steps: [string, number][] = [['d', 86_400], ['h', 3_600], ['m', 60], ['s', 1]];
  const parts: string[] = [];
  for (const [label, size] of steps) {
    if (parts.length >= maxParts) break;
    const n = Math.floor(rest / size);
    if (n > 0 || (label === 's' && parts.length === 0)) { parts.push(`${n}${label}`); rest -= n * size; }
    else if (parts.length > 0 && label !== 's') { /* keep counting smaller units */ }
  }
  return sign + parts.join(' ');
}

/**
 * How often a live (since/until) value needs re-rendering so the shown digits
 * move: half the smallest displayed step, within 1 s … 60 s.
 */
export function timeTickMs(unit: TimeUnit, decimals: number): number {
  const step = UNIT_MS[unit] / Math.pow(10, Math.max(0, decimals)) / 2;
  return Math.min(60_000, Math.max(1_000, Math.round(step)));
}
