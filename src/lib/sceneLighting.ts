// Scene Lighting: an ambient-light overlay for a dashboard background or a
// Visual Box. It tints and dims the backdrop through the day (blue night, pink
// dawn, neutral day, orange dusk) and adds a soft key light that follows the
// sun. The look is derived from a solar state — elevation, where the sun is
// across the sky, rising or setting — which can come from the clock, from
// Home Assistant's sun entity, from any numeric entity, or from a fixed
// slider. A light entity instead tints with its own colour and brightness.
//
// Pure functions, no React and no runtime imports, so it runs under node:test.
// The layer component (SceneLightingLayer.tsx) turns a SceneLook into CSS.

export type SceneLightingSource = 'time' | 'sun' | 'entity' | 'light' | 'fixed';
export type SceneLightingPreset = 'natural' | 'warm' | 'cool' | 'custom';
export type SceneLightingPlacement = 'behind' | 'over';

export interface SceneLightingPalette {
  night: string;
  dawn: string;
  day: string;
  dusk: string;
}

export interface SceneLightingConfig {
  enabled: boolean;
  source: SceneLightingSource;
  /** time source: IANA zone; undefined = the device's zone. */
  timeZone?: string;
  /** time source: "HH:MM" local sunrise/sunset. */
  sunriseTime?: string;
  sunsetTime?: string;
  /** sun source, default sun.sun. */
  sunEntityId?: string;
  /** entity and light sources. */
  entityId?: string;
  /** entity source: attribute path, default state. */
  attributePath?: string;
  /** entity source: the value at full night / full day. */
  entityMin?: number;
  entityMax?: number;
  /** light source: what shows while the light is off. */
  lightOffLook?: 'none' | 'night';
  /**
   * Lights that lift the scene. With the light source these join entityId as
   * the lights the scene follows. With any other source they are room lights:
   * while the scene is dark, a light that is on brightens it in its own
   * colour, as strong as it is bright; by day they change nothing.
   */
  roomLights?: string[];
  /** 0–100: how far room lights take the dark away (default 100). */
  roomLightLift?: number;
  /** fixed source: solar elevation in degrees, −18..60. */
  fixedElevation?: number;
  preset: SceneLightingPreset;
  /** custom preset colours. */
  colors?: SceneLightingPalette;
  /** 0–100 scale of the whole effect. */
  intensity?: number;
  /** 0–100: how dark the night tint goes. */
  nightDarkness?: number;
  keyLight?: boolean;
  /** 0–100 */
  keyLightStrength?: number;
  transitionMs?: number;
  /** dashboard only */
  placement?: SceneLightingPlacement;
  /** dashboard 'over' placement: widgets with a higher z-index sit above the lighting. */
  overZIndex?: number;
  /** editor only: scrub the look without waiting for the sun. */
  previewElevation?: number | null;
}

/**
 * A conditional-styling override for a Visual Box's or Image's lighting. Every
 * mode but 'off' turns the lighting on while the condition matches, even when
 * the widget's own lighting is off: 'fixed' and 'preset' adjust the widget's
 * settings (or the defaults), 'config' replaces them wholesale.
 */
export type SceneLightingOverride =
  | { mode: 'off' }
  | { mode: 'fixed'; elevation: number }
  | { mode: 'preset'; preset: SceneLightingPreset }
  | { mode: 'config'; config: SceneLightingConfig };

/**
 * The config an override leaves to render: null for 'off', the override's own
 * config for 'config', the base with the sun fixed or the palette swapped (and
 * lighting on) for 'fixed' / 'preset', else the base itself.
 */
export function effectiveSceneConfig(cfg: SceneLightingConfig | null | undefined, override?: SceneLightingOverride): SceneLightingConfig | null {
  if (!override) return cfg ?? null;
  if (override.mode === 'off') return null;
  if (override.mode === 'config') return { ...override.config, enabled: true };
  const base: SceneLightingConfig = cfg ?? { enabled: false, source: SCENE_LIGHTING_DEFAULTS.source, preset: SCENE_LIGHTING_DEFAULTS.preset };
  if (override.mode === 'preset') return { ...base, enabled: true, preset: override.preset };
  return { ...base, enabled: true, source: 'fixed', fixedElevation: override.elevation };
}

/** The fade to use between looks: the effective config's, else the base's, else the default. */
export const sceneTransitionMs = (cfg: SceneLightingConfig | null | undefined, override?: SceneLightingOverride): number =>
  Math.max(0, (effectiveSceneConfig(cfg, override) ?? cfg)?.transitionMs ?? SCENE_LIGHTING_DEFAULTS.transitionMs);

export const SCENE_LIGHTING_DEFAULTS = {
  source: 'time' as SceneLightingSource,
  sunriseTime: '06:30',
  sunsetTime: '18:30',
  sunEntityId: 'sun.sun',
  attributePath: 'state',
  entityMin: 0,
  entityMax: 100,
  lightOffLook: 'none' as const,
  roomLightLift: 100,
  fixedElevation: 30,
  preset: 'natural' as SceneLightingPreset,
  intensity: 100,
  nightDarkness: 65,
  keyLight: true,
  keyLightStrength: 50,
  transitionMs: 2000,
  placement: 'behind' as SceneLightingPlacement,
  overZIndex: 500,
};

export const SCENE_LIGHTING_PRESETS: Record<Exclude<SceneLightingPreset, 'custom'>, SceneLightingPalette> = {
  natural: { night: '#1a2a5a', dawn: '#ffb3a7', day: '#ffffff', dusk: '#ff9a4d' },
  warm: { night: '#3a2838', dawn: '#ffc89a', day: '#fff4e0', dusk: '#ff8a3d' },
  cool: { night: '#0f1f40', dawn: '#c9d6ff', day: '#eef4ff', dusk: '#9fb4e8' },
};

export const SCENE_SOURCE_OPTIONS: { value: SceneLightingSource; label: string; hint: string }[] = [
  { value: 'time', label: 'Time of day', hint: 'The device clock, with your own sunrise and sunset times.' },
  { value: 'sun', label: 'Sun entity', hint: 'Home Assistant’s sun: real elevation and direction.' },
  { value: 'entity', label: 'Numeric entity', hint: 'Any sensor value, mapped from night to full day.' },
  { value: 'light', label: 'Light entity', hint: 'Tints with the light’s colour and brightness.' },
  { value: 'fixed', label: 'Fixed', hint: 'A time of day you set.' },
];

export const SCENE_PRESET_OPTIONS: { value: SceneLightingPreset; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'warm', label: 'Warm' },
  { value: 'cool', label: 'Cool' },
  { value: 'custom', label: 'Custom' },
];

export const SCENE_PLACEMENT_OPTIONS: { value: SceneLightingPlacement; label: string; hint: string }[] = [
  { value: 'behind', label: 'Behind widgets', hint: 'Lights the backdrop only.' },
  { value: 'over', label: 'Over everything', hint: 'Dims the whole screen; taps pass through.' },
];

/** Solar elevation range the curves use. */
export const MIN_ELEVATION = -18;
export const MAX_ELEVATION = 60;

export interface SolarState {
  /** degrees above the horizon */
  elevation: number;
  /** 0 = east (left of the scene) … 1 = west (right) */
  azimuthX: number;
  rising: boolean;
}

export interface SceneLook {
  tintColor: string;
  /** 0–1, already scaled by intensity and night darkness */
  tintOpacity: number;
  keyColor: string;
  /** 0–1 across the box */
  keyX: number;
  /** 0–1 down the box */
  keyY: number;
  keyOpacity: number;
  /** percent of the larger box side */
  keyRadius: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const fixed = (n: number, d = 3) => Number(n.toFixed(d));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Rgb = [number, number, number];

/** #rgb, #rrggbb, rgb(), rgba() → [r,g,b]; anything else → null. */
export const parseSceneColor = (color: string | undefined): Rgb | null => {
  if (!color) return null;
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(ch => ch + ch).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(c);
  if (rgb) return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
  return null;
};

const WHITE: Rgb = [255, 255, 255];
const toRgb = (color: string | undefined, fallback: Rgb): Rgb => parseSceneColor(color) ?? fallback;
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t)),
];
const cssRgb = (c: Rgb) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

export const paletteFor = (cfg: Pick<SceneLightingConfig, 'preset' | 'colors'>): SceneLightingPalette => {
  if (cfg.preset === 'custom' && cfg.colors) return cfg.colors;
  return SCENE_LIGHTING_PRESETS[cfg.preset === 'custom' ? 'natural' : (cfg.preset ?? 'natural')] ?? SCENE_LIGHTING_PRESETS.natural;
};

// ---------------------------------------------------------------------------
// Solar state from each source

/** "HH:MM" → minutes since midnight, or undefined. */
export const parseClock = (hm: string | undefined): number | undefined => {
  if (!hm) return undefined;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return undefined;
  const h = Number(m[1]); const min = Number(m[2]);
  if (h > 23 || min > 59) return undefined;
  return h * 60 + min;
};

/** Minutes since midnight at `date` in `timeZone` (the device's zone when unset or invalid). */
export function localMinutes(date: Date, timeZone?: string): number {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).formatToParts(date);
      const hour = Number(parts.find(p => p.type === 'hour')?.value);
      const minute = Number(parts.find(p => p.type === 'minute')?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) return ((hour === 24 ? 0 : hour) * 60 + minute) % 1440;
    } catch { /* fall through to the device zone */ }
  }
  return date.getHours() * 60 + date.getMinutes();
}

/**
 * A simple sun: a sine arc peaking at MAX_ELEVATION at solar noon (halfway
 * between sunrise and sunset) and dipping to MIN_ELEVATION at the night
 * midpoint. The sun crosses the scene left to right through the day.
 */
export function solarFromMinutes(minutes: number, sunriseMin: number, sunsetMin: number): SolarState {
  const m = ((minutes % 1440) + 1440) % 1440;
  let dayLen = ((sunsetMin - sunriseMin) % 1440 + 1440) % 1440;
  if (dayLen === 0) dayLen = 720;
  const sinceRise = ((m - sunriseMin) % 1440 + 1440) % 1440;
  if (sinceRise < dayLen) {
    const p = sinceRise / dayLen;
    return { elevation: fixed(MAX_ELEVATION * Math.sin(Math.PI * p)), azimuthX: fixed(p), rising: p < 0.5 };
  }
  const nightLen = 1440 - dayLen;
  const q = (sinceRise - dayLen) / nightLen;
  return { elevation: fixed(MIN_ELEVATION * Math.sin(Math.PI * q)), azimuthX: q < 0.5 ? 1 : 0, rising: q >= 0.5 };
}

export function solarFromTime(date: Date, sunriseTime?: string, sunsetTime?: string, timeZone?: string): SolarState {
  const rise = parseClock(sunriseTime) ?? parseClock(SCENE_LIGHTING_DEFAULTS.sunriseTime)!;
  const set = parseClock(sunsetTime) ?? parseClock(SCENE_LIGHTING_DEFAULTS.sunsetTime)!;
  return solarFromMinutes(localMinutes(date, timeZone), rise, set);
}

/** Minimal shape of a Home Assistant entity the engine reads. */
export interface SceneEntityLike {
  state?: string;
  attributes?: Record<string, unknown>;
}

/** From sun.sun: elevation/azimuth/rising attributes; falls back to the state. */
export function solarFromSun(entity: SceneEntityLike | undefined | null): SolarState | undefined {
  if (!entity) return undefined;
  const a = entity.attributes || {};
  const elevRaw = Number(a.elevation);
  const above = entity.state === 'above_horizon';
  const elevation = Number.isFinite(elevRaw) ? clamp(elevRaw, -90, 90) : (above ? 30 : MIN_ELEVATION);
  const azRaw = Number(a.azimuth);
  // 90° (east) → left, 270° (west) → right; night azimuths clamp to the edges.
  const azimuthX = Number.isFinite(azRaw) ? fixed(clamp((azRaw - 90) / 180, 0, 1)) : 0.5;
  const rising = a.rising === true || a.rising === 'true';
  return { elevation: fixed(elevation), azimuthX, rising };
}

/** Any numeric value, mapped min → max onto full night → full day. */
export function solarFromValue(value: unknown, min = SCENE_LIGHTING_DEFAULTS.entityMin, max = SCENE_LIGHTING_DEFAULTS.entityMax): SolarState | undefined {
  const v = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(v)) return undefined;
  const span = max - min;
  const t = span === 0 ? 1 : clamp((v - min) / span, 0, 1);
  return { elevation: fixed(lerp(MIN_ELEVATION, MAX_ELEVATION, t)), azimuthX: fixed(t), rising: true };
}

export const solarFromElevation = (elevation: number, rising = true): SolarState => {
  const e = clamp(elevation, -90, 90);
  // Place the sun across the sky in proportion to its height; afternoon when setting.
  const h = clamp((e - MIN_ELEVATION) / (MAX_ELEVATION - MIN_ELEVATION), 0, 1);
  return { elevation: fixed(e), azimuthX: fixed(rising ? h / 2 : 1 - h / 2), rising };
};

// ---------------------------------------------------------------------------
// Look from a solar state

/**
 * Continuous interpolation by elevation:
 *   ≤ −12°  night colour at full night darkness, no key light
 *   −12→0°  night → dawn/dusk; the key light fades in at the horizon
 *   0→15°   dawn/dusk → day; the key light climbs and whitens
 *   > 15°   day colour (near white, so the backdrop barely changes)
 */
export function sceneLightingLook(cfg: SceneLightingConfig, solar: SolarState): SceneLook {
  const pal = paletteFor(cfg);
  const intensity = clamp(cfg.intensity ?? SCENE_LIGHTING_DEFAULTS.intensity, 0, 100) / 100;
  const nightDark = clamp(cfg.nightDarkness ?? SCENE_LIGHTING_DEFAULTS.nightDarkness, 0, 100) / 100;
  const keyOn = cfg.keyLight ?? SCENE_LIGHTING_DEFAULTS.keyLight;
  const keyStrength = clamp(cfg.keyLightStrength ?? SCENE_LIGHTING_DEFAULTS.keyLightStrength, 0, 100) / 100;

  const night = toRgb(pal.night, [26, 42, 90]);
  const horizon = toRgb(solar.rising ? pal.dawn : pal.dusk, [255, 160, 120]);
  const day = toRgb(pal.day, WHITE);
  const e = solar.elevation;

  let tint: Rgb; let tintOpacity: number; let keyColor: Rgb; let keyOpacity: number;
  if (e <= -12) {
    tint = night; tintOpacity = nightDark; keyColor = horizon; keyOpacity = 0;
  } else if (e < 0) {
    const t = (e + 12) / 12;
    tint = mixRgb(night, horizon, t);
    tintOpacity = lerp(nightDark, 0.6, t);
    keyColor = horizon;
    keyOpacity = e <= -6 ? 0 : ((e + 6) / 6) * 0.5;
  } else if (e < 15) {
    const t = e / 15;
    tint = mixRgb(horizon, day, t);
    tintOpacity = lerp(0.6, 0.35, t);
    keyColor = mixRgb(horizon, [255, 248, 236], t);
    keyOpacity = lerp(0.5, 0.75, t);
  } else {
    tint = day; tintOpacity = 0.35; keyColor = [255, 248, 236];
    keyOpacity = lerp(0.75, 1, clamp((e - 15) / 45, 0, 1));
  }

  const height = clamp(e / MAX_ELEVATION, 0, 1);
  return {
    tintColor: cssRgb(tint),
    tintOpacity: fixed(tintOpacity * intensity),
    keyColor: cssRgb(keyColor),
    keyX: fixed(solar.azimuthX),
    keyY: fixed(0.95 - 0.85 * height),
    keyOpacity: fixed(keyOn ? keyOpacity * keyStrength * intensity : 0),
    keyRadius: Math.round(60 + 40 * (1 - height)),
  };
}

/** One light as the scene reads it (extracted by the caller, lightColor.ts helpers). */
export interface LightReading { on: boolean; color?: string; brightnessPct?: number }

/** The light entity ids a config follows: the light source's own light plus any room lights, deduplicated. */
export function sceneLightIds(cfg: SceneLightingConfig | null | undefined): string[] {
  if (!cfg) return [];
  const ids = [...(cfg.source === 'light' && cfg.entityId ? [cfg.entityId] : []), ...(cfg.roomLights ?? [])];
  return ids.filter((id, i) => !!id && ids.indexOf(id) === i);
}

/**
 * Several lights as one: on when any is on, as bright as the brightest, in
 * the brightness-weighted blend of the colours of those that are on.
 */
export function combineLights(lights: LightReading[]): LightReading {
  const on = lights.filter(l => l.on);
  if (on.length === 0) return { on: false };
  let max = 0; let wsum = 0; const acc: Rgb = [0, 0, 0];
  for (const l of on) {
    const b = clamp(l.brightnessPct ?? 100, 0, 100);
    const w = Math.max(b, 1);
    const rgb = toRgb(l.color, WHITE);
    acc[0] += rgb[0] * w; acc[1] += rgb[1] * w; acc[2] += rgb[2] * w; wsum += w;
    if (b > max) max = b;
  }
  return { on: true, brightnessPct: max, color: cssRgb([Math.round(acc[0] / wsum), Math.round(acc[1] / wsum), Math.round(acc[2] / wsum)]) };
}

const lerpLook = (a: SceneLook, b: SceneLook, t: number): SceneLook => ({
  tintColor: cssRgb(mixRgb(toRgb(a.tintColor, WHITE), toRgb(b.tintColor, WHITE), t)),
  tintOpacity: fixed(lerp(a.tintOpacity, b.tintOpacity, t)),
  keyColor: cssRgb(mixRgb(toRgb(a.keyColor, WHITE), toRgb(b.keyColor, WHITE), t)),
  keyX: fixed(lerp(a.keyX, b.keyX, t)),
  keyY: fixed(lerp(a.keyY, b.keyY, t)),
  keyOpacity: fixed(lerp(a.keyOpacity, b.keyOpacity, t)),
  keyRadius: Math.round(lerp(a.keyRadius, b.keyRadius, t)),
});

/** 0 (the tint does not darken) … ~0.65 (full night): how much a look darkens what is beneath. */
const lookDarkness = (look: SceneLook): number => {
  const [r, g, b] = toRgb(look.tintColor, WHITE);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return look.tintOpacity * (1 - lum);
};

/**
 * Room lights lift a dark scene: the base look blends towards the lights'
 * own look by how bright they are, how far the lift is set, and how dark the
 * base is, so at full day a lamp changes nothing and at night it lights the
 * room in its colour.
 */
export function liftLook(cfg: SceneLightingConfig, base: SceneLook, light: LightReading): SceneLook {
  if (!light.on) return base;
  const lit = lightLook({ ...cfg, lightOffLook: 'none' }, light);
  if (!lit) return base;
  const b = clamp(light.brightnessPct ?? 100, 0, 100) / 100;
  const lift = clamp(cfg.roomLightLift ?? SCENE_LIGHTING_DEFAULTS.roomLightLift, 0, 100) / 100;
  const dark = clamp(lookDarkness(base) / 0.45, 0, 1);
  const k = b * lift * dark;
  if (k <= 0) return base;
  // The lit look keeps its own tint opacity at full lift but never darkens more than the base did.
  const target: SceneLook = { ...lit, tintOpacity: Math.min(lit.tintOpacity, Math.max(base.tintOpacity, lit.tintOpacity)) };
  return lerpLook(base, target, k);
}

/**
 * The light-entity source: the scene takes the light's colour, as strong as
 * the light is bright. Off → nothing, or the night look when configured.
 * Colour and brightness are extracted by the caller (lightColor.ts helpers).
 */
export function lightLook(cfg: SceneLightingConfig, light: LightReading): SceneLook | null {
  if (!light.on) {
    return (cfg.lightOffLook ?? SCENE_LIGHTING_DEFAULTS.lightOffLook) === 'night'
      ? sceneLightingLook(cfg, { elevation: MIN_ELEVATION, azimuthX: 0.5, rising: false })
      : null;
  }
  const intensity = clamp(cfg.intensity ?? SCENE_LIGHTING_DEFAULTS.intensity, 0, 100) / 100;
  const keyOn = cfg.keyLight ?? SCENE_LIGHTING_DEFAULTS.keyLight;
  const keyStrength = clamp(cfg.keyLightStrength ?? SCENE_LIGHTING_DEFAULTS.keyLightStrength, 0, 100) / 100;
  const b = clamp(light.brightnessPct ?? 100, 0, 100) / 100;
  const rgb = toRgb(light.color, WHITE);
  return {
    tintColor: cssRgb(rgb),
    tintOpacity: fixed(0.6 * b * intensity),
    keyColor: cssRgb(rgb),
    keyX: 0.5,
    keyY: 0,
    keyOpacity: fixed(keyOn ? b * keyStrength * intensity : 0),
    keyRadius: 90,
  };
}

export interface ResolveSceneOptions {
  now?: Date;
  isEditing?: boolean;
  override?: SceneLightingOverride;
  /** The lights of sceneLightIds(effectiveSceneConfig(cfg, override)), combined (combineLights), already read by the caller. */
  light?: LightReading;
}

/** A nested attribute path like "attributes.elevation" or plain "state". */
const readPath = (entity: SceneEntityLike | undefined, path: string | undefined): unknown => {
  if (!entity) return undefined;
  const p = path && path.trim() ? path.trim() : 'state';
  if (p === 'state') return entity.state;
  const parts = p.startsWith('attributes.') ? p.split('.').slice(1) : p.split('.');
  let cur: unknown = entity.attributes;
  for (const k of parts) {
    if (cur && typeof cur === 'object' && k in (cur as Record<string, unknown>)) cur = (cur as Record<string, unknown>)[k];
    else return undefined;
  }
  return cur;
};

/** The look to render now, or null for no lighting. */
export function resolveSceneLook(
  base: SceneLightingConfig | null | undefined,
  entities: Record<string, SceneEntityLike> | undefined,
  opts: ResolveSceneOptions = {},
): SceneLook | null {
  // The override may turn lighting on, swap the palette, fix the sun or replace everything.
  const cfg = effectiveSceneConfig(base, opts.override);
  if (!cfg || !cfg.enabled) return null;
  const effective = cfg;

  // Room lights lift whatever the source (or a preview) gives.
  const lifted = (look: SceneLook): SceneLook => opts.light && (cfg.roomLights?.length ?? 0) > 0 ? liftLook(effective, look, opts.light) : look;

  if (opts.isEditing && typeof cfg.previewElevation === 'number') {
    return lifted(sceneLightingLook(effective, solarFromElevation(cfg.previewElevation)));
  }

  const source = cfg.source ?? SCENE_LIGHTING_DEFAULTS.source;
  if (source === 'light') {
    return opts.light ? lightLook(effective, opts.light) : null;
  }
  let solar: SolarState | undefined;
  if (source === 'sun') {
    solar = solarFromSun(entities?.[cfg.sunEntityId || SCENE_LIGHTING_DEFAULTS.sunEntityId]);
    // No sun entity yet (viewer still loading, or none configured): fall back to the clock.
    if (!solar) solar = solarFromTime(opts.now ?? new Date(), cfg.sunriseTime, cfg.sunsetTime, cfg.timeZone);
  } else if (source === 'entity') {
    solar = solarFromValue(readPath(cfg.entityId ? entities?.[cfg.entityId] : undefined, cfg.attributePath), cfg.entityMin, cfg.entityMax);
    if (!solar) return null;
  } else if (source === 'fixed') {
    solar = solarFromElevation(cfg.fixedElevation ?? SCENE_LIGHTING_DEFAULTS.fixedElevation);
  } else {
    solar = solarFromTime(opts.now ?? new Date(), cfg.sunriseTime, cfg.sunsetTime, cfg.timeZone);
  }
  return lifted(sceneLightingLook(effective, solar));
}

/** A short label for an elevation, for the editor's preview slider. */
export const describeElevation = (e: number): string =>
  e <= -12 ? 'Night' : e < 0 ? 'Twilight' : e < 15 ? 'Golden hour' : e < 40 ? 'Morning / afternoon' : 'Midday';
