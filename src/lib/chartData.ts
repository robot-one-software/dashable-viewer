// Chart data: planning what to ask Home Assistant for, and turning the answer
// into evenly spaced points.
//
// Two sources. Recent history ("history/history_during_period") is exact but
// only kept for about ten days and can be very large for a busy sensor.
// Long-term statistics ("recorder/statistics_during_period") are kept for good
// in hour/day/month steps (and in five-minute steps for the recent past), but
// only exist for sensors that have a state class. A plan says which to try
// first; the caller falls back to history when a sensor has no statistics.
//
// Pure module: no React, no '@/' imports, unit-tested directly.

export type ChartRange = '1h' | '6h' | '24h' | '3d' | '7d' | '30d' | '90d' | '1y';
export type ChartGroupBy = '5min' | 'hour' | 'day' | 'week' | 'month';
export type ChartAggregate = 'mean' | 'min' | 'max' | 'sum' | 'change' | 'last';
export type StatPeriod = '5minute' | 'hour' | 'day' | 'week' | 'month';

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;

export const RANGE_MS: Record<ChartRange, number> = {
  '1h': HOUR, '6h': 6 * HOUR, '24h': DAY, '3d': 3 * DAY, '7d': 7 * DAY, '30d': 30 * DAY, '90d': 90 * DAY, '1y': 365 * DAY,
};

export const RANGE_OPTIONS: Array<{ value: ChartRange; label: string }> = [
  { value: '1h', label: 'Last hour' }, { value: '6h', label: 'Last 6 hours' }, { value: '24h', label: 'Last 24 hours' },
  { value: '3d', label: 'Last 3 days' }, { value: '7d', label: 'Last 7 days' }, { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' }, { value: '1y', label: 'Last year' },
];

/** One recorded state. */
export interface RawPoint { t: number; s: string }
/** One row of long-term statistics. */
export interface StatRow { start: number; end: number; mean?: number | null; min?: number | null; max?: number | null; sum?: number | null; state?: number | null; change?: number | null }
/** One plotted value. `t` is the start of its bucket; `v` is null where nothing was recorded. */
export interface Point { t: number; end: number; v: number | null }

export interface ChartPlan {
  start: number;
  end: number;
  /** What to ask for first. */
  source: 'history' | 'statistics';
  /** Statistics step to request. */
  period: StatPeriod;
  /** Fixed bucket length, or a calendar unit for whole days, weeks and months. */
  bucketMs: number;
  calendar: 'day' | 'week' | 'month' | null;
  aggregate: ChartAggregate;
}

const GROUP_MS: Record<ChartGroupBy, number> = { '5min': 5 * MIN, hour: HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY };

/** How many buckets a bar chart shows for each range when left on Auto. */
const AUTO_BAR_BUCKET: Record<ChartRange, { ms: number; calendar: ChartPlan['calendar'] }> = {
  '1h': { ms: 5 * MIN, calendar: null }, '6h': { ms: 30 * MIN, calendar: null }, '24h': { ms: HOUR, calendar: null },
  '3d': { ms: 3 * HOUR, calendar: null }, '7d': { ms: DAY, calendar: 'day' }, '30d': { ms: DAY, calendar: 'day' },
  '90d': { ms: 7 * DAY, calendar: 'week' }, '1y': { ms: 30 * DAY, calendar: 'month' },
};
/** Bucket length for a line when left on Auto: enough points to look smooth, few enough to stay light. */
const AUTO_LINE_BUCKET: Record<ChartRange, number> = {
  '1h': MIN, '6h': 5 * MIN, '24h': 15 * MIN, '3d': HOUR, '7d': 2 * HOUR, '30d': 6 * HOUR, '90d': DAY, '1y': DAY,
};

export interface PlanOptions {
  bars: boolean;
  range: ChartRange;
  groupBy?: ChartGroupBy | 'auto';
  aggregate?: ChartAggregate | 'auto';
  /** The sensor counts up (energy, water, gas): its meaningful number is the change per bucket. */
  cumulative?: boolean;
  now: number;
}

/** Decide the time window, the bucket size, the source and the maths for a chart. */
export function planChart(o: PlanOptions): ChartPlan {
  const rangeMs = RANGE_MS[o.range];
  let bucketMs: number, calendar: ChartPlan['calendar'] = null;
  if (o.groupBy && o.groupBy !== 'auto') {
    bucketMs = GROUP_MS[o.groupBy];
    calendar = o.groupBy === 'day' || o.groupBy === 'week' || o.groupBy === 'month' ? o.groupBy : null;
    // Never more than 750 buckets (a month of hours fits; a year of five-minute steps does not).
    while (rangeMs / bucketMs > 750) { bucketMs *= 2; calendar = null; }
  } else if (o.bars) {
    ({ ms: bucketMs, calendar } = AUTO_BAR_BUCKET[o.range]);
  } else {
    bucketMs = AUTO_LINE_BUCKET[o.range];
  }
  const aggregate: ChartAggregate = o.aggregate && o.aggregate !== 'auto' ? o.aggregate : (o.cumulative ? 'change' : 'mean');
  const end = o.now;
  let start = end - rangeMs;
  // Whole calendar buckets: begin on a boundary so the first bar is a full one.
  if (calendar) start = calendarFloor(start + GROUP_MS[calendar], calendar);
  const period: StatPeriod = calendar === 'month' ? 'month' : bucketMs >= DAY ? 'day' : bucketMs >= HOUR ? 'hour' : '5minute';
  // Up to six hours the raw history is small and exact. Beyond that statistics
  // are far lighter (a power sensor can log a row a second).
  const source: ChartPlan['source'] = rangeMs <= 6 * HOUR ? 'history' : 'statistics';
  return { start, end, source, period, bucketMs, calendar, aggregate };
}

/** Start of the local day, week (Monday) or month holding `t`. */
export function calendarFloor(t: number, unit: 'day' | 'week' | 'month'): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  if (unit === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (unit === 'month') d.setDate(1);
  return d.getTime();
}

function calendarNext(t: number, unit: 'day' | 'week' | 'month'): number {
  const d = new Date(t);
  if (unit === 'day') d.setDate(d.getDate() + 1);
  else if (unit === 'week') d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.getTime();
}

/** The [start, end) of every bucket in a plan, oldest first. */
export function bucketEdges(plan: Pick<ChartPlan, 'start' | 'end' | 'bucketMs' | 'calendar'>): Array<{ t: number; end: number }> {
  const out: Array<{ t: number; end: number }> = [];
  if (plan.calendar) {
    let t = calendarFloor(plan.start, plan.calendar);
    while (t < plan.end && out.length < 800) { const next = calendarNext(t, plan.calendar); out.push({ t, end: next }); t = next; }
    return out;
  }
  const first = Math.floor(plan.start / plan.bucketMs) * plan.bucketMs;
  for (let t = first; t < plan.end && out.length < 800; t += plan.bucketMs) out.push({ t, end: t + plan.bucketMs });
  return out;
}

const toNumber = (s: unknown): number | null => {
  if (typeof s === 'number') return isNaN(s) ? null : s;
  if (typeof s !== 'string' || s === '') return null;
  const n = Number(s);
  return isNaN(n) ? null : n;
};

/** Rows of one entity out of a history answer (the compact form: s = state, lu = last updated in seconds). */
export function parseHistoryRows(result: unknown, entityId: string, attribute?: string): RawPoint[] {
  const rows = (result as Record<string, unknown> | null | undefined)?.[entityId];
  if (!Array.isArray(rows)) return [];
  const out: RawPoint[] = [];
  for (const row of rows as Array<Record<string, any>>) {
    const seconds = typeof row.lu === 'number' ? row.lu : typeof row.lc === 'number' ? row.lc : null;
    const t = seconds !== null ? Math.round(seconds * 1000)
      : typeof row.last_updated === 'string' ? Date.parse(row.last_updated)
        : typeof row.last_changed === 'string' ? Date.parse(row.last_changed) : NaN;
    if (isNaN(t)) continue;
    const raw = attribute ? (row.a ?? row.attributes)?.[attribute] : (row.s ?? row.state);
    if (raw === undefined || raw === null) continue;
    out.push({ t, s: String(raw) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Rows of one entity out of a statistics answer. Start and end arrive as milliseconds or as text. */
export function parseStatRows(result: unknown, statisticId: string): StatRow[] {
  const rows = (result as Record<string, unknown> | null | undefined)?.[statisticId];
  if (!Array.isArray(rows)) return [];
  const time = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN);
  const out: StatRow[] = [];
  for (const row of rows as Array<Record<string, any>>) {
    const start = time(row.start);
    if (isNaN(start)) continue;
    const end = time(row.end);
    out.push({ start, end: isNaN(end) ? start : end, mean: row.mean, min: row.min, max: row.max, sum: row.sum, state: row.state, change: row.change });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Bucket recorded states. A state holds until the next one, so the average is
 * weighted by how long each value lasted, not by how often it was logged.
 */
export function bucketHistory(points: RawPoint[], plan: Pick<ChartPlan, 'start' | 'end' | 'bucketMs' | 'calendar' | 'aggregate'>): Point[] {
  const numeric: Array<{ t: number; v: number }> = [];
  for (const p of points) { const v = toNumber(p.s); if (v !== null) numeric.push({ t: p.t, v }); }
  const edges = bucketEdges(plan);
  let i = 0;                         // first sample at or after the bucket start
  let carried: number | null = null; // the value in force when a bucket begins
  return edges.map(({ t, end }) => {
    const stop = Math.min(end, plan.end);
    while (i < numeric.length && numeric[i].t < t) { carried = numeric[i].v; i++; }
    let j = i;
    let area = 0, covered = 0, min = Infinity, max = -Infinity, rise = 0, last: number | null = carried;
    let at = t, value = carried;
    if (value !== null) { min = value; max = value; }
    while (j < numeric.length && numeric[j].t < stop) {
      const s = numeric[j];
      if (value !== null) { area += value * (s.t - at); covered += s.t - at; if (s.v > value) rise += s.v - value; }
      at = s.t; value = s.v; last = s.v;
      min = Math.min(min, s.v); max = Math.max(max, s.v);
      j++;
    }
    if (value !== null && stop > at) { area += value * (stop - at); covered += stop - at; }
    const seen = j > i || carried !== null;
    let v: number | null = null;
    if (seen) {
      switch (plan.aggregate) {
        case 'min': v = min; break;
        case 'max': v = max; break;
        case 'last': v = last; break;
        // A counter that only goes up: the bucket's number is how much it rose
        // (a drop is the meter resetting, not use).
        case 'change': case 'sum': v = rise; break;
        default: v = covered > 0 ? area / covered : last;
      }
    }
    return { t, end, v: stop <= t ? null : v };
  });
}

/** Bucket statistics rows (already averaged by Home Assistant) into the plan's buckets. */
export function bucketStatistics(rows: StatRow[], plan: Pick<ChartPlan, 'start' | 'end' | 'bucketMs' | 'calendar' | 'aggregate'>): Point[] {
  const edges = bucketEdges(plan);
  let i = 0;
  return edges.map(({ t, end }) => {
    while (i < rows.length && rows[i].start < t) i++;
    let j = i, total = 0, weight = 0, min = Infinity, max = -Infinity, change = 0, hasChange = false, last: number | null = null, seen = false;
    let firstSum: number | null = null, lastSum: number | null = null;
    while (j < rows.length && rows[j].start < end) {
      const r = rows[j];
      const mean = r.mean ?? r.state ?? null;
      if (mean !== null && mean !== undefined) { const w = Math.max(1, r.end - r.start); total += mean * w; weight += w; last = r.state ?? mean; seen = true; }
      if (r.min !== null && r.min !== undefined) min = Math.min(min, r.min); else if (mean !== null && mean !== undefined) min = Math.min(min, mean);
      if (r.max !== null && r.max !== undefined) max = Math.max(max, r.max); else if (mean !== null && mean !== undefined) max = Math.max(max, mean);
      if (r.change !== null && r.change !== undefined) { change += r.change; hasChange = true; seen = true; }
      if (r.sum !== null && r.sum !== undefined) { if (firstSum === null) firstSum = r.sum; lastSum = r.sum; seen = true; }
      j++;
    }
    let v: number | null = null;
    if (seen) {
      switch (plan.aggregate) {
        case 'min': v = isFinite(min) ? min : null; break;
        case 'max': v = isFinite(max) ? max : null; break;
        case 'last': v = last; break;
        case 'change': case 'sum': {
          if (hasChange) v = change;
          // Older Home Assistant gives only the running sum: use the step from the row before this bucket.
          else if (lastSum !== null) { const before = i > 0 ? rows[i - 1].sum ?? null : null; v = lastSum - (before ?? firstSum ?? lastSum); }
          break;
        }
        default: v = weight > 0 ? total / weight : null;
      }
    }
    i = j;
    return { t, end, v };
  });
}

// ---------- state timeline ----------

/** States that mean "nothing happening": no bar is drawn for them. */
const QUIET_STATES = new Set(['off', 'closed', 'not_home', 'idle', 'unavailable', 'unknown', 'none', '', 'standby', 'locked', 'below_horizon', 'clear', 'disarmed', 'docked', 'false', '0']);

export interface StateSpan { from: number; to: number; state: string }

/** Stretches of time an entity spent in each "something is happening" state. */
export function stateSpans(points: RawPoint[], start: number, end: number): StateSpan[] {
  const out: StateSpan[] = [];
  for (let i = 0; i < points.length; i++) {
    const from = Math.max(start, points[i].t);
    const to = Math.min(end, i + 1 < points.length ? points[i + 1].t : end);
    const state = points[i].s;
    if (to <= from || QUIET_STATES.has(state.toLowerCase())) continue;
    const prev = out[out.length - 1];
    if (prev && prev.state === state && prev.to >= from) prev.to = to; else out.push({ from, to, state });
  }
  return out;
}

// ---------- scale and labels ----------

/** A y range that holds every value with a little air, on round numbers. */
export function niceDomain(values: Array<number | null>, opts: { min?: number; max?: number; includeZero?: boolean } = {}): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v === null || isNaN(v)) continue; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  if (opts.includeZero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (hi === lo) { const pad = Math.abs(hi) * 0.1 || 1; lo -= opts.includeZero && lo === 0 ? 0 : pad; hi += pad; }
  const span = hi - lo;
  // Round the ends on a fine step: the scale stays tight around the data and
  // the axis marks (on a coarser step) fall wherever they fall inside it.
  const step = niceStep(span / 8);
  let min = opts.includeZero && lo === 0 ? 0 : Math.floor((lo - span * 0.06) / step) * step;
  let max = Math.ceil((hi + span * 0.06) / step) * step;
  if (lo >= 0 && min < 0) min = 0;
  if (typeof opts.min === 'number') min = opts.min;
  if (typeof opts.max === 'number') max = opts.max;
  if (max <= min) max = min + step;
  return [min, max];
}

/** 1, 2 or 5 times a power of ten, at least `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / power;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * power;
}

/** Round y-axis marks between min and max (about `count` of them). */
export function valueTicks(min: number, max: number, count = 3): number[] {
  const step = niceStep((max - min) / Math.max(1, count));
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** A value as short text: fixed decimals when given, otherwise as many as its size needs. */
export function formatValue(v: number, decimals?: number | null): string {
  if (typeof decimals === 'number') return v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const abs = Math.abs(v);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 1 : 2;
  return v.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** Times along the x axis: evenly spaced, on the bucket grid, with the right amount of detail for the span. */
export function timeTicks(start: number, end: number, count: number): number[] {
  const span = end - start;
  const steps = [5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 91 * DAY];
  const step = steps.find(s => span / s <= count) ?? 182 * DAY;
  const out: number[] = [];
  // Whole days and longer line up with local midnight; shorter steps with the local hour.
  const d = new Date(start);
  if (step >= DAY) d.setHours(0, 0, 0, 0); else d.setMinutes(0, 0, 0);
  let t = d.getTime();
  while (t < start) t += step;
  for (; t <= end; t += step) out.push(t);
  return out;
}

export function formatTime(t: number, spanMs: number): string {
  const d = new Date(t);
  // On the hour the minutes are noise: "6 AM" or "06", whichever the viewer's locale uses.
  if (spanMs <= 2 * DAY) return d.getMinutes() === 0 ? d.toLocaleTimeString(undefined, { hour: 'numeric' }) : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (spanMs <= 14 * DAY) return d.toLocaleDateString(undefined, { weekday: 'short' });
  if (spanMs <= 120 * DAY) return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short' });
}

/** Longer form for the hover read-out. */
export function formatMoment(t: number, bucketMs: number): string {
  const d = new Date(t);
  if (bucketMs >= 28 * DAY) return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  if (bucketMs >= DAY) return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/** A plausible-looking curve for a chart that has no entity yet (editor only). */
export function sampleSeries(plan: Pick<ChartPlan, 'start' | 'end' | 'bucketMs' | 'calendar'>, seed = 7): Point[] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let drift = 0;
  return bucketEdges(plan).map(({ t, end }, i, all) => {
    drift = drift * 0.85 + (rnd() - 0.5) * 0.5;
    const phase = (i / Math.max(1, all.length - 1)) * Math.PI * 3;
    return { t, end, v: 50 + Math.sin(phase + seed) * 18 + drift * 14 };
  });
}

/** Lowest and highest plotted points (index into the series), or null when empty. */
export function extremes(points: Point[]): { min: number; max: number } | null {
  let min = -1, max = -1;
  points.forEach((p, i) => {
    if (p.v === null) return;
    if (min < 0 || p.v < (points[min].v as number)) min = i;
    if (max < 0 || p.v > (points[max].v as number)) max = i;
  });
  return min < 0 ? null : { min, max };
}
