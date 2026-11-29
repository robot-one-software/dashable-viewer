// What moves in front of the sky, and how much of it.
//
// The condition decides which layers exist and how dense they are; the live
// wind decides how fast they drift; the widget's own area scales the counts so
// a 200×120 box is not running the same 140 particles as a full-screen one.
//
// ─────────────────────────────────────────────────────────────────────────────
// Portions of this file are derived from ha-ani-weather-card,
// Copyright (c) 2025 Animated Weather Card, MIT licensed.
// https://github.com/alexsto1an/ha-ani-weather-card
//
// What is ported, and from where:
//
//   * the weather-condition classification (`src/utils.ts`, getWeatherClass)
//     and the readable condition names (`src/weather-data.ts`,
//     HA_CONDITION_NAMES), plus the unknown-bearing drift direction;
//   * the leaf palette, size range, twirl range and the three gust characters
//     (`src/gsap-effects.ts`, createGSAPLeaf) — LEAF_COLORS, LEAF_SIZE_PX,
//     LEAF_SPIN_DEG and the gusts in `leafGusts`;
//   * the cloud silhouette geometry and the three parallax depths
//     (`cloudShape()`) — CLOUD_ASPECT and CLOUD_PARTS are the reference's
//     70x26 body with its 44- and 35-unit puffs, and CLOUD_DEPTHS is its
//     far / mid / near idea with our own narrower speed spread;
//   * the rain splash and rebound geometry (`createSplash` / `createRebound`),
//     including RAIN_SPLASH_SHARE — see `splashAt`.
//
// What is NOT ported is the rendering. The reference drives DOM nodes with
// GSAP; everything here is particles in one canvas under one rAF loop, and the
// motion budget, the element caps, the gating and the area scaling below are
// Dashable's own. Where a number was re-derived rather than copied, the comment
// beside it says so.
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE in
// both robot-one-software/dashable-ha-panel and robot-one-software/dashable-viewer,
// since the viewer bundle carries it. `npm run check:attribution` fails if that
// entry is not there, so this pointer cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
//
// THE CAP. A wall tablet left on all day is the thing that breaks here, so the
// number of simultaneously moving elements is bounded by construction rather
// than by taste:
//
//   * at most MAX_PARTICLES (140) particles, all drawn by ONE canvas and ONE
//     requestAnimationFrame loop, whatever mix of rain / snow / sleet / stars /
//     wind / leaves the condition asks for;
//   * at most MAX_DOM_LAYERS (7) animated DOM nodes — 4 clouds, spread across
//     three parallax depths rather than added to them, 2 fog bands and 1
//     lightning flash — each animating `transform` and `opacity` only.
//
// So the enforced ceiling is 147 moving things at any size. `motionPlan`
// enforces the ceiling and tests/unit/animatedWeatherMotion.test.ts pins both
// numbers, so a recipe change that raises what a wall tablet animates has to say
// so in the test rather than slip through.
//
// Plain TypeScript: no React, no `@/` alias, so `npm run test:unit` loads it.

import type { LayoutMode } from './layout.ts';
import { skyFogBands, type SkyCondition, type SkyPhase } from './sky.ts';

/**
 * The slowest a cloud may cross the box.
 *
 * A ceiling on the PERIOD is a floor on the speed, and it is here because the
 * first build failed in exactly that direction: everything was within its
 * limits and the sky looked static. Motion that cannot be seen is cost without
 * benefit — it burns the same battery as motion that can.
 */
export const MIN_CLOUD_PERIOD_SEC = 9;
export const MAX_CLOUD_PERIOD_SEC = 22;

/** Hard ceilings. Breaching either of these is a bug, not a configuration. */
export const MAX_PARTICLES = 140;
export const MAX_CLOUDS = 4;
export const MAX_FOG_BANDS = 2;
export const MAX_DOM_LAYERS = MAX_CLOUDS + MAX_FOG_BANDS + 1; // + lightning

/** The box these densities are authored against (the default widget size). */
const REFERENCE_AREA = 420 * 300;

export type ParticleKind = 'rain' | 'snow' | 'sleet' | 'star' | 'windStreak' | 'leaf';

// ── Leaves ──────────────────────────────────────────────────────────────────
//
// Bill: "wind includes coloured leaves blowing and twirling in the air". We had
// none at all — wind was streaks and nothing else.
//
// The reference (`createGSAPLeaf` in `src/gsap-effects.ts`, MIT) gives each leaf
// its own DOM node and its own GSAP timeline. Ours are particles in the single
// canvas like everything else, which costs no nodes and no second rAF loop; the
// SHAPE, the palette, the twirl range and the three gust characters are the
// reference's and are what make the effect, so those are ported as constants.

/** Four greens into orange and red — the reference's own leaf palette. */
export const LEAF_COLORS = ['#27ae60', '#2ecc71', '#16a085', '#f39c12', '#e67e22', '#e74c3c'] as const;
/** Three alive at most. The whole effect is three particles. */
export const MAX_LEAVES = 3;
/** Leaf size in px at 1x, before the area scale. */
export const LEAF_SIZE_PX: readonly [number, number] = [6, 14];
/** Degrees of twirl across one crossing of the box. */
export const LEAF_SPIN_DEG: readonly [number, number] = [120, 300];

// ── Rain splashes and spill ─────────────────────────────────────────────────

/**
 * Share of drops that stop on the bottom edge and splash instead of falling
 * through. The reference's `RAIN_SPLASH_SHARE`, and the only number in this
 * group with a visible effect on density.
 */
export const RAIN_SPLASH_SHARE = 0.3;
/** How long one splash lives, seconds. */
export const SPLASH_SEC = 0.42;
/** How high the drop springs back off the edge, px. */
export const SPLASH_RISE_PX: readonly [number, number] = [10, 30];
/** How far a spilling drop falls past the bottom edge, px. */
export const SPILL_PX: readonly [number, number] = [60, 120];
/** The band below the widget a spilling drop may be drawn in. */
export const SPILL_BAND_PX = SPILL_PX[1];

// ── Snow settling on the bottom edge ────────────────────────────────────────
//
// Bill: *"can we have snow start to build up a little on the bottom of the
// widget, much like how the rain bounces while still allowing some to go
// beyond the widget."*
//
// The analogy is the right one and it carries the design: a share of the flakes
// stop at the edge the way a share of the drops splash there, and the rest
// carry on past it exactly as they do now. So this needs no new particles and
// no new layer — it is one number of accumulated depth, grown by the flakes
// that land and drawn as a drift along the bottom of the same canvas.
//
// The reference does it with a DOM element whose `height` it animates
// (`clearSnowAccumulation` in `gsap-effects.ts`), which is a layout-triggering
// property per frame and the one thing this widget's CSS header forbids.

/** Share of flakes that settle on the drift rather than falling through. */
export const SNOW_SETTLE_SHARE = 0.55;
/**
 * The deepest the drift gets, as a fraction of the box and in px.
 *
 * KEPT SHALLOW BY THE SECOND TIER, not by taste. The chips sit at y >= 0.60
 * and their last line lands within the 12px padding of the bottom edge, so a
 * drift of more than about 10px is behind a readout rather than under it. "A
 * little", which is what was asked for, is also the most that is available.
 */
export const SNOW_DEPTH_FRACTION = 0.035;
export const SNOW_DEPTH_MAX_PX = 10;
/**
 * Seconds of steady snow to go from bare to full, and from full to bare again
 * once it stops.
 *
 * FILLING HAS TO BE SLOW ENOUGH TO BE WEATHER AND FAST ENOUGH TO BE SEEN, and
 * the first attempt at 150 s was neither: a glance at the widget showed a
 * drift 2% deep and a minute later it was 3%, so nothing ever appeared to
 * happen. Melting is quicker than filling because a drift still sitting under
 * a sunny sky a minute after the snow stopped reads as a bug rather than as
 * slush.
 */
export const SNOW_FILL_SEC = 45;
export const SNOW_MELT_SEC = 18;
/**
 * How full the drift already is when a widget opens onto a snowing sky.
 *
 * It has notionally been snowing for a while before anyone looked, and a
 * dashboard that always starts from bare ground means the only people who ever
 * see a drift are the ones who stare at it for a minute. Only ever applied on
 * the FIRST mount — a weather change afterwards fills or melts from wherever
 * the drift already was, so nothing pops.
 */
export const SNOW_INITIAL_FILL = 0.5;

/** How deep the drift may get in a box this tall, px. */
export function snowDepthCapPx(height: number): number {
  return Math.max(0, Math.min(SNOW_DEPTH_MAX_PX, height * SNOW_DEPTH_FRACTION));
}

/**
 * One frame of one splash, as offsets from where the drop met the bottom edge.
 *
 * NEGATIVE Y IS UP, and that is the whole reason this lives here rather than
 * inside the canvas code: a splash is the only thing this widget draws that
 * moves AGAINST gravity, and that is the claim worth testing. It is tested in
 * tests/unit/animatedWeatherMotion.test.ts against this shape.
 *
 * WHY IT IS NOT TESTED IN THE BROWSER. The obvious browser check — the bottom
 * edge should look busier or stiller than the open sky — does not work, and the
 * measurements are worth recording so nobody spends the afternoon again.
 * Measured 2026-11-24 over 120 frames, 14 columns, a 14px band:
 *
 *   * DENSITY POINTS THE WRONG WAY. A splashing drop stops at the edge, so its
 *     streak no longer crosses the band. `pouring`: 238 lit px/frame at the
 *     edge against 296 in the open sky. Splashes make the edge quieter.
 *   * PERSISTENCE DOES NOT SEPARATE. Longest run of consecutive lit frames per
 *     column, `light-rain`: edge 27,25,13,13,11,… against sky 17,16,15,13,13,…
 *     A 32px streak falling through a 14px band keeps a column lit for several
 *     frames, and at any density there are enough drops that the two
 *     distributions overlap completely. The same at `rainy` (edge 40,30,28 vs
 *     sky 22,22,22) and `pouring` (edge 35,30,28 vs sky 62,34,33 — reversed).
 *
 * So the browser check asserts that the edge is drawn on and that nothing
 * errors, and the SHAPE is pinned here where it can be measured exactly.
 */
export interface SplashFrame {
  /** Droplet offset. The caller mirrors `dropDx` for the second droplet. */
  dropDx: number;
  dropDy: number;
  dropAlpha: number;
  /** The rebound streak: its leading point and the tail it drags behind it. */
  headX: number;
  headY: number;
  tailX: number;
  tailY: number;
  arcAlpha: number;
  arcWidth: number;
}

/** A splash's scratch record, allocated once per renderer and reused. */
export const emptySplashFrame = (): SplashFrame => ({
  dropDx: 0, dropDy: 0, dropAlpha: 0,
  headX: 0, headY: 0, tailX: 0, tailY: 0, arcAlpha: 0, arcWidth: 0,
});

const lerpTo = (lo: number, hi: number, t: number): number => lo + (hi - lo) * t;

/**
 * Where a splash's marks are at `t` seconds into it.
 *
 * Writes into `out` rather than returning a record, which is ugly and is the
 * price of this file's one real promise: nothing in the animation loop
 * allocates. `seed` and `seed2` are the drop's own two randoms, so a splash is
 * a pure function of the drop and the clock — the reference keeps a pool of 16
 * DOM dots and 8 SVG arcs and recycles them round-robin to get the same effect,
 * which on a canvas there is nothing to pool for.
 *
 * The shape is the reference's `createSplash` / `createRebound`: two droplets
 * thrown out sideways on a parabola, and the drop itself springing back up a
 * quadratic arc that peaks at `rise` above the edge and lands below it.
 */
export function splashAt(out: SplashFrame, t: number, seed: number, seed2: number, size: number): void {
  const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
  // The droplets: out and up, then down, on one parabola each. 4u(1-u) peaks
  // at 1 when u is 0.5 and is 0 at both ends, so a droplet starts and finishes
  // on the edge.
  const spread = lerpTo(6, 14, seed);
  const hop = lerpTo(4, 11, seed2);
  out.dropDx = spread * u;
  out.dropDy = -hop * 4 * u * (1 - u);
  out.dropAlpha = (1 - u) * 0.9;

  // The rebound: a short streak travelling along a quadratic from the edge,
  // peaking about `rise` above it and landing `fall` below. The control point
  // sits at twice the apex height, which is what makes the curve peak at
  // `rise` rather than at the control point.
  const reach = (seed2 < 0.5 ? -1 : 1) * lerpTo(10, 24, seed);
  const rise = lerpTo(SPLASH_RISE_PX[0], SPLASH_RISE_PX[1], seed2);
  const fall = lerpTo(6, 18, seed);
  const at = (v: number, axis: 'x' | 'y'): number => (
    axis === 'x'
      ? 2 * (1 - v) * v * reach + v * v * 2 * reach
      : 2 * (1 - v) * v * -2 * rise + v * v * fall
  );
  const tail = Math.max(0, u - 0.18);
  out.headX = at(u, 'x');
  out.headY = at(u, 'y');
  out.tailX = at(tail, 'x');
  out.tailY = at(tail, 'y');
  out.arcAlpha = (1 - u * u) * 0.85;
  out.arcWidth = Math.max(0.6, size * 0.8 * (1 - u));
}

// ── Clouds ──────────────────────────────────────────────────────────────────
//
// Bill: "clouds have a more defined look with different opacity to each, ours
// look more like fog." Both halves of that are a fair description of what we
// shipped: one soft-edged blob per band under a whole-element blur of
// `max(6px, height * 3.2%)` IS a fog recipe, and there was one depth.
//
// Three changes, all of them the reference's ideas:
//
//   1. A CLOUD IS PARTS, NOT A BLOB. A body plus two puffs, each translucent, so
//      a puff reads denser where it crosses the body. That overlap is what
//      "different opacity to each" actually is.
//   2. THE EDGE SURVIVES. Each part is solid out to `solidStop` of its radius
//      and only then falls away, with a per-depth blur of 0.75-2.5 px over the
//      top — against our old 6 px-plus. A silhouette with a readable edge.
//   3. THREE DEPTHS. Far clouds are smaller, fainter, slower, cooler and
//      blurrier; near ones crisp.
//
// WHERE WE DEPART FROM THE REFERENCE, and why:
//
//   * IT IS ONE NODE PER CLOUD, NOT THREE. The reference blurs each part with
//     its own canvas-generated alpha mask (`cloudPartMask`) on its own child
//     div. We get the same composition from THREE radial gradients in one
//     element's `background-image`, which overlap and composite source-over
//     exactly the same way — for a third of the nodes, no `toDataURL` at mount,
//     and no `-webkit-mask-image` dependency on the old WebViews this runs on.
//   * THE PARALLAX SPREAD IS NARROWER. The reference's speeds are 6/12/22 px/s,
//     a 3.7x spread, which at our box sizes puts the far layer close to still.
//     Bill's verdict on the first build was "the animations are very subtle",
//     so the far layer is 1.9x the near period rather than 3.7x.
//   * NO CLOUDS IN A STRIP. A short, wide box has no sky — the readouts run its
//     whole width. `celestialFitsLayout` already refuses the sun there for that
//     reason, and a defined cloud crossing the temperature is the same mistake
//     with a crisper edge. Fog, which is a wide low-alpha band, stays.

export interface CloudDepth {
  name: 'far' | 'mid' | 'near';
  /** The whole cloud's opacity. Parts are drawn at CLOUD_PART_ALPHA under it. */
  alpha: number;
  /** Size multiplier on the band's base width. */
  scale: number;
  /** px of blur over the composed parts. */
  blurPx: number;
  /** Multiplier on the base drift period: far clouds are slower. */
  periodScale: number;
  /** Fraction of each part's radius that stays solid before it falls away. */
  solidStop: number;
  /** How far the tint is mixed from near-white toward the sky: far is cooler. */
  tintMix: number;
  /**
   * Share of the recipe's cloud count this depth takes. The three sum to 1, so
   * three depths cost the SAME NUMBER OF NODES as the one band they replace —
   * see `cloudCounts`.
   */
  share: number;
}

export const CLOUD_DEPTHS: readonly CloudDepth[] = [
  { name: 'far',  alpha: 0.21, scale: 0.70, blurPx: 2.5,  periodScale: 1.9, solidStop: 0.66, tintMix: 0.42, share: 0.25 },
  { name: 'mid',  alpha: 0.36, scale: 0.90, blurPx: 1.5,  periodScale: 1.3, solidStop: 0.74, tintMix: 0.22, share: 0.25 },
  { name: 'near', alpha: 0.48, scale: 1.20, blurPx: 0.75, periodScale: 1.0, solidStop: 0.82, tintMix: 0.07, share: 0.5 },
];

/**
 * The alpha each of the three parts is drawn at, under the depth's own opacity.
 *
 * THIS NUMBER IS A READABILITY BUDGET, not a taste decision, and the budget has
 * to be spent against the right quantity — which is the part this comment got
 * wrong first time round and `animated-weather-rendered-contrast.mjs` caught.
 *
 * The first version compared the new cloud's PEAK composited alpha against the
 * 0.72 core of the single blob it replaced, found 0.618 < 0.72, and concluded
 * the clouds had got darker. That comparison is true and means nothing. The old
 * cloud was `radial-gradient(closest-side, rgba(…, 0.72), transparent 100%)` —
 * 0.72 at one point, falling to nothing at the edge, so its AREA MEAN is 0.24
 * (see `meanPartAlpha`, which is that integral) and 0.72 is a value almost none
 * of it had. The new parts are solid to `solidStop` of their radius, so a glyph
 * under one sees very nearly the nominal alpha. Comparing a peak against a peak
 * compared the one number the old recipe did not depend on.
 *
 * So the depth alphas above are set so that ONE part at its solid core matches
 * the old cloud's area mean — 0.48 x 0.55 = 0.264 nominal, which averages 0.219
 * against 0.240 at the near depth — and the test asserts that relationship on
 * the mean rather than on the peak. The overlap where a puff crosses the body is
 * brighter than that by construction, which is the effect Bill asked for; it is
 * a minority of the cloud's area rather than the field a readout sits on.
 *
 * Measured end to end with `animated-weather-rendered-contrast.mjs` against the
 * build this replaces: the temperature's background is a wash (worst anywhere
 * 1.56:1 against 1.57:1, individual skies within ±0.7 in both directions) and
 * the second tier is 1.1 to 4.3 points BETTER, because the clouds moved up out
 * of it. 12 of 26 cases clear their bar against 9 before.
 */
export const CLOUD_PART_ALPHA = 0.55;
/** What the old single-blob cloud used at its centre. */
export const LEGACY_CLOUD_CORE = { day: 0.72, night: 0.32 } as const;

/**
 * The area-mean alpha of one radial part: solid to `solidStop` of its radius,
 * then falling linearly to nothing at the edge.
 *
 * Closed form of the integral over the disc, which is worth having exactly
 * rather than approximately because it is the number the readability budget
 * above is spent against:
 *
 *     mean = alpha * ( s^2 + (1 - s)(1 + 2s) / 3 )
 *
 * At s = 1 it is `alpha` (a flat disc) and at s = 0 it is `alpha / 3`, which is
 * the OLD cloud — a gradient straight from the centre to the edge. That is why
 * one function covers both recipes and the comparison is like for like.
 */
export function meanPartAlpha(alpha: number, solidStop: number): number {
  const s = Math.min(1, Math.max(0, solidStop));
  return alpha * (s * s + ((1 - s) * (1 + 2 * s)) / 3);
}
/** Night skies take the clouds down with them. */
export const CLOUD_NIGHT_SCALE = 0.45;

/**
 * The cloud's own aspect: the reference's body is 70x26 units with puffs
 * reaching 22 units above it, so the composed silhouette is 70 x 48. The parts
 * are placed as background layers against exactly this box — see
 * CLOUD_PARTS, which the CSS and this geometry share.
 */
export const CLOUD_ASPECT = { w: 70, h: 48 } as const;

/**
 * The three parts, as fractions of the 70x48 box, in PAINT ORDER (first is on
 * top). Straight from `cloudShape()`: body 70x26 at the bottom, a 44-unit puff
 * up and left, a 35-unit puff up and right.
 */
export const CLOUD_PARTS: readonly { x: number; y: number; w: number; h: number }[] = [
  { x: 9 / 70,  y: 0,        w: 44 / 70, h: 44 / 48 }, // the big puff, on top
  { x: 26 / 70, y: 9 / 48,   w: 35 / 70, h: 35 / 48 }, // the small puff
  { x: 0,       y: 22 / 48,  w: 1,       h: 26 / 48 }, // the body, underneath
];

/**
 * CLOUD_PARTS as the `background-size` and `background-position` CSS wants.
 *
 * THE CONVERSION IS THE WHOLE POINT OF THIS FUNCTION, because the obvious
 * version of it is wrong and looks right. A `background-position` percentage is
 * NOT the layer's offset: CSS aligns X% of the image with X% of the container,
 * so the value is `offset / (100% - size)`. The big puff sits 12.86% from the
 * left and is 62.86% wide, which is a position of 34.6%, not 12.9% — and at
 * 12.9% it would simply be a slightly wrong-looking cloud rather than anything
 * that announces itself.
 *
 * This lives here, next to the geometry, so the renderer derives the CSS from
 * CLOUD_PARTS rather than the stylesheet carrying a second hand-computed copy
 * of the same six numbers.
 */
export function cloudPartBackground(): { size: string; position: string } {
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
  const free = (offset: number, extent: number) => (extent >= 1 ? 0 : offset / (1 - extent));
  return {
    size: CLOUD_PARTS.map(p => `${pct(p.w)} ${pct(p.h)}`).join(', '),
    position: CLOUD_PARTS.map(p => `${pct(free(p.x, p.w))} ${pct(free(p.y, p.h))}`).join(', '),
  };
}

/**
 * Clouds live in the top of the box and nothing else does.
 *
 * `textRegions('stack')` puts the second tier at y >= 0.60, so a cloud whose
 * box ends by 0.58 of the height cannot be behind a readout. That is a weaker
 * guarantee than the contrast sweep's — the sweep models the sky and the sun,
 * not the clouds — but it is the one that makes the sweep's silence about
 * clouds defensible, and it is a real improvement on what we shipped, where the
 * fourth band spanned 55% to 80% of the height.
 */
export const CLOUD_SKY_FRACTION = 0.58;

/**
 * How far a cloud wanders vertically across one crossing, as a fraction of the
 * sky band it lives in.
 *
 * Small on purpose. The point is not that a cloud visibly climbs; it is that it
 * never retraces the line it came in on, which is what made the old field read
 * as "kinda just looks like it's a looping cloud". The placement guarantee in
 * `cloudPlan` charges this against the band, so a wandering cloud still cannot
 * reach the second tier.
 */
export const CLOUD_RISE_FRACTION = 0.06;

/** One cloud: a box in CSS px, a depth, and its drift. */
export interface CloudBand {
  /** Index into CLOUD_DEPTHS. */
  depth: number;
  topPx: number;
  widthPx: number;
  heightPx: number;
  periodSec: number;
  delaySec: number;
  /** Where a stopped cloud parks, as a percentage of its own width. */
  stillXPct: number;
  /**
   * This cloud's own share of its depth's opacity, 0-1.
   *
   * ONLY EVER BELOW 1, and that is the readability budget talking rather than
   * taste. `CLOUD_PART_ALPHA` is set so that a part at its depth's full alpha
   * matches the old cloud's area mean exactly; a jitter that could go ABOVE 1
   * would break that ceiling on whichever cloud drew the high roll, in a way
   * no test could pin because the roll is per cloud. Downward-only variation
   * is the whole of "different opacity to each" and costs nothing.
   */
  alphaScale: number;
  /** Where the cloud starts and ends vertically, px from `topPx`. */
  riseFromPx: number;
  riseToPx: number;
}

/**
 * A stable pseudo-random in 0-1 from two small integers.
 *
 * `motionPlan` promises purity — the same inputs give the same plan — because
 * that is what lets the budget and the placement band be tests rather than
 * inspections, and because a field that re-rolled per render would re-mount
 * every node. So the variety Bill asked for ("different sizes and opacity (a
 * little) and possibly go at different hights") cannot come from Math.random.
 *
 * The classic sine hash: deterministic, allocation-free, and well enough
 * distributed for four clouds. `salt` separates the draws so a cloud's size
 * and its opacity are not the same number twice.
 */
export function cloudJitter(depth: number, index: number, salt: number): number {
  const n = Math.sin((depth + 1) * 12.9898 + (index + 1) * 78.233 + salt * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

export interface ParticleLayer {
  kind: ParticleKind;
  count: number;
  /** Fall speed in box-heights per second (0 for stars, which twinkle in place). */
  fallSpeed: number;
  /** Horizontal drift in box-widths per second; signed by wind bearing. */
  driftSpeed: number;
  /** Particle size in px at 1× device pixel ratio. */
  size: number;
  opacity: number;
}

export interface MotionPlan {
  condition: SkyCondition;
  phase: SkyPhase;
  /** Nothing moves: reduced motion, off-screen, hidden tab, or motion off. */
  still: boolean;
  particles: ParticleLayer[];
  /** Total particles across every layer; never above MAX_PARTICLES. */
  particleCount: number;
  /** The clouds, far to near, each its own box and drift. Never above MAX_CLOUDS. */
  clouds: CloudBand[];
  /** How many clouds there are. `clouds.length`, kept for the budget tests. */
  cloudBands: number;
  /** The near depth's drift period. Faster wind, shorter period. */
  cloudPeriodSec: number;
  /**
   * The clouds cross right to left.
   *
   * ONE DIRECTION FOR THE WHOLE SKY, taken from the wind the particles already
   * follow. Bill asked whether clouds could "go at different hights or even
   * direction"; the heights are per cloud (see CloudBand.riseFromPx) but the
   * direction is not, because clouds in one sky going opposite ways is not a
   * sky anyone has seen. What it fixes is the real complaint underneath it —
   * the field always marched left to right whatever the wind was doing.
   */
  cloudsReversed: boolean;
  /** Fog bands (DOM). */
  fogBands: number;
  /** Lightning flashes on a jittered schedule. */
  lightning: boolean;
  /** Animated DOM nodes; never above MAX_DOM_LAYERS. */
  domLayerCount: number;
  /** Drops and leaves may be drawn below the bottom edge. */
  spill: boolean;
}

interface Recipe {
  rain?: number;       // particles per REFERENCE_AREA
  snow?: number;
  sleet?: number;
  windStreak?: number;
  /** Leaves alive at once, before the area scale. Capped at MAX_LEAVES. */
  leaf?: number;
  clouds: number;      // bands at full size
  lightning: boolean;
  /** 0 = still air look, 1 = whipped along. Multiplies the live-wind drift. */
  turbulence: number;
}

const RECIPES: Record<SkyCondition, Recipe> = {
  'sunny':         { clouds: 0, lightning: false, turbulence: 0.3 },
  'partly-cloudy': { clouds: 3, lightning: false, turbulence: 0.4 },
  'windy':         { windStreak: 14, leaf: 3, clouds: 4, lightning: false, turbulence: 1 },
  'cloudy':        { clouds: 4, lightning: false, turbulence: 0.5 },
  'foggy':         { clouds: 1, lightning: false, turbulence: 0.2 },
  'light-rain':    { rain: 34, clouds: 3, lightning: false, turbulence: 0.5 },
  'rainy':         { rain: 78, clouds: 4, lightning: false, turbulence: 0.6 },
  'pouring':       { rain: 130, clouds: 4, lightning: false, turbulence: 0.8 },
  'stormy':        { rain: 110, clouds: 4, lightning: true, turbulence: 0.9 },
  'snowy':         { snow: 70, clouds: 3, lightning: false, turbulence: 0.5 },
  'snowy-rainy':   { rain: 40, snow: 40, clouds: 4, lightning: false, turbulence: 0.6 },
  'sleety':        { sleet: 80, clouds: 4, lightning: false, turbulence: 0.7 },
  'snowy-stormy':  { snow: 90, clouds: 4, lightning: true, turbulence: 0.9 },
  'sleety-stormy': { sleet: 90, clouds: 4, lightning: true, turbulence: 1 },
  'clear-night':   { clouds: 0, lightning: false, turbulence: 0.3 },
};

/**
 * Readable names for Home Assistant's weather states.
 *
 * The states are machine identifiers, and title-casing them produces "Clear
 * Night", "Lightning Rainy" and "Partlycloudy" — which is what the first build
 * put on screen. The map is the reference card's own (`HA_CONDITION_NAMES` in
 * `src/weather-data.ts`, MIT), and anything unrecognised falls back to a
 * humanised form of the state rather than to nothing.
 */
const HA_CONDITION_NAMES: Readonly<Record<string, string>> = {
  'clear-night': 'Clear',
  'cloudy': 'Cloudy',
  'exceptional': 'Exceptional',
  'fog': 'Fog',
  'hail': 'Hail',
  'lightning': 'Thunderstorms',
  'lightning-rainy': 'Thunderstorms',
  'partlycloudy': 'Partly cloudy',
  'pouring': 'Heavy rain',
  'rainy': 'Rain',
  'snowy': 'Snow',
  'snowy-rainy': 'Sleet',
  'sunny': 'Sunny',
  'windy': 'Windy',
  'windy-variant': 'Windy',
};

/** A weather state as a person would read it. */
export function haConditionName(state: string | undefined | null): string | null {
  if (typeof state !== 'string' || state.trim() === '') return null;
  const key = state.trim().toLowerCase();
  const known = HA_CONDITION_NAMES[key];
  if (known) return known;
  const words = key.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
}

/** Stars appear on a clear or near-clear night sky, and nowhere else. */
const STARRY: ReadonlySet<SkyCondition> = new Set<SkyCondition>(['clear-night', 'sunny', 'partly-cloudy', 'windy']);
const STAR_DENSITY = 46;

/**
 * Home Assistant's weather state (or any free-text condition) to the sky class.
 *
 * A clear sky: Home Assistant's own states already say which it is
 * (`clear-night` after sunset, `sunny` before), so they decide at any hour.
 * Free text that only says "clear" takes `night` when the caller knows it from
 * the sun, and reads as day otherwise — we never guess from the browser clock,
 * because the dashboard may be viewed from another timezone than the house.
 */
export function skyConditionFromHa(condition: string | undefined | null, night?: boolean): SkyCondition {
  if (typeof condition !== 'string' || condition.trim() === '') return night ? 'clear-night' : 'sunny';
  const c = condition.toLowerCase();

  // Order matters: the compound conditions have to be tested before their parts.
  if (c.includes('sleet') && (c.includes('lightning') || c.includes('thunder') || c.includes('storm'))) return 'sleety-stormy';
  if ((c.includes('snow') || c.includes('sleet')) && (c.includes('lightning') || c.includes('thunder') || c.includes('storm'))) return 'snowy-stormy';
  if (c.includes('lightning') || c.includes('thunder') || c.includes('storm')) return 'stormy';
  if (c.includes('fog') || c.includes('mist')) return 'foggy';
  if (c.includes('heavy') && c.includes('rain')) return 'pouring';
  if (c.includes('pouring') || c.includes('downpour')) return 'pouring';
  if ((c.includes('snow') || c.includes('sleet')) && (c.includes('rain') || c.includes('drizzle'))) return 'snowy-rainy';
  if (c.includes('light') && (c.includes('rain') || c.includes('drizzle'))) return 'light-rain';
  if (c.includes('rain') || c.includes('drizzle')) return 'rainy';
  if (c.includes('sleet') || c.includes('hail')) return 'sleety';
  if (c.includes('snow')) return 'snowy';
  if (c.includes('wind')) return 'windy';
  if (c.includes('partly') && c.includes('cloud')) return 'partly-cloudy';
  if (c.includes('cloud') || c.includes('overcast')) return 'cloudy';
  // An explicit state outranks our idea of the time of day: Home Assistant
  // reports `sunny` before sunset and `clear-night` after, and it changes over
  // at the real sunset — which can be well before the sun entity's elevation
  // crosses our dawn/dusk band. Only text that says no more than "clear" needs
  // the sun to decide.
  if (c.includes('sunny')) return 'sunny';
  if (c.includes('night')) return 'clear-night';
  if (c.includes('clear')) return night ? 'clear-night' : 'sunny';
  // 'exceptional' and anything unrecognised: a plain sky rather than nothing.
  return night ? 'clear-night' : 'sunny';
}

/** Wind speed in km/h from an entity's value and its stated unit. */
export function windToKmh(value: number | null | undefined, unit?: string | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  switch ((unit || 'km/h').trim()) {
    case 'm/s': return value * 3.6;
    case 'mph': return value * 1.609344;
    case 'kn': case 'kt': return value * 1.852;
    case 'ft/s': return value * 1.09728;
    default: return value; // km/h
  }
}

export interface MotionInputs {
  condition: SkyCondition;
  phase: SkyPhase;
  /** Box size in CSS px. */
  width: number;
  height: number;
  /** Live wind in km/h; null falls back to a light breeze. */
  windKmh?: number | null;
  /** Wind bearing in degrees (meteorological: the direction it comes FROM). */
  windBearing?: number | null;
  /** True when nothing may move. */
  still?: boolean;
  /** 0-2 user multiplier on density; 1 is the authored look. */
  intensity?: number;
  /**
   * The reading layout. A `strip` has no sky to put clouds in — see the
   * CLOUD_DEPTHS header. Unset is treated as `stack`, which is the layout every
   * box larger than a strip gets.
   */
  mode?: LayoutMode;
  /**
   * Drops may be drawn below the bottom edge. See SPILL_PX for the band, and
   * `animatedWeatherSpill` in config.ts for who sets this and when: a new
   * widget is created with it on, an unset widget is off.
   */
  spill?: boolean;
}

const clamp = (min: number, max: number, v: number) => Math.min(max, Math.max(min, v));

/** A wind of 0-80 km/h mapped to a 0-1 drive, flattening at the top. */
function windDrive(kmh: number | null | undefined): number {
  const v = typeof kmh === 'number' && Number.isFinite(kmh) ? Math.abs(kmh) : 8;
  return clamp(0, 1, Math.sqrt(v / 80));
}

/**
 * Sign of the horizontal drift. HA reports the bearing the wind comes FROM, so
 * a westerly (270°) pushes east, i.e. to the right. Unknown bearing drifts
 * right, matching the reference card's default.
 */
function driftSign(bearing: number | null | undefined): number {
  if (typeof bearing !== 'number' || !Number.isFinite(bearing)) return 1;
  const b = ((bearing % 360) + 360) % 360;
  return b > 180 ? 1 : -1;
}

/**
 * How many clouds each depth gets — and the TOTAL IS THE RECIPE'S OWN COUNT.
 *
 * DEPTH IS A REDISTRIBUTION, NOT AN ADDITION. The first version of this took
 * the reference's split (0.4 / 0.4 / 0.6, which sums to 1.4 and is then rounded
 * up per depth) and turned a four-band sky into seven clouds. That is a fair
 * reading of the reference and the wrong thing to do here: Bill asked for
 * clouds that look better, not for more of them, and seven clouds compressed
 * into the top 58% of the box is a great deal more cloud over the temperature
 * than four spread over 76% ever was.
 *
 * So the shares sum to 1, the total is `recipeClouds`, and MAX_DOM_LAYERS is
 * back where it started — three depths cost not one extra node over the single
 * band they replace, and the wall-tablet budget this widget was built around is
 * untouched.
 *
 * Largest remainder, so the total is exact rather than approximately right, and
 * so a single cloud lands at the near depth by falling out of the arithmetic
 * instead of needing a special case.
 *
 * Non-decreasing in area, which matters for the same reason the layout's budget
 * is: growing a widget must never remove something from it.
 */
export function cloudCounts(recipeClouds: number, areaScale: number): number[] {
  if (recipeClouds <= 0) return [0, 0, 0];
  const total = Math.max(1, Math.min(MAX_CLOUDS, Math.round(recipeClouds * clamp(0.5, 1, areaScale))));
  const exact = CLOUD_DEPTHS.map(d => total * d.share);
  const counts = exact.map(Math.floor);
  let left = total - counts.reduce((a, b) => a + b, 0);
  // Hand the remainder out by how much each depth was short, nearest first.
  // Ties go to the NEAR depth, which is the one that reads.
  const order = exact
    .map((n, i) => ({ i, rem: n - Math.floor(n) }))
    .sort((a, b) => (b.rem - a.rem) || (b.i - a.i));
  for (const { i } of order) {
    if (left <= 0) break;
    counts[i] += 1;
    left -= 1;
  }
  return counts;
}

/**
 * Every cloud's box and drift, far to near.
 *
 * Deterministic: `motionPlan` promises that the same inputs give the same plan,
 * which is what lets the budget and the placement band be tests rather than
 * inspections. So the variation comes from index arithmetic, not from
 * Math.random — a cloud field that re-rolled on every render would also
 * re-mount every node.
 */
export function cloudPlan(
  recipeClouds: number,
  width: number,
  height: number,
  areaScale: number,
  basePeriodSec: number,
): CloudBand[] {
  const counts = cloudCounts(recipeClouds, areaScale);
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return [];
  // The sky the clouds are allowed to occupy, and the room their blur needs
  // past the box so a soft edge does not bleed over the readouts either.
  const skyBottom = Math.max(1, height * CLOUD_SKY_FRACTION);
  const out: CloudBand[] = [];
  let placed = 0;
  for (let d = 0; d < CLOUD_DEPTHS.length; d++) {
    const depth = CLOUD_DEPTHS[d];
    for (let i = 0; i < counts[d]; i++) {
      // A CONTINUOUS size spread, not three steps. Bill: "we need some that
      // are different sizes and opacity (a little) ... right now kinda just
      // looks like it's a looping cloud." With four clouds the old three-step
      // width could hand two of them the same number, and at the same depth
      // that is the same cloud twice.
      let widthPx = width * (0.30 + cloudJitter(d, i, 1) * 0.34) * depth.scale;
      let heightPx = widthPx * (CLOUD_ASPECT.h / CLOUD_ASPECT.w);
      // How far this cloud wanders vertically while it crosses. Small — a few
      // per cent of the band — but it is what stops the drift reading as a
      // loop, because the cloud never retraces the line it came in on.
      const rise = (cloudJitter(d, i, 4) - 0.5) * 2 * CLOUD_RISE_FRACTION * skyBottom;
      // A cloud never fills its sky: it has to fit the band with its blur AND
      // with wherever its wander takes it, or the placement guarantee that
      // keeps clouds off the second tier would hold only at the start.
      const reach = depth.blurPx * 3 + Math.abs(rise);
      const maxH = Math.max(1, skyBottom - reach - 2);
      if (heightPx > maxH) {
        const k = maxH / heightPx;
        heightPx = maxH;
        widthPx *= k;
      }
      const topPx = Math.max(0, (skyBottom - heightPx - reach) * cloudJitter(d, i, 2));
      // De-synchronised periods. The old `+ i * 2` left two near clouds 2 s
      // apart, which re-phases often enough to read as one cloud repeating;
      // a multiplicative spread never comes back into step.
      // ONE DECIMAL, NOT A WHOLE SECOND. Rounding to integers put two of the
      // four clouds on the same period often enough to be the norm — the near
      // depth's range at the authored wind is about six whole numbers wide and
      // two clouds draw from it — and two clouds crossing at the same speed is
      // most of what "looks like it's a looping cloud" actually is. Fractional
      // periods also re-phase far more slowly, which is the same problem seen
      // over minutes rather than at a glance.
      const periodSec = Math.max(
        MIN_CLOUD_PERIOD_SEC,
        Math.round(basePeriodSec * depth.periodScale * (0.82 + cloudJitter(d, i, 3) * 0.42) * 10) / 10,
      );
      out.push({
        depth: d,
        topPx: Math.round(topPx),
        widthPx: Math.round(widthPx),
        heightPx: Math.round(heightPx),
        periodSec,
        // Stagger the whole field so it is already populated on the first frame
        // rather than arriving in a queue from the left.
        delaySec: -Math.round(((periodSec * placed) / total) * 10) / 10,
        stillXPct: Math.round(10 + cloudJitter(d, i, 5) * 72),
        // See CloudBand.alphaScale for why this never exceeds 1.
        alphaScale: Number((0.78 + cloudJitter(d, i, 6) * 0.22).toFixed(3)),
        riseFromPx: Math.round(rise > 0 ? 0 : -rise),
        riseToPx: Math.round(rise > 0 ? rise : 0),
      });
      placed += 1;
    }
  }
  return out;
}

/**
 * The plan for a frame. Pure: the same inputs always give the same plan, which
 * is what lets the cap be a test rather than an inspection.
 */
export function motionPlan(input: MotionInputs): MotionPlan {
  const { condition, phase, width, height } = input;
  const recipe = RECIPES[condition];
  const base: MotionPlan = {
    condition, phase,
    still: !!input.still,
    particles: [],
    particleCount: 0,
    clouds: [],
    cloudBands: 0,
    cloudPeriodSec: 0,
    cloudsReversed: false,
    fogBands: 0,
    lightning: false,
    domLayerCount: 0,
    spill: false,
  };
  if (input.still) return base;

  const area = Math.max(1, width) * Math.max(1, height);
  const areaScale = clamp(0.18, 1.6, area / REFERENCE_AREA);
  const intensity = clamp(0, 2, input.intensity ?? 1);
  const drive = windDrive(input.windKmh);
  const sign = driftSign(input.windBearing);
  // A gale slants the fall but does not make the whole sky a horizontal blur.
  const drift = sign * (0.04 + 0.26 * drive) * recipe.turbulence;

  const night = phase === 'night' || condition === 'clear-night';
  const want = (perRef: number | undefined) =>
    perRef ? Math.max(1, Math.round(perRef * areaScale * intensity)) : 0;

  const layers: ParticleLayer[] = [];
  const rain = want(recipe.rain);
  if (rain) layers.push({ kind: 'rain', count: rain, fallSpeed: 1.5 + 1.1 * drive, driftSpeed: drift, size: 1.4, opacity: 0.55 });
  const snow = want(recipe.snow);
  if (snow) layers.push({ kind: 'snow', count: snow, fallSpeed: 0.17 + 0.16 * drive, driftSpeed: drift * 1.5, size: 2.4, opacity: 0.85 });
  const sleet = want(recipe.sleet);
  if (sleet) layers.push({ kind: 'sleet', count: sleet, fallSpeed: 0.85 + 0.7 * drive, driftSpeed: drift * 1.2, size: 1.8, opacity: 0.7 });
  const streaks = want(recipe.windStreak);
  if (streaks) layers.push({ kind: 'windStreak', count: streaks, fallSpeed: 0.02, driftSpeed: sign * (0.3 + 0.5 * drive), size: 2, opacity: 0.3 });
  // Leaves are capped at MAX_LEAVES rather than scaled by density: three is the
  // whole effect, and `intensity` turning it into thirty would be a different,
  // worse effect. A small box still sheds them.
  const leaves = recipe.leaf
    ? clamp(0, MAX_LEAVES, Math.round(recipe.leaf * clamp(0.34, 1, areaScale)))
    : 0;
  if (leaves) {
    layers.push({
      kind: 'leaf',
      count: leaves,
      // The vertical is a gust per leaf (see seedParticles), not a fall speed,
      // so this is 0 and the drift is the one the wind drives.
      fallSpeed: 0,
      driftSpeed: sign * (0.22 + 0.34 * drive),
      size: LEAF_SIZE_PX[0],
      opacity: 0.85,
    });
  }
  if (night && STARRY.has(condition)) {
    const stars = want(STAR_DENSITY * (condition === 'clear-night' ? 1 : 0.5));
    if (stars) layers.push({ kind: 'star', count: stars, fallSpeed: 0, driftSpeed: 0, size: 1.3, opacity: 0.9 });
  }

  // Enforce the cap. Scale every layer down together so the mix stays right
  // rather than starving whichever layer happens to be last in the list.
  const wanted = layers.reduce((n, l) => n + l.count, 0);
  if (wanted > MAX_PARTICLES) {
    const k = MAX_PARTICLES / wanted;
    let spent = 0;
    for (const l of layers) {
      l.count = Math.max(1, Math.floor(l.count * k));
      spent += l.count;
    }
    // Floors can still overshoot when there are many layers; trim the largest.
    while (spent > MAX_PARTICLES) {
      const biggest = layers.reduce((a, b) => (b.count > a.count ? b : a));
      if (biggest.count <= 1) break;
      biggest.count -= 1;
      spent -= 1;
    }
  }

  // One traverse of the box, at the NEAR depth. The first build used 40 s in
  // dead air, and Bill's verdict on a partly-cloudy sky was "the animations are
  // very subtle": at 36 s a glance of a few seconds shows a cloud moving about
  // a tenth of the width, which reads as a still picture. 22 s down to 9 s in a
  // gale is slow enough to be weather and fast enough to be motion.
  const cloudPeriodSec = Math.max(MIN_CLOUD_PERIOD_SEC, Math.round(22 - 13 * drive * recipe.turbulence));
  // A strip has no sky; see the CLOUD_DEPTHS header.
  const clouds = (input.mode ?? 'stack') === 'strip'
    ? []
    : cloudPlan(recipe.clouds, width, height, areaScale, cloudPeriodSec);
  // The fog's band count comes from sky.ts, not from a recipe entry here. It is
  // a SKY layer now — `sampleSkyAt` composites it and the contrast sweep
  // measures it (POT-3328) — so which skies have fog has to be one fact rather
  // than a number in this table and a set over there that nothing compares.
  const fogBands = Math.min(MAX_FOG_BANDS, skyFogBands(condition).length);
  const lightning = recipe.lightning;

  return {
    condition, phase,
    still: false,
    particles: layers,
    particleCount: layers.reduce((n, l) => n + l.count, 0),
    clouds,
    cloudBands: clouds.length,
    cloudPeriodSec,
    cloudsReversed: sign < 0,
    fogBands,
    lightning,
    domLayerCount: clouds.length + fogBands + (lightning ? 1 : 0),
    spill: !!input.spill,
  };
}
