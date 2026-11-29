// The sun and the moon: where they sit, and what shape the moon is.
//
// ─────────────────────────────────────────────────────────────────────────────
// Portions of this file are derived from ha-ani-weather-card (`src/fc-css.ts`),
// Copyright (c) 2025 Animated Weather Card, MIT licensed.
// https://github.com/alexsto1an/ha-ani-weather-card
//
// What is ported is the TWO-STOP BLOOM around the light source: a tight core
// inside a wide halo at one origin, flat out to the rim before it falls away,
// which is what reads as light rather than as a wash. The reference's own form
// of it is `fc-css.ts:301` — 30%x34% inside 52%x56% at 94%, -12% — and it lives
// here as BLOOM_SCALE / BLOOM_ALPHA / BLOOM_PULSE around the disc, and as
// `glowStops` / SKY_GLOW in sky.ts for the sky behind it. The reference's other
// idea this rests on is putting the bloom in the SKY, away from the text; see
// BLOOM_SCALE for why that is the binding constraint here.
//
// What is NOT ported is any of the numbers: the reach, the alpha and the pulse
// are each measured against Dashable's own contrast sweep, and the comment
// beside each one says what forced it. The disc itself — the position model,
// the moon phase and the cloud dimming — is Dashable's own.
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE in
// both robot-one-software/dashable-ha-panel and robot-one-software/dashable-viewer,
// since the viewer bundle carries it. `npm run check:attribution` fails if that
// entry is not there, so this pointer cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
//
// Bill asked for this after seeing the first build: "are we showing the sun
// condition and position? Would be great if the current conditions showed the
// sun and moon state (full/crescent etc) positioned in the sky". Until now the
// sky had a diffuse glow standing in for the light source and no disc at all.
//
// Three decisions worth stating, because each is a trade rather than a fact:
//
//   1. THE POSITION IS A REPRESENTATION, NOT A PROJECTION. Elevation drives the
//      height honestly — overhead at noon, on the horizon at dusk. Azimuth
//      drives the horizontal position, but compressed into the middle ~84% of
//      the box with south at the centre, so the disc never leaves the widget
//      and never sits under the temperature's left edge. A true projection
//      would need the viewer's facing and a field of view, neither of which a
//      dashboard has.
//   2. THE MOON PHASE IS COMPUTED, NOT REQUIRED. Home Assistant's Moon
//      integration is optional and plenty of installs do not have it, so the
//      phase comes from the date by default and a `sensor.moon_phase` override
//      is read when one is configured. Both land on the same 0-1 fraction.
//   3. THE DISC IS DIMMED BY CLOUD. A sun blazing through an overcast sky is
//      wrong, and — more practically — the contrast guarantee is measured with
//      the disc composited in, so an undimmed disc behind the readouts is a
//      test failure rather than a judgement call.
//
// Plain TypeScript, no React and no `@/` alias, so `npm run test:unit` loads it.

import type { SkyCondition } from './sky.ts';

export type MoonPhaseName =
  | 'new' | 'waxing-crescent' | 'first-quarter' | 'waxing-gibbous'
  | 'full' | 'waning-gibbous' | 'last-quarter' | 'waning-crescent';

export const MOON_PHASE_LABELS: Readonly<Record<MoonPhaseName, string>> = {
  'new': 'New moon',
  'waxing-crescent': 'Waxing crescent',
  'first-quarter': 'First quarter',
  'waxing-gibbous': 'Waxing gibbous',
  'full': 'Full moon',
  'waning-gibbous': 'Waning gibbous',
  'last-quarter': 'Last quarter',
  'waning-crescent': 'Waning crescent',
};

/** Home Assistant's `sensor.moon_phase` states, to the middle of each phase. */
const HA_MOON_STATES: Readonly<Record<string, number>> = {
  new_moon: 0,
  waxing_crescent: 0.125,
  first_quarter: 0.25,
  waxing_gibbous: 0.375,
  full_moon: 0.5,
  waning_gibbous: 0.625,
  last_quarter: 0.75,
  waning_crescent: 0.875,
};

/** A known new moon, and the mean synodic month. */
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);
const SYNODIC_MONTH_MS = 29.530588853 * 24 * 60 * 60 * 1000;

/**
 * The moon's phase as a fraction of the cycle: 0 and 1 are new, 0.5 is full,
 * 0.25 is first quarter (waxing), 0.75 is last quarter (waning).
 *
 * A mean-synodic approximation, good to within a few hours — which is far
 * inside the resolution of "is that a crescent or a gibbous moon" and needs no
 * ephemeris. It is deliberately NOT corrected for the moon's elliptical orbit:
 * that costs a page of maths to move a drawn crescent by less than a pixel.
 */
export function moonPhaseFraction(at: Date | number = Date.now()): number {
  const ms = typeof at === 'number' ? at : at.getTime();
  if (!Number.isFinite(ms)) return 0;
  const elapsed = (ms - KNOWN_NEW_MOON_MS) % SYNODIC_MONTH_MS;
  const positive = elapsed < 0 ? elapsed + SYNODIC_MONTH_MS : elapsed;
  return positive / SYNODIC_MONTH_MS;
}

/** The named phase for a fraction. The four exact points get narrow bands. */
export function moonPhaseName(fraction: number): MoonPhaseName {
  const f = ((fraction % 1) + 1) % 1;
  // The quarters are moments, not periods, so each gets a window — and the
  // window has to be at least a day wide in each direction or the name is
  // unreachable in practice. At 1/32 (0.92 days) a dashboard sampling the
  // phase once a day could step straight over "first quarter" and never show
  // it; 1/24 is 1.23 days either side, which also matches how the terms are
  // used — a quarter moon is a night, not an instant.
  const w = 1 / 24;
  if (f < w || f >= 1 - w) return 'new';
  if (Math.abs(f - 0.25) < w) return 'first-quarter';
  if (Math.abs(f - 0.5) < w) return 'full';
  if (Math.abs(f - 0.75) < w) return 'last-quarter';
  if (f < 0.25) return 'waxing-crescent';
  if (f < 0.5) return 'waxing-gibbous';
  if (f < 0.75) return 'waning-gibbous';
  return 'waning-crescent';
}

/**
 * A `sensor.moon_phase` state as a fraction, or null when it is not one of
 * Home Assistant's eight. Null means "fall back to the computed phase" rather
 * than "no moon" — an unavailable sensor must not blank the sky.
 */
export function moonPhaseFromHaState(state: string | undefined | null): number | null {
  if (typeof state !== 'string') return null;
  const key = state.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return key in HA_MOON_STATES ? HA_MOON_STATES[key] : null;
}

/** Lit fraction of the disc, 0 at new and 1 at full. For the label and the alpha. */
export function moonIllumination(fraction: number): number {
  const f = ((fraction % 1) + 1) % 1;
  return (1 - Math.cos(2 * Math.PI * f)) / 2;
}

/**
 * How to draw the terminator.
 *
 * A moon is drawn as a lit disc with a shadow disc offset across it. `offset`
 * is how far the shadow's centre sits from the moon's, in radii: 0 covers the
 * disc exactly (new moon) and 2 clears it entirely (full). `waxing` says which
 * side the shadow comes from — the lit limb is on the right while waxing in the
 * northern hemisphere, which is the convention every weather app uses.
 *
 * At the quarters the terminator is a straight line, which two circles cannot
 * draw; `straight` says so and the renderer uses a half-disc instead.
 */
export interface MoonGeometry {
  /** 0-1; the drawn brightness of the lit part. */
  illumination: number;
  /** Shadow-circle offset in radii, 0-2. */
  offset: number;
  waxing: boolean;
  straight: boolean;
  name: MoonPhaseName;
}

/**
 * Where the shadow circle's centre goes, in pixels from the moon's centre.
 *
 * THIS IS THE FUNCTION THE RENDERER MUST USE, and it exists because the first
 * version did the arithmetic inline and got it wrong in the way that is
 * hardest to see: it placed the shadow at `(offset - 1) * r`, which at a full
 * moon (offset 2) sits one radius away and cuts the disc clean in half. The
 * screenshot showed a tidy, plausible crescent on a night the moon was 98.9%
 * lit, and nothing looked broken.
 *
 * The geometry: two circles of equal radius `r`, centres `d` apart. At d = 0
 * the shadow covers the disc exactly — new moon. At d = 2r it is tangent and
 * covers nothing — full. So d = 2r x illumination, and the sign puts the
 * shadow on the side away from the sun: left while waxing, so the lit limb is
 * on the right.
 *
 * `moonGeometry` alone could not have caught that bug — its numbers were
 * right. Pinning the DRAWN offset is what closes the gap, the same way
 * `discContribution` is shared with the contrast sweep.
 */
export function moonShadowOffset(geometry: MoonGeometry, radius: number): number {
  return (geometry.waxing ? -1 : 1) * geometry.offset * radius;
}

export function moonGeometry(fraction: number): MoonGeometry {
  const f = ((fraction % 1) + 1) % 1;
  const illumination = moonIllumination(f);
  const waxing = f < 0.5;
  // The shadow clears the disc as illumination goes 0 → 1.
  const offset = 2 * illumination;
  return {
    illumination,
    offset,
    waxing,
    straight: Math.abs(illumination - 0.5) < 0.02,
    name: moonPhaseName(f),
  };
}

// ── Where it sits ───────────────────────────────────────────────────────────

/**
 * The band the disc is allowed to occupy, as fractions of the box.
 *
 * `yHorizon` is where elevation 0 lands and `yZenith` where elevation 90 does.
 *
 * THE X SPAN IS THE UPPER RIGHT, NOT THE WHOLE SKY, and that is a measured
 * decision rather than a cautious one. The first draft swept azimuth across
 * 0.30–0.92 — most of the box — and the contrast sweep came back at **1.12:1**
 * where the sun crossed behind the temperature. White text on a sun is not a
 * tuning problem: dimming the disc far enough to fix it leaves nothing to look
 * at. So the light source keeps the region the layout already reserves for it
 * (the same corner the glow has always occupied, which `textRegions` is drawn
 * to avoid), and azimuth is compressed into it.
 *
 * What survives of "positioned in the sky" is the half that actually reads:
 * ELEVATION IS HONEST. The disc is overhead at noon, low at dusk, and gone
 * below the horizon — and it tracks east-to-west across the band as the day
 * goes. What is given up is the true horizontal sweep, which a dashboard
 * cannot project anyway without knowing which way the screen faces.
 *
 * THESE NUMBERS WERE SEARCHED, NOT CHOSEN. A sweep over xMin x radius x halo
 * found that at xMin 0.70 with a 1.7x halo the disc stops being the binding
 * constraint at all — the worst contrast anywhere becomes 4.54:1, which is the
 * PALETTE's own floor and not the sun's. So the disc here is the largest and
 * brightest one the readability guarantee allows, rather than the smallest one
 * that squeaked past: at 0.66 the same halo gave 3.31:1, and shrinking the disc
 * instead only reached 4.23:1. Moving it was worth more than dimming it.
 */
export const CELESTIAL_BAND = {
  xMin: 0.70,
  xMax: 0.93,
  yZenith: 0.07,
  yHorizon: 0.42,
  /** Disc radius as a fraction of the box's smaller side. */
  radius: 0.085,
} as const;

export interface CelestialInput {
  /** Degrees above the horizon; negative is below it. */
  elevation: number | null | undefined;
  /** Degrees clockwise from north. 180 is due south. */
  azimuth: number | null | undefined;
  /** Falls back to this when elevation is unreadable. */
  aboveHorizon: boolean;
}

export interface CelestialPlacement {
  /** Centre, as fractions of the box. */
  x: number;
  y: number;
  /** False when the body is below the horizon and should not be drawn. */
  visible: boolean;
  /** 0 at the horizon, 1 at the zenith — used to warm the disc at low angles. */
  height: number;
}

const clamp = (min: number, max: number, v: number) => Math.min(max, Math.max(min, v));

/**
 * Is there room for a disc at all?
 *
 * In a strip — a short, wide box — there is no sky: the readouts run the whole
 * width and the disc would be 10 px across behind them. The sweep agrees, so
 * this is the renderer's and the test's shared answer rather than two.
 */
export function celestialFitsLayout(mode: 'stack' | 'strip'): boolean {
  return mode === 'stack';
}

/**
 * Place a body from its elevation and azimuth.
 *
 * With no azimuth at all — some sun entities do not report one — it sits at the
 * centre of the span rather than jumping to an edge, which is the least wrong
 * answer and is stable rather than flickering.
 */
export function celestialPlacement(input: CelestialInput): CelestialPlacement {
  const elevation = typeof input.elevation === 'number' && Number.isFinite(input.elevation)
    ? input.elevation
    : (input.aboveHorizon ? 20 : -20);
  const azimuth = typeof input.azimuth === 'number' && Number.isFinite(input.azimuth)
    ? ((input.azimuth % 360) + 360) % 360
    : 180;

  // South at the centre; east to the left, west to the right, so the sun
  // crosses the way it does when you face south to watch it.
  const fromSouth = clamp(-1, 1, (azimuth - 180) / 180);
  const mid = (CELESTIAL_BAND.xMin + CELESTIAL_BAND.xMax) / 2;
  const half = (CELESTIAL_BAND.xMax - CELESTIAL_BAND.xMin) / 2;
  const x = mid + fromSouth * half;

  const height = clamp(0, 1, elevation / 90);
  const y = CELESTIAL_BAND.yHorizon - height * (CELESTIAL_BAND.yHorizon - CELESTIAL_BAND.yZenith);

  return { x, y, visible: elevation > -2, height };
}

// ── How bright it is ────────────────────────────────────────────────────────

/**
 * How much of the disc survives the weather, 0-1.
 *
 * Two jobs. The obvious one is that a sun blazing out of a thunderstorm looks
 * wrong. The load-bearing one is the contrast guarantee: the sweep in
 * tests/unit/animatedWeatherSky.test.ts composites the disc at every position
 * it can reach, so a disc that stayed bright under cloud would fail the test
 * rather than merely look odd.
 */
const CONDITION_VISIBILITY: Readonly<Record<SkyCondition, number>> = {
  'sunny': 1,
  'clear-night': 1,
  'partly-cloudy': 0.8,
  'windy': 0.85,
  'cloudy': 0.3,
  'foggy': 0.22,
  'light-rain': 0.3,
  'rainy': 0.16,
  'pouring': 0.1,
  'stormy': 0.1,
  'snowy': 0.3,
  'snowy-rainy': 0.22,
  'sleety': 0.22,
  'snowy-stormy': 0.1,
  'sleety-stormy': 0.1,
};

export function celestialVisibility(condition: SkyCondition): number {
  return CONDITION_VISIBILITY[condition] ?? 0.5;
}

/**
 * Where the disc's internal gradient stops being flat and starts falling to the
 * rim. Below this fraction of the radius the disc is `core` exactly, which is
 * what keeps `discGeometry`'s flat-core model an UPPER BOUND on what is drawn —
 * see `coreRim`.
 */
export const DISC_CORE_STOP = 0.62;

// ── The bloom ───────────────────────────────────────────────────────────────
//
// Bill, on the first build's sun: *"The sun still needs work, I think it needs
// a little gradient or opacity past the edge of the sun, possibly even very
// slightly glow with a grow and shrink to it, just so I has a slight very
// slightly glow animation."*
//
// Both halves of that were missing for the same reason. The disc already had a
// halo, but it is an SVG radial gradient over a circle of `radius * haloScale`
// with the DISC DRAWN ON TOP — so the only part of it anyone ever saw was the
// annulus outside the rim, by which point its alpha had already fallen to
// `1 - 1/haloScale` of its peak. At haloScale 1.7 that is 41%, arriving at the
// rim as a thin, weak ring with a hard step where the disc ends. There was a
// gradient; it just spent most of itself underneath the thing it was meant to
// surround.
//
// So the bloom is its own layer, in the sky, under the disc, and it is a DIV
// rather than more SVG. That is what buys the second half: a `transform` /
// `opacity` keyframe on a div is a compositor animation and needs no
// `transform-box: fill-box`, which is the SVG quirk that would otherwise have
// made the pulse a per-frame main-thread cost on exactly the old WebViews this
// widget exists for.

/**
 * How far past the disc the bloom reaches, as a multiple of its radius.
 *
 * MEASURED, NOT CHOSEN, and the number is forced rather than tuned. The disc's
 * band starts at x = 0.70 (CELESTIAL_BAND.xMin) and the temperature block's
 * text region ends at x = 0.55, so there is a gap of 0.15 of the box between
 * the leftmost the disc can sit and the nearest text. At a disc radius of
 * 0.085 that gap is 1.76 radii, and a bloom wider than it is drawn over a
 * readout.
 *
 * The sweep agrees exactly, which is the useful part — at an effective reach
 * (this value times the top of the pulse) of 1.76 radii or less the worst
 * contrast anywhere is 4.509:1 AT ANY ALPHA, because the bloom never reaches a
 * sample point; at 1.8 it is 4.500 and at 2.0 it is 4.40 and falling. So the
 * alpha below is free and the reach is not, which is the opposite of what it
 * looked like before the measurement.
 *
 * 1.62 x 1.06 = 1.72 radii, inside the gap with room for the pulse.
 *
 * THIS IS THE SAME WALL the first build hit. The issue's own warning was that
 * "a bigger or brighter disc is not available" and that the reference's trick
 * is to put the bloom in the SKY, away from the text — which `glowStops`
 * already does. What was actually missing past the disc's edge was not reach
 * but PROFILE: see BLOOM_ALPHA.
 */
export const BLOOM_SCALE = 1.62;
/**
 * The pulse: the bloom breathes between these two scales, and its opacity with
 * it. Slow — one breath every BLOOM_PERIOD_SEC — because Bill asked for "very
 * slightly", twice in one sentence.
 */
export const BLOOM_PULSE: readonly [number, number] = [0.94, 1.06];
export const BLOOM_PULSE_ALPHA: readonly [number, number] = [0.82, 1];
export const BLOOM_PERIOD_SEC = 7.5;
/**
 * The bloom's peak alpha, before the weather dims it.
 *
 * Unconstrained by the sweep — see BLOOM_SCALE for why the reach is the binding
 * quantity and this is not — so it is set to be seen.
 *
 * WHAT THIS ACTUALLY FIXES is the profile, not the size. The halo is an SVG
 * radial gradient falling from the CENTRE of a circle `haloScale` radii across,
 * with the disc painted on top: at haloScale 1.7 the only part anyone sees
 * starts at 1 - 1/1.7 = 41% of its peak and falls from there, so the light
 * arrives at the rim already more than half spent. That is why it read as a
 * thin ring with a hard step rather than as a glow.
 *
 * The bloom is flat out to the rim and only then falls away, so it adds its
 * full strength exactly where the halo has least — the annulus just outside the
 * disc. Same reach, roughly double the light past the edge, and it is the layer
 * that breathes.
 */
export const BLOOM_ALPHA = 0.3;

/** The disc's colours, which warm as it approaches the horizon. */
export interface DiscPaint {
  /** Core colour: the flat, brightest middle. */
  core: string;
  /**
   * The disc's own rim, which the core falls to over its outer edge.
   *
   * Bill: "the sun has more of a gradient and glow to it than ours". Most of
   * that is the sky's two-stop bloom (see glowStops), but a flat-filled circle
   * is still a flat-filled circle, and this is the other half.
   *
   * IT MUST NEVER BE BRIGHTER THAN `core`. The contrast sweep models the disc
   * as uniformly `core` (`discGeometry` → `discContribution`), so a rim darker
   * than the core makes the model a bound on the real thing rather than a
   * description of it. A brighter rim would make the sweep measure a disc
   * nobody draws, in the forgiving direction, which is the one direction a
   * readability guarantee must not fail in — hence the assertion in
   * tests/unit/animatedWeatherCelestial.test.ts.
   */
  coreRim: string;
  /** Halo colour, already carrying its own alpha. */
  halo: string;
  /**
   * The wide bloom past the disc, already carrying its PEAK alpha — the value
   * at the top of the pulse, which is what `discGeometry` hands the contrast
   * sweep. Modelling the trough would measure a light that exists for half of
   * every 7.5 seconds, which is not a readability guarantee.
   */
  bloom: string;
  /** Overall opacity after the weather has had its say. */
  opacity: number;
  /** Halo radius as a multiple of the disc radius. */
  haloScale: number;
  /** False under heavy cloud: draw a bloom with no rim. */
  edged: boolean;
}

/**
 * Below this, the disc loses its edge and becomes a bloom.
 *
 * Through thin cloud you see the sun's disc; through a rainstorm you see a
 * brighter patch of sky and no edge at all. Drawing a hard-rimmed circle at
 * 16% opacity gets that exactly wrong — it reads as a grey smudge on the
 * widget rather than as the sun, which is what the first build did on every
 * rainy sky.
 */
const DISC_EDGE_VISIBILITY = 0.35;

/**
 * The halo's reach, as a multiple of the disc radius, with and without a rim.
 *
 * Named because CELESTIAL_MAX_REACH is derived from the larger of the two, and
 * an inline literal there would silently stop bounding the real halo the first
 * time either of these moved.
 */
const HALO_SCALE_EDGED = 1.7;
const HALO_SCALE_SOFT = 2.4;
export const HALO_SCALE_MAX = Math.max(HALO_SCALE_EDGED, HALO_SCALE_SOFT);

/**
 * The sun's colour at the zenith, which the warm shift below works down from.
 *
 * Held as a constant because a custom sun colour replaces it, and the warm
 * shift is then expressed as a RATIO of these numbers rather than as the
 * absolute `-52` / `-132` it used to be. That is what lets any chosen colour
 * keep "low sun is warmer than high sun" instead of only this one.
 */
export const SUN_CORE_RGB: readonly [number, number, number] = [255, 248, 222];
/** How far the green and blue channels fall at the horizon, as a fraction. */
const SUN_WARM_FALL: readonly [number, number, number] = [0, 52 / 248, 132 / 222];

export function sunPaint(
  placement: CelestialPlacement,
  condition: SkyCondition,
  /** A user-chosen sun colour as sRGB 0-1; the authored one when absent. */
  custom?: readonly [number, number, number] | null,
): DiscPaint {
  const visibility = celestialVisibility(condition);
  // Low sun is amber, high sun is near-white. `height` is 0 at the horizon.
  const warm = 1 - placement.height;
  const base = custom
    ? ([custom[0] * 255, custom[1] * 255, custom[2] * 255] as const)
    : SUN_CORE_RGB;
  const r = Math.round(base[0] * (1 - SUN_WARM_FALL[0] * warm));
  const g = Math.round(base[1] * (1 - SUN_WARM_FALL[1] * warm));
  const b = Math.round(base[2] * (1 - SUN_WARM_FALL[2] * warm));
  const edged = visibility >= DISC_EDGE_VISIBILITY;
  return {
    core: `rgb(${r}, ${g}, ${b})`,
    // The rim keeps the red and loses the green and blue: a deeper amber at the
    // edge of the same light, and unambiguously darker than the core.
    coreRim: `rgb(${r}, ${Math.round(g * 0.9)}, ${Math.round(b * 0.66)})`,
    // With no edge the bloom carries the whole thing, so it is lifted — a
    // halo tuned to sit beside a bright core is invisible on its own.
    halo: `rgba(${r}, ${g}, ${b}, ${((edged ? 0.34 : 0.75) * visibility).toFixed(3)})`,
    bloom: `rgba(${r}, ${g}, ${b}, ${(BLOOM_ALPHA * visibility).toFixed(3)})`,
    opacity: Number(((edged ? 0.92 : 1) * visibility).toFixed(3)),
    haloScale: edged ? HALO_SCALE_EDGED : HALO_SCALE_SOFT,
    edged,
  };
}

export function moonPaint(geometry: MoonGeometry, condition: SkyCondition): DiscPaint {
  const visibility = celestialVisibility(condition);
  // A new moon is not drawn as a black hole in the sky; it fades out instead.
  const lit = 0.25 + 0.75 * geometry.illumination;
  const edged = visibility >= DISC_EDGE_VISIBILITY;
  return {
    core: 'rgb(238, 240, 246)',
    // Limb darkening, which is the one gradient a moon actually has.
    coreRim: 'rgb(204, 209, 222)',
    halo: `rgba(226, 232, 245, ${((edged ? 0.2 : 0.6) * visibility * lit).toFixed(3)})`,
    bloom: `rgba(226, 232, 245, ${(BLOOM_ALPHA * 0.8 * visibility * lit).toFixed(3)})`,
    opacity: Number(((edged ? 0.9 : 1) * visibility * lit).toFixed(3)),
    haloScale: edged ? HALO_SCALE_EDGED : HALO_SCALE_SOFT,
    edged,
  };
}

// ── The sweep's view of where a body can be ─────────────────────────────────

/**
 * Every position the disc can reach, on the grid the readability sweep uses.
 *
 * ONE DEFINITION, read by three callers — the contrast test, the readability
 * derivation that picks the text colour, and the properties panel that prints
 * what a chosen colour measures. It lived inline in the test until POT-3231,
 * which was fine while the test was the only sweep; now that the panel quotes
 * a number back to the user, the renderer and the test enumerating different
 * suns would mean the panel reporting a sky nobody sees.
 */
export const CELESTIAL_SWEEP = { elevationStep: 10, azimuthStep: 20 } as const;

export function celestialSweepPlacements(): CelestialPlacement[] {
  const out: CelestialPlacement[] = [];
  for (let elevation = 0; elevation <= 90; elevation += CELESTIAL_SWEEP.elevationStep) {
    for (let azimuth = 0; azimuth < 360; azimuth += CELESTIAL_SWEEP.azimuthStep) {
      const placement = celestialPlacement({ elevation, azimuth, aboveHorizon: true });
      if (placement.visible) out.push(placement);
    }
  }
  return out;
}

/**
 * Box shapes the widget is actually used at. The disc is a circle in pixels,
 * so the aspect decides how far it reaches in box fractions — which is why the
 * sweep cannot pick one.
 */
export const CONTRAST_ASPECTS: readonly number[] = [420 / 300, 900 / 300, 300 / 420, 1];

/** The furthest any part of a disc can reach, in units of the smaller side. */
export const CELESTIAL_MAX_REACH =
  CELESTIAL_BAND.radius * Math.max(HALO_SCALE_MAX, BLOOM_SCALE * BLOOM_PULSE[1]);

// ── What it does to the sky under it ────────────────────────────────────────

/**
 * The disc, as the contrast sweep has to see it.
 *
 * This exists so the renderer and the test cannot disagree about where the
 * light is. The sweep in tests/unit/animatedWeatherSky.test.ts composites this
 * over `sampleSkyAt` at every position the body can reach, so the readability
 * guarantee covers the sun and the moon rather than only the diffuse glow.
 * CelestialBody.tsx draws from exactly these numbers.
 */
export interface DiscGeometry {
  /** Centre, as fractions of the box. */
  x: number;
  y: number;
  /** Radius as a fraction of the box's SMALLER side. */
  radius: number;
  haloScale: number;
  coreAlpha: number;
  haloAlpha: number;
  /** The wide bloom, at the TOP of its pulse. See BLOOM_ALPHA. */
  bloomScale: number;
  bloomAlpha: number;
  /** sRGB 0-1. */
  core: [number, number, number];
  halo: [number, number, number];
  bloom: [number, number, number];
}

const parseRgb = (css: string): { rgb: [number, number, number]; alpha: number } => {
  const [r, g, b, a] = (css.match(/[\d.]+/g) || []).map(Number);
  return { rgb: [(r || 0) / 255, (g || 0) / 255, (b || 0) / 255], alpha: a === undefined ? 1 : a };
};

export function discGeometry(placement: CelestialPlacement, paint: DiscPaint): DiscGeometry {
  const core = parseRgb(paint.core);
  const halo = parseRgb(paint.halo);
  const bloom = parseRgb(paint.bloom);
  return {
    x: placement.x,
    y: placement.y,
    radius: CELESTIAL_BAND.radius,
    haloScale: paint.haloScale,
    bloomScale: BLOOM_SCALE * BLOOM_PULSE[1],
    // The pulse's PEAK, both in reach and in alpha. A guarantee measured at the
    // trough would be true for half of every 7.5 seconds.
    bloomAlpha: bloom.alpha * BLOOM_PULSE_ALPHA[1],
    bloom: bloom.rgb,
    // No rim means no solid core in the model either, or the sweep measures a
    // shape nobody draws — in the forgiving direction, which is the one that
    // matters for a readability guarantee.
    coreAlpha: paint.edged ? paint.opacity : 0,
    haloAlpha: halo.alpha * (paint.edged ? 1 : paint.opacity),
    core: core.rgb,
    halo: halo.rgb,
  };
}

/**
 * The disc's contribution at a point, as an alpha and a colour, the way the
 * browser paints it: a solid core out to `radius`, then a halo whose alpha
 * falls linearly to nothing at `radius * haloScale`.
 *
 * `aspect` is the box's width ÷ height. Without it a disc drawn as a circle in
 * pixels would be modelled as an ellipse in box fractions, and the sweep would
 * measure a shape nobody draws.
 */
export function discContribution(
  disc: DiscGeometry,
  x: number,
  y: number,
  aspect: number,
): { rgb: [number, number, number]; alpha: number } {
  // Work in units of the smaller side, which is what `radius` is expressed in.
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const [sx, sy] = safeAspect >= 1 ? [safeAspect, 1] : [1, 1 / safeAspect];
  const dx = (x - disc.x) * sx;
  const dy = (y - disc.y) * sy;
  const d = Math.hypot(dx, dy);
  const haloOuter = disc.radius * disc.haloScale;
  const bloomOuter = disc.radius * disc.bloomScale;
  if (d >= bloomOuter && d >= haloOuter) return { rgb: disc.halo, alpha: 0 };

  // THREE LAYERS, COMPOSITED IN PAINT ORDER, returned as one.
  //
  // The caller does `composite(sky, rgb, alpha)` once, so the three sources
  // have to be folded into a single equivalent layer first. Source-over is
  // associative, so folding bottom-up — bloom, then halo, then core — gives
  // exactly what the browser paints, and the result is a bound on it rather
  // than an approximation of it.
  //
  // The bloom goes UNDER, which is why it is drawn as its own element in the
  // sky rather than as another SVG stop inside the disc: see the BLOOM_SCALE
  // header for what that bought.
  let a = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  const over = (src: [number, number, number], sa: number): void => {
    if (sa <= 0) return;
    const na = sa + a * (1 - sa);
    if (na <= 0) return;
    r = (src[0] * sa + r * a * (1 - sa)) / na;
    g = (src[1] * sa + g * a * (1 - sa)) / na;
    b = (src[2] * sa + b * a * (1 - sa)) / na;
    a = na;
  };

  // The bloom: linear from its peak at the disc's rim to nothing at
  // `bloomScale` radii. Flat inside the rim, where the disc covers it anyway.
  if (d < bloomOuter) {
    const t = d <= disc.radius ? 1 : 1 - (d - disc.radius) / (bloomOuter - disc.radius);
    over(disc.bloom, disc.bloomAlpha * Math.max(0, t));
  }

  // The halo, then the disc itself. With no rim the halo runs all the way to
  // the centre, so its falloff starts at 0 rather than at the radius. The
  // `coreAlpha > 0` guard is load-bearing: without it, `d <= 0` is true at the
  // exact centre and the halo gets a transparent hole punched in the middle.
  const rimmed = disc.coreAlpha > 0;
  if (d < haloOuter) {
    const inner = rimmed ? disc.radius : 0;
    if (!(rimmed && d <= disc.radius)) {
      over(disc.halo, disc.haloAlpha * Math.max(0, 1 - (d - inner) / (haloOuter - inner)));
    }
  }
  if (rimmed && d <= disc.radius) over(disc.core, disc.coreAlpha);

  return { rgb: [r, g, b], alpha: a };
}
