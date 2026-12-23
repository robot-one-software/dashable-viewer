// The condition engine behind conditional styling (and the smaller rule systems
// that reuse its comparison). Pure: no React, no `@/` imports, so the widgets,
// the panel, the HA panel bundle and the unit tests all run the same code.
//
// A rule (ConditionConfig) is either
//   - a 'rule': one or more clauses combined with all/any, each clause possibly
//     negated; when it matches, the rule's own override fields apply; or
//   - a 'case': one source value, a list of cases; the FIRST case that matches
//     applies ITS overrides (an optional default case catches the rest).
// Older dashboards store a rule as one flat clause on the rule itself
// (entityId/attributePath/operator/value); normalizeRule reads that shape as a
// single clause and nothing is rewritten until the user edits the rule.
//
// Clause sources: an entity's state/attribute/last_changed/last_updated, or the
// clock (the instant, the time of day, the weekday, the date). Comparison
// values: a literal, a date-time, a time expression relative to the clock
// ("now-10m", "today", "start_of_week", "end_of_month+1d"), a period for
// within/not_within ("this_week"), or another entity's value.

import { parseInstant } from './timeValue.ts';
import { forecastTypeOfPath, isExtrasPath, readExtrasPath } from './entityExtras.ts';
import type {
  ConditionCase,
  ConditionClause,
  ConditionClauseFields,
  ConditionClockField,
  ConditionConfig,
  ConditionOperator,
  ConditionOverrides,
  ConditionValueKind,
  MatchedCondition,
} from '../types/dashboard';

export type { ConditionCase, ConditionClause, ConditionClauseFields, ConditionClockField, ConditionConfig, ConditionOperator, ConditionOverrides, ConditionValueKind, MatchedCondition };

export interface ConditionEntity {
  state: unknown;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

export interface ConditionContext {
  entities: Record<string, ConditionEntity | undefined>;
  nowMs: number;
  /** The widget's own entity: what a clause with no entityId reads. */
  ownEntityId?: string;
  /** Panel preview: this rule (and case) counts as matched. */
  forced?: { ruleId: string; caseId?: string } | null;
}

// ---------------------------------------------------------------------------
// Option lists (shared by the panel and the AI builder spec)

export const CONDITION_OPERATOR_OPTIONS: { value: ConditionOperator; label: string; needsValue: boolean; twoValues?: boolean }[] = [
  { value: 'eq', label: 'Equals', needsValue: true },
  { value: 'ne', label: 'Does not equal', needsValue: true },
  { value: 'gt', label: 'Greater than', needsValue: true },
  { value: 'gte', label: 'Greater than or equal', needsValue: true },
  { value: 'lt', label: 'Less than', needsValue: true },
  { value: 'lte', label: 'Less than or equal', needsValue: true },
  { value: 'between', label: 'Is between', needsValue: true, twoValues: true },
  { value: 'not_between', label: 'Is not between', needsValue: true, twoValues: true },
  { value: 'in', label: 'Is one of', needsValue: true },
  { value: 'not_in', label: 'Is none of', needsValue: true },
  { value: 'includes', label: 'Includes', needsValue: true },
  { value: 'not_includes', label: 'Does not include', needsValue: true },
  { value: 'within', label: 'Is within', needsValue: true },
  { value: 'not_within', label: 'Is not within', needsValue: true },
  { value: 'is_null', label: 'Is empty', needsValue: false },
  { value: 'is_not_null', label: 'Is set', needsValue: false },
];

/** Operator labels read differently when the left side is a moment in time. */
const TIME_OPERATOR_LABELS: Partial<Record<ConditionOperator, string>> = {
  gt: 'Is after', gte: 'Is at or after', lt: 'Is before', lte: 'Is at or before', eq: 'Is exactly', ne: 'Is not exactly',
};

export const operatorLabel = (op: ConditionOperator | undefined, temporal = false): string => {
  const o = op || 'eq';
  if (temporal && TIME_OPERATOR_LABELS[o]) return TIME_OPERATOR_LABELS[o]!;
  return CONDITION_OPERATOR_OPTIONS.find(x => x.value === o)?.label ?? o;
};

export const operatorNeedsValue = (op: ConditionOperator | undefined): boolean =>
  CONDITION_OPERATOR_OPTIONS.find(x => x.value === (op || 'eq'))?.needsValue ?? true;
export const operatorTakesTwoValues = (op: ConditionOperator | undefined): boolean =>
  !!CONDITION_OPERATOR_OPTIONS.find(x => x.value === (op || 'eq'))?.twoValues;
export const operatorIsPeriod = (op: ConditionOperator | undefined): boolean => op === 'within' || op === 'not_within';

export const CLOCK_FIELD_OPTIONS: { value: ConditionClockField; label: string; hint: string }[] = [
  { value: 'now', label: 'Date and time', hint: 'The current moment; compare with a date, or with "now" plus or minus an offset.' },
  { value: 'time', label: 'Time of day', hint: 'HH:MM, 24-hour; "between 22:00 and 06:00" wraps past midnight.' },
  { value: 'weekday', label: 'Day of the week', hint: 'monday … sunday; "is one of" takes a list such as "saturday, sunday".' },
  { value: 'date', label: 'Date', hint: 'YYYY-MM-DD in local time.' },
  { value: 'monthday', label: 'Date, any year', hint: 'Month and day only, e.g. "11-25" or "Nov 25"; "between 11-25 and 01-02" wraps past New Year.' },
];

export type TimeAnchor = 'now' | 'today' | 'tomorrow' | 'yesterday'
  | 'start_of_day' | 'end_of_day' | 'start_of_week' | 'end_of_week'
  | 'start_of_month' | 'end_of_month' | 'start_of_year' | 'end_of_year';

export const TIME_ANCHOR_OPTIONS: { value: TimeAnchor; label: string }[] = [
  { value: 'now', label: 'Now' },
  { value: 'today', label: 'Today (midnight)' },
  { value: 'tomorrow', label: 'Tomorrow (midnight)' },
  { value: 'yesterday', label: 'Yesterday (midnight)' },
  { value: 'start_of_week', label: 'Start of this week' },
  { value: 'end_of_week', label: 'End of this week' },
  { value: 'start_of_month', label: 'Start of this month' },
  { value: 'end_of_month', label: 'End of this month' },
  { value: 'start_of_year', label: 'Start of this year' },
  { value: 'end_of_year', label: 'End of this year' },
];

export type TimeOffsetUnit = 's' | 'm' | 'h' | 'd' | 'w' | 'mo' | 'y';
export const TIME_OFFSET_UNIT_OPTIONS: { value: TimeOffsetUnit; label: string }[] = [
  { value: 's', label: 'seconds' }, { value: 'm', label: 'minutes' }, { value: 'h', label: 'hours' },
  { value: 'd', label: 'days' }, { value: 'w', label: 'weeks' }, { value: 'mo', label: 'months' }, { value: 'y', label: 'years' },
];

export type ConditionPeriod = 'today' | 'yesterday' | 'tomorrow'
  | 'this_week' | 'last_week' | 'next_week'
  | 'this_month' | 'last_month' | 'next_month'
  | 'this_year' | 'last_year' | 'next_year'
  | 'last_7_days' | 'next_7_days' | 'last_30_days' | 'next_30_days'
  | 'last_hour' | 'next_hour' | 'last_24_hours' | 'next_24_hours';

export const PERIOD_OPTIONS: { value: ConditionPeriod; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'this_week', label: 'This week' }, { value: 'last_week', label: 'Last week' }, { value: 'next_week', label: 'Next week' },
  { value: 'this_month', label: 'This month' }, { value: 'last_month', label: 'Last month' }, { value: 'next_month', label: 'Next month' },
  { value: 'this_year', label: 'This year' }, { value: 'last_year', label: 'Last year' }, { value: 'next_year', label: 'Next year' },
  { value: 'last_hour', label: 'The last hour' }, { value: 'next_hour', label: 'The next hour' },
  { value: 'last_24_hours', label: 'The last 24 hours' }, { value: 'next_24_hours', label: 'The next 24 hours' },
  { value: 'last_7_days', label: 'The last 7 days' }, { value: 'next_7_days', label: 'The next 7 days' },
  { value: 'last_30_days', label: 'The last 30 days' }, { value: 'next_30_days', label: 'The next 30 days' },
];

export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

// ---------------------------------------------------------------------------
// Local-time helpers (weeks start on Monday)

const DAY_MS = 86_400_000;
const startOfDay = (ms: number): number => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (ms: number, days: number): number => { const d = new Date(ms); d.setDate(d.getDate() + days); return d.getTime(); };
const addMonths = (ms: number, months: number): number => { const d = new Date(ms); d.setMonth(d.getMonth() + months); return d.getTime(); };
const addYears = (ms: number, years: number): number => { const d = new Date(ms); d.setFullYear(d.getFullYear() + years); return d.getTime(); };
const startOfWeek = (ms: number): number => { const sod = startOfDay(ms); const dow = (new Date(sod).getDay() + 6) % 7; return addDays(sod, -dow); };
const startOfMonth = (ms: number): number => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const startOfYear = (ms: number): number => new Date(new Date(ms).getFullYear(), 0, 1).getTime();
const startOfHour = (ms: number): number => { const d = new Date(ms); d.setMinutes(0, 0, 0); return d.getTime(); };

/** [start, end) of a named period around `nowMs`, local time. */
export function periodRange(period: string | undefined, nowMs: number): [number, number] | null {
  const sod = startOfDay(nowMs);
  switch (period as ConditionPeriod) {
    case 'today': return [sod, addDays(sod, 1)];
    case 'yesterday': return [addDays(sod, -1), sod];
    case 'tomorrow': return [addDays(sod, 1), addDays(sod, 2)];
    case 'this_week': { const s = startOfWeek(nowMs); return [s, addDays(s, 7)]; }
    case 'last_week': { const s = startOfWeek(nowMs); return [addDays(s, -7), s]; }
    case 'next_week': { const s = addDays(startOfWeek(nowMs), 7); return [s, addDays(s, 7)]; }
    case 'this_month': { const s = startOfMonth(nowMs); return [s, addMonths(s, 1)]; }
    case 'last_month': { const s = startOfMonth(nowMs); return [addMonths(s, -1), s]; }
    case 'next_month': { const s = addMonths(startOfMonth(nowMs), 1); return [s, addMonths(s, 1)]; }
    case 'this_year': { const s = startOfYear(nowMs); return [s, addYears(s, 1)]; }
    case 'last_year': { const s = startOfYear(nowMs); return [addYears(s, -1), s]; }
    case 'next_year': { const s = addYears(startOfYear(nowMs), 1); return [s, addYears(s, 1)]; }
    case 'last_7_days': return [addDays(sod, -6), addDays(sod, 1)];
    case 'next_7_days': return [sod, addDays(sod, 7)];
    case 'last_30_days': return [addDays(sod, -29), addDays(sod, 1)];
    case 'next_30_days': return [sod, addDays(sod, 30)];
    case 'last_hour': return [nowMs - 3_600_000, nowMs];
    case 'next_hour': return [nowMs, nowMs + 3_600_000];
    case 'last_24_hours': return [nowMs - DAY_MS, nowMs];
    case 'next_24_hours': return [nowMs, nowMs + DAY_MS];
    default: return null;
  }
}

const OFFSET_UNIT_MS: Record<string, number> = {
  ms: 1, s: 1000, sec: 1000, second: 1000, seconds: 1000,
  m: 60_000, min: 60_000, minute: 60_000, minutes: 60_000,
  h: 3_600_000, hr: 3_600_000, hour: 3_600_000, hours: 3_600_000,
  d: DAY_MS, day: DAY_MS, days: DAY_MS,
  w: 7 * DAY_MS, wk: 7 * DAY_MS, week: 7 * DAY_MS, weeks: 7 * DAY_MS,
};

const TIME_EXPR = /^(now|today|tomorrow|yesterday|start_of_(?:day|week|month|year)|end_of_(?:day|week|month|year))\s*(?:([+-])\s*(\d+(?:\.\d+)?)\s*([a-z]+))?$/i;

export interface TimeExpressionParts { anchor: TimeAnchor; sign: '+' | '-'; amount: number; unit: TimeOffsetUnit }

const normaliseOffsetUnit = (unit: string): TimeOffsetUnit | null => {
  const u = unit.toLowerCase();
  if (['s', 'sec', 'second', 'seconds'].includes(u)) return 's';
  if (['m', 'min', 'minute', 'minutes'].includes(u)) return 'm';
  if (['h', 'hr', 'hour', 'hours'].includes(u)) return 'h';
  if (['d', 'day', 'days'].includes(u)) return 'd';
  if (['w', 'wk', 'week', 'weeks'].includes(u)) return 'w';
  if (['mo', 'mon', 'month', 'months'].includes(u)) return 'mo';
  if (['y', 'yr', 'year', 'years'].includes(u)) return 'y';
  return null;
};

/** Split "start_of_week-2d" into its parts for the panel's builder. */
export function parseTimeExpressionParts(expr: string | undefined): TimeExpressionParts | null {
  const m = TIME_EXPR.exec((expr || '').trim());
  if (!m) return null;
  const anchor = m[1].toLowerCase() as TimeAnchor;
  if (!m[2]) return { anchor, sign: '+', amount: 0, unit: 'm' };
  const unit = normaliseOffsetUnit(m[4]);
  if (!unit) return null;
  return { anchor, sign: m[2] as '+' | '-', amount: Number(m[3]), unit };
}

export function buildTimeExpression(parts: TimeExpressionParts): string {
  if (!parts.amount) return parts.anchor;
  return `${parts.anchor}${parts.sign}${parts.amount}${parts.unit}`;
}

const anchorInstant = (anchor: TimeAnchor, nowMs: number): number => {
  switch (anchor) {
    case 'now': return nowMs;
    case 'today': case 'start_of_day': return startOfDay(nowMs);
    case 'tomorrow': case 'end_of_day': return addDays(startOfDay(nowMs), 1);
    case 'yesterday': return addDays(startOfDay(nowMs), -1);
    case 'start_of_week': return startOfWeek(nowMs);
    case 'end_of_week': return addDays(startOfWeek(nowMs), 7);
    case 'start_of_month': return startOfMonth(nowMs);
    case 'end_of_month': return addMonths(startOfMonth(nowMs), 1);
    case 'start_of_year': return startOfYear(nowMs);
    case 'end_of_year': return addYears(startOfYear(nowMs), 1);
  }
};

/** "now-10m", "today", "end_of_month+1d" → epoch ms, local time. "end_of_x" is
 * the first instant AFTER x (so "before end_of_day" is true all day). Anything
 * else is tried as a plain date/time. */
export function parseTimeExpression(expr: string | undefined, nowMs: number): number | null {
  if (expr === undefined || expr === null) return null;
  const parts = parseTimeExpressionParts(expr);
  if (!parts) return parseInstant(expr);
  const base = anchorInstant(parts.anchor, nowMs);
  if (!parts.amount) return base;
  const signed = parts.sign === '-' ? -parts.amount : parts.amount;
  if (parts.unit === 'mo') return addMonths(base, signed);
  if (parts.unit === 'y') return addYears(base, signed);
  return base + signed * OFFSET_UNIT_MS[parts.unit];
}

/** "22:00" or "6:05:30" → minutes since midnight (seconds as a fraction). */
export function parseClockMinutes(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(raw);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const sec = m[3] ? Number(m[3]) : 0;
  if (m[4]) { const pm = m[4].toLowerCase() === 'pm'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  if (h > 24 || min > 59 || sec > 59) return null;
  return h * 60 + min + sec / 60;
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A month-and-day, year ignored, as month*100+day (so "11-25" → 1125, "01-02" → 102).
 * Accepts "MM-DD", "MM/DD", "Nov 25", "25 Nov", "November 25th", a full ISO date
 * or timestamp (local month/day), or an epoch-ms number. */
export function parseMonthDay(raw: unknown): number | null {
  const ok = (m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? m * 100 + d : null);
  if (typeof raw === 'number') { if (!Number.isFinite(raw)) return null; const dt = new Date(raw); return ok(dt.getMonth() + 1, dt.getDate()); }
  if (typeof raw !== 'string') return null;
  const str = raw.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(str))) return ok(Number(m[2]), Number(m[3]));
  if ((m = /^(\d{1,2})[-/.](\d{1,2})$/.exec(str))) return ok(Number(m[1]), Number(m[2]));
  const monthIdx = (name: string) => MONTH_NAMES.indexOf(name.slice(0, 3).toLowerCase());
  if ((m = /^([a-zA-Z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?$/.exec(str))) { const mi = monthIdx(m[1]); return mi < 0 ? null : ok(mi + 1, Number(m[2])); }
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-zA-Z]{3,})\.?$/.exec(str))) { const mi = monthIdx(m[2]); return mi < 0 ? null : ok(mi + 1, Number(m[1])); }
  const t = parseInstant(str);
  if (t !== null) { const dt = new Date(t); return ok(dt.getMonth() + 1, dt.getDate()); }
  return null;
}

const localDateString = (ms: number): string => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ---------------------------------------------------------------------------
// Reading values

/**
 * The weather entity whose forecast a widget's rules read, if any. A rule such
 * as "forecast.daily.1.condition is rainy" needs the forecast fetched and
 * attached to the entity before it can be evaluated; this says which entity and
 * which forecasts. One entity per widget: the first one a rule names.
 */
export function conditionForecastSource(
  rules: ConditionConfig[] | undefined,
  ownEntityId?: string,
): { entityId: string; daily: boolean; hourly: boolean } | null {
  let found: { entityId: string; daily: boolean; hourly: boolean } | null = null;
  for (const rule of rules || []) {
    if (rule.disabled) continue;
    const sources: ConditionClauseFields[] = rule.kind !== 'case' && rule.clauses?.length ? rule.clauses : [rule];
    for (const source of sources) {
      const type = forecastTypeOfPath(source.attributePath);
      const entityId = source.entityId || ownEntityId;
      if (!type || !entityId) continue;
      if (!found) found = { entityId, daily: false, hourly: false };
      if (found.entityId === entityId) found[type] = true;
    }
  }
  return found;
}

/** An entity's state, an attribute ('attributes.x' or bare 'x'), its
 * last_changed / last_updated timestamps, or one of its extras ('live.…',
 * 'forecast.…': see entityExtras). */
export function readEntityPath(entity: ConditionEntity | null | undefined, path?: string): unknown {
  if (!entity) return undefined;
  if (!path || path === 'state') return entity.state;
  if (isExtrasPath(path)) return readExtrasPath(entity, path);
  if (path === 'last_changed' || path === 'last_updated') {
    return path === 'last_changed' ? (entity.last_changed ?? entity.last_updated) : entity.last_updated;
  }
  const attrs = entity.attributes;
  if (path.startsWith('attributes.')) {
    const rest = path.substring('attributes.'.length);
    if (!rest) return attrs;
    if (typeof attrs !== 'object' || attrs === null) return undefined;
    return rest.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), attrs);
  }
  if (typeof attrs === 'object' && attrs !== null && Object.prototype.hasOwnProperty.call(attrs, path)) return attrs[path];
  return undefined;
}

export const isTimestampPath = (path?: string): boolean => path === 'last_changed' || path === 'last_updated';

/** The entity a clause reads: its own, or the widget's when it names none. */
export const clauseEntityId = (clause: ConditionClauseFields, ctx: Pick<ConditionContext, 'ownEntityId'>): string | undefined =>
  (clause.source ?? 'entity') === 'entity' ? (clause.entityId || ctx.ownEntityId) : undefined;

export function readClockField(field: ConditionClockField | undefined, nowMs: number): unknown {
  const d = new Date(nowMs);
  switch (field || 'now') {
    case 'now': return nowMs;
    case 'time': return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    case 'weekday': return WEEKDAYS[d.getDay()];
    case 'date': return localDateString(nowMs);
    case 'monthday': { const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
  }
}

/** The left-hand side of a clause right now (undefined when the entity is missing). */
export function readClauseValue(clause: ConditionClauseFields, ctx: ConditionContext): unknown {
  if (clause.source === 'clock') return readClockField(clause.clockField, ctx.nowMs);
  const id = clauseEntityId(clause, ctx);
  if (!id) return undefined;
  return readEntityPath(ctx.entities[id], clause.attributePath || 'state');
}

// ---------------------------------------------------------------------------
// Comparison

const ISO_DATE_LIKE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}|$)/;
const looksLikeDate = (v: unknown): boolean => typeof v === 'string' && ISO_DATE_LIKE.test(v.trim());

const isBlank = (v: unknown): boolean => v === null || v === undefined || v === '';

const splitList = (v: string | undefined): string[] =>
  (v ?? '').split(/[,\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);

const compareNumbers = (a: number, op: ConditionOperator, b: number, b2: number | null): boolean => {
  switch (op) {
    case 'eq': return a === b;
    case 'ne': return a !== b;
    case 'gt': return a > b;
    case 'gte': return a >= b;
    case 'lt': return a < b;
    case 'lte': return a <= b;
    case 'between': case 'not_between': {
      if (b2 === null) return false;
      const inside = a >= Math.min(b, b2) && a <= Math.max(b, b2);
      return op === 'between' ? inside : !inside;
    }
    default: return false;
  }
};

/** Minutes-of-day comparison at minute granularity (17:25:30 is "17:25", so a
 * window ending at 17:25 holds until 17:26); a between range with lo > hi wraps
 * past midnight. */
const compareMinutes = (actual: number, op: ConditionOperator, bound: number, bound2: number | null): boolean => {
  const a = Math.floor(actual);
  const b = Math.floor(bound);
  const b2 = bound2 === null ? null : Math.floor(bound2);
  if (op === 'between' || op === 'not_between') {
    if (b2 === null) return false;
    const inside = b <= b2 ? (a >= b && a <= b2) : (a >= b || a <= b2);
    return op === 'between' ? inside : !inside;
  }
  return compareNumbers(a, op, b, b2);
};

/** Month-and-day comparison; a between range with lo > hi wraps past New Year. */
const compareMonthDay = (a: number, op: ConditionOperator, b: number, b2: number | null): boolean => {
  if (op === 'between' || op === 'not_between') {
    if (b2 === null) return false;
    const inside = b <= b2 ? (a >= b && a <= b2) : (a >= b || a <= b2);
    return op === 'between' ? inside : !inside;
  }
  return compareNumbers(a, op, b, b2);
};

export type CompareMode = 'auto' | 'instant' | 'minutes' | 'monthday';

/**
 * The comparison itself. `mode` 'auto' is the historical behaviour (numbers for
 * gt/lt, case-insensitive strings otherwise) plus: `in`/`not_in` lists,
 * `between` on numbers, and two ISO-looking dates compare as instants.
 * 'instant' parses both sides as moments; 'minutes' as HH:MM times of day.
 */
export function compareValues(actual: unknown, operator: ConditionOperator | undefined, value: unknown, value2?: unknown, mode: CompareMode = 'auto'): boolean {
  const op = operator || 'eq';
  if (op === 'is_null') return isBlank(actual);
  if (op === 'is_not_null') return !isBlank(actual);
  if (op === 'within' || op === 'not_within') {
    // value is [start, end) already resolved by the caller.
    if (!Array.isArray(value) || value.length !== 2) return false;
    const a = parseInstant(actual);
    if (a === null) return false;
    const inside = a >= Number(value[0]) && a < Number(value[1]);
    return op === 'within' ? inside : !inside;
  }
  if (value === undefined || value === null || actual === undefined || actual === null) return false;

  if (mode === 'instant') {
    const a = parseInstant(actual);
    const b = typeof value === 'number' ? value : parseInstant(value);
    const b2 = value2 === undefined || value2 === null ? null : (typeof value2 === 'number' ? value2 : parseInstant(value2));
    if (a === null || b === null) return false;
    return compareNumbers(a, op, b, b2);
  }
  if (mode === 'minutes') {
    const a = parseClockMinutes(actual);
    const b = parseClockMinutes(value);
    const b2 = value2 === undefined || value2 === null ? null : parseClockMinutes(value2);
    if (a === null || b === null) return false;
    return compareMinutes(a, op, b, b2);
  }
  if (mode === 'monthday') {
    const a = parseMonthDay(actual);
    if (a === null) return false;
    if (op === 'in' || op === 'not_in') {
      const hit = splitList(String(value)).some(v => parseMonthDay(v) === a);
      return op === 'in' ? hit : !hit;
    }
    const b = parseMonthDay(value);
    const b2 = value2 === undefined || value2 === null || value2 === '' ? null : parseMonthDay(value2);
    if (b === null) return false;
    return compareMonthDay(a, op, b, b2);
  }

  const actualStr = String(actual).trim();
  if (op === 'in' || op === 'not_in') {
    const hit = splitList(String(value)).includes(actualStr.toLowerCase());
    return op === 'in' ? hit : !hit;
  }
  if (looksLikeDate(actual) && looksLikeDate(value) && op !== 'includes' && op !== 'not_includes') {
    return compareValues(actual, op, value, value2, 'instant');
  }
  if (['gt', 'gte', 'lt', 'lte', 'between', 'not_between'].includes(op)) {
    const a = parseFloat(actualStr);
    const b = parseFloat(String(value));
    const b2 = value2 === undefined || value2 === null || value2 === '' ? null : parseFloat(String(value2));
    if (Number.isNaN(a) || Number.isNaN(b) || (b2 !== null && Number.isNaN(b2))) return false;
    return compareNumbers(a, op, b, b2);
  }
  const a = actualStr.toLowerCase();
  const b = String(value).trim().toLowerCase();
  switch (op) {
    case 'eq': return a === b;
    case 'ne': return a !== b;
    case 'includes': return a.includes(b);
    case 'not_includes': return !a.includes(b);
    default: return false;
  }
}

/** The historical entry point, kept for the value-driven consumers (ticker
 * items, countdown seconds, table rows, stage rules …). */
export const evaluateCondition = (actual: unknown, operator: ConditionOperator | undefined, value: string | undefined, value2?: string): boolean =>
  compareValues(actual, operator, value, value2, 'auto');

interface ResolvedRight { value: unknown; value2?: unknown; mode: CompareMode }

/** The right-hand side of a comparison, resolved for `nowMs`. */
/** The left side is a month-and-day: the clock's "Date, any year" field, or an
 * entity date with the year ignored. */
export const clauseIsMonthDay = (f: Pick<ConditionClauseFields, 'source' | 'clockField' | 'ignoreYear'>): boolean =>
  f.source === 'clock' ? f.clockField === 'monthday' : !!f.ignoreYear;

export function resolveComparison(fields: Pick<ConditionClauseFields, 'operator' | 'value' | 'value2' | 'valueKind' | 'compareEntityId' | 'compareAttributePath' | 'source' | 'clockField' | 'ignoreYear'>, ctx: ConditionContext): ResolvedRight {
  const op = fields.operator || 'eq';
  if (op === 'within' || op === 'not_within') return { value: periodRange(fields.value, ctx.nowMs), mode: 'auto' };
  const kind: ConditionValueKind = fields.valueKind || 'literal';
  const monthDay = clauseIsMonthDay(fields);
  if (kind === 'time') {
    // Month-day mode reads the resolved instants' local month/day (parseMonthDay takes epoch ms).
    return { value: parseTimeExpression(fields.value, ctx.nowMs), value2: fields.value2 ? parseTimeExpression(fields.value2, ctx.nowMs) : undefined, mode: monthDay ? 'monthday' : 'instant' };
  }
  if (kind === 'datetime') {
    return { value: parseInstant(fields.value), value2: fields.value2 ? parseInstant(fields.value2) : undefined, mode: monthDay ? 'monthday' : 'instant' };
  }
  if (kind === 'entity') {
    const other = fields.compareEntityId ? ctx.entities[fields.compareEntityId] : undefined;
    return { value: readEntityPath(other, fields.compareAttributePath || 'state'), mode: monthDay ? 'monthday' : fields.source === 'clock' && fields.clockField === 'time' ? 'minutes' : 'auto' };
  }
  const clockTime = fields.source === 'clock' && (fields.clockField || 'now') === 'time';
  const clockNow = fields.source === 'clock' && (fields.clockField || 'now') === 'now';
  return { value: fields.value, value2: fields.value2, mode: monthDay ? 'monthday' : clockTime ? 'minutes' : clockNow ? 'instant' : 'auto' };
}

/** Is this clause true right now? */
export function evaluateClause(clause: ConditionClauseFields & { negate?: boolean }, ctx: ConditionContext): boolean {
  const actual = readClauseValue(clause, ctx);
  const right = resolveComparison(clause, ctx);
  const result = compareValues(actual, clause.operator, right.value, right.value2, right.mode);
  return clause.negate ? !result : result;
}

// ---------------------------------------------------------------------------
// Rules

const CLAUSE_KEYS: (keyof ConditionClauseFields)[] = ['source', 'entityId', 'attributePath', 'clockField', 'ignoreYear', 'operator', 'value', 'value2', 'valueKind', 'compareEntityId', 'compareAttributePath'];
const META_KEYS = ['id', 'sharedGroupId', 'kind', 'label', 'disabled', 'match', 'clauses', 'cases'] as const;

/** The override half of a rule (everything that is not a clause or metadata). */
export function ruleOverrides(rule: ConditionConfig): ConditionOverrides {
  const out: Record<string, unknown> = { ...rule };
  for (const k of CLAUSE_KEYS) delete out[k];
  for (const k of META_KEYS) delete out[k];
  return out as ConditionOverrides;
}

/** The clauses of a rule: its `clauses` list, else the flat clause on the rule. */
export function ruleClauses(rule: ConditionConfig): ConditionClause[] {
  if (rule.clauses && rule.clauses.length > 0) return rule.clauses;
  return [{ id: `${rule.id}-clause`, source: rule.source, entityId: rule.entityId, attributePath: rule.attributePath, clockField: rule.clockField, ignoreYear: rule.ignoreYear, operator: rule.operator, value: rule.value, value2: rule.value2, valueKind: rule.valueKind, compareEntityId: rule.compareEntityId, compareAttributePath: rule.compareAttributePath }];
}

export const ruleKind = (rule: ConditionConfig): 'rule' | 'case' => rule.kind === 'case' ? 'case' : 'rule';

/** The clause a case rule reads its source from (operator/value come from each case). */
const caseSourceFields = (rule: ConditionConfig): ConditionClauseFields => ({
  source: rule.source, entityId: rule.entityId, attributePath: rule.attributePath, clockField: rule.clockField, ignoreYear: rule.ignoreYear,
});

export interface RuleResult {
  matched: boolean;
  overrides: ConditionOverrides | null;
  caseId?: string;
}

export function evaluateRule(rule: ConditionConfig, ctx: ConditionContext): RuleResult {
  const forced = ctx.forced && ctx.forced.ruleId === rule.id ? ctx.forced : null;
  if (ruleKind(rule) === 'case') {
    const cases = rule.cases || [];
    if (forced) {
      const c = cases.find(x => x.id === forced.caseId) || cases[0];
      return c ? { matched: true, overrides: c.overrides || {}, caseId: c.id } : { matched: false, overrides: null };
    }
    const src = caseSourceFields(rule);
    let fallback: ConditionCase | undefined;
    for (const c of cases) {
      if (c.isDefault) { fallback = fallback || c; continue; }
      const clause: ConditionClauseFields = { ...src, operator: c.operator, value: c.value, value2: c.value2, valueKind: c.valueKind, compareEntityId: c.compareEntityId, compareAttributePath: c.compareAttributePath };
      if (evaluateClause(clause, ctx)) return { matched: true, overrides: c.overrides || {}, caseId: c.id };
    }
    if (fallback) return { matched: true, overrides: fallback.overrides || {}, caseId: fallback.id };
    return { matched: false, overrides: null };
  }
  if (forced) return { matched: true, overrides: ruleOverrides(rule) };
  const clauses = ruleClauses(rule);
  const results = clauses.map(c => evaluateClause(c, ctx));
  const matched = (rule.match || 'all') === 'any' ? results.some(Boolean) : results.every(Boolean);
  return matched ? { matched: true, overrides: ruleOverrides(rule) } : { matched: false, overrides: null };
}

/** The resolved entity behind a rule's source (first entity clause), for
 * overrides that read "this condition's entity" such as the Image swap. */
export function ruleSourceEntityId(rule: ConditionConfig, ctx: Pick<ConditionContext, 'ownEntityId'>): string | undefined {
  const clauses = ruleKind(rule) === 'case' ? [caseSourceFields(rule)] : ruleClauses(rule);
  for (const c of clauses) {
    const id = clauseEntityId(c, ctx);
    if (id) return id;
  }
  return undefined;
}

/**
 * Every matched rule's overrides, in rule order. This is the list widgets loop
 * over ("every matching rule applies, later ones win per key"). Each entry
 * carries the rule id (and case id) so the panel can show what is active.
 */
export function matchedConditions(rules: ConditionConfig[] | undefined | null, enabled: boolean | undefined, ctx: ConditionContext): MatchedCondition[] {
  if (!enabled || !rules || rules.length === 0) return [];
  const out: MatchedCondition[] = [];
  for (const rule of rules) {
    // A rule switched off in the panel never applies, except while it is being previewed.
    if (rule.disabled && ctx.forced?.ruleId !== rule.id) continue;
    const r = evaluateRule(rule, ctx);
    if (!r.matched || !r.overrides) continue;
    const entry: MatchedCondition = { ...r.overrides, id: rule.id, caseId: r.caseId };
    const srcId = ruleSourceEntityId(rule, ctx);
    if (srcId) entry.entityId = srcId;
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Time sensitivity: when could a rule's answer change without an entity update?

const clauseIsTimeSensitive = (c: ConditionClauseFields): boolean =>
  c.source === 'clock' || c.valueKind === 'time' || operatorIsPeriod(c.operator);

const nextMidnight = (nowMs: number): number => addDays(startOfDay(nowMs), 1);

/** Candidate instants after `nowMs` at which this clause's result may flip. */
function clauseBoundaries(c: ConditionClauseFields, ctx: ConditionContext): number[] {
  const now = ctx.nowMs;
  const out: number[] = [];
  const push = (t: number | null | undefined) => { if (typeof t === 'number' && Number.isFinite(t) && t > now) out.push(t); };
  const op = c.operator || 'eq';

  if (operatorIsPeriod(op)) {
    const r = periodRange(c.value, now);
    if (r) {
      const actual = parseInstant(readClauseValue(c, ctx));
      // Rolling periods ("last 24 hours") move with the clock: they flip when
      // the stamped moment slides out, i.e. at actual + length.
      const rolling = typeof c.value === 'string' && /hour|24_hours/.test(c.value);
      if (rolling && actual !== null) { push(actual + (r[1] - r[0])); push(actual); }
      push(r[0]); push(r[1]);
    }
    return out;
  }
  if (c.source === 'clock') {
    const field = c.clockField || 'now';
    if (field === 'time') {
      const sod = startOfDay(now);
      for (const v of [c.value, c.value2]) {
        const mins = parseClockMinutes(v);
        if (mins === null) continue;
        for (const base of [sod, addDays(sod, 1)]) { push(base + mins * 60_000); push(base + (Math.floor(mins) + 1) * 60_000); }
      }
      return out;
    }
    if (field === 'weekday' || field === 'date' || field === 'monthday') { push(nextMidnight(now)); return out; }
    // 'now' against a datetime, a time expression or a literal date.
    const r = resolveComparison(c, ctx);
    for (const v of [r.value, r.value2]) {
      const t = typeof v === 'number' ? v : parseInstant(v);
      push(t);
    }
    if (c.valueKind === 'time') push(nextMidnight(now));
    return out;
  }
  if (c.valueKind === 'time') {
    const parts = parseTimeExpressionParts(c.value);
    const parts2 = c.value2 ? parseTimeExpressionParts(c.value2) : null;
    const actual = parseInstant(readClauseValue(c, ctx));
    for (const p of [parts, parts2]) {
      if (!p) continue;
      if (p.anchor === 'now') {
        // right = now + off  ⇒  flips when now = actual − off
        if (actual !== null) {
          const right = parseTimeExpression(buildTimeExpression(p), now);
          if (right !== null) push(actual - (right - now));
        }
      } else {
        push(nextMidnight(now));
      }
    }
  }
  return out;
}

/** The earliest instant after `nowMs` at which any time-sensitive clause of
 * these rules may change its answer; null when no clause depends on the clock. */
export function nextConditionCheckMs(rules: ConditionConfig[] | undefined | null, enabled: boolean | undefined, ctx: ConditionContext): number | null {
  if (!enabled || !rules || rules.length === 0) return null;
  let sensitive = false;
  let best: number | null = null;
  const consider = (c: ConditionClauseFields) => {
    if (!clauseIsTimeSensitive(c)) return;
    sensitive = true;
    for (const t of clauseBoundaries(c, ctx)) if (best === null || t < best) best = t;
  };
  for (const rule of rules) {
    if (ruleKind(rule) === 'case') {
      const src = caseSourceFields(rule);
      for (const cs of rule.cases || []) consider({ ...src, operator: cs.operator, value: cs.value, value2: cs.value2, valueKind: cs.valueKind, compareEntityId: cs.compareEntityId, compareAttributePath: cs.compareAttributePath });
    } else {
      for (const c of ruleClauses(rule)) consider(c);
    }
  }
  if (!sensitive) return null;
  // A sensitive clause with no computable boundary still gets a periodic look.
  return best ?? ctx.nowMs + 60_000;
}

// ---------------------------------------------------------------------------
// Descriptions, references, known values

const shortEntity = (id?: string): string => (id ? (id.split('.')[1] || id) : '');

export interface DescribeOptions {
  /** What to call the widget's own entity when a clause names none. */
  ownEntityLabel?: string;
  /** Name for an entity id (its friendly name). When given, the description is
   * written for reading: "Living Room current temperature is above 24". */
  entityLabel?: (entityId: string) => string;
}

/** Operator wording for the readable description. */
const PLAIN_OPERATORS: Partial<Record<ConditionOperator, string>> = {
  eq: 'is', ne: 'is not', gt: 'is above', gte: 'is at least', lt: 'is below', lte: 'is at most',
};

const attributeWords = (path: string): string => path.replace(/^attributes\./, '').replace(/[._]/g, ' ');

export function describeClause(c: ConditionClauseFields & { negate?: boolean }, opts: DescribeOptions = {}): string {
  const op = c.operator || 'eq';
  const plain = !!opts.entityLabel;
  const entityName = (id?: string) => (id ? (opts.entityLabel ? opts.entityLabel(id) : shortEntity(id)) : '');
  let left: string;
  if (c.source === 'clock') {
    left = CLOCK_FIELD_OPTIONS.find(o => o.value === (c.clockField || 'now'))?.label.toLowerCase() ?? 'clock';
  } else {
    const ent = c.entityId ? entityName(c.entityId) : (opts.ownEntityLabel ?? 'own entity');
    const attr = c.attributePath && c.attributePath !== 'state'
      ? (isTimestampPath(c.attributePath) ? ` ${c.attributePath.replace('_', ' ')}` : plain ? ` ${attributeWords(c.attributePath)}` : `.${c.attributePath.replace(/^attributes\./, '')}`)
      : '';
    left = `${ent}${attr}${c.ignoreYear ? ' (any year)' : ''}`;
  }
  const temporal = clauseIsMonthDay(c) || (c.source === 'clock' ? (c.clockField || 'now') === 'now' : (isTimestampPath(c.attributePath) || c.valueKind === 'time' || c.valueKind === 'datetime'));
  let right = '';
  if (operatorNeedsValue(op)) {
    if (operatorIsPeriod(op)) right = PERIOD_OPTIONS.find(p => p.value === c.value)?.label.toLowerCase() ?? (c.value ?? '');
    else if (c.valueKind === 'entity') right = `${entityName(c.compareEntityId)}${c.compareAttributePath && c.compareAttributePath !== 'state' ? (plain ? ` ${attributeWords(c.compareAttributePath)}` : `.${c.compareAttributePath.replace(/^attributes\./, '')}`) : ''}`;
    else if (c.valueKind === 'time') right = describeTimeExpression(c.value) + (operatorTakesTwoValues(op) ? ` and ${describeTimeExpression(c.value2)}` : '');
    else right = (c.value ?? '') + (operatorTakesTwoValues(op) ? ` and ${c.value2 ?? ''}` : '');
  }
  const opText = plain && !temporal && PLAIN_OPERATORS[op] ? PLAIN_OPERATORS[op]! : operatorLabel(op, temporal).toLowerCase();
  const text = `${left} ${opText}${right ? ` ${right}` : ''}`;
  return c.negate ? `not (${text})` : text;
}

export function describeTimeExpression(expr?: string): string {
  const p = parseTimeExpressionParts(expr);
  if (!p) return expr ?? '';
  const anchor = TIME_ANCHOR_OPTIONS.find(a => a.value === p.anchor)?.label.toLowerCase() ?? p.anchor;
  if (!p.amount) return anchor;
  const unit = TIME_OFFSET_UNIT_OPTIONS.find(u => u.value === p.unit)?.label ?? p.unit;
  const amount = `${p.amount} ${p.amount === 1 ? unit.replace(/s$/, '') : unit}`;
  if (p.anchor === 'now') return p.sign === '-' ? `${amount} ago` : `${amount} from now`;
  return `${amount} ${p.sign === '-' ? 'before' : 'after'} ${anchor}`;
}

/** One line for a collapsed rule card. */
export function describeRule(rule: ConditionConfig, opts: DescribeOptions = {}): string {
  if (ruleKind(rule) === 'case') {
    const src = describeClause({ ...caseSourceFields(rule), operator: 'is_not_null' }, opts).replace(/ is set$/, '');
    const n = (rule.cases || []).length;
    return `${src}: ${n} case${n === 1 ? '' : 's'}`;
  }
  const clauses = ruleClauses(rule);
  const joiner = (rule.match || 'all') === 'any' ? ' or ' : ' and ';
  return clauses.map(c => describeClause(c, opts)).join(joiner);
}

/** Every entity id a set of rules reads (for the AI builder and validator). */
export function conditionEntityRefs(rules: ConditionConfig[] | undefined | null): string[] {
  const refs = new Set<string>();
  for (const rule of rules || []) {
    if (rule.entityId) refs.add(rule.entityId);
    if (rule.compareEntityId) refs.add(rule.compareEntityId);
    for (const c of rule.clauses || []) { if (c.entityId) refs.add(c.entityId); if (c.compareEntityId) refs.add(c.compareEntityId); }
    for (const cs of rule.cases || []) if (cs.compareEntityId) refs.add(cs.compareEntityId);
  }
  return Array.from(refs);
}

/** Does any rule depend on the clock (so the widget must tick)? */
export const rulesAreTimeSensitive = (rules: ConditionConfig[] | undefined | null): boolean =>
  (rules || []).some(rule => ruleKind(rule) === 'case'
    ? (rule.source === 'clock' || (rule.cases || []).some(cs => cs.valueKind === 'time' || operatorIsPeriod(cs.operator)))
    : ruleClauses(rule).some(clauseIsTimeSensitive));

const HA_WEATHER_CONDITIONS = ['clear-night', 'cloudy', 'exceptional', 'fog', 'hail', 'lightning', 'lightning-rainy', 'partlycloudy', 'pouring', 'rainy', 'snowy', 'snowy-rainy', 'sunny', 'windy', 'windy-variant'];

const DOMAIN_STATES: Record<string, string[]> = {
  weather: HA_WEATHER_CONDITIONS,
  light: ['on', 'off'], switch: ['on', 'off'], input_boolean: ['on', 'off'], binary_sensor: ['on', 'off'], fan: ['on', 'off'],
  humidifier: ['on', 'off'], siren: ['on', 'off'], remote: ['on', 'off'], automation: ['on', 'off'], script: ['on', 'off'],
  cover: ['open', 'closed', 'opening', 'closing'],
  lock: ['locked', 'unlocked', 'locking', 'unlocking', 'jammed', 'open'],
  media_player: ['playing', 'paused', 'idle', 'off', 'on', 'standby', 'buffering'],
  climate: ['off', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only'],
  alarm_control_panel: ['disarmed', 'armed_home', 'armed_away', 'armed_night', 'armed_vacation', 'armed_custom_bypass', 'pending', 'arming', 'disarming', 'triggered'],
  vacuum: ['cleaning', 'docked', 'idle', 'paused', 'returning', 'error'],
  person: ['home', 'not_home'], device_tracker: ['home', 'not_home'],
  sun: ['above_horizon', 'below_horizon'],
  timer: ['idle', 'active', 'paused'],
  water_heater: ['eco', 'electric', 'performance', 'high_demand', 'heat_pump', 'gas', 'off'],
  calendar: ['on', 'off'], schedule: ['on', 'off'],
  update: ['on', 'off'], lawn_mower: ['mowing', 'docked', 'paused', 'error'],
  valve: ['open', 'closed', 'opening', 'closing'],
};

/** Attribute → the attribute that lists its possible values. */
const LIST_ATTRIBUTES: Record<string, string> = {
  hvac_mode: 'hvac_modes', preset_mode: 'preset_modes', fan_mode: 'fan_modes', swing_mode: 'swing_modes',
  source: 'source_list', sound_mode: 'sound_mode_list', effect: 'effect_list', option: 'options',
  hvac_action: '', color_mode: 'supported_color_modes', activity: 'activity_list', percentage: '',
};

/**
 * Values the comparison field can suggest for an entity path: the domain's
 * states, the entity's own list attributes (hvac_modes for hvac_mode, options
 * for option …), booleans, and always the current value.
 */
export function knownValuesFor(entityId: string | undefined, entity: ConditionEntity | null | undefined, attributePath?: string): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (v === null || v === undefined) return;
    const s = String(v);
    if (s !== '' && !out.includes(s)) out.push(s);
  };
  const domain = entityId ? entityId.split('.')[0] : undefined;
  const path = attributePath || 'state';
  if (path === 'state') {
    if (domain && DOMAIN_STATES[domain]) DOMAIN_STATES[domain].forEach(add);
    if (domain === 'input_select' || domain === 'select') (entity?.attributes?.options as unknown[] | undefined)?.forEach(add);
    if (domain === 'climate') (entity?.attributes?.hvac_modes as unknown[] | undefined)?.forEach(add);
    if (domain === 'person' || domain === 'device_tracker') add(entity?.state);
    add(entity?.state);
    return out;
  }
  if (isTimestampPath(path)) return out;
  const attr = path.replace(/^attributes\./, '');
  const current = readEntityPath(entity, path);
  if (domain === 'weather' && attr === 'condition') HA_WEATHER_CONDITIONS.forEach(add);
  const candidates = [LIST_ATTRIBUTES[attr], `${attr}s`, `${attr}_list`, `${attr}_options`].filter(Boolean) as string[];
  for (const key of candidates) {
    const list = entity?.attributes?.[key];
    if (Array.isArray(list)) { list.forEach(add); break; }
  }
  if (typeof current === 'boolean') { add('true'); add('false'); }
  if (Array.isArray(current)) current.forEach(add); else add(current);
  return out;
}

// ---------------------------------------------------------------------------
// Universal overrides: the keys every widget reads from its own config, so the
// renderer can apply them centrally (hide/show are handled by the renderer).

const UNIVERSAL_KEYS = [
  'x', 'y', 'width', 'height', 'rotation', 'flipHorizontal', 'flipVertical', 'opacity',
  'backgroundColor', 'borderColor', 'borderWidth',
  'borderRadiusTopLeft', 'borderRadiusTopRight', 'borderRadiusBottomRight', 'borderRadiusBottomLeft',
  'animationType', 'animationDuration', 'animationRotationSpeed',
] as const;

/** `widget` with every matched rule's universal overrides folded in (later
 * rules win). Returns the same object when nothing applies. */
export function applyUniversalOverrides<W extends Record<string, unknown>>(widget: W, matched: MatchedCondition[]): W {
  if (matched.length === 0) return widget;
  let out: Record<string, unknown> | null = null;
  for (const m of matched) {
    for (const k of UNIVERSAL_KEYS) {
      const v = (m as unknown as Record<string, unknown>)[k];
      if (v === undefined || v === null) continue;
      if (!out) out = { ...widget };
      out[k] = v;
    }
  }
  return (out as W) ?? widget;
}

// ---------------------------------------------------------------------------
// Canvas editing of a position override ("Adjust on canvas" in the panel): the
// canvas drags and resizes the box a rule or case puts the widget in, and the
// result is written to that rule or case rather than to the widget.

export const POSITION_OVERRIDE_KEYS = ['x', 'y', 'width', 'height', 'rotation'] as const;
export type PositionOverride = Partial<Pick<ConditionOverrides, 'x' | 'y' | 'width' | 'height' | 'rotation'>>;

interface PositionedBox { x: number; y: number; width: number; height: number; rotation?: number }

/** The overrides of one rule, or of one of its cases; null when there is no such rule or case. */
export function findConditionOverrides(rules: ConditionConfig[] | undefined | null, ruleId: string, caseId?: string): ConditionOverrides | null {
  const rule = (rules || []).find(r => r.id === ruleId);
  if (!rule) return null;
  if (caseId) {
    const c = (rule.cases || []).find(k => k.id === caseId);
    return c ? (c.overrides || {}) : null;
  }
  return ruleOverrides(rule);
}

/** `rules` with `patch` merged into that rule's (or that case's) overrides. Unknown ids leave the list as it is. */
export function patchConditionOverrides(rules: ConditionConfig[] | undefined | null, ruleId: string, caseId: string | undefined, patch: Partial<ConditionOverrides>): ConditionConfig[] {
  return (rules || []).map(r => {
    if (r.id !== ruleId) return r;
    if (caseId) return { ...r, cases: (r.cases || []).map(c => c.id === caseId ? { ...c, overrides: { ...(c.overrides || {}), ...patch } } : c) };
    return { ...r, ...patch };
  });
}

/** What a canvas edit must first write so the widget does not jump when the
 * override takes over: whichever of x, y, width and height the override leaves
 * empty, taken from the widget. Empty when the override already has all four. */
export function seedPositionOverride(widget: PositionedBox, overrides: ConditionOverrides | null): PositionOverride {
  const out: PositionOverride = {};
  for (const k of ['x', 'y', 'width', 'height'] as const) {
    if (overrides?.[k] == null) out[k] = widget[k];
  }
  return out;
}

/** The widget's box as the override shows it: x, y, width, height and rotation
 * from the override where set, the widget's own otherwise. The same object when
 * the override sets none of them. */
export function positionWithOverride<W extends PositionedBox>(widget: W, overrides: ConditionOverrides | null): W {
  if (!overrides) return widget;
  let out: W | null = null;
  for (const k of POSITION_OVERRIDE_KEYS) {
    const v = overrides[k];
    if (v == null) continue;
    if (!out) out = { ...widget };
    (out as Record<string, unknown>)[k] = v;
  }
  return out ?? widget;
}

/** Does any rule (or case) carry a "show widget" override? Such rules own the
 * widget's visibility: it is hidden unless one of them matches. */
export const conditionsHaveShowRules = (rules: ConditionConfig[] | undefined | null): boolean =>
  (rules || []).some(r => !r.disabled && (r.showWidget || (r.cases || []).some(c => c.overrides?.showWidget)));

// ---------------------------------------------------------------------------
// Shared (multi-widget) conditions

const isEntityClause = (c: ConditionClauseFields): boolean => (c.source ?? 'entity') === 'entity';

/** Drop every entity id so each widget's copy reads its own entity. */
export function stripOwnEntities<T extends Partial<ConditionConfig>>(rule: T): T {
  const out: Partial<ConditionConfig> = { ...rule };
  if (isEntityClause(out)) out.entityId = undefined;
  if (out.clauses) out.clauses = out.clauses.map(c => isEntityClause(c) ? { ...c, entityId: undefined } : c);
  return out as T;
}

/** True when the rule reads the widget's own entity somewhere (no entity id on
 * an entity-sourced clause or case source). */
export function ruleUsesOwnEntity(rule: Partial<ConditionConfig>): boolean {
  if (rule.kind === 'case') return isEntityClause(rule) && !rule.entityId;
  const clauses = rule.clauses && rule.clauses.length ? rule.clauses : [rule];
  return clauses.some(c => isEntityClause(c) && !c.entityId);
}

/** True when the rule needs an explicit entity to be complete (shared mode). */
export const ruleNeedsEntity = ruleUsesOwnEntity;
