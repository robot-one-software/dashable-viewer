/**
 * Which changes a condition can make on each widget type. This is the one
 * table: the widget panels, the multi-widget Shared Conditions editor and the
 * state bar all read it. tests/unit/conditionCapabilities.test.ts checks it
 * against what each panel passes to its Conditions section.
 *
 * Pure module (no React, no '@/' value imports).
 */
import type { AvailableOverrides } from './conditionChanges.ts';

type OverrideKey = keyof AvailableOverrides;

const set = (...keys: OverrideKey[]): AvailableOverrides => {
  // Visibility and position & size are applied by the renderer for every type.
  const o: AvailableOverrides = { hideWidget: true, positionAndSize: true };
  keys.forEach(k => { o[k] = true; });
  return o;
};

// Fallback for any type not listed (the common `{appearance, animation}` pair).
const DEFAULT_OVERRIDES: AvailableOverrides = set('appearance', 'animation');

export const OVERRIDES_BY_TYPE: Record<string, AvailableOverrides> = {
  'agenda-widget': set('animation', 'appearance', 'typography'),
  'analog-clock': set('animation', 'appearance'),
  'animated-weather-widget': set('animation', 'appearance'),
  'announce-widget': set('appearance', 'textColor', 'typography'),
  'button-widget': set('animation', 'appearance', 'labelText', 'textColor', 'typography'),
  'calendar-widget': set('animation', 'appearance', 'typography'),
  'camera-stream-widget': set('animation', 'appearance'),
  'collection-widget': set('appearance'),
  'color-light-widget': set('animation', 'appearance'),
  'connection-monitor': set('animation', 'appearance', 'typography'),
  'curator-widget': set('animation', 'appearance', 'typography'),
  'current-and-forecast-weather-widget': set('animation', 'appearance'),
  'current-weather-icon-widget': set('animation', 'appearance'),
  'digital-clock-widget': set('animation', 'appearance'),
  'digital-date-widget': set('animation', 'appearance'),
  'entity-value': set('animation', 'appearance', 'textColor', 'typography'),
  'garage-door-widget': set('animation', 'appearance'),
  'gauge-widget': set('animation', 'appearance'),
  'group': set('animation', 'appearance', 'boxEffect', 'disableSpecialEffects', 'sceneLighting'),
  'ha-history-line-chart-widget': set('animation', 'appearance'),
  'historical-ticker-widget': set('appearance', 'textColor', 'typography'),
  'icon-widget': set('animation', 'appearance', 'icon', 'iconColor', 'iconFillColor'),
  'image-widget': set('animation', 'appearance', 'overrideImageUrlOrAttribute', 'sceneLighting'),
  'label-widget': set('animation', 'appearance', 'labelText', 'textColor', 'typography'),
  'light-control-widget': set('animation', 'appearance'),
  'light-source': set('animation', 'appearance', 'lightSource'),
  'linear-gauge-widget': set('animation', 'appearance'),
  'local-media-widget': set('animation', 'appearance'),
  'media-preset': set('animation', 'appearance'),
  'multi-select-toggle': set('animation', 'appearance'),
  'power-button': set('animation', 'appearance'),
  'radial-progress-widget': set('animation', 'appearance'),
  'radial-gauge-widget': set('animation', 'appearance'),
  'trend-widget': set('animation', 'appearance'),
  'breakdown-widget': set('animation', 'appearance'),
  'speaker-group-widget': set('animation', 'appearance'),
  'music-browser-widget': set('animation', 'appearance'),
  'status-grid-widget': set('animation', 'appearance'),
  'chart-widget': set('animation', 'appearance'),
  'ring-clock': set('animation', 'appearance'),
  'round-thermostat': set('animation', 'appearance'),
  'slider-widget': set('barColor', 'customText', 'hideThumb', 'thumbColor', 'trackColor', 'typography'),
  'split-flap-display': set('animation', 'appearance', 'typography'),
  'sunrise-sunset-widget': set('animation', 'appearance'),
  'thermostat-widget': set('animation', 'appearance'),
  'toggle-slider': set('sliderColors', 'textColor'),
  'vector-drawing-widget': set('animation', 'appearance', 'boxEffect', 'disableSpecialEffects', 'sceneLighting'),
  'visual-box': set('animation', 'appearance', 'boxEffect', 'disableSpecialEffects', 'sceneLighting'),
  'weather-forecast-widget': set('animation', 'appearance'),
  'webrtc-widget': set('animation', 'appearance'),
};

export const getOverridesForType = (type: string): AvailableOverrides =>
  OVERRIDES_BY_TYPE[type] || DEFAULT_OVERRIDES;

// Intersection: a change is offered only if EVERY selected type supports it.
export const intersectOverrides = (types: string[]): AvailableOverrides => {
  if (types.length === 0) return {};
  const sets = types.map(getOverridesForType);
  const result: AvailableOverrides = {};
  (Object.keys(sets[0]) as OverrideKey[]).forEach(key => {
    if (sets.every(s => s[key])) result[key] = true;
  });
  return result;
};
