// Light colour helpers: colour temperature → RGB, and reading a Home Assistant
// light's live on/off state, brightness and colour. Framework-free and free of
// runtime imports, so `tests/unit/lightColor.test.ts` can load it under
// `node --experimental-strip-types`.
//
// Used by the Light Source widget (src/lib/lightSource.ts) and by the dynamic
// colour bindings in src/lib/dynamicColor.ts ("entity:light.x" strings), which
// previously ignored colour-temperature lights.

import type { DisplayEntity } from '@/types/home-assistant';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

export const rgbTripleToHex = (r: number, g: number, b: number): string =>
  `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/**
 * Colour temperature in Kelvin → sRGB, Tanner Helland's curve fit of the
 * black-body locus. Good to a few percent between 1000 K and 40000 K, which is
 * far wider than any bulb (HA lights run roughly 2000–6500 K).
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return [clamp(Math.round(r), 0, 255), clamp(Math.round(g), 0, 255), clamp(Math.round(b), 0, 255)];
}

export const kelvinToHex = (kelvin: number): string => rgbTripleToHex(...kelvinToRgb(kelvin));

/** HA's legacy `color_temp` attribute is in mireds (1,000,000 / K). */
export const miredsToKelvin = (mireds: number): number =>
  mireds > 0 ? Math.round(1_000_000 / mireds) : 0;

/** Hue 0–360, saturation 0–100 → RGB at full value (HA `hs_color`). */
export function hsToRgb(h: number, s: number): [number, number, number] {
  const sat = clamp(s, 0, 100) / 100;
  const k = (n: number) => (n + (((h % 360) + 360) % 360) / 60) % 6;
  const f = (n: number) => 255 * (1 - sat * Math.max(Math.min(k(n), 4 - k(n), 1), 0));
  return [Math.round(f(5)), Math.round(f(3)), Math.round(f(1))];
}

// States that read as "off" for ANY entity bound to a light source: a light or
// switch that is off, a cover that is closed, a player that is idle, a person
// who is away. Everything else (on, open, playing, home, a non-zero number…)
// counts as on, so a sensor or template can drive a light too.
const OFF_STATES = new Set([
  'off', 'unavailable', 'unknown', 'none', 'closed', 'false', 'idle', 'standby',
  'paused', 'not_home', '0', '0.0', '',
]);

export const entityIsOn = (entity: DisplayEntity | undefined | null): boolean => {
  if (!entity) return false;
  return !OFF_STATES.has(String(entity.state ?? '').trim().toLowerCase());
};

/**
 * The entity's brightness as 0–100: `brightness` (0–255) when the light
 * reports one, 100 for an on/off-only light that is on, 0 when off, and
 * undefined when there is no entity to read.
 */
export const entityBrightnessPct = (entity: DisplayEntity | undefined | null): number | undefined => {
  if (!entity) return undefined;
  if (!entityIsOn(entity)) return 0;
  const b = entity.attributes?.brightness;
  if (typeof b === 'number' && Number.isFinite(b)) return clamp(Math.round((b / 255) * 100), 0, 100);
  return 100;
};

/**
 * The entity's live colour as a CSS colour string, or undefined when it is
 * off/unavailable or has no colour information. Precedence follows what HA
 * reports most precisely: rgb_color → hs_color → color_temp_kelvin →
 * color_temp (mireds) → a state that already IS a colour string.
 */
export const entityLightColor = (entity: DisplayEntity | undefined | null): string | undefined => {
  if (!entity || !entityIsOn(entity)) return undefined;
  const attrs = entity.attributes || {};
  const rgb = attrs.rgb_color;
  if (Array.isArray(rgb) && rgb.length >= 3) return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  const hs = attrs.hs_color;
  if (Array.isArray(hs) && hs.length >= 2) {
    const [r, g, b] = hsToRgb(Number(hs[0]), Number(hs[1]));
    return `rgb(${r}, ${g}, ${b})`;
  }
  if (typeof attrs.color_temp_kelvin === 'number' && attrs.color_temp_kelvin > 0) {
    return kelvinToHex(attrs.color_temp_kelvin);
  }
  if (typeof attrs.color_temp === 'number' && attrs.color_temp > 0) {
    return kelvinToHex(miredsToKelvin(attrs.color_temp));
  }
  if (typeof entity.state === 'string' && /^(#|rgb|hsl)/i.test(entity.state)) return entity.state;
  return undefined;
};
