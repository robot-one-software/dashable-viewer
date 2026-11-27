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
  'foggy':         { top: [0.44, 0.014, 212], mid: [0.48, 0.013, 214], bottom: [0.53, 0.012, 218], glow: [0.88, 0.010, 210], glowAlpha: 0.30, overcast: 0.9 },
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

function phaseSky(condition: SkyCondition, phase: SkyPhase, paletteId?: SkyPaletteId): PhasedSky {
  const base = phaseSkyAuthored(condition, phase);
  const palette = skyPalette(paletteId);
  if (palette.id === 'vivid') return base;
  return {
    top: paletteStop(base.top, palette),
    mid: paletteStop(base.mid, palette),
    bottom: paletteStop(base.bottom, palette),
    // The glow keeps its own hue and is only scaled: it is a light source, and
    // remapping its lightness into the sky's band would turn it into sky.
    glow: [base.glow[0], base.glow[1] * palette.chroma, base.glow[2]],
    glowAlpha: base.glowAlpha * palette.glowAlpha,
    scrimAlpha: base.scrimAlpha,
  };
}

function phaseSkyAuthored(condition: SkyCondition, phase: SkyPhase): PhasedSky {
  const s = SKIES[condition];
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
 * than greys — or very light, on a palette whose text is dark.
 *
 * The scrim exists to push the lower sky AWAY from the text colour, which is
 * the same job in both directions. A dark scrim under dark text would be the
 * one place a light palette actively worked against itself.
 */
function scrimColor(top: Oklch, paletteId?: SkyPaletteId): Oklch {
  const palette = skyPalette(paletteId);
  return palette.scrim === 'lighten'
    ? [0.99, Math.min(0.02, top[1] * 0.3), top[2]]
    : [0.16, Math.min(0.04, top[1] * 0.6), top[2]];
}

export function skyColors(condition: SkyCondition, phase: SkyPhase, palette?: SkyPaletteId): SkyColors {
  const p = phaseSky(condition, phase, palette);
  return {
    top: toHex(oklchToSrgb(p.top)),
    mid: toHex(oklchToSrgb(p.mid)),
    bottom: toHex(oklchToSrgb(p.bottom)),
    glow: toRgba(oklchToSrgb(p.glow), p.glowAlpha),
    scrim: toRgba(oklchToSrgb(scrimColor(p.top, palette)), p.scrimAlpha),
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
  /** Text, and whether the scrim darkens the lower sky or lightens it. */
  text: Oklch;
  scrim: 'darken' | 'lighten';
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
    // Near-black with the same whisper of cool tint the white has.
    text: [0.26, 0.012, 250],
    scrim: 'lighten',
  },
];

export const DEFAULT_SKY_PALETTE: SkyPaletteId = 'vivid';

export function skyPalette(id: SkyPaletteId | undefined | null): SkyPalette {
  return SKY_PALETTES.find(p => p.id === id) ?? SKY_PALETTES[0];
}

/** The text colour a palette reads its readouts in. */
export function skyTextHex(id: SkyPaletteId | undefined | null): string {
  return toHex(oklchToSrgb(skyPalette(id).text));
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

function parseRgba(rgba: string): { rgb: [number, number, number]; alpha: number } {
  const [r, g, b, a] = (rgba.match(/[\d.]+/g) || []).map(Number);
  return { rgb: [r / 255, g / 255, b / 255], alpha: a ?? 1 };
}

/**
 * The sky colour at a vertical position (0 = top, 1 = bottom), ignoring the
 * glow.
 */
export function sampleSky(
  condition: SkyCondition,
  phase: SkyPhase,
  y: number,
  palette?: SkyPaletteId,
): [number, number, number] {
  const p = phaseSky(condition, phase, palette);
  const top = oklchToSrgb(p.top);
  const mid = oklchToSrgb(p.mid);
  const bottom = oklchToSrgb(p.bottom);
  const base = y <= SKY_MID_STOP
    ? composite(top, mid, y / SKY_MID_STOP)
    : composite(mid, bottom, (y - SKY_MID_STOP) / (1 - SKY_MID_STOP));
  const scrimT = clamp(0, 1, (y - SKY_SCRIM_START) / (1 - SKY_SCRIM_START));
  return composite(base, oklchToSrgb(scrimColor(p.top, palette)), p.scrimAlpha * scrimT);
}

/**
 * The sky colour at a point (x, y as fractions of the box), including the glow,
 * the way CSS paints it: each stop's alpha falls linearly to 0 at its `fade`
 * fraction of its own ellipse radius, composited over the base and the scrim in
 * paint order — the halo first, then the tight core over it, which is how the
 * pair gets brighter in the middle than either stop alone.
 */
export function sampleSkyAt(
  condition: SkyCondition,
  phase: SkyPhase,
  x: number,
  y: number,
  glow: GlowGeometry = SKY_GLOW,
  palette?: SkyPaletteId,
): [number, number, number] {
  let out = sampleSky(condition, phase, y, palette);
  const { rgb, alpha } = parseRgba(skyColors(condition, phase, palette).glow);
  // Painted back to front: `glowStops` is in CSS background order (first on
  // top), so composite it in reverse.
  for (const stop of glowStops(glow).slice().reverse()) {
    const d = Math.hypot((x - glow.cx) / stop.rx, (y - glow.cy) / stop.ry);
    const a = d < stop.fade ? alpha * (1 - d / stop.fade) : 0;
    if (a > 0) out = composite(out, rgb, a);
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
  palette?: SkyPaletteId,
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
