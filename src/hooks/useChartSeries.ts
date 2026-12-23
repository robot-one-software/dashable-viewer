'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { planChart, RANGE_MS, type ChartPlan, type PlanOptions, type Point, type RawPoint } from '@/lib/chartData';
import { loadSeries, loadStates, type SeriesRequest } from '@/lib/haHistory';

export interface ChartSeriesArgs {
  /** The widget's own connection, if it names one; otherwise the primary. */
  haConnectionId?: string;
  series: SeriesRequest[];
  plan: Omit<PlanOptions, 'now'>;
  /** Fetch the recorded states themselves instead of bucketed numbers. */
  states?: boolean;
  /** Also fetch the period just before, shifted forward to lie under this one. */
  compare?: boolean;
  enabled?: boolean;
}

export interface ChartSeriesData {
  /** The window the points were fetched for (null until the first answer). */
  plan: ChartPlan | null;
  series: Point[][];
  compare: Point[][] | null;
  states: RawPoint[][];
  loading: boolean;
  error: string | null;
  connectionId: string | null;
}

const EMPTY: Omit<ChartSeriesData, 'loading' | 'connectionId'> = { plan: null, series: [], compare: null, states: [], error: null };

/** The connection a widget reads from: its own, else the primary enabled one. */
export function useWidgetConnectionId(haConnectionId?: string): string | null {
  const definedHaConfigs = useHaConnectionStore(state => state.definedHaConfigs);
  return useMemo(() => {
    if (haConnectionId) return haConnectionId;
    return definedHaConfigs.find(c => c.isPrimary && c.isEnabled)?.id || definedHaConfigs.find(c => c.isEnabled)?.id || null;
  }, [haConnectionId, definedHaConfigs]);
}

/**
 * History for a chart: fetched when the request changes, then again as time
 * moves on (once per bucket, between once a minute and once every 15 minutes).
 */
export function useChartSeries(args: ChartSeriesArgs): ChartSeriesData {
  const connectionId = useWidgetConnectionId(args.haConnectionId);
  const connected = useHaConnectionStore(state => (connectionId ? !!state.activeConnections.get(connectionId)?.isConnected : false));
  const requestKey = JSON.stringify([args.series, args.plan, !!args.states, !!args.compare]);
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const latest = useRef(args);
  latest.current = args;
  const enabled = args.enabled !== false && !!connectionId && connected && args.series.length > 0;

  const refreshMs = useMemo(() => {
    const plan = planChart({ ...args.plan, now: 0 });
    return Math.max(60_000, Math.min(15 * 60_000, plan.bucketMs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setTick(t => t + 1), refreshMs);
    return () => clearInterval(timer);
  }, [enabled, refreshMs]);

  // A different request shows nothing stale while its own answer is on the way.
  useEffect(() => { setData(EMPTY); }, [requestKey, connectionId]);

  useEffect(() => {
    if (!enabled || !connectionId) return;
    let cancelled = false;
    const { series, plan: planOptions, states, compare } = latest.current;
    const plan = planChart({ ...planOptions, now: Date.now() });
    setLoading(true);
    (async () => {
      try {
        if (states) {
          const raw = await loadStates(connectionId, series, plan.start, plan.end);
          if (!cancelled) setData({ plan, series: [], compare: null, states: raw, error: null });
          return;
        }
        const span = RANGE_MS[planOptions.range];
        const [now, before] = await Promise.all([
          loadSeries(connectionId, series, plan),
          compare ? loadSeries(connectionId, series, { ...plan, start: plan.start - span, end: plan.end - span }).catch(() => null) : null,
        ]);
        // The earlier period is moved forward by one range so it lies under the current one.
        const shifted = before ? before.map(points => points.map(p => ({ ...p, t: p.t + span, end: p.end + span }))) : null;
        if (!cancelled) setData({ plan, series: now, compare: shifted, states: [], error: null });
      } catch (err) {
        if (!cancelled) setData(prev => ({ ...prev, error: err instanceof Error ? err.message : 'Could not load history' }));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, connectionId, requestKey, tick]);

  return { ...data, loading, connectionId };
}
