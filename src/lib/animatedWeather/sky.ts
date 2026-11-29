// The animated sky: a condition's colours for each time of day.
//
// ─────────────────────────────────────────────────────────────────────────────
// Portions of this file are derived from ha-ani-weather-card (`src/sky.ts`),
// Copyright (c) 2025 Animated Weather Card, MIT licensed.
// https://github.com/alexsto1an/ha-ani-weather-card
//
// What is ported: the OKLCH palette tables, the phase derivation (dawn / dusk /
// night from the day sky), the OKLCH→sRGB conversion, the compositing and
// contrast maths, and the two-stop glow geometry — a tight core inside a wide
// halo at one origin, from the card's `src/fc-css.ts` — which `SKY_GLOW` and
// `glowStops` below express. What is NOT ported is the rendering — the card is
// Lit + GSAP and emits a stylesheet; Dashable draws React and Framer Motion,
// and the CSS generator / CSS.registerProperty plumbing is dropped with it.
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE
// in both robot-one-software/dashable-ha-panel and
// robot-one-software/dashable-viewer, since the viewer bundle carries it.
// `npm run check:attribution` fails if that entry is not there, so this pointer
// cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
//
// Colours are authored in OKLCH (perceptually even steps) and emitted as hex /
// rgba, so the older WebViews on wall tablets that cannot parse `oklch()` still
// render the sky. tests/unit/animatedWeatherSky.test.ts checks WCAG contrast
// for every condition × phase at every point text can land.
//
// Nothing here imports React, Next or a `@/` alias: it is plain TypeScript so
// `npm run test:unit` (node --experimental-strip-types) can load it directly.

export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night';

export const SKY_PHASES: readonly SkyPhase[] = ['dawn', 'day', 'dusk', 'night'];

/** The weather classes a sky is authored for (see skyConditionFromHa). */
export const SKY_CONDITIONS = [
  'sunny', 'partly-cloudy', 'windy', 'cloudy', 'foggy',
  'light-rain', 'rainy', 'pouring', 'stormy',
  'snowy', 'snowy-rainy', 'sleety', 'snowy-stormy', 'sleety-stormy',
  'clear-night',
] as const;

export type SkyCondition = typeof SKY_CONDITIONS[number];

/** [lightness 0-1, chroma, hue degrees] */
export type Oklch = [number, number, number];

interface SkyDefinition {
  top: Oklch;
  mid: Oklch;
  bottom: Oklch;
  glow: Oklch;
  glowAlpha: number;
  /** 0 = clear sky, 1 = fully overcast; scales how strongly phases recolour it. */
  overcast: number;
}

export interface SkyColors {
  top: string;
  mid: string;
  bottom: string;
  glow: string;
  scrim: string;
}

/** Daytime skies. Night variants are derived; clear-night is authored directly. */
const SKIES: Record<SkyCondition, SkyDefinition> = {
  // Deep azure overhead, luminous toward the horizon, warm sun bloom. The
  // clear-sky glow is a brighter blue, not cream: cream over azure composites
  // to grey. The sun's own halo carries the warmth.
  'sunny':         { top: [0.445, 0.130, 256], mid: [0.495, 0.125, 250], bottom: [0.575, 0.110, 238], glow: [0.88, 0.080, 218], glowAlpha: 0.45, overcast: 0 },
  'partly-cloudy': { top: [0.445, 0.100, 254], mid: [0.495, 0.092, 248], bottom: [0.565, 0.080, 240], glow: [0.88, 0.070, 220], glowAlpha: 0.36, overcast: 0.25 },
  'windy':         { top: [0.445, 0.115, 244], mid: [0.495, 0.105, 236], bottom: [0.565, 0.090, 222], glow: [0.95, 0.050, 200], glowAlpha: 0.30, overcast: 0.1 },
  // Overcast family: blue-grey, the light is diffuse and comes from above.
  'cloudy':        { top: [0.43, 0.026, 250], mid: [0.475, 0.025, 248], bottom: [0.53, 0.024, 244], glow: [0.86, 0.016, 250], glowAlpha: 0.28, overcast: 0.8 },
  // Darkened 10% from its authored 0.44/0.48/0.53 so the fog band has somewhere
  // to live (POT-3328). At the authored lightness this was the BRIGHTEST sky in
  // the overcast family — lighter than `cloudy`, which is not a thing anyone
  // chose — and it measured 4.80:1 with no fog at all, leaving the band no room.
  // Measured at the same point by day, it now sits where it belongs: cloudy
  // 0.0977, foggy 0.0743, rainy 0.0710, and foggy WITH its band 0.1080, which is
  // the brightest in the family. Fog reads as the bright thing it is, against a
  // sky that is no longer competing with it.
  'foggy':         { top: [0.396, 0.014, 212], mid: [0.432, 0.013, 214], bottom: [0.477, 0.012, 218], glow: [0.88, 0.010, 210], glowAlpha: 0.30, overcast: 0.9 },
  'light-rain':    { top: [0.42, 0.034, 246], mid: [0.48, 0.032, 243], bottom: [0.53, 0.030, 238], glow: [0.82, 0.020, 246], glowAlpha: 0.22, overcast: 0.85 },
  'rainy':         { top: [0.37, 0.032, 248], mid: [0.43, 0.032, 244], bottom: [0.48, 0.030, 240], glow: [0.78, 0.020, 246], glowAlpha: 0.18, overcast: 0.9 },
  'pouring':       { top: [0.30, 0.030, 250], mid: [0.36, 0.031, 246], bottom: [0.41, 0.030, 242], glow: [0.72, 0.020, 248], glowAlpha: 0.14, overcast: 1 },
  // Storms lean violet, the colour of a sky lit from inside.
  'stormy':        { top: [0.26, 0.032, 280], mid: [0.31, 0.034, 272], bottom: [0.36, 0.034, 262], glow: [0.70, 0.030, 280], glowAlpha: 0.14, overcast: 1 },
  // Snow skies are pale but kept deep enough for white text and flakes.
  'snowy':         { top: [0.45, 0.040, 238], mid: [0.495, 0.036, 234], bottom: [0.55, 0.030, 228], glow: [0.93, 0.020, 230], glowAlpha: 0.32, overcast: 0.7 },
  'snowy-rainy':   { top: [0.44, 0.036, 240], mid: [0.49, 0.033, 236], bottom: [0.54, 0.030, 232], glow: [0.86, 0.020, 236], glowAlpha: 0.24, overcast: 0.85 },
  'sleety':        { top: [0.42, 0.042, 258], mid: [0.47, 0.040, 252], bottom: [0.52, 0.036, 246], glow: [0.84, 0.024, 252], glowAlpha: 0.22, overcast: 0.85 },
  'snowy-stormy':  { top: [0.30, 0.040, 266], mid: [0.35, 0.040, 260], bottom: [0.40, 0.038, 252], glow: [0.74, 0.026, 260], glowAlpha: 0.14, overcast: 1 },
  'sleety-stormy': { top: [0.28, 0.042, 284], mid: [0.33, 0.042, 276], bottom: [0.38, 0.040, 266], glow: [0.72, 0.030, 280], glowAlpha: 0.14, overcast: 1 },
  // Authored night: ink blue overhead, faint moonlight.
  'clear-night':   { top: [0.20, 0.045, 272], mid: [0.25, 0.052, 266], bottom: [0.31, 0.055, 256], glow: [0.86, 0.030, 250], glowAlpha: 0.16, overcast: 0 },
};

const clamp = (min: number, max: number, v: number): number => Math.min(max, Math.max(min, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolate hue along the shorter arc. */
function lerpHue(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

/**
 * Mix in Oklab (rectangular) space. Hue-wheel mixing sends blue toward amber
 * through green or magenta; Oklab passes through a muted neutral the way a real
 * sky fades from blue to a warm horizon.
 */
function mixOklch(a: Oklch, b: Oklch, t: number): Oklch {
  const toLab = ([l, c, h]: Oklch) => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  const l = lerp(l1, l2, t);
  const aa = lerp(a1, a2, t);
  const bb = lerp(b1, b2, t);
  const c = Math.hypot(aa, bb);
  const h = c < 1e-6 ? a[2] : ((Math.atan2(bb, aa) * 180) / Math.PI + 360) % 360;
  return [l, c, h];
}

// ── OKLCH → sRGB ────────────────────────────────────────────────────────────

function oklchToLinearSrgb([l, c, h]: Oklch): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
  ];
}

const encode = (x: number): number => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const decode = (x: number): number => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));

/** OKLCH to gamma-encoded sRGB in 0-1, reducing chroma until it fits the gamut. */
export function oklchToSrgb(color: Oklch): [number, number, number] {
  const inGamut = (rgb: number[]) => rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);
  let lin = oklchToLinearSrgb(color);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = color[1];
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinearSrgb([color[0], mid, color[2]]))) lo = mid; else hi = mid;
    }
    lin = oklchToLinearSrgb([color[0], lo, color[2]]);
  }
  return lin.map(v => encode(clamp(0, 1, v))) as [number, number, number];
}

/**
 * The inverse: gamma-encoded sRGB in 0-1 back to OKLCH.
 *
 * Needed because a user picks a colour in hex and everything here reasons in
 * OKLCH — the phase derivation, the palette bands, the cloud tints. Converting
 * once on the way in means a chosen colour goes through exactly the same
 * machinery an authored one does, rather than getting a second code path.
 */
export function srgbToOklch([r, g, b]: [number, number, number]): Oklch {
  const lr = decode(r);
  const lg = decode(g);
  const lb = decode(b);
  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
  const c = Math.hypot(A, B);
  return [L, c, c < 1e-6 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

/**
 * `#rgb` or `#rrggbb` to gamma-encoded sRGB in 0-1; anything else is `null`.
 *
 * DELIBERATELY NARROW. The repo's shared ColorPicker also offers
 * `hsl(var(--primary))` and `transparent`, and neither can be measured: a theme
 * token is whatever the dashboard's CSS says at paint time, and the contrast
 * number next to the picker would be a guess. The panel says so and keeps the
 * sky on its palette rather than silently rendering something unmeasured.
 */
export function parseHex(css: string | undefined | null): [number, number, number] | null {
  if (typeof css !== 'string') return null;
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(css.trim());
  if (!m) return null;
  const h = m[1];
  const wide = h.length === 6;
  const at = (i: number) => parseInt(wide ? h.slice(i * 2, i * 2 + 2) : h[i].repeat(2), 16) / 255;
  return [at(0), at(1), at(2)];
}

const toByte = (v: number): number => Math.round(clamp(0, 1, v) * 255);

export function toHex(rgb: [number, number, number]): string {
  return '#' + rgb.map(v => toByte(v).toString(16).padStart(2, '0')).join('');
}

export function toRgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb.map(toByte).join(', ')}, ${Number(alpha.toFixed(3))})`;
}

/** WCAG relative luminance of a gamma-encoded sRGB colour. */
export function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);
}

export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Source-over compositing in gamma-encoded sRGB, the way CSS blends. */
export function composite(bg: [number, number, number], fg: [number, number, number], alpha: number): [number, number, number] {
  return bg.map((v, i) => v * (1 - alpha) + fg[i] * alpha) as [number, number, number];
}

// ── Phases ──────────────────────────────────────────────────────────────────

interface PhasedSky {
  top: Oklch;
  mid: Oklch;
  bottom: Oklch;
  glow: Oklch;
  glowAlpha: number;
  scrimAlpha: number;
}

/** Night: the same weather under a dark, cool sky. */
function toNight(c: Oklch, overcast: number): Oklch {
  const l = 0.15 + (c[0] - 0.15) * 0.42;
  return [l, c[1] * lerp(0.75, 0.5, overcast), lerpHue(c[2], 262, 0.45)];
}

/**
 * The phased sky, after the palette and any custom colour have had their say.
 *
 * Memoised, because the readability derivation samples it a few hundred times
 * per sky and each miss costs a phase derivation plus three gamut-mapped OKLCH
 * conversions. The key is the condition, the phase and the appearance's own key
 * — see `resolveAppearance` — so nothing stale can be returned for a sky the
 * user has just recoloured.
 */
const PHASE_SKY_CACHE = new Map<string, PhasedSky>();
const PHASE_SKY_CACHE_MAX = 600;

function phaseSky(condition: SkyCondition, phase: SkyPhase, style?: SkyStyle): PhasedSky {
  const appearance = resolveAppearance(style);
  const cacheKey = `${condition}|${phase}|${appearance.key}`;
  const hit = PHASE_SKY_CACHE.get(cacheKey);
  if (hit) return hit;
  const out = computePhaseSky(condition, phase, appearance);
  // A dashboard can only hold so many distinct appearances; this is a guard
  // against unbounded growth from, say, a colour picker dragged through a
  // thousand hues, not a considered eviction policy.
  if (PHASE_SKY_CACHE.size >= PHASE_SKY_CACHE_MAX) PHASE_SKY_CACHE.clear();
  PHASE_SKY_CACHE.set(cacheKey, out);
  return out;
}

function computePhaseSky(condition: SkyCondition, phase: SkyPhase, appearance: ResolvedAppearance): PhasedSky {
  const chosen = appearance.colors[skyFamilyOf(condition)];
  const base = phaseSkyAuthored(
    condition,
    phase,
    chosen ? customDefinition(SKIES[condition], chosen) : SKIES[condition],
  );
  const palette = appearance.palette;
  // A CUSTOM COLOUR REPLACES THE PALETTE FOR THAT SKY, rather than being
  // remapped into its band. Bill chose option 1 + 2 and explicitly ruled out
  // option 3's lightness clamp — "he did not want the widget overruling his
  // colour" — and a palette band IS that clamp under another name: `light`
  // would drag a chosen midnight blue up to 0.8 lightness and hand back a
  // colour nobody picked. So the band, the chroma multiplier and the lightness
  // remap are all skipped here; what the palette still governs is the GLOW,
  // which is a light source rather than sky, and every condition the user has
  // not given a colour to.
  if (palette.id === 'vivid' && !chosen) return base;
  return {
    top: chosen ? base.top : paletteStop(base.top, palette),
    mid: chosen ? base.mid : paletteStop(base.mid, palette),
    bottom: chosen ? base.bottom : paletteStop(base.bottom, palette),
    // The glow keeps its own hue and is only scaled: it is a light source, and
    // remapping its lightness into the sky's band would turn it into sky.
    glow: [base.glow[0], base.glow[1] * palette.chroma, base.glow[2]],
    glowAlpha: base.glowAlpha * palette.glowAlpha,
    scrimAlpha: base.scrimAlpha,
  };
}

/**
 * One chosen colour, as a whole sky.
 *
 * A sky is three stops and the user picks one colour, so the other two have to
 * come from somewhere. They come from the AUTHORED SKY'S OWN SHAPE: the chosen
 * colour becomes the mid stop exactly — `stop(base.mid)` is the identity, which
 * is what makes "the colour I picked" literally present — and the top and
 * bottom keep their authored offsets in lightness, their authored ratio in
 * chroma and their authored offsets in hue.
 *
 * That is the whole reason this is not twelve colour inputs wired to twelve
 * fields. The gradient that makes a sky read as sky — deeper overhead, luminous
 * toward the horizon, a storm's violet lean — is a relationship between the
 * stops, not any one of their values. Preserving the relationship and moving
 * the anchor keeps every sky a sky and still honours the choice.
 *
 * `overcast` and `glowAlpha` are untouched: those are facts about the weather,
 * not about the colour.
 */
function customDefinition(base: SkyDefinition, chosen: Oklch): SkyDefinition {
  const anchor = base.mid;
  const stop = (s: Oklch): Oklch => [
    clamp(0.02, 0.98, chosen[0] + (s[0] - anchor[0])),
    Math.max(0, anchor[1] > 1e-6 ? chosen[1] * (s[1] / anchor[1]) : chosen[1]),
    (chosen[2] + (s[2] - anchor[2]) + 360) % 360,
  ];
  return { ...base, top: stop(base.top), mid: stop(base.mid), bottom: stop(base.bottom) };
}

function phaseSkyAuthored(condition: SkyCondition, phase: SkyPhase, s: SkyDefinition): PhasedSky {
  const strength = 1 - s.overcast * 0.7;
  const base: PhasedSky = {
    top: s.top, mid: s.mid, bottom: s.bottom,
    glow: s.glow, glowAlpha: s.glowAlpha,
    scrimAlpha: lerp(0.46, 0.28, s.overcast),
  };

  if (condition === 'clear-night') {
    // Already a night sky; dawn and dusk warm only its horizon.
    if (phase === 'dawn' || phase === 'dusk') {
      const warm: Oklch = phase === 'dawn' ? [0.40, 0.09, 20] : [0.38, 0.10, 40];
      return { ...base, bottom: mixOklch(s.bottom, warm, 0.45), glowAlpha: 0.2, scrimAlpha: 0.22 };
    }
    return { ...base, scrimAlpha: 0.2 };
  }

  switch (phase) {
    case 'night':
      return {
        top: toNight(s.top, s.overcast),
        mid: toNight(s.mid, s.overcast),
        bottom: toNight(s.bottom, s.overcast),
        glow: [0.86, 0.030, 250],
        glowAlpha: lerp(0.14, 0.06, s.overcast),
        scrimAlpha: 0.2,
      };
    case 'dusk':
      // Violet overhead, rose in the middle, amber at the horizon.
      return {
        top: mixOklch(s.top, [s.top[0] * 0.80, 0.075, 292], 0.5 * strength),
        mid: mixOklch(s.mid, [s.mid[0] * 0.88, 0.065, 350], 0.42 * strength),
        bottom: mixOklch(s.bottom, [s.bottom[0] * 0.92, 0.115, 52], 0.72 * strength),
        glow: mixOklch(s.glow, [0.82, 0.13, 58], strength),
        glowAlpha: lerp(s.glowAlpha, 0.6, strength * 0.6),
        scrimAlpha: base.scrimAlpha + 0.04,
      };
    case 'dawn':
      // Cool and clean overhead, peach-rose at the horizon.
      return {
        top: mixOklch(s.top, [s.top[0] * 0.95, s.top[1] * 0.85, 262], 0.4 * strength),
        mid: mixOklch(s.mid, [s.mid[0] * 0.95, 0.05, 330], 0.3 * strength),
        bottom: mixOklch(s.bottom, [s.bottom[0] * 0.95, 0.085, 32], 0.62 * strength),
        glow: mixOklch(s.glow, [0.88, 0.09, 40], strength),
        glowAlpha: lerp(s.glowAlpha, 0.5, strength * 0.5),
        scrimAlpha: base.scrimAlpha + 0.04,
      };
    default:
      return base;
  }
}

/**
 * Scrim tint: the sky's own hue, very dark, so the lower sky deepens rather
 * than greys — or very light, on a sky whose text is dark.
 *
 * The scrim exists to push the lower sky AWAY from the text colour, which is
 * the same job in both directions. A dark scrim under dark text would be the
 * one place a light sky actively worked against itself.
 *
 * The direction is now a property of the APPEARANCE rather than of the palette
 * alone, because the text colour is derived (see readability.ts) and the scrim
 * has to follow whichever way that came out. `resolveAppearance` defaults it to
 * the palette's, so nothing changes for a sky with no custom colour.
 */
function scrimColor(top: Oklch, style?: SkyStyle): Oklch {
  return resolveAppearance(style).scrim === 'lighten'
    ? [0.99, Math.min(0.02, top[1] * 0.3), top[2]]
    : [0.16, Math.min(0.04, top[1] * 0.6), top[2]];
}

/**
 * One sky, already in sRGB, which is the form both the CSS and the sampler
 * need.
 *
 * ONE CONVERSION PER SKY, NOT ONE PER SAMPLE. `oklchToSrgb` carries a 24-step
 * binary search to bring an out-of-gamut colour back in, and the readability
 * sweep asks for a few hundred samples of the same sky in a row — so this used
 * to run five gamut searches, a string format and a regex parse per sample.
 * Caching it is what makes the sweep affordable in the properties panel, where
 * it runs over all sixty skies rather than the one on screen.
 *
 * It also closes a gap rather than only saving time: `skyColors` is built from
 * this too, so the colours the browser paints and the colours the sweep
 * measures are now the same numbers rather than two conversions of the same
 * OKLCH that are expected to agree.
 */
interface SampledSky {
  top: [number, number, number];
  mid: [number, number, number];
  bottom: [number, number, number];
  scrim: [number, number, number];
  scrimAlpha: number;
  glow: [number, number, number];
  glowAlpha: number;
  /** The fog bands' colour — the default, or whatever the user chose. */
  fog: [number, number, number];
}

const SAMPLED_SKY_CACHE = new Map<string, SampledSky>();

function sampledSky(condition: SkyCondition, phase: SkyPhase, style?: SkyStyle): SampledSky {
  const cacheKey = `${condition}|${phase}|${resolveAppearance(style).key}`;
  const hit = SAMPLED_SKY_CACHE.get(cacheKey);
  if (hit) return hit;
  const p = phaseSky(condition, phase, style);
  const out: SampledSky = {
    top: oklchToSrgb(p.top),
    mid: oklchToSrgb(p.mid),
    bottom: oklchToSrgb(p.bottom),
    scrim: oklchToSrgb(scrimColor(p.top, style)),
    scrimAlpha: p.scrimAlpha,
    glow: oklchToSrgb(p.glow),
    glowAlpha: p.glowAlpha,
    fog: resolveAppearance(style).fogColor ?? SKY_FOG_RGB,
  };
  if (SAMPLED_SKY_CACHE.size >= PHASE_SKY_CACHE_MAX) SAMPLED_SKY_CACHE.clear();
  SAMPLED_SKY_CACHE.set(cacheKey, out);
  return out;
}

export function skyColors(condition: SkyCondition, phase: SkyPhase, palette?: SkyStyle): SkyColors {
  const s = sampledSky(condition, phase, palette);
  return {
    top: toHex(s.top),
    mid: toHex(s.mid),
    bottom: toHex(s.bottom),
    glow: toRgba(s.glow, s.glowAlpha),
    scrim: toRgba(s.scrim, s.scrimAlpha),
  };
}

/**
 * Primary text on colourised skies: near-white with a whisper of cool tint.
 *
 * This is a constant, not a theme token, and that is deliberate — the widget
 * paints its own sky over the whole box, so nothing of Dashable's light or dark
 * card background is visible behind the readouts. That is what makes one
 * contrast test cover both themes.
 *
 * IT IS NO LONGER THE ONLY TEXT COLOUR. A `light` palette needs dark text, so
 * the sweep iterates `SKY_PALETTES` and reads `palette.text`. What survives
 * unchanged is the claim this comment was really making: whichever colour a
 * palette uses is a CONSTANT OF THAT PALETTE rather than a Dashable theme
 * token, so one sweep per palette still covers both Dashable themes.
 */
export const SKY_TEXT: Oklch = [0.985, 0.006, 250];

/**
 * The other one: near-black with the same whisper of cool tint the white has.
 *
 * These two are THE ONLY TEXT COLOURS THE WIDGET WILL EVER DRAW, and that is
 * the load-bearing half of Bill's "work the text colour out for me". A chosen
 * sky moves the background anywhere in the gamut; the text moves between two
 * known values, both of which have been swept. The derivation in
 * readability.ts picks between them — it never invents a third.
 */
export const SKY_TEXT_DARK: Oklch = [0.26, 0.012, 250];

/** Both candidates, light first, in the order the derivation prefers them. */
export const SKY_TEXT_CANDIDATES: readonly { text: Oklch; scrim: ScrimDirection }[] = [
  { text: SKY_TEXT, scrim: 'darken' },
  { text: SKY_TEXT_DARK, scrim: 'lighten' },
];

/** Secondary text is the primary colour at this opacity. */
export const SKY_TEXT_SECONDARY_ALPHA = 0.8;

export const SKY_TEXT_HEX = toHex(oklchToSrgb(SKY_TEXT));

// ── Palettes ────────────────────────────────────────────────────────────────
//
// Bill: *"The background colour, can we have options similar to the example I
// shared, light dark etc that will adjust still based on time of day, possibly
// even a way to choose all the colours."*
//
// "STILL BASED ON TIME OF DAY" is the constraint that shapes this. A palette is
// NOT a second set of fifteen skies — that would be sixty authored palettes
// once the four phases are counted, and the dawn/dusk/night derivation would
// have to be rewritten for each. It is a transform applied to the phased sky
// AFTER `phaseSky` has done its work, so every condition and every time of day
// keeps the relationships it was authored with and only the register moves.
//
// The reference offers two (`color_palette: 'default' | 'theme'` — "Colorized
// sky" and "Blend with dashboard theme"). These are four, because "light dark
// etc" asks for more than a binary, and because a `theme` option would make
// the sky take Dashable's card colours — which is the one thing that would
// break "one sweep covers both themes", since the sky would stop being opaque
// over a known colour. That one is worth having and is not free; see the
// follow-up on the issue.

export type SkyPaletteId = 'vivid' | 'soft' | 'dark' | 'light';

export interface SkyPalette {
  id: SkyPaletteId;
  label: string;
  /** One line for the properties panel. */
  hint: string;
  /** Lightness is remapped into this band, keeping each sky's own ordering. */
  lightness: [number, number];
  /** Multiplier on chroma: 1 keeps the authored colour, 0 is grey. */
  chroma: number;
  /** Multiplier on the glow's alpha. */
  glowAlpha: number;
  /**
   * Text, and whether the scrim darkens the lower sky or lightens it.
   *
   * These are the palette's PREFERENCE rather than the last word: the
   * derivation in readability.ts keeps them whenever they clear AA on the sky
   * actually being painted, and only flips to the other candidate when a
   * chosen colour has made them fail. That rule is what makes a palette with
   * no custom colours render exactly as it did before POT-3231.
   */
  text: Oklch;
  scrim: ScrimDirection;
}

/**
 * THE LIGHTNESS BANDS ARE THE WHOLE MECHANISM. Each sky's stops are remapped
 * from their authored range into the palette's band, which preserves their
 * order and their spacing — a stormy sky is still darker than a sunny one, and
 * dusk still falls between day and night — while moving the whole set into a
 * register where the palette's text colour works.
 *
 * `vivid` is the identity: its band is the authored range, so nothing about
 * today's sky changes and the palette that ships by default is the one that has
 * already been through a hundred contrast samples.
 */
export const SKY_PALETTES: readonly SkyPalette[] = [
  {
    id: 'vivid',
    label: 'Colourful sky',
    hint: 'The authored sky: deep blues, violet storms, a warm dusk.',
    lightness: [0, 1],
    chroma: 1,
    glowAlpha: 1,
    text: SKY_TEXT,
    scrim: 'darken',
  },
  {
    id: 'soft',
    label: 'Muted',
    hint: 'The same skies with the colour taken down — quieter on a busy dashboard.',
    // Slightly BELOW the authored range, not above it. The first attempt wrote
    // [0, 0.94] meaning "a touch compressed" and got a stretch that lightened
    // every sky — and cutting chroma lightens sRGB on its own, so the two
    // compounded and the sweep failed in six skies. A band is an absolute
    // destination, not a scale factor.
    lightness: [0.15, 0.55],
    chroma: 0.42,
    glowAlpha: 0.85,
    text: SKY_TEXT,
    scrim: 'darken',
  },
  {
    id: 'dark',
    label: 'Dark',
    hint: 'Deep at every hour, so a bright noon does not light up a dark room.',
    lightness: [0.09, 0.40],
    chroma: 0.7,
    glowAlpha: 0.8,
    text: SKY_TEXT,
    scrim: 'darken',
  },
  {
    id: 'light',
    label: 'Light',
    hint: 'Pale skies with dark text, for a light dashboard. Still shifts with the sun.',
    // The band is narrow AND high: dark text needs a background that never
    // drops into the midtones, and the sky's own 0.20-to-0.58 spread has to
    // fit inside it while staying ordered.
    lightness: [0.8, 0.96],
    chroma: 0.3,
    glowAlpha: 0.5,
    text: SKY_TEXT_DARK,
    scrim: 'lighten',
  },
];

export const DEFAULT_SKY_PALETTE: SkyPaletteId = 'vivid';

export function skyPalette(id: SkyPaletteId | undefined | null): SkyPalette {
  return SKY_PALETTES.find(p => p.id === id) ?? SKY_PALETTES[0];
}

/** The text colour a palette reads its readouts in. */
export function skyTextHex(id: SkyStyle): string {
  return toHex(oklchToSrgb(resolveAppearance(id).palette.text));
}

// ── Custom colours ──────────────────────────────────────────────────────────
//
// Bill: *"possibly even a way to choose all the colours"*, and when the
// readability question was put to him: *"Let me pick any sky colour, show me
// what it measures, work the text colour out for me"* (POT-3231, 2026-11-26).
//
// Three decisions follow from that sentence, and they are the whole design:
//
//   1. ANY colour is choosable. No clamp, no band, no hue-only picker. The
//      option that preserved the contrast guarantee completely was the one he
//      turned down, because it meant the widget overruling his choice.
//   2. The choice is MEASURED and the number is shown next to the picker.
//      `readability.ts` runs the same sweep the contrast test runs, over the
//      same regions, and the panel prints what it finds.
//   3. The TEXT is derived, not offered. The reference card has `text_color`
//      and `temperature_color`; neither is here, and that is deliberate rather
//      than unfinished. A chosen sky with a chosen text over it is two
//      independent choices multiplying into one unreadable result, and the one
//      thing this widget cannot do is be unreadable on a kitchen wall.
//
// SIX SKY COLOURS, NOT FIFTEEN. The reference groups its skies into six
// `*_bg` fields and fifteen pickers would be a wall of inputs nobody fills in.
// The seventh here, `clearNight`, is ours: our clear night sky is its own
// authored condition rather than a phase of `sunny`, so without a key for it a
// user who recoloured the clear sky would watch their colour vanish at dusk.

export type ScrimDirection = 'darken' | 'lighten';

/** The groups a sky colour can be chosen for. */
export const SKY_FAMILIES = ['sunny', 'cloudy', 'rainy', 'stormy', 'snowy', 'windy', 'clearNight'] as const;

export type SkyFamily = typeof SKY_FAMILIES[number];

const FAMILY_OF: Record<SkyCondition, SkyFamily> = {
  'sunny': 'sunny', 'partly-cloudy': 'sunny',
  'windy': 'windy',
  'cloudy': 'cloudy', 'foggy': 'cloudy',
  'light-rain': 'rainy', 'rainy': 'rainy', 'pouring': 'rainy',
  'stormy': 'stormy', 'snowy-stormy': 'stormy', 'sleety-stormy': 'stormy',
  'snowy': 'snowy', 'snowy-rainy': 'snowy', 'sleety': 'snowy',
  'clear-night': 'clearNight',
};

/** Which colour group a condition takes its sky from. */
export function skyFamilyOf(condition: SkyCondition): SkyFamily {
  return FAMILY_OF[condition] ?? 'sunny';
}

/** The conditions one chosen colour covers, for the panel's own wording. */
export function conditionsInFamily(family: SkyFamily): SkyCondition[] {
  return SKY_CONDITIONS.filter(c => FAMILY_OF[c] === family);
}

/**
 * Everything that decides what a sky looks like: the palette, any chosen
 * colours, and the scrim direction the derived text needs.
 *
 * `scrim` is not a user setting. It is how `readability.ts` evaluates its two
 * candidates — light text with a darkening scrim, dark text with a lightening
 * one — as two complete, self-consistent skies rather than as a circular
 * dependency between the text and the background it is measured against.
 */
export interface SkyAppearance {
  palette?: SkyPaletteId;
  /** Chosen sky colours, as `#rgb` or `#rrggbb`. Unparseable entries are ignored. */
  colors?: Partial<Record<SkyFamily, string | undefined>>;
  scrim?: ScrimDirection;
  /** The sun's own colour, which the contrast sweep composites under the text. */
  sunColor?: string;
  /**
   * The fog bands' colour, which the contrast sweep composites over the sky.
   *
   * It is an APPEARANCE rather than a particle colour, unlike the rain and the
   * snow, because the fog is a wide low-alpha wash over the readouts and the
   * other two are specks. Rain and snow stay out of `sampleSkyAt` for the same
   * reason the clouds do; fog cannot, and POT-3328 is what that cost.
   */
  fogColor?: string;
}

/**
 * A palette id or a full appearance. Every public function here takes this, so
 * the hundreds of existing call sites that pass a bare palette id keep working.
 */
export type SkyStyle = SkyPaletteId | SkyAppearance | null | undefined;

export interface ResolvedAppearance {
  palette: SkyPalette;
  /** Only the entries that parsed. */
  colors: Partial<Record<SkyFamily, Oklch>>;
  /** The same entries as normalised hex, so `withScrim` can rebuild the input. */
  hex: Partial<Record<SkyFamily, string>>;
  scrim: ScrimDirection;
  sunColor: [number, number, number] | null;
  sunColorHex: string | undefined;
  fogColor: [number, number, number] | null;
  fogColorHex: string | undefined;
  /** Stable identity, for the phased-sky cache. */
  key: string;
}

const RESOLVED_BY_OBJECT = new WeakMap<object, ResolvedAppearance>();
const RESOLVED_BY_ID = new Map<string, ResolvedAppearance>();

/**
 * Normalise a style into something the sampling functions can read, and cache
 * it — by object identity for an appearance, by id for a bare palette.
 *
 * The cache matters because `resolveAppearance` is called from inside
 * `phaseSky` and `scrimColor`, which the readability sweep hits a few hundred
 * times per sky. The WeakMap keeps a recoloured widget from pinning memory.
 */
export function resolveAppearance(style: SkyStyle): ResolvedAppearance {
  if (style && typeof style === 'object') {
    const hit = RESOLVED_BY_OBJECT.get(style);
    if (hit) return hit;
    const palette = skyPalette(style.palette);
    const colors: Partial<Record<SkyFamily, Oklch>> = {};
    const hex: Partial<Record<SkyFamily, string>> = {};
    const parts: string[] = [palette.id];
    for (const family of SKY_FAMILIES) {
      const rgb = parseHex(style.colors?.[family]);
      if (!rgb) continue;
      colors[family] = srgbToOklch(rgb);
      hex[family] = toHex(rgb);
      parts.push(`${family}:${hex[family]}`);
    }
    const scrim = style.scrim ?? palette.scrim;
    const sunColor = parseHex(style.sunColor);
    const sunColorHex = sunColor ? toHex(sunColor) : undefined;
    const fogColor = parseHex(style.fogColor);
    const fogColorHex = fogColor ? toHex(fogColor) : undefined;
    parts.push(`scrim:${scrim}`, `sun:${sunColorHex ?? '-'}`, `fog:${fogColorHex ?? '-'}`);
    const out: ResolvedAppearance = {
      palette, colors, hex, scrim, sunColor, sunColorHex, fogColor, fogColorHex,
      key: parts.join('/'),
    };
    RESOLVED_BY_OBJECT.set(style, out);
    return out;
  }
  const palette = skyPalette(style ?? null);
  const hit = RESOLVED_BY_ID.get(palette.id);
  if (hit) return hit;
  const out: ResolvedAppearance = {
    palette, colors: {}, hex: {}, scrim: palette.scrim,
    sunColor: null, sunColorHex: undefined,
    fogColor: null, fogColorHex: undefined, key: palette.id,
  };
  RESOLVED_BY_ID.set(palette.id, out);
  return out;
}

const SCRIM_VARIANTS = new Map<string, SkyAppearance>();

/**
 * The same appearance with the scrim forced one way.
 *
 * `readability.ts` needs this to measure its two candidates as two complete
 * skies. It is memoised on the appearance's own key, which matters for more
 * than allocation: `resolveAppearance` caches by object identity, so a fresh
 * object per measurement would miss that cache AND the phased-sky cache behind
 * it, and the sweep would get about 20x slower while looking correct.
 */
export function withScrim(style: SkyStyle, scrim: ScrimDirection): SkyStyle {
  const resolved = resolveAppearance(style);
  if (resolved.scrim === scrim) return style;
  const key = `${resolved.key}|${scrim}`;
  const cached = SCRIM_VARIANTS.get(key);
  if (cached) return cached;
  const variant: SkyAppearance = {
    palette: resolved.palette.id,
    colors: resolved.hex,
    scrim,
    sunColor: resolved.sunColorHex,
    fogColor: resolved.fogColorHex,
  };
  SCRIM_VARIANTS.set(key, variant);
  return variant;
}

/** Does this appearance override any sky colour at all? */
export function hasCustomSkyColors(style: SkyStyle): boolean {
  return Object.keys(resolveAppearance(style).colors).length > 0;
}

/**
 * The authored lightness range across every sky and phase, which is what the
 * palette bands remap FROM.
 *
 * Measured from SKIES rather than guessed, and held as constants so the remap
 * is stable: deriving it at call time would mean adding one dark sky silently
 * re-registers every palette.
 */
const AUTHORED_LIGHTNESS: readonly [number, number] = [0.15, 0.6];

/** Remap one stop into a palette's band, keeping the sky's own ordering. */
function paletteStop(c: Oklch, palette: SkyPalette): Oklch {
  const [lo, hi] = AUTHORED_LIGHTNESS;
  const t = clamp(0, 1, (c[0] - lo) / (hi - lo));
  const [plo, phi] = palette.lightness;
  // `vivid`'s band is [0, 1], which has to mean "leave it alone" rather than
  // "stretch it to the full range" — so the identity is a special case and is
  // asserted as one in the tests.
  const l = plo === 0 && phi === 1 ? c[0] : plo + (phi - plo) * t;
  return [l, c[1] * palette.chroma, c[2]];
}

/** Where the mid stop sits and where the scrim starts, as fractions of height. */
export const SKY_MID_STOP = 0.55;
export const SKY_SCRIM_START = 0.4;

/**
 * The light source's ellipse, as fractions of the box: radii, centre and where
 * it fades to nothing (fraction of the radius). Shared by the renderer and the
 * contrast test, so the test sees exactly what is drawn. Wide boxes put the
 * second tier in a right-hand column, so they get a tighter, higher glow.
 *
 * TWO STOPS AT ONE ORIGIN, not one. Bill: "the sun has more of a gradient and
 * glow to it than ours". One radial gradient cannot be both tight and wide, and
 * that is the whole reason ours read flat — a single falloff from the corner is
 * a wash, not a light. The reference stacks a tight core inside a wide halo at
 * the same origin (`fc-css.ts:301`: 30%x34% inside 52%x56% at 94%, -12%), and
 * `coreScale` is that ratio: 0.58 of the radii, fading at 0.9 of the halo's
 * fade so the core has no edge of its own.
 *
 * `glowStops` is the single expression of that, read by BOTH the CSS generator
 * and `sampleSkyAt`. The contrast sweep therefore measures the light that is
 * actually painted, which is the only reason the guarantee means anything.
 */
export interface GlowGeometry { rx: number; ry: number; cx: number; cy: number; fade: number; coreScale: number }
export const SKY_GLOW: GlowGeometry = { rx: 0.52, ry: 0.76, cx: 0.86, cy: 0.14, fade: 0.64, coreScale: 0.58 };
export const SKY_GLOW_WIDE: GlowGeometry = { rx: 0.40, ry: 0.64, cx: 0.86, cy: 0.10, fade: 0.64, coreScale: 0.58 };
/**
 * A short strip puts the sun at mid-height on the right: the light sits around
 * it (narrow in x, tall in y) so it still reads round.
 */
export const SKY_GLOW_COMPACT: GlowGeometry = { rx: 0.24, ry: 0.95, cx: 0.86, cy: 0.5, fade: 0.64, coreScale: 0.58 };

export type SkyGlowName = 'default' | 'wide' | 'compact';

/**
 * The glow a layout asks for, as geometry.
 *
 * `computeLayout` returns a NAME and both the renderer and the readability
 * derivation need the geometry behind it, so the mapping lives here rather
 * than once in each of them. It was inline in AnimatedWeatherSky until the
 * derivation needed it too — and a widget measuring one sun while drawing
 * another is the exact failure the shared `glowStops` exists to prevent.
 */
export const SKY_GLOWS: Readonly<Record<SkyGlowName, GlowGeometry>> = {
  default: SKY_GLOW,
  wide: SKY_GLOW_WIDE,
  compact: SKY_GLOW_COMPACT,
};

/** How far inside the halo's fade the tight core finishes. */
const GLOW_CORE_FADE = 0.9;

export interface GlowStop { rx: number; ry: number; fade: number }

/**
 * The glow's stops, core FIRST (it is painted on top), halo second.
 *
 * Both are at the same centre, which is what makes the pair read as light
 * rather than as two gradients: the core is where the alphas add.
 */
export function glowStops(g: GlowGeometry): GlowStop[] {
  return [
    { rx: g.rx * g.coreScale, ry: g.ry * g.coreScale, fade: g.fade * GLOW_CORE_FADE },
    { rx: g.rx, ry: g.ry, fade: g.fade },
  ];
}

/** CSS radial-gradient list for the glow. */
export function skyGlowGradient(g: GlowGeometry, color: string): string {
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
  return glowStops(g)
    .map(s => `radial-gradient(${pct(s.rx)} ${pct(s.ry)} at ${pct(g.cx)} ${pct(g.cy)}, ${color}, transparent ${pct(s.fade)})`)
    .join(', ');
}

/** The vertical gradient under the glow. */
export function skyBaseGradient(c: SkyColors): string {
  return `linear-gradient(to bottom, ${c.top} 0%, ${c.mid} ${Math.round(SKY_MID_STOP * 100)}%, ${c.bottom} 100%)`;
}

/** The scrim that deepens the lower sky so the readouts stay legible. */
export function skyScrimGradient(c: SkyColors): string {
  return `linear-gradient(to bottom, transparent ${Math.round(SKY_SCRIM_START * 100)}%, ${c.scrim} 100%)`;
}

// ── Fog ─────────────────────────────────────────────────────────────────────
//
// THE FOG IS A SKY LAYER, AND IT IS IN THE SAMPLER. It did not used to be, and
// that was a hole in the whole readability guarantee rather than a rough edge
// (POT-3328). `sampleSkyAt` composited the gradient, the scrim and the glow;
// the fog was two DOM elements the sampler knew nothing about, drawn OVER the
// readouts at 0.34 alpha. Measured 2026-11-26 against master at 73ccda47 with
// the real band geometry: 2.69:1 under one band, and 2.19:1 at y=0.60 in the
// stacked layout, where the two bands MET and composited to very nearly twice
// their own alpha. Against the 4.5:1 this widget's own test asserts everywhere
// else.
//
// THE ALPHA IS THE WHOLE FIX, and the geometry is deliberately not. Three
// things forced that:
//
//   * The readouts are everywhere. `textRegions('stack')` covers y 0.06-0.97
//     at x 0.03-0.55 and the full width below 0.60, so there is no band
//     position that is "out of the way" the way CLOUD_SKY_FRACTION puts the
//     whole cloud field above the second tier.
//   * The band reaches every x anyway. It is 200% wide at `left: -50%` with its
//     core plateau from 30% to 70% — x -0.14 to 1.14 of the box — and
//     `awx-roll` slides it another ±12% of its own width, so over one 34-47 s
//     cycle the plateau passes over every readout at full strength. Narrowing
//     the plateau or slowing the roll buys nothing: even still, it covers
//     x 0.34-0.66, which is inside both of the stacked layout's regions.
//   * No text colour survives a swing. The band takes a readout from 0 to full
//     alpha and back every cycle, so light text fails at the peak and dark text
//     fails in the trough. `skyReadability` picks between two colours; it cannot
//     pick one that works at both ends. That is why the readability derivation
//     could not absorb this and the alpha had to come down.
//
// So the alpha is a CEILING, flat per phase, and the model applies it at every
// y rather than only inside the bands. Flat and y-independent is the point, not
// a simplification: it makes the guarantee independent of the band geometry,
// the blur radius and the box height, so no later change to any of those can
// quietly invalidate it. Nothing is given up by it either — the binding point
// was always inside the bands (y=0.40 by day), so the ceiling is the same
// number a y-shaped profile would have had to use there.
//
// It is a ceiling in a second direction too, and deliberately: `motionPlan`
// draws no fog at all on a still widget (`aniWeatherMotion: 'off'`, or a device
// asking for reduced motion), while `sampleSkyAt` charges for it regardless. So
// the number the panel prints for a foggy sky is the moving case, which is the
// only one that can be the worse of the two.
//
// The numbers come from a sweep, not from taste: the largest flat wash that
// keeps every palette's own text at 4.5:1 at every point in every text region,
// in all three (layout, sun) cases, with the sun and the full moon composited
// in. Against THIS sky, measured 2026-11-26, the ceiling is dawn 0.120, day
// 0.115, dusk 0.130, night 0.300, and the three lit phases sit about 10% under
// that — so the sweep in tests/unit/animatedWeatherSky.test.ts has margin
// rather than passing on the nose. `SKY_FOG_ALPHA` has the night exception.
//
// AND THE SKY UNDER IT MOVED, which is the other half of this and the reason
// those ceilings are what they are. At its authored 0.44/0.48/0.53 the foggy
// sky measured 4.80:1 with no fog at all, so the ceiling was 0.030 by day — a
// wash of 0.0099 in luminance against the 0.1447 that shipped, which is to say
// invisible, which is to say `foggy` would have become `cloudy` with a label on
// it. Darkening the sky is the only lever that buys the fog back, because the
// contrast budget and the fog density are the same budget: whatever headroom
// the sky has, the ceiling spends it.
//
// Ten per cent is where that stops, and the limit is the FAMILY rather than the
// contrast. Measured at one point by day: cloudy 0.0977, foggy 0.0743, rainy
// 0.0710 — so a 10% darkening puts foggy between its neighbours, where it
// belongs, while the band takes the composite to 0.1080, the brightest in the
// family. At 20% the bare sky falls to 0.0523, BELOW rainy and heading for
// pouring: a foggy day rendering darker than a rainy one, which is the same
// species of error as the authored sky being lighter than `cloudy` and is why
// 20% was not taken. POT-3328 has the full table.
export interface FogBand {
  /** Fraction of the box height, from the top. */
  top: number;
  height: number;
}

/**
 * The bands, as the renderer draws them. ADJACENT AND NON-OVERLAPPING, which is
 * what makes the flat ceiling above a true bound: two disjoint bands at the same
 * alpha still sum to that alpha after the blur spreads their shared edge, so the
 * drawn fog can never exceed `skyFogAlpha` anywhere. An overlapping pair would
 * composite to nearly twice it — which is exactly what the shipped geometry did
 * at y=0.60, and why the worst point was there.
 */
export const SKY_FOG_BANDS: readonly FogBand[] = [
  { top: 0.34, height: 0.26 },
  { top: 0.60, height: 0.36 },
];

/**
 * Fog with nothing configured. Also the `--awx-fog-tint` fallback in
 * AnimatedWeatherSky.css — keep the two in step.
 */
export const SKY_FOG_COLOR = '#e2e8f0';
const SKY_FOG_RGB = parseHex(SKY_FOG_COLOR)!;

/**
 * What the fog is drawn at, per phase. See the header above for where these
 * come from; they are measured against the contrast sweep rather than chosen.
 *
 * THE THREE LIT PHASES TAKE THE CEILING. NIGHT DOES NOT, and the difference is
 * the point rather than an inconsistency. Dawn, day and dusk are
 * contrast-starved — the fog there is as much as the sky can carry and still
 * clear AA, so the measured ceiling IS the design. Night was never starved:
 * 0.18 measured 5.96:1 before any of this and sits at 40% of its own 0.300
 * ceiling. Raising it to that ceiling because the headroom exists would make a
 * foggy night LIGHTER than the one that shipped — measured, mean sRGB 65 → 72
 * over the whole widget — which is engineering a phase that had nothing wrong
 * with it. So night keeps the value it was authored with.
 */
export const SKY_FOG_ALPHA: Readonly<Record<SkyPhase, number>> = {
  dawn: 0.108,
  day: 0.103,
  dusk: 0.117,
  night: 0.180,
};

/** Which skies draw fog at all. `motionPlan` takes its band count from here. */
const FOGGY: ReadonlySet<SkyCondition> = new Set<SkyCondition>(['foggy']);

/** The bands this condition draws — empty for the fourteen that draw none. */
export function skyFogBands(condition: SkyCondition): readonly FogBand[] {
  return FOGGY.has(condition) ? SKY_FOG_BANDS : [];
}

/**
 * The fog's alpha for one sky, which is both what the renderer paints and what
 * the sampler composites. Zero where no fog is drawn.
 */
export function skyFogAlpha(condition: SkyCondition, phase: SkyPhase): number {
  return FOGGY.has(condition) ? SKY_FOG_ALPHA[phase] : 0;
}

/**
 * The sky colour at a vertical position (0 = top, 1 = bottom), ignoring the
 * glow and the fog.
 *
 * `sampleSkyAt` is the one to measure contrast with — this is the bare vertical
 * gradient and scrim, and is kept for the tests that assert the gradient's own
 * shape.
 */
export function sampleSky(
  condition: SkyCondition,
  phase: SkyPhase,
  y: number,
  palette?: SkyStyle,
): [number, number, number] {
  const s = sampledSky(condition, phase, palette);
  return composite(baseSky(s, y), s.scrim, s.scrimAlpha * scrimRamp(y));
}

/** The vertical gradient at y, before anything is drawn over it. */
function baseSky(s: SampledSky, y: number): [number, number, number] {
  return y <= SKY_MID_STOP
    ? composite(s.top, s.mid, y / SKY_MID_STOP)
    : composite(s.mid, s.bottom, (y - SKY_MID_STOP) / (1 - SKY_MID_STOP));
}

/** How far into the scrim's ramp y is, 0 above SKY_SCRIM_START and 1 at the foot. */
function scrimRamp(y: number): number {
  return clamp(0, 1, (y - SKY_SCRIM_START) / (1 - SKY_SCRIM_START));
}

/**
 * The sky colour at a point (x, y as fractions of the box), including the fog
 * and the glow, the way CSS paints it: each glow stop's alpha falls linearly to
 * 0 at its `fade` fraction of its own ellipse radius, composited over the base
 * and the scrim in paint order — the halo first, then the tight core over it,
 * which is how the pair gets brighter in the middle than either stop alone.
 *
 * THE FOG GOES UNDER THE SCRIM because that is where it is painted: the scrim
 * is the last layer in SkyBackdrop, over the clouds, the fog and the particles.
 * The glow keeps the position the shipped model gave it — over the scrim rather
 * than under it — which is not the paint order but is the conservative side of
 * it in both scrim directions, and moving it would shift all sixty skies'
 * numbers for reasons that have nothing to do with fog.
 */
export function sampleSkyAt(
  condition: SkyCondition,
  phase: SkyPhase,
  x: number,
  y: number,
  glow: GlowGeometry = SKY_GLOW,
  palette?: SkyStyle,
): [number, number, number] {
  const s = sampledSky(condition, phase, palette);
  let out = baseSky(s, y);
  const fog = skyFogAlpha(condition, phase);
  if (fog > 0) out = composite(out, s.fog, fog);
  out = composite(out, s.scrim, s.scrimAlpha * scrimRamp(y));
  // Painted back to front: `glowStops` is in CSS background order (first on
  // top), so composite it in reverse.
  for (const stop of glowStops(glow).slice().reverse()) {
    const d = Math.hypot((x - glow.cx) / stop.rx, (y - glow.cy) / stop.ry);
    const a = d < stop.fade ? s.glowAlpha * (1 - d / stop.fade) : 0;
    if (a > 0) out = composite(out, s.glow, a);
  }
  return out;
}

// ── Clouds ──────────────────────────────────────────────────────────────────

/**
 * What the three cloud depths are painted in.
 *
 * Bill's "different opacity to each" is the parts overlapping (see
 * CLOUD_PART_ALPHA in motion.ts); this is the other half of the depth cue — far
 * clouds take more of the sky's own colour, so they recede in HUE as well as in
 * size and speed. The reference does the same thing with three CSS variables
 * (`--awc-cloud-far` / `-mid` / `-near`) fed from its sky palette.
 *
 * Deriving it from `phaseSky` rather than from constants is what makes a cloud
 * belong to the sky it is in: at dusk the far clouds go violet with the sky
 * above them, and at night the whole set comes down without a second table.
 */
export interface CloudTint {
  /** "r, g, b", ready for rgba() with a part alpha. */
  rgb: string;
  /** The whole cloud's opacity at this depth and phase. */
  alpha: number;
}

export function cloudTints(
  condition: SkyCondition,
  phase: SkyPhase,
  depths: readonly { alpha: number; tintMix: number }[],
  nightScale: number,
  palette?: SkyStyle,
): CloudTint[] {
  const p = phaseSky(condition, phase, palette);
  // A near-white of the sky's own hue, not pure white: a neutral cloud on a
  // deep azure sky reads as a hole in it.
  const lit: Oklch = [0.965, Math.min(0.016, p.top[1] * 0.5), p.top[2]];
  const night = phase === 'night' || condition === 'clear-night';
  return depths.map(d => ({
    rgb: oklchToSrgb(mixOklch(lit, p.top, d.tintMix)).map(toByte).join(', '),
    alpha: Number((d.alpha * (night ? nightScale : 1)).toFixed(3)),
  }));
}

/**
 * The sky's phase from the sun: night below -6° (civil twilight), dawn or dusk
 * within 6° of the horizon, day above.
 */
export function skyPhaseFromSun(
  elevation: number | null | undefined,
  rising: boolean,
  aboveHorizon: boolean,
): SkyPhase {
  if (elevation === null || elevation === undefined || !Number.isFinite(elevation)) {
    return aboveHorizon ? 'day' : 'night';
  }
  if (elevation < -6) return 'night';
  if (elevation < 6) return rising ? 'dawn' : 'dusk';
  return 'day';
}

/**
 * The one curve for everything that follows the time of day: the sky cross-fade
 * when the condition or the phase changes. Symmetric (sine in-out), because a
 * dissolve has no reason to front-load.
 */
export const SKY_DISSOLVE_SEC = 3.2;
export const SKY_DISSOLVE_EASE: [number, number, number, number] = [0.37, 0, 0.63, 1];
