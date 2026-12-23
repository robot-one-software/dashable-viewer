/**
 * Editing a condition "in place": with a rule (or one case of a case rule)
 * picked on the properties panel's state bar, the panel shows the widget as it
 * is in that state and the ordinary controls write to the rule instead of the
 * widget.
 *
 * Only settings a rule can change are redirected: the same set the rule's
 * "Add change" list offers for that widget type. Everything else (the entity,
 * actions, layout options) is the same in every state and still writes to the
 * widget itself.
 *
 * Pure module (no React, no '@/' value imports) so it is unit-tested directly.
 */
import type { ConditionOverrides } from '@/types/dashboard';
import { availableChanges } from './conditionChanges.ts';
import { getOverridesForType } from './conditionCapabilities.ts';

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';

/** Widget setting → the rule field that overrides it, where the names differ. */
const RENAMES: Record<string, Record<string, string>> = {
  'button-widget': { buttonText: 'labelText' },
  'vector-drawing-widget': { fillColor: 'backgroundColor' },
  'toggle-slider': { trackColorOn: 'sliderTrackColorOn', trackColorOff: 'sliderTrackColorOff', textColorOn: 'sliderTextColorOn', textColorOff: 'sliderTextColorOff' },
};

/** Rule fields with no widget setting of the same meaning: set only in the rule's own change list. */
const RULE_ONLY = new Set<string>([
  'hideWidget', 'showWidget', 'disableSpecialEffects', 'lightOn',
  'overrideBoxBackgroundEffect', 'overrideSceneLighting',
  'overrideImageUrlOrAttribute', 'overrideImageSourceType', 'overrideImageTransitionType', 'overrideImageTransitionDuration',
]);

/**
 * Where the widget sits. A state takes these only once its rule has a
 * "Position & size" change: moving a widget while a state is selected would
 * otherwise quietly pin it somewhere else for that state alone.
 */
const POSITION_FIELDS = new Set<string>(['x', 'y', 'width', 'height', 'rotation', 'flipHorizontal', 'flipVertical']);

/** Whether the state's rule already places the widget. */
export const stateMoves = (o: ConditionOverrides | null | undefined): boolean =>
  !!o && Array.from(POSITION_FIELDS).some(k => !isEmpty((o as Record<string, unknown>)[k]));

const keyCache = new Map<string, Set<string>>();

/** The rule fields the ordinary controls of this widget type can write in a state. */
export function stateFields(widgetType: string): Set<string> {
  let keys = keyCache.get(widgetType);
  if (!keys) {
    keys = new Set(availableChanges(getOverridesForType(widgetType)).flatMap(d => d.keys as string[]).filter(k => !RULE_ONLY.has(k)));
    keyCache.set(widgetType, keys);
  }
  return keys;
}


/**
 * Splits an edit made while a state is selected: `rule` goes to the state's
 * overrides (named as the rule stores them), `base` to the widget itself.
 * Clearing a setting removes the override, so the state falls back to the widget's own value.
 */
export function splitStatePatch(widgetType: string, updates: Record<string, unknown>, current?: ConditionOverrides | null): { rule: Partial<ConditionOverrides>; base: Record<string, unknown> } {
  const fields = stateFields(widgetType);
  const moves = stateMoves(current);
  const renames = RENAMES[widgetType] || {};
  const rule: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(updates)) {
    const field = renames[key] ?? key;
    if (fields.has(field) && (moves || !POSITION_FIELDS.has(field))) rule[field] = isEmpty(value) ? undefined : value;
    else base[key] = value;
  }
  return { rule: rule as Partial<ConditionOverrides>, base };
}

/** The widget as the panel shows it while a state is selected: its own settings with the state's overrides on top. */
export function widgetInState<W extends { type: string }>(widget: W, overrides: ConditionOverrides | null | undefined): W {
  if (!overrides) return widget;
  const fields = stateFields(widget.type);
  const back = Object.fromEntries(Object.entries(RENAMES[widget.type] || {}).map(([own, field]) => [field, own]));
  let out: Record<string, unknown> | null = null;
  for (const [field, value] of Object.entries(overrides)) {
    if (isEmpty(value) || !fields.has(field)) continue;
    if (!out) out = { ...widget };
    out[back[field] ?? field] = value;
  }
  return (out as W | null) ?? widget;
}
