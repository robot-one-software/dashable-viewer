'use client';

// The one place widgets ask "which of my conditional-styling rules match right
// now?". Resolves the entity map the way every widget did in its own loop
// (the widget's HA connection, else the active one), lets a rule with no entity
// read the widget's own, honours the panel's preview, and re-evaluates on time
// when a rule depends on the clock (date rules, time windows, dwell times) by
// arming one timeout at the next instant the answer could flip.

import { useEffect, useMemo, useState } from 'react';
import type { WidgetConfig, MatchedCondition } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { conditionForecastSource, matchedConditions, nextConditionCheckMs, type ConditionContext } from '@/lib/conditions';
import { labelForecast } from '@/lib/entityExtras';
import { useHaForecast } from '@/stores/haForecastStore';

const EMPTY: Record<string, DisplayEntity> = {};
const NONE: MatchedCondition[] = [];

export interface ConditionOverridesResult {
  /** Matched rules' overrides in rule order (later ones win per key). */
  matched: MatchedCondition[];
  /** The entity map the rules were evaluated against. */
  entities: Record<string, DisplayEntity>;
  /** The clock value used, for callers that show it. */
  nowMs: number;
}

/**
 * @param widget   the widget whose rules to evaluate
 * @param entities optional: the map the widget already resolved for itself
 */
export function useConditionOverridesDetailed(widget: WidgetConfig, entities?: Record<string, DisplayEntity>): ConditionOverridesResult {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const preview = useDashboardStore(s => s.conditionPreview);

  const connId = widget.haConnectionId || activeConnectionDetails?.id;
  const reported = entities ?? (connId ? entitiesByConnection.get(connId) : undefined) ?? EMPTY;

  const enabled = !!widget.conditionalStylingEnabled && !!widget.conditionalStylingConfigs?.length;
  const rules = widget.conditionalStylingConfigs;

  // A rule that reads a forecast value ("tomorrow's condition is rainy") needs
  // the forecast, which Home Assistant does not report on the entity. Fetched
  // only when a rule asks, and attached to that one entity.
  const forecastSource = useMemo(() => (enabled ? conditionForecastSource(rules, widget.entityId) : null), [enabled, rules, widget.entityId]);
  const { forecast: daily } = useHaForecast(forecastSource?.daily ? forecastSource.entityId : undefined, 'daily');
  const { forecast: hourly } = useHaForecast(forecastSource?.hourly ? forecastSource.entityId : undefined, 'hourly');
  const resolved = useMemo(() => {
    const entity = forecastSource ? reported[forecastSource.entityId] : undefined;
    if (!forecastSource || !entity) return reported;
    const nowMs = Date.now();
    return { ...reported, [forecastSource.entityId]: { ...entity, forecast: { daily: labelForecast(daily, nowMs), hourly: labelForecast(hourly, nowMs) } } as DisplayEntity };
  }, [reported, forecastSource, daily, hourly]);
  const forced = preview && preview.widgetId === widget.id ? { ruleId: preview.ruleId, caseId: preview.caseId } : null;

  // Bumped by the timer so time-sensitive rules are re-evaluated on schedule.
  const [tick, setTick] = useState(0);

  const result = useMemo(() => {
    const nowMs = Date.now();
    if (!enabled) return { matched: NONE, entities: resolved, nowMs, nextCheck: null as number | null };
    const ctx: ConditionContext = { entities: resolved, nowMs, ownEntityId: widget.entityId, forced };
    return {
      matched: matchedConditions(rules, true, ctx),
      entities: resolved,
      nowMs,
      nextCheck: nextConditionCheckMs(rules, true, ctx),
    };
    // `tick` is a dependency on purpose: it is how the timer re-runs this memo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, rules, resolved, widget.entityId, forced?.ruleId, forced?.caseId, tick]);

  useEffect(() => {
    if (result.nextCheck === null) return;
    // Never sooner than 250 ms (a flurry of boundaries), never later than a
    // minute (clock drift, sleep/wake): the next run re-arms itself.
    const delay = Math.min(60_000, Math.max(250, result.nextCheck - Date.now() + 20));
    const t = setTimeout(() => setTick(x => x + 1), delay);
    return () => clearTimeout(t);
  }, [result.nextCheck, tick]);

  return result;
}

/** The matched overrides only: what a widget loops over. */
export function useConditionOverrides(widget: WidgetConfig, entities?: Record<string, DisplayEntity>): MatchedCondition[] {
  return useConditionOverridesDetailed(widget, entities).matched;
}
