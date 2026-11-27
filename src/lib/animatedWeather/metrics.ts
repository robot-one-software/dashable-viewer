// Per-metric entity overrides.
//
// Nothing in Dashable has had this before: every weather widget until now took
// one `weather.*` entity and read all its readouts off that entity's
// attributes. Here each readout can be pointed at an entity of its own — an
// outdoor thermometer that is better than the forecast provider's guess, a
// pressure sensor, a UV sensor — and falls back to the weather entity when the
// override is empty.
//
// Two failure modes have to be handled rather than rendered:
//
//   * the override entity is `unavailable` / `unknown` / missing. The readout
//     is dropped from the layout entirely. It does NOT silently fall back to
//     the weather entity, because a reading that sometimes comes from one
//     sensor and sometimes from another, with nothing on screen saying which,
//     is worse than a gap. The reason is reported in the properties panel.
//   * the override entity's unit cannot be converted to the metric's measure
//     (a `lux` sensor dropped on the temperature slot). Same: dropped, with
//     the reason available to the editor. A unitless numeric sensor IS
//     accepted and read as already being in the canonical unit, which is what
//     a template sensor usually is.
//
// Written to be reusable: the other weather widgets could adopt `readMetric`
// as-is. Plain TypeScript, no React and no `@/` alias, so `npm run test:unit`
// loads it directly.

export type MetricKey =
  | 'temperature' | 'feelsLike' | 'humidity' | 'wind' | 'gusts'
  | 'pressure' | 'uv' | 'sunrise' | 'sunset';

export const METRIC_KEYS: readonly MetricKey[] = [
  'temperature', 'feelsLike', 'humidity', 'wind', 'gusts', 'pressure', 'uv', 'sunrise', 'sunset',
];

/** What kind of quantity a metric is, which decides how units convert. */
export type Measure = 'temperature' | 'percent' | 'speed' | 'pressure' | 'index' | 'time';

export interface MetricSpec {
  key: MetricKey;
  label: string;
  measure: Measure;
  /** Where it lives on a `weather.*` entity, when no override is set. */
  weatherAttribute?: string;
  /** Where it lives on a `sun.sun` entity, for sunrise/sunset. */
  sunAttribute?: string;
}

export const METRIC_SPECS: Record<MetricKey, MetricSpec> = {
  temperature: { key: 'temperature', label: 'Temperature', measure: 'temperature', weatherAttribute: 'temperature' },
  feelsLike:   { key: 'feelsLike',   label: 'Feels like',  measure: 'temperature', weatherAttribute: 'apparent_temperature' },
  humidity:    { key: 'humidity',    label: 'Humidity',    measure: 'percent',     weatherAttribute: 'humidity' },
  wind:        { key: 'wind',        label: 'Wind',        measure: 'speed',       weatherAttribute: 'wind_speed' },
  gusts:       { key: 'gusts',       label: 'Gusts',       measure: 'speed',       weatherAttribute: 'wind_gust_speed' },
  pressure:    { key: 'pressure',    label: 'Pressure',    measure: 'pressure',    weatherAttribute: 'pressure' },
  uv:          { key: 'uv',          label: 'UV index',    measure: 'index',       weatherAttribute: 'uv_index' },
  sunrise:     { key: 'sunrise',     label: 'Sunrise',     measure: 'time',        sunAttribute: 'next_rising' },
  sunset:      { key: 'sunset',      label: 'Sunset',      measure: 'time',        sunAttribute: 'next_setting' },
};

/** The minimum of a Home Assistant entity this module needs. */
export interface MetricEntity {
  state: string;
  attributes?: Record<string, unknown>;
}

/** An override: an entity, and optionally an attribute on it rather than its state. */
export interface MetricOverride {
  entityId?: string;
  /** Attribute name; empty/absent means the entity's state. */
  attribute?: string;
}

export type MetricStatus = 'ok' | 'absent' | 'unavailable' | 'incompatible';

export interface MetricReading {
  key: MetricKey;
  status: MetricStatus;
  /** Canonical units: °C, %, km/h, hPa, index, epoch ms for times. */
  value: number | null;
  source: 'weather' | 'sun' | 'override';
  sourceEntityId?: string;
  /** Why it is not `ok`. Editor-facing only — never rendered on a dashboard. */
  note?: string;
}

const UNAVAILABLE_STATES = new Set(['unavailable', 'unknown', 'none', '', 'null']);

const norm = (u: unknown): string =>
  typeof u === 'string' ? u.trim().toLowerCase().replace(/\s+/g, '') : '';

// ── Unit conversion to canonical units ──────────────────────────────────────

/** °C. */
const TEMPERATURE_TO_C: Record<string, (v: number) => number> = {
  '°c': v => v, 'c': v => v, 'celsius': v => v, 'degc': v => v,
  '°f': v => (v - 32) * 5 / 9, 'f': v => (v - 32) * 5 / 9, 'fahrenheit': v => (v - 32) * 5 / 9, 'degf': v => (v - 32) * 5 / 9,
  'k': v => v - 273.15, '°k': v => v - 273.15, 'kelvin': v => v - 273.15,
};

/** km/h. */
const SPEED_TO_KMH: Record<string, number> = {
  'km/h': 1, 'kmh': 1, 'kph': 1, 'kmph': 1,
  'm/s': 3.6, 'ms': 3.6,
  'mph': 1.609344, 'mi/h': 1.609344,
  'kn': 1.852, 'kt': 1.852, 'kts': 1.852, 'knot': 1.852, 'knots': 1.852,
  'ft/s': 1.09728,
};

/** hPa. */
const PRESSURE_TO_HPA: Record<string, number> = {
  'hpa': 1, 'mbar': 1, 'mb': 1,
  'pa': 0.01, 'kpa': 10,
  'mmhg': 1.3332239, 'inhg': 33.863886, 'psi': 68.947573,
};

const PERCENT_UNITS = new Set(['%', 'percent', 'pct']);
const INDEX_UNITS = new Set(['', 'uvindex', 'index', 'uv']);

/**
 * A raw numeric value in `unit` converted to the measure's canonical unit.
 * Returns null when the unit is not a unit of that measure. An EMPTY unit is
 * accepted for every measure except temperature-by-override (handled by the
 * caller) and read as already canonical.
 */
export function toCanonical(measure: Measure, value: number, unit: string | undefined | null): number | null {
  const u = norm(unit);
  switch (measure) {
    case 'temperature': {
      if (u === '') return value;
      const fn = TEMPERATURE_TO_C[u];
      return fn ? fn(value) : null;
    }
    case 'speed': {
      if (u === '') return value;
      const k = SPEED_TO_KMH[u];
      return k === undefined ? null : value * k;
    }
    case 'pressure': {
      if (u === '') return value;
      const k = PRESSURE_TO_HPA[u];
      return k === undefined ? null : value * k;
    }
    case 'percent':
      return u === '' || PERCENT_UNITS.has(u) ? value : null;
    case 'index':
      return INDEX_UNITS.has(u) ? value : null;
    case 'time':
      return value;
  }
}

const numberish = (raw: unknown): number | null => {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
};

const epoch = (n: number): number => (n < 1e12 ? n * 1000 : n);

const timeish = (raw: unknown): number | null => {
  if (typeof raw === 'number' && Number.isFinite(raw)) return epoch(raw);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  // A bare number is a unix timestamp, in seconds or milliseconds. It must be
  // tested before Date.parse, which reads "1795000000" as neither (it is not a
  // date string and it is not a year) and returns NaN.
  if (/^\d{9,14}$/.test(trimmed)) return epoch(Number(trimmed));
  const t = Date.parse(trimmed);
  return Number.isFinite(t) ? t : null;
};

export interface ReadMetricInput {
  key: MetricKey;
  override?: MetricOverride;
  /** The override's entity, already looked up. Absent = not found. */
  overrideEntity?: MetricEntity | null;
  /** The widget's `weather.*` entity. */
  weatherEntity?: MetricEntity | null;
  /** The sun entity, for sunrise/sunset. */
  sunEntity?: MetricEntity | null;
}

/**
 * One readout, resolved. The override wins when it is set; the weather entity
 * (or the sun entity for sunrise/sunset) is the fallback when it is not.
 */
export function readMetric(input: ReadMetricInput): MetricReading {
  const spec = METRIC_SPECS[input.key];
  const overrideId = input.override?.entityId?.trim();

  if (overrideId) {
    const entity = input.overrideEntity;
    const base: MetricReading = { key: spec.key, status: 'absent', value: null, source: 'override', sourceEntityId: overrideId };
    if (!entity) {
      return { ...base, status: 'unavailable', note: `${overrideId} is not in this Home Assistant connection.` };
    }
    const attribute = input.override?.attribute?.trim();
    const raw = attribute ? entity.attributes?.[attribute] : entity.state;
    if (UNAVAILABLE_STATES.has(norm(typeof raw === 'string' ? raw : raw === undefined || raw === null ? '' : String(raw)))) {
      return {
        ...base, status: 'unavailable',
        note: attribute
          ? `${overrideId} has no value for attribute "${attribute}".`
          : `${overrideId} is ${entity.state || 'unavailable'}.`,
      };
    }

    if (spec.measure === 'time') {
      const t = timeish(raw);
      return t === null
        ? { ...base, status: 'incompatible', note: `${overrideId} does not read as a time.` }
        : { ...base, status: 'ok', value: t };
    }

    const n = numberish(raw);
    if (n === null) {
      return { ...base, status: 'incompatible', note: `${overrideId} does not read as a number.` };
    }
    const unit = attribute ? undefined : (entity.attributes?.unit_of_measurement as string | undefined);
    const canonical = toCanonical(spec.measure, n, unit);
    if (canonical === null) {
      return {
        ...base, status: 'incompatible',
        note: `${overrideId} reports "${unit}", which is not a ${spec.measure} this readout can use.`,
      };
    }
    return { ...base, status: 'ok', value: canonical };
  }

  // No override: the weather entity, or the sun for sunrise/sunset.
  if (spec.measure === 'time') {
    const sun = input.sunEntity;
    if (!sun) return { key: spec.key, status: 'absent', value: null, source: 'sun', note: 'No sun entity configured.' };
    const t = timeish(sun.attributes?.[spec.sunAttribute as string]);
    return t === null
      ? { key: spec.key, status: 'absent', value: null, source: 'sun', note: `The sun entity has no ${spec.sunAttribute}.` }
      : { key: spec.key, status: 'ok', value: t, source: 'sun' };
  }

  const weather = input.weatherEntity;
  if (!weather) return { key: spec.key, status: 'absent', value: null, source: 'weather', note: 'No weather entity selected.' };
  const raw = weather.attributes?.[spec.weatherAttribute as string];
  const n = numberish(raw);
  if (n === null) {
    return { key: spec.key, status: 'absent', value: null, source: 'weather', note: `This weather integration does not report ${spec.label.toLowerCase()}.` };
  }
  // A weather entity states its own units in dedicated attributes.
  const unitAttr: Partial<Record<Measure, string>> = {
    temperature: 'temperature_unit',
    speed: 'wind_speed_unit',
    pressure: 'pressure_unit',
  };
  const attr = unitAttr[spec.measure];
  const unit = attr ? (weather.attributes?.[attr] as string | undefined) : undefined;
  const canonical = toCanonical(spec.measure, n, unit);
  return canonical === null
    ? { key: spec.key, status: 'absent', value: null, source: 'weather', note: `The weather entity reports ${spec.label.toLowerCase()} in "${unit}", which cannot be converted.` }
    : { key: spec.key, status: 'ok', value: canonical, source: 'weather' };
}

// ── Display formatting ──────────────────────────────────────────────────────

export type TemperatureUnit = 'celsius' | 'fahrenheit' | 'both';
export type WindUnit = 'kmh' | 'mph' | 'ms' | 'kn';
export type PressureUnit = 'hPa' | 'inHg' | 'mmHg' | 'kPa';

export interface DisplayUnits {
  temperature: TemperatureUnit;
  /** Which unit leads when `temperature` is 'both'. */
  dualOrder?: 'cf' | 'fc';
  wind: WindUnit;
  pressure: PressureUnit;
  /** 24-hour clock for sunrise / sunset. */
  clock24: boolean;
  /** IANA zone for sunrise / sunset; the viewer's local zone when absent. */
  timeZone?: string;
}

export const DEFAULT_DISPLAY_UNITS: DisplayUnits = {
  temperature: 'celsius', wind: 'kmh', pressure: 'hPa', clock24: false,
};

const WIND_FROM_KMH: Record<WindUnit, { k: number; label: string }> = {
  kmh: { k: 1, label: 'km/h' },
  mph: { k: 1 / 1.609344, label: 'mph' },
  ms: { k: 1 / 3.6, label: 'm/s' },
  kn: { k: 1 / 1.852, label: 'kn' },
};

const PRESSURE_FROM_HPA: Record<PressureUnit, { k: number; label: string; decimals: number }> = {
  hPa: { k: 1, label: 'hPa', decimals: 0 },
  kPa: { k: 0.1, label: 'kPa', decimals: 1 },
  inHg: { k: 1 / 33.863886, label: 'inHg', decimals: 2 },
  mmHg: { k: 1 / 1.3332239, label: 'mmHg', decimals: 0 },
};

/** The temperature readout's digits, without a degree sign (the layout adds it). */
export function formatTemperature(celsius: number, unit: TemperatureUnit, decimals = 0): string {
  const f = (celsius * 9) / 5 + 32;
  if (unit === 'fahrenheit') return f.toFixed(decimals);
  if (unit === 'both') return `${celsius.toFixed(decimals)}° / ${f.toFixed(decimals)}`;
  return celsius.toFixed(decimals);
}

export function temperatureSymbol(unit: TemperatureUnit): string {
  return unit === 'fahrenheit' ? '°F' : unit === 'both' ? 'F' : '°C';
}

/** The unit the secondary readouts use: the one the headline leads with. */
export function leadTemperatureUnit(units: DisplayUnits): 'celsius' | 'fahrenheit' {
  if (units.temperature === 'fahrenheit') return 'fahrenheit';
  if (units.temperature === 'both') return units.dualOrder === 'fc' ? 'fahrenheit' : 'celsius';
  return 'celsius';
}

/** A resolved reading as the string the layout shows, or null when it has none. */
export function formatMetric(reading: MetricReading, units: DisplayUnits): string | null {
  if (reading.status !== 'ok' || reading.value === null) return null;
  const v = reading.value;
  switch (METRIC_SPECS[reading.key].measure) {
    case 'temperature':
      // THE LEAD UNIT ONLY, even in dual mode. The alternate belongs to the
      // headline temperature and nowhere else: doubling it here produced
      // "H 9° / 48° L 2° / 36°" and "FEELS LIKE 4° / 39", which is noise
      // standing where a glanceable number should be. Bill asked for the
      // alternate to be smaller and less pronounced, not for every readout to
      // be two readouts.
      return `${formatTemperature(v, leadTemperatureUnit(units))}°`;
    case 'percent':
      return `${Math.round(v)}%`;
    case 'speed': {
      const { k, label } = WIND_FROM_KMH[units.wind];
      return `${Math.round(v * k)} ${label}`;
    }
    case 'pressure': {
      const { k, label, decimals } = PRESSURE_FROM_HPA[units.pressure];
      return `${(v * k).toFixed(decimals)} ${label}`;
    }
    case 'index':
      return `${Math.round(v * 10) / 10}`;
    case 'time': {
      try {
        return new Intl.DateTimeFormat(undefined, {
          hour: units.clock24 ? '2-digit' : 'numeric',
          minute: '2-digit',
          hour12: !units.clock24,
          timeZone: units.timeZone,
        }).format(new Date(v));
      } catch {
        // An invalid configured timezone must not take the whole widget down.
        const d = new Date(v);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }
    }
  }
}

/* ───────────────────────── the temperature, both ways ─────────────────────── */

/** Which unit leads when both are shown. */
export type DualTemperatureOrder = 'cf' | 'fc';

/**
 * The lead temperature and, when both units are shown, the quieter alternate.
 *
 * Bill asked for this after the first build: "in dual temp mode, can we make
 * the alternate smaller and less pronounced (option for C, F, C/F or F/C)".
 * The first version rendered `7° / 45` at one size, which reads as a fraction
 * and makes the widget's one job — a temperature you can take in across a room
 * — compete with itself.
 *
 * `alt` is null for a single unit, which is what lets the renderer treat the
 * two cases identically instead of branching on the mode.
 */
export interface TemperatureDisplay {
  lead: string;
  leadUnit: string;
  alt: string | null;
  altUnit: string | null;
}

export function temperatureDisplay(
  celsius: number,
  unit: TemperatureUnit,
  order: DualTemperatureOrder = 'cf',
  decimals = 0,
): TemperatureDisplay {
  const c = celsius.toFixed(decimals);
  const f = ((celsius * 9) / 5 + 32).toFixed(decimals);
  if (unit === 'celsius') return { lead: c, leadUnit: '°C', alt: null, altUnit: null };
  if (unit === 'fahrenheit') return { lead: f, leadUnit: '°F', alt: null, altUnit: null };
  return order === 'fc'
    ? { lead: f, leadUnit: '°F', alt: c, altUnit: '°C' }
    : { lead: c, leadUnit: '°C', alt: f, altUnit: '°F' };
}
