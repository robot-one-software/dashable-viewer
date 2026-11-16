// Resolves the dashboard's EFFECTIVE background effect: the base
// backgroundEffect, overridden by the first matching conditional rule
// (e.g. "when weather.state = rainy → Colour Drops"). A rule whose effect is
// {type:'none'} forces the effect OFF while the condition holds.

import type { DashboardConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import type { BackgroundEffectConfig } from '@/lib/backgroundEffects';
import { evaluateCondition, getNestedValueFromPath } from '@/components/dashboard/widget-properties/properties-constants';

export const resolveBackgroundEffect = (
  config: DashboardConfig,
  entities: Record<string, DisplayEntity>,
): BackgroundEffectConfig | null | undefined => {
  const rules = config.backgroundEffectConditions || [];
  for (const rule of rules) {
    if (!rule.entityId) continue;
    const entity = entities[rule.entityId];
    if (!entity) continue;
    const actual = getNestedValueFromPath(entity, rule.attributePath || 'state');
    if (evaluateCondition(actual, rule.operator as Parameters<typeof evaluateCondition>[1], rule.value)) return rule.effect;
  }
  return config.backgroundEffect;
};
