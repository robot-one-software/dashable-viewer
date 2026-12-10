// Countdown widget engine: everything that is not React. Pure so it can be
// unit-tested and shared with the Home Assistant panel bundle.
//
// A countdown reads one of four sources, works out a target moment (or a
// remaining time), and renders the difference to `now` in one of three styles.
// Existing dashboards keep working through normalizeCountdownConfig, which maps
// the pre-rewrite fields (countdownDataSourceType / countdownMode) onto the new
// ones at read time and never rewrites stored config.

import { parseDuration, parseInstant, sourceUnitHint, type TimeSourceUnit } from './timeValue.ts';

export type CountdownSource = 'manual' | 'entity' | 'entity-duration' | 'triggered';
export type CountdownDirection = 'down' | 'up';
export type CountdownDisplayStyle = 'units' | 'clock' | 'compact';
export type CountdownUnit = 'years' | 'months' | 'days' | 'hours' | 'minutes' | 'seconds' | 'milliseconds';
export type CountdownPhase = 'idle' | 'running' | 'done';
export type CountdownIdleReason = 'no-entity' | 'no-target' | 'unavailable' | 'inactive' | 'unparseable' | 'waiting-trigger';

export const COUNTDOWN_UNITS: CountdownUnit[] = ['years', 'months', 'days', 'hours', 'minutes', 'seconds', 'milliseconds'];
export const DEFAULT_COUNTDOWN_UNITS: CountdownUnit[] = ['days', 'hours', 'minutes', 'seconds'];
export const DEFAULT_COMPLETION_MESSAGE = "Time's up!";
/** Triggered runs keep the completion message up this long before hiding. */
export const TRIGGERED_HIDE_GRACE_MS = 3000;

const MS = { second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000 };
const MONTH_MS = 30.4375 * MS.day;
const YEAR_MS = 365.25 * MS.day;

/** The stored fields the engine reads. Structural so src/lib stays free of @/ imports. */
export interface CountdownWidgetFields {
  entityId?: string;
  valueAttributePath?: string;
  countdownDataSourceType?: 'manual' | 'entity' | 'triggered';
  countdownSource?: CountdownSource;
  countdownMode?: 'countdown' | 'countup';
  countdownDirection?: CountdownDirection;
  countdownTarget?: string;
  countdownOffsetSeconds?: number;
  countdownActiveState?: string;
  countdownTickBetweenUpdates?: boolean;
  countdownSourceUnit?: TimeSourceUnit;
  countdownDisplayStyle?: CountdownDisplayStyle;
  countdownUnits?: CountdownUnit[];
  countdownClockShowHours?: boolean;
  countdownCompactMaxParts?: number;
  countdownIdleText?: string;
  countdownCompletionMessage?: string;
  countdownCompletionBlank?: boolean;
  countdownTriggeredAutoHide?: boolean;
  countdownCompletionActions?: unknown[];
  countdownCompletionAction?: 'none' | 'serviceCall' | 'navigateToDashboard';
  countdownCompletionServiceDomain?: string;
  countdownCompletionServiceName?: string;
  countdownCompletionServiceData?: string;
  countdownCompletionTargetDashboardId?: string;
  yearsSuffix?: string; monthsSuffix?: string; daysSuffix?: string; hoursSuffix?: string;
  minutesSuffix?: string; secondsSuffix?: string; millisecondsSuffix?: string;
  yearsWidth?: number; monthsWidth?: number; daysWidth?: number; hoursWidth?: number;
  minutesWidth?: number; secondsWidth?: number; millisecondsWidth?: number;
}

export interface CountdownConfig {
  source: CountdownSource;
  direction: CountdownDirection;
  targetIso?: string;
  valuePath: string;
  offsetSeconds: number;
  activeState?: string;
  tickBetweenUpdates: boolean;
  sourceUnit?: TimeSourceUnit;
  displayStyle: CountdownDisplayStyle;
  units: CountdownUnit[];
  clockShowHours: boolean;
  compactMaxParts: number;
  idleText: string;
  completionMessage: string;
  completionBlank: boolean;
  triggeredAutoHide: boolean;
}

/** Read-time migration: the new fields win, the old ones fill in behind them. */
export function normalizeCountdownConfig(w: CountdownWidgetFields): CountdownConfig {
  const legacySource: CountdownSource = w.countdownDataSourceType ?? 'manual';
  const units = (w.countdownUnits && w.countdownUnits.length > 0 ? w.countdownUnits : DEFAULT_COUNTDOWN_UNITS)
    .filter((u): u is CountdownUnit => (COUNTDOWN_UNITS as string[]).includes(u));
  return {
    source: w.countdownSource ?? legacySource,
    direction: w.countdownDirection ?? (w.countdownMode === 'countup' ? 'up' : 'down'),
    targetIso: w.countdownTarget || undefined,
    valuePath: w.valueAttributePath || 'state',
    offsetSeconds: Number.isFinite(w.countdownOffsetSeconds) ? (w.countdownOffsetSeconds as number) : 0,
    activeState: w.countdownActiveState?.trim() || undefined,
    tickBetweenUpdates: w.countdownTickBetweenUpdates ?? true,
    sourceUnit: w.countdownSourceUnit,
    displayStyle: w.countdownDisplayStyle ?? 'units',
    units: units.length > 0 ? units : DEFAULT_COUNTDOWN_UNITS,
    clockShowHours: w.countdownClockShowHours ?? true,
    compactMaxParts: Math.max(1, Math.min(4, w.countdownCompactMaxParts ?? 2)),
    idleText: w.countdownIdleText ?? '',
    completionMessage: w.countdownCompletionMessage || DEFAULT_COMPLETION_MESSAGE,
    completionBlank: !!w.countdownCompletionBlank,
    triggeredAutoHide: w.countdownTriggeredAutoHide !== false,
  };
}

export interface CountdownEntity {
  state: unknown;
  attributes?: Record<string, unknown> | null;
  last_changed?: string;
  last_updated?: string;
}

/** A Start a Countdown command: counts `seconds` down from `at`. */
export interface CountdownTrigger { at: number; seconds: number }

export interface CountdownResolution {
  phase: CountdownPhase;
  reason?: CountdownIdleReason;
  /** The raw value that could not be read, for the editor. */
  raw?: string;
  /** The moment counted to/from, when there is one. */
  targetMs: number | null;
  /** Time still to run (down) or elapsed (up); never negative. What gets displayed. */
  displayMs: number;
  /** (target − now) in seconds, signed: the value conditional styling rules compare against. */
  signedRemainingSeconds: number;
}

const NON_VALUES = new Set(['unavailable', 'unknown', 'none', '']);

function readPath(entity: CountdownEntity, path: string): unknown {
  const p = path.trim();
  if (p.toLowerCase() === 'state') return entity.state;
  if (p === 'last_changed') return entity.last_changed ?? entity.last_updated;
  if (p === 'last_updated') return entity.last_updated;
  const attr = p.toLowerCase().startsWith('attributes.') ? p.slice('attributes.'.length) : p;
  return attr.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), entity.attributes ?? undefined);
}

const idle = (reason: CountdownIdleReason, raw?: unknown): CountdownResolution => ({
  phase: 'idle', reason, raw: raw === undefined ? undefined : String(raw), targetMs: null, displayMs: 0, signedRemainingSeconds: 0,
});

function fromTarget(targetMs: number, direction: CountdownDirection, nowMs: number): CountdownResolution {
  const signed = (targetMs - nowMs) / 1000;
  if (direction === 'up') {
    // Elapsed time never "completes"; before the moment it simply shows 0.
    return { phase: 'running', targetMs, displayMs: Math.max(0, nowMs - targetMs), signedRemainingSeconds: signed };
  }
  const remaining = targetMs - nowMs;
  return remaining <= 0
    ? { phase: 'done', targetMs, displayMs: 0, signedRemainingSeconds: signed }
    : { phase: 'running', targetMs, displayMs: remaining, signedRemainingSeconds: signed };
}

/**
 * Where the countdown stands at `nowMs`. A live trigger always wins over the
 * configured source; a trigger that has already run out is ignored.
 */
export function resolveCountdown(
  cfg: CountdownConfig,
  entity: CountdownEntity | null | undefined,
  trigger: CountdownTrigger | null | undefined,
  nowMs: number,
): CountdownResolution {
  if (trigger) {
    const targetMs = trigger.at + trigger.seconds * 1000;
    return fromTarget(targetMs, 'down', nowMs);
  }
  if (cfg.source === 'triggered') return idle('waiting-trigger');
  if (cfg.source === 'manual') {
    const targetMs = cfg.targetIso ? parseInstant(cfg.targetIso) : null;
    return targetMs === null ? idle('no-target') : fromTarget(targetMs, cfg.direction, nowMs);
  }

  if (!entity) return idle('no-entity');
  const state = String(entity.state ?? '').toLowerCase();
  if (NON_VALUES.has(state)) return idle('unavailable', entity.state);
  if (cfg.activeState !== undefined && String(entity.state) !== cfg.activeState) return idle('inactive', entity.state);

  const raw = readPath(entity, cfg.valuePath);
  if (raw === undefined || raw === null || NON_VALUES.has(String(raw).toLowerCase())) return idle('unparseable', raw);

  if (cfg.source === 'entity') {
    const at = parseInstant(raw);
    if (at === null) return idle('unparseable', raw);
    return fromTarget(at + cfg.offsetSeconds * 1000, cfg.direction, nowMs);
  }

  // entity-duration: the value is already a remaining time. Anchor it at the
  // entity's last update so it keeps counting locally between pushes.
  const unit = (entity.attributes?.unit_of_measurement as string | undefined) ?? null;
  const ms = parseDuration(raw, sourceUnitHint(cfg.sourceUnit, unit));
  if (ms === null) return idle('unparseable', raw);
  const anchor = cfg.tickBetweenUpdates ? parseInstant(entity.last_updated ?? entity.last_changed) : null;
  const remaining = anchor === null ? ms : ms - (nowMs - anchor);
  const targetMs = anchor === null ? null : anchor + ms;
  const signed = remaining / 1000;
  if (cfg.direction === 'up') return { phase: 'running', targetMs, displayMs: Math.max(0, -remaining), signedRemainingSeconds: signed };
  return remaining <= 0
    ? { phase: 'done', targetMs, displayMs: 0, signedRemainingSeconds: signed }
    : { phase: 'running', targetMs, displayMs: remaining, signedRemainingSeconds: signed };
}

// ---- Formatting -----------------------------------------------------------

export interface DurationPart { unit: CountdownUnit | 'text'; text: string; width?: number }

export interface FormatOptions {
  units?: CountdownUnit[];
  suffixes?: Partial<Record<CountdownUnit, string>>;
  widths?: Partial<Record<CountdownUnit, number>>;
  clockShowHours?: boolean;
  maxParts?: number;
}

const DEFAULT_SUFFIX: Record<CountdownUnit, string> = {
  years: ' years', months: ' months', days: ' days', hours: ' hours', minutes: ' minutes', seconds: ' seconds', milliseconds: ' ms',
};
const UNIT_SIZE: Record<CountdownUnit, number> = {
  years: YEAR_MS, months: MONTH_MS, days: MS.day, hours: MS.hour, minutes: MS.minute, seconds: MS.second, milliseconds: 1,
};

/**
 * The pre-rewrite "units" layout: each chosen unit takes what is left after
 * the larger ones (the largest absorbs everything above it), minutes and
 * seconds zero-padded to two digits, milliseconds to three. A single unit shows
 * the whole duration in that unit, unpadded.
 */
export function formatDurationUnits(ms: number, opts: FormatOptions = {}): DurationPart[] {
  const chosen = COUNTDOWN_UNITS.filter(u => (opts.units ?? DEFAULT_COUNTDOWN_UNITS).includes(u));
  const suffix = (u: CountdownUnit) => opts.suffixes?.[u] ?? DEFAULT_SUFFIX[u];
  let rest = Math.max(0, ms);
  if (chosen.length === 1) {
    const u = chosen[0];
    return [{ unit: u, text: `${Math.floor(rest / UNIT_SIZE[u]).toLocaleString()}${suffix(u)}`, width: opts.widths?.[u] }];
  }
  const parts: DurationPart[] = [];
  chosen.forEach((u) => {
    const n = Math.floor(rest / UNIT_SIZE[u]);
    rest -= n * UNIT_SIZE[u];
    const pad = u === 'milliseconds' ? 3 : (u === 'minutes' || u === 'seconds') ? 2 : 0;
    parts.push({ unit: u, text: `${String(n).padStart(pad, '0')}${suffix(u)}`, width: opts.widths?.[u] });
  });
  return parts;
}

/** 1:02:03, or 02:03 without hours; days fold into hours. */
export function formatDurationClock(ms: number, opts: FormatOptions = {}): string {
  let rest = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(rest / 3600); rest -= h * 3600;
  const m = Math.floor(rest / 60); rest -= m * 60;
  const showHours = (opts.clockShowHours ?? true) || h > 0;
  const mm = String(m).padStart(2, '0');
  const ss = String(rest).padStart(2, '0');
  return showHours ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "1d 2h", "45s": the largest non-zero units. */
export function formatDurationCompactParts(ms: number, maxParts = 2): string {
  let rest = Math.floor(Math.max(0, ms) / 1000);
  const steps: [string, number][] = [['d', 86_400], ['h', 3_600], ['m', 60], ['s', 1]];
  const out: string[] = [];
  for (const [label, size] of steps) {
    if (out.length >= maxParts) break;
    const n = Math.floor(rest / size);
    if (n > 0) { out.push(`${n}${label}`); rest -= n * size; }
  }
  return out.length ? out.join(' ') : '0s';
}

export function formatCountdown(ms: number, style: CountdownDisplayStyle, opts: FormatOptions = {}): DurationPart[] {
  if (style === 'clock') return [{ unit: 'text', text: formatDurationClock(ms, opts) }];
  if (style === 'compact') return [{ unit: 'text', text: formatDurationCompactParts(ms, opts.maxParts) }];
  return formatDurationUnits(ms, opts);
}

/** How often the display needs to move. */
export function countdownTickMs(style: CountdownDisplayStyle, units: CountdownUnit[]): number {
  if (style !== 'units') return 1000;
  if (units.includes('milliseconds')) return 47; // ~21 fps
  if (units.includes('seconds')) return 1000;
  return 15_000; // minutes or coarser: a quarter minute keeps the roll-over close without a 1 s tick
}

/** The texts the editor shows while idle; view mode shows the idle text instead. */
export function idleEditorText(r: CountdownResolution, cfg: CountdownConfig): string {
  switch (r.reason) {
    case 'waiting-trigger': return 'Triggered countdown';
    case 'no-target': return 'Set target';
    case 'no-entity': return 'Select entity';
    case 'unavailable': return `Entity is ${r.raw ?? 'unavailable'}`;
    case 'inactive': return `Waiting for state = ${cfg.activeState}`;
    case 'unparseable': return r.raw === undefined ? 'No value' : `Cannot read "${r.raw}"`;
    default: return '';
  }
}

/** A legacy single completion action expressed as a one-step sequence. */
export function legacyCompletionAction(w: CountdownWidgetFields): Record<string, unknown> | null {
  if (w.countdownCompletionAction === 'serviceCall' && w.countdownCompletionServiceDomain && w.countdownCompletionServiceName) {
    return { id: 'legacy-completion', actionType: 'serviceCall', serviceDomain: w.countdownCompletionServiceDomain, serviceName: w.countdownCompletionServiceName, serviceData: w.countdownCompletionServiceData };
  }
  if (w.countdownCompletionAction === 'navigateToDashboard' && w.countdownCompletionTargetDashboardId) {
    return { id: 'legacy-completion', actionType: 'navigateToDashboard', targetDashboardId: w.countdownCompletionTargetDashboardId };
  }
  return null;
}
