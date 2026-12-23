// Asking Home Assistant for recorded history and long-term statistics, over the
// live WebSocket connection (the same call works in the cloud app and inside
// the Home Assistant plug-in, where there is no token for the REST API).
//
// Identical requests made close together (several charts of one sensor on a
// dashboard) share one round trip.

import { useHaConnectionStore } from '@/stores/haConnectionStore';
import {
  bucketHistory, bucketStatistics, parseHistoryRows, parseStatRows,
  type ChartPlan, type Point, type RawPoint, type StatPeriod,
} from '@/lib/chartData';

const SHARE_MS = 20_000;
const inFlight = new Map<string, { at: number; promise: Promise<unknown> }>();

function shared<T>(key: string, run: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = inFlight.get(key);
  if (hit && now - hit.at < SHARE_MS) return hit.promise as Promise<T>;
  const promise = run();
  inFlight.set(key, { at: now, promise });
  promise.catch(() => inFlight.delete(key));
  if (inFlight.size > 200) for (const [k, v] of inFlight) if (now - v.at > SHARE_MS) inFlight.delete(k);
  return promise;
}

async function send(connectionId: string, message: Record<string, unknown>): Promise<unknown> {
  const { sendMessageToInstance } = useHaConnectionStore.getState().actions;
  const response = await sendMessageToInstance(connectionId, message as never);
  if (!response?.success) throw new Error(response?.error?.message || 'Home Assistant did not answer');
  return response.result;
}

// Requests are keyed to the minute so a dashboard's charts line up on one answer.
const minute = (t: number) => Math.floor(t / 60_000);

/** Recorded states for some entities between two moments. */
export function fetchHistory(connectionId: string, entityIds: string[], start: number, end: number, withAttributes = false): Promise<unknown> {
  const ids = [...new Set(entityIds)].sort();
  const key = `h|${connectionId}|${ids.join(',')}|${minute(start)}|${minute(end)}|${withAttributes}`;
  return shared(key, () => send(connectionId, {
    type: 'history/history_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: ids,
    minimal_response: !withAttributes,
    no_attributes: !withAttributes,
    significant_changes_only: false,
  }));
}

/** Long-term statistics for some entities between two moments. */
export function fetchStatistics(connectionId: string, statisticIds: string[], start: number, end: number, period: StatPeriod): Promise<unknown> {
  const ids = [...new Set(statisticIds)].sort();
  const key = `s|${connectionId}|${ids.join(',')}|${minute(start)}|${minute(end)}|${period}`;
  return shared(key, () => send(connectionId, {
    type: 'recorder/statistics_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: ids,
    period,
    types: ['mean', 'min', 'max', 'sum', 'state', 'change'],
  }));
}

export interface SeriesRequest { entityId: string; attribute?: string }

/** Home Assistant keeps detailed history for about ten days by default. */
const HISTORY_REACH_MS = 10 * 86_400_000;

/**
 * Evenly bucketed points for each requested series, following a plan.
 * Statistics are tried first when the plan says so; a sensor without any
 * (no state class), and any series read from an attribute, comes from history.
 */
export async function loadSeries(connectionId: string, requests: SeriesRequest[], plan: ChartPlan): Promise<Point[][]> {
  const out: Array<Point[] | null> = requests.map(() => null);
  if (plan.source === 'statistics') {
    const wanted = requests.filter(r => !r.attribute).map(r => r.entityId);
    if (wanted.length) {
      try {
        const result = await fetchStatistics(connectionId, wanted, plan.start, plan.end, plan.period);
        requests.forEach((r, i) => {
          if (r.attribute) return;
          const rows = parseStatRows(result, r.entityId);
          if (rows.length) out[i] = bucketStatistics(rows, plan);
        });
      } catch {
        // No recorder statistics on this server: everything falls back to history below.
      }
    }
  }
  const missing = requests.map((r, i) => ({ r, i })).filter(x => out[x.i] === null);
  if (missing.length) {
    const start = Math.max(plan.start, plan.end - HISTORY_REACH_MS);
    const plain = missing.filter(x => !x.r.attribute);
    const withAttr = missing.filter(x => !!x.r.attribute);
    const [plainResult, attrResult] = await Promise.all([
      plain.length ? fetchHistory(connectionId, plain.map(x => x.r.entityId), start, plan.end) : null,
      withAttr.length ? fetchHistory(connectionId, withAttr.map(x => x.r.entityId), start, plan.end, true) : null,
    ]);
    for (const x of plain) out[x.i] = bucketHistory(parseHistoryRows(plainResult, x.r.entityId), plan);
    for (const x of withAttr) out[x.i] = bucketHistory(parseHistoryRows(attrResult, x.r.entityId, x.r.attribute), plan);
  }
  return out.map(points => points || []);
}

/** The recorded states themselves (a state timeline needs them unbucketed). */
export async function loadStates(connectionId: string, requests: SeriesRequest[], start: number, end: number): Promise<RawPoint[][]> {
  if (!requests.length) return [];
  const from = Math.max(start, end - HISTORY_REACH_MS);
  // A timeline of an attribute (a thermostat's hvac_action: when it was really
  // heating) needs the attributes, which the plain history answer leaves out.
  const plain = requests.filter(r => !r.attribute), withAttr = requests.filter(r => r.attribute);
  const [states, attributes] = await Promise.all([
    plain.length ? fetchHistory(connectionId, plain.map(r => r.entityId), from, end) : null,
    withAttr.length ? fetchHistory(connectionId, withAttr.map(r => r.entityId), from, end, true) : null,
  ]);
  return requests.map(r => parseHistoryRows(r.attribute ? attributes : states, r.entityId, r.attribute));
}

/** One entity's numeric value as it was at a past moment, or null when nothing was recorded. */
export async function loadValueAt(connectionId: string, entityId: string, at: number, attribute?: string): Promise<number | null> {
  // History answers with the state in force at the start of the window first.
  if (Date.now() - at <= HISTORY_REACH_MS - 3_600_000) {
    const result = await fetchHistory(connectionId, [entityId], at, at + 5 * 60_000, !!attribute);
    const rows = parseHistoryRows(result, entityId, attribute);
    for (const row of rows) { const n = Number(row.s); if (row.s !== '' && !isNaN(n)) return n; }
  }
  if (attribute) return null;
  // Older than detailed history reaches: the hourly statistics row covering that moment.
  try {
    const hour = Math.floor(at / 3_600_000) * 3_600_000;
    const rows = parseStatRows(await fetchStatistics(connectionId, [entityId], hour, hour + 3_600_000, 'hour'), entityId);
    const row = rows[0];
    return row ? (row.state ?? row.mean ?? row.sum ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * The lowest and highest value of each entity between two moments (null when
 * nothing numeric was recorded). Hourly statistics where a sensor has them,
 * the recorded states otherwise.
 */
export async function loadRanges(connectionId: string, entityIds: string[], start: number, end: number): Promise<Record<string, { min: number; max: number } | null>> {
  const out: Record<string, { min: number; max: number } | null> = {};
  if (!entityIds.length) return out;
  let stats: unknown = null;
  try { stats = await fetchStatistics(connectionId, entityIds, start, end, 'hour'); } catch { /* history below */ }
  const missing: string[] = [];
  for (const id of entityIds) {
    let min = Infinity, max = -Infinity;
    for (const row of parseStatRows(stats, id)) {
      const lo = row.min ?? row.mean ?? row.state, hi = row.max ?? row.mean ?? row.state;
      if (typeof lo === 'number') min = Math.min(min, lo);
      if (typeof hi === 'number') max = Math.max(max, hi);
    }
    if (isFinite(min) && isFinite(max)) out[id] = { min, max }; else missing.push(id);
  }
  if (missing.length) {
    const history = await fetchHistory(connectionId, missing, Math.max(start, end - HISTORY_REACH_MS), end).catch(() => null);
    for (const id of missing) {
      let min = Infinity, max = -Infinity;
      for (const row of parseHistoryRows(history, id)) {
        const n = Number(row.s);
        if (row.s === '' || isNaN(n)) continue;
        min = Math.min(min, n); max = Math.max(max, n);
      }
      out[id] = isFinite(min) ? { min, max } : null;
    }
  }
  return out;
}
