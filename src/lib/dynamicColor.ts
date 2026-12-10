// Dynamic colour bindings: a colour field set to "entity:<entity_id>" resolves
// at RENDER time to that entity's live colour instead of a static value.
//   "entity:light.tv_lifx"           → the light's current rgb_color
//   "entity:light.tv_lifx|#333333"   → same, falling back to #333333 when the
//                                      light is off/unavailable/colourless
// Composes with conditional styling: a condition can set
// backgroundColor: "entity:light.x" so an orb wears the light's real colour.
// Non-light entities: rgb_color attribute if present, else the raw state when
// it already looks like a CSS colour (e.g. an input_text holding "#ff8800").
// Colour-temperature lights (color_temp_kelvin / color_temp in mireds) resolve
// to the matching warm/cool white via src/lib/lightColor.ts.

import type { DisplayEntity } from '@/types/home-assistant';
import { kelvinToHex, miredsToKelvin } from './lightColor';

const BINDING_RE = /^entity:([a-z_]+\.[a-z0-9_]+)(?:\|(.+))?$/i;

export const isDynamicColor = (value: unknown): value is string =>
  typeof value === 'string' && BINDING_RE.test(value.trim());

export const resolveDynamicColor = (
  value: string | undefined,
  entities: Record<string, DisplayEntity> | undefined,
): string | undefined => {
  if (!value) return value;
  const m = BINDING_RE.exec(value.trim());
  if (!m) return value;
  const [, entityId, fallback] = m;
  const entity = entities?.[entityId];
  const fb = fallback || 'transparent';
  if (!entity || entity.state === 'unavailable' || entity.state === 'unknown') return fb;

  const attrs = entity.attributes || {};
  const rgb = attrs.rgb_color;
  if (Array.isArray(rgb) && rgb.length >= 3 && entity.state !== 'off') {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }
  const hs = attrs.hs_color;
  if (Array.isArray(hs) && hs.length >= 2 && entity.state !== 'off') {
    return `hsl(${hs[0]}, ${Math.round(hs[1])}%, 55%)`;
  }
  if (entity.state !== 'off') {
    if (typeof attrs.color_temp_kelvin === 'number' && attrs.color_temp_kelvin > 0) return kelvinToHex(attrs.color_temp_kelvin);
    if (typeof attrs.color_temp === 'number' && attrs.color_temp > 0) return kelvinToHex(miredsToKelvin(attrs.color_temp));
  }
  // A sensor/input whose state IS a colour string.
  if (typeof entity.state === 'string' && /^(#|rgb|hsl)/.test(entity.state)) return entity.state;
  return fb;
};

/** Extract entity ids referenced by dynamic-colour bindings in a config
 * object's colour-ish fields (validator support). */
export const dynamicColorEntityRefs = (obj: Record<string, any>): string[] => {
  const refs: string[] = [];
  const visit = (o: any) => {
    if (!o || typeof o !== 'object') return;
    for (const v of Object.values(o)) {
      if (typeof v === 'string') {
        const m = BINDING_RE.exec(v.trim());
        if (m) refs.push(m[1]);
      } else if (typeof v === 'object') visit(v);
    }
  };
  visit(obj);
  return refs;
};
