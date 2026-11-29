'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SKY_DISSOLVE_SEC,
  SKY_FOG_COLOR,
  SKY_GLOWS,
  cloudTints,
  parseHex,
  resolveAppearance,
  skyBaseGradient,
  skyColors,
  skyFogAlpha,
  skyFogBands,
  skyGlowGradient,
  skyScrimGradient,
  type SkyCondition,
  type SkyPhase,
  type SkyStyle,
} from '@/lib/animatedWeather/sky';
import { PARTICLE_COLORS } from '@/lib/animatedWeather/config';
import {
  CLOUD_DEPTHS,
  CLOUD_NIGHT_SCALE,
  CLOUD_PART_ALPHA,
  cloudPartBackground,
  LEAF_COLORS,
  LEAF_SIZE_PX,
  LEAF_SPIN_DEG,
  RAIN_SPLASH_SHARE,
  SNOW_FILL_SEC,
  SNOW_INITIAL_FILL,
  SNOW_MELT_SEC,
  SNOW_SETTLE_SHARE,
  SPILL_BAND_PX,
  SPILL_PX,
  SPLASH_RISE_PX,
  SPLASH_SEC,
  emptySplashFrame,
  snowDepthCapPx,
  splashAt,
  type MotionPlan,
  type ParticleLayer,
} from '@/lib/animatedWeather/motion';
import type { CelestialPlacement } from '@/lib/animatedWeather/celestial';
import { CelestialBody } from './CelestialBody';
import './AnimatedWeatherSky.css';

// The sky, and the one animation loop in front of it.
//
// ─────────────────────────────────────────────────────────────────────────────
// Portions of this file are derived from ha-ani-weather-card
// (`src/gsap-effects.ts`), Copyright (c) 2025 Animated Weather Card, MIT
// licensed. https://github.com/alexsto1an/ha-ani-weather-card
//
// What is ported: the leaf's SHAPE — the reference's `border-radius: 0 100% 0
// 100%` on a square, drawn here as two quadratics (see the 'leaf' case of
// `drawParticle`) — and its THREE GUST CHARACTERS, the weak sinking one, the
// updraft and the level drift, in `rollLeaf`. The palette, the size range and
// the twirl range those draw on are LEAF_COLORS / LEAF_SIZE_PX / LEAF_SPIN_DEG
// in motion.ts, which carries its own header for them.
//
// What is NOT ported is how any of it runs. The reference gives each leaf a DOM
// node and a GSAP timeline; these are particles in the one canvas and the one
// rAF loop described below, the gust shapes are fractions of the box rather
// than the reference's fixed pixel counts, and the rim is a stroke rather than
// a `box-shadow`.
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE in
// both robot-one-software/dashable-ha-panel and robot-one-software/dashable-viewer,
// since the viewer bundle carries it. `npm run check:attribution` fails if that
// entry is not there, so this pointer cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
//
// There is no <canvas> anywhere else in Dashable and requestAnimationFrame
// appears in exactly one other widget, so this file is establishing a pattern
// rather than following one. Three decisions are the pattern, and each is here
// because of the wall tablet rather than because of the look:
//
//   1. ONE CANVAS, ONE LOOP. Every particle in every layer — rain, snow,
//      sleet, stars, wind streaks — is drawn by a single rAF callback into a
//      single canvas. Not one canvas per layer and not a DOM node per
//      particle, which is what the reference card does with GSAP: 140 absolutely
//      positioned divs is 140 composited layers for the browser to manage.
//   2. THE LOOP DOES NOT EXIST WHEN IT IS NOT NEEDED. `moving` false means the
//      rAF is cancelled, not throttled, and the canvas is left holding its last
//      frame — so a reduced-motion or off-screen widget costs zero frames
//      rather than fewer. See useMotionGate for the four reasons that happens.
//   3. THE BACKDROP IS NOT ANIMATED AT ALL. Clouds, fog and lightning are CSS
//      keyframes on `transform` / `opacity` (see the .css header for why), and
//      the sky's own colours cross-fade on an opacity transition between two
//      stacked gradient layers. Nothing per-frame touches the main thread
//      except the particles.
//
// The device pixel ratio is capped at 2. A 3× phone would otherwise ask the
// GPU to fill nine times the pixels for particles that are 1-2 px wide, which
// is the single biggest fill-rate cost here and is invisible.

const MAX_DPR = 2;

interface Particle {
  kind: ParticleLayer['kind'];
  /** Position in CSS px. */
  x: number;
  y: number;
  /** Velocity in CSS px per second. */
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  /**
   * A per-particle random in 0-2π. The stars' twinkle phase, and everything
   * else's seed: the splash geometry and a leaf's wobble read it through
   * `seedOf` rather than carrying a second field, because every byte here is
   * multiplied by 140.
   */
  twinkle: number;
  /** Leaf: rotation in radians, and how fast it twirls. */
  rot: number;
  rotSpeed: number;
  /** Leaf: index into LEAF_COLORS. */
  tint: number;
  /** Rain: this drop splashes on the bottom edge instead of falling through. */
  splashes: boolean;
  /** Rain: seconds into the splash, or -1 while it is still falling. */
  splashT: number;
  /** Rain / snow / leaf: px past the bottom edge it may be drawn, 0 when off. */
  spill: number;
  /** Snow: this flake lands on the drift instead of falling through. */
  settles: boolean;
}

/** The per-particle seed in 0-1. See Particle.twinkle. */
const seedOf = (p: Particle): number => p.twinkle / (Math.PI * 2);
/** A second, decorrelated seed from the same field. */
const seed2Of = (p: Particle): number => (seedOf(p) * 7.31) % 1;

const between = (lo: number, hi: number, t: number): number => lo + (hi - lo) * t;

/**
 * Give a leaf its character: a colour, a size, a twirl and a gust.
 *
 * Called at seeding and again every time a leaf leaves the box, which is what
 * keeps three leaves from reading as three copies of one leaf — the reference's
 * `createGSAPLeaf` gets the same variety by building a new node each time, and
 * this is the allocation-free form of it. Mutates in place: no object is
 * created in the loop.
 */
function rollLeaf(p: Particle, width: number, height: number): void {
  const half = between(LEAF_SIZE_PX[0], LEAF_SIZE_PX[1], Math.random()) / 2;
  p.size = half;
  p.tint = Math.floor(Math.random() * LEAF_COLORS.length);
  p.rot = Math.random() * Math.PI * 2;
  p.alpha = 0.85;
  p.twinkle = Math.random() * Math.PI * 2;
  // How long this leaf is in the box, which is what the twirl and the gust are
  // expressed over — a leaf that crosses faster twirls faster, not more.
  const speed = Math.max(1, Math.abs(p.vx));
  const crossing = (width + 4 * half) / speed;
  const spin = between(LEAF_SPIN_DEG[0], LEAF_SPIN_DEG[1], Math.random()) * (Math.PI / 180);
  p.rotSpeed = (Math.random() < 0.5 ? -1 : 1) * (spin / crossing);
  // The reference's three gust characters, as fractions of the box rather than
  // its fixed pixel counts, so a 200px widget gets the same shapes as a wall.
  const gust = Math.random();
  if (gust < 0.25) {
    // Weak: slower, and it sinks.
    p.vx *= 0.6;
    p.vy = (height * between(0.35, 0.7, Math.random())) / ((width + 4 * half) / Math.max(1, Math.abs(p.vx)));
  } else if (gust > 0.8 && p.y > height * 0.55) {
    // An updraft, but only for a leaf that started low enough to have room.
    p.vy = -(height * between(0.26, 0.6, Math.random())) / crossing;
  } else {
    p.vy = (height * between(-0.17, 0.17, Math.random())) / crossing;
  }
}

/**
 * Send a particle back to the top with a fresh roll of the dice.
 *
 * BOTH ROLLS, EVERY TIME, and that pairing is the point. A drop's `splashes`
 * was re-rolled after each splash while `spill` was only ever set at seeding,
 * and the two are not independent — a splashing drop stops at the edge, so it
 * is seeded with `spill` 0. The result was a spill that quietly drained away:
 * each splash moved another drop into the `spill` 0 set permanently, so after a
 * minute of rain most drops stopped at the edge however the setting was left.
 * Caught by reading the loop rather than by watching it, which is the only way
 * a slow decay like that gets caught at all.
 */
function recycle(p: Particle, width: number, spill: boolean): void {
  p.y = -p.size;
  p.x = Math.random() * width;
  if (p.kind === 'rain') p.splashes = Math.random() < RAIN_SPLASH_SHARE;
  if (p.kind === 'snow') p.settles = Math.random() < SNOW_SETTLE_SHARE;
  // A flake that settles stops at the drift, so it never spills — the same
  // pairing as a splashing drop, and re-rolled here for the same reason.
  p.spill = spill && !p.splashes && !p.settles
    ? between(SPILL_PX[0], SPILL_PX[1], Math.random())
    : 0;
}

/** Deterministic enough to look random, cheap enough to run per particle. */
function seedParticles(
  layers: readonly ParticleLayer[],
  width: number,
  height: number,
  spill: boolean,
): Particle[] {
  const out: Particle[] = [];
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const jitter = 0.6 + Math.random() * 0.8;
      const p: Particle = {
        kind: layer.kind,
        x: Math.random() * width,
        // Stars sit in the upper sky; everything else starts anywhere.
        y: layer.kind === 'star' ? Math.random() * height * 0.62 : Math.random() * height,
        vx: layer.driftSpeed * width * jitter,
        vy: layer.fallSpeed * height * jitter,
        size: layer.size * (layer.kind === 'star' ? 0.7 + Math.random() * 0.9 : jitter),
        alpha: layer.opacity * (0.7 + Math.random() * 0.45),
        twinkle: Math.random() * Math.PI * 2,
        rot: 0,
        rotSpeed: 0,
        tint: 0,
        // Three drops in ten stop on the bottom edge and splash — the
        // reference's RAIN_SPLASH_SHARE. Only rain: a snowflake does not
        // splash and sleet is already a bounce.
        splashes: layer.kind === 'rain' && Math.random() < RAIN_SPLASH_SHARE,
        splashT: -1,
        spill: 0,
        // Some settle, the rest carry on past the edge — which is exactly the
        // "while still allowing some to go beyond the widget" half of the ask.
        settles: layer.kind === 'snow' && Math.random() < SNOW_SETTLE_SHARE,
      };
      if (layer.kind === 'leaf') rollLeaf(p, width, height);
      // A drop that is going to splash stops at the edge, so it never spills.
      if (spill && !p.splashes && (layer.kind === 'rain' || layer.kind === 'snow' || layer.kind === 'leaf')) {
        p.spill = between(SPILL_PX[0], SPILL_PX[1], Math.random());
      }
      out.push(p);
    }
  }
  return out;
}

/**
 * The splash's scratch record, shared by every drop on the page.
 *
 * One object for the whole module, because `splashAt` writes into it rather
 * than returning one — see SplashFrame for why. Safe to share: it is written
 * and read entirely within one synchronous `drawSplash` call, and there is no
 * concurrency in a rAF callback.
 */
const splashFrame = emptySplashFrame();

/**
 * The splash a drop makes on the bottom edge.
 *
 * The GEOMETRY is `splashAt` in motion.ts, where it can be unit tested; this
 * is the part that puts it on a canvas. `yOff` shifts the drawing for the spill
 * canvas, which is the same geometry with the box's bottom edge at its origin.
 */
function drawSplash(ctx: CanvasRenderingContext2D, p: Particle, edgeY: number, yOff: number): void {
  const t = p.splashT / SPLASH_SEC;
  if (t < 0 || t > 1) return;
  splashAt(splashFrame, t, seedOf(p), seed2Of(p), p.size);
  const f = splashFrame;
  const y = edgeY + yOff;

  ctx.globalAlpha = p.alpha * f.dropAlpha;
  const r = Math.max(0.6, p.size * 0.75);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(p.x + side * f.dropDx, y + f.dropDy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // The rebound, stroked as the chord between two nearby points on its arc —
  // one line per frame, travelling.
  ctx.globalAlpha = p.alpha * f.arcAlpha;
  ctx.lineWidth = f.arcWidth;
  ctx.beginPath();
  ctx.moveTo(p.x + f.tailX, y + f.tailY);
  ctx.lineTo(p.x + f.headX, y + f.headY);
  ctx.stroke();
}

/**
 * The drift of settled snow along the bottom edge.
 *
 * Drawn as one path per frame with a few sine humps, rather than as a
 * rectangle: a flat white bar at the foot of the widget reads as a UI element
 * that has gone wrong, and the humps are what make it snow. The phases are
 * fixed constants so the drift's shape is stable — a drift whose humps moved
 * would be a sea.
 *
 * `fill` is 0-1 of `snowDepthCapPx`; see SNOW_DEPTH_FRACTION for what bounds
 * the cap, which is the second tier rather than anything about snow.
 */
function drawDrift(
  ctx: CanvasRenderingContext2D,
  width: number,
  edgeY: number,
  fill: number,
  tint: string,
): void {
  if (fill <= 0.01) return;
  const depth = snowDepthCapPx(edgeY) * fill;
  if (depth < 0.5) return;
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = tint;
  ctx.beginPath();
  ctx.moveTo(0, edgeY);
  const step = Math.max(6, width / 28);
  for (let x = 0; x <= width; x += step) {
    const hump = 0.72
      + 0.28 * Math.sin(x * 0.021 + 1.3)
      + 0.14 * Math.sin(x * 0.047 + 4.1);
    ctx.lineTo(x, edgeY - depth * Math.max(0, Math.min(1.25, hump)));
  }
  ctx.lineTo(width, edgeY);
  ctx.closePath();
  ctx.fill();
}

/**
 * What each kind of particle is drawn in.
 *
 * `rain` and `snow` are user-choosable (the reference card's `rain_color` and
 * `snow_color`); `spark` is the stars and the wind streaks, which are not. The
 * stroke and fill are set PER KIND here rather than once per frame, which is
 * what lets rain and snow differ — they used to share one frame-level stroke
 * and one frame-level fill, so a sleety sky drew both from the same pair.
 */
export interface ParticlePaints {
  rain: string;
  snow: string;
  spark: string;
}

function drawParticle(
  ctx: CanvasRenderingContext2D,
  p: Particle,
  tSec: number,
  height: number,
  yOff: number,
  paints: ParticlePaints,
): void {
  switch (p.kind) {
    case 'rain': {
      ctx.strokeStyle = paints.rain;
      if (p.splashT >= 0) {
        drawSplash(ctx, p, height, yOff);
        return;
      }
      // A drop is the distance it covers in ~55 ms, so a harder fall streaks
      // longer on its own rather than needing a second parameter.
      const len = Math.max(4, Math.abs(p.vy) * 0.055);
      // Spilling drops fade out over the part beyond the edge only — the
      // reference starts the fade exactly at the edge crossing.
      const past = p.spill > 0 ? Math.max(0, (p.y - height) / p.spill) : 0;
      ctx.globalAlpha = p.alpha * (1 - Math.min(1, past));
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + yOff);
      ctx.lineTo(p.x - p.vx * 0.055, p.y + yOff - len);
      ctx.stroke();
      return;
    }
    case 'sleet': {
      // Sleet is drawn as a short streak rather than a flake, so it takes the
      // rain colour. The reference has no sleet field either.
      ctx.strokeStyle = paints.rain;
      const len = Math.max(2, Math.abs(p.vy) * 0.03);
      ctx.globalAlpha = p.alpha;
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + yOff);
      ctx.lineTo(p.x - p.vx * 0.03, p.y + yOff - len);
      ctx.stroke();
      return;
    }
    case 'windStreak': {
      ctx.globalAlpha = p.alpha * 0.8;
      ctx.lineWidth = p.size * 0.6;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + yOff);
      ctx.lineTo(p.x - Math.sign(p.vx) * (14 + p.size * 8), p.y + yOff);
      ctx.stroke();
      return;
    }
    case 'leaf': {
      // `border-radius: 0 100% 0 100%` on a square div is the reference's whole
      // leaf shape, and it is two curves: the top-left and bottom-right corners
      // stay sharp, the other two are quarter-ellipses. A quadratic through the
      // corner is within a pixel of that arc at 6-14 px, so this is one path
      // with two segments.
      const s = p.size;
      ctx.save();
      // The wobble is drawn, not integrated: a sine added to the position each
      // frame cannot drift, where one added to the velocity can.
      ctx.translate(p.x, p.y + yOff + Math.sin(tSec * 1.3 + p.twinkle) * s * 0.7);
      ctx.rotate(p.rot);
      const past = p.spill > 0 ? Math.max(0, (p.y - height) / p.spill) : 0;
      ctx.globalAlpha = p.alpha * (1 - Math.min(1, past));
      ctx.fillStyle = LEAF_COLORS[p.tint % LEAF_COLORS.length];
      ctx.beginPath();
      ctx.moveTo(-s, -s);
      ctx.quadraticCurveTo(s, -s, s, s);
      ctx.quadraticCurveTo(-s, s, -s, -s);
      ctx.closePath();
      ctx.fill();
      // A thin dark rim where the reference uses `box-shadow`. Canvas
      // `shadowBlur` is the single most expensive thing available in this loop
      // and this lifts the leaf off the sky just as well.
      ctx.globalAlpha *= 0.5;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = Math.max(0.5, s * 0.14);
      ctx.stroke();
      ctx.restore();
      return;
    }
    case 'star': {
      // Two incommensurable periods so the field never pulses in unison.
      const t = 0.62 + 0.38 * Math.sin(tSec * 1.7 + p.twinkle) * Math.cos(tSec * 0.43 + p.twinkle);
      ctx.globalAlpha = p.alpha * Math.max(0.12, t);
      ctx.beginPath();
      ctx.arc(p.x, p.y + yOff, p.size, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    default: {
      // snow
      ctx.fillStyle = paints.snow;
      const past = p.spill > 0 ? Math.max(0, (p.y - height) / p.spill) : 0;
      ctx.globalAlpha = p.alpha * (1 - Math.min(1, past));
      ctx.beginPath();
      ctx.arc(p.x, p.y + yOff, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

interface ParticleCanvasProps {
  plan: MotionPlan;
  width: number;
  height: number;
  moving: boolean;
  /**
   * The spill band's canvas, which the PARENT renders — it has to sit outside
   * `.awx-clip` or the clip that keeps the clouds inside the widget would also
   * cut off exactly the drops this feature is about. The loop in here paints
   * it; the DOM tree owns where it goes.
   */
  spillRef: React.RefObject<HTMLCanvasElement | null>;
  colors: ParticlePaints;
}

const ParticleCanvas: React.FC<ParticleCanvasProps> = ({ plan, width, height, moving, spillRef, colors }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const frameRef = useRef<number | null>(null);
  /**
   * How full the drift on the bottom edge is, 0-1.
   *
   * A ref rather than state: it changes every frame and nothing outside the
   * loop reads it, so putting it in React would re-render the tree 60 times a
   * second to draw a shape the canvas is already drawing.
   */
  const driftRef = useRef(0);
  /** First seeding only — see SNOW_INITIAL_FILL. */
  const seededRef = useRef(false);
  const spill = plan.spill;

  // The layer shape, as a string, so the particle field is re-seeded when the
  // weather changes but NOT on every render of the parent.
  const layerKey = useMemo(
    () => plan.particles.map(l => `${l.kind}:${l.count}:${l.fallSpeed.toFixed(3)}:${l.driftSpeed.toFixed(3)}`).join('|'),
    [plan.particles],
  );

  // Whether the drift is filling or melting is a property of the WEATHER, not
  // of how many flakes happened to land this frame: a sky with snow in its
  // plan accumulates, and any other sky thaws. That keeps the drift honest
  // when the widget is resized or the field is re-seeded, neither of which
  // should read as a sudden thaw.
  const snowing = useMemo(() => plan.particles.some(l => l.kind === 'snow'), [plan.particles]);

  useEffect(() => {
    particlesRef.current = seedParticles(plan.particles, Math.max(1, width), Math.max(1, height), spill);
    if (!seededRef.current) {
      seededRef.current = true;
      if (plan.particles.some(l => l.kind === 'snow')) driftRef.current = SNOW_INITIAL_FILL;
    }
    // layerKey is the dependency that matters; plan.particles is read through it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerKey, width, height, spill]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const dpr = Math.min(MAX_DPR, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    const size = (el: HTMLCanvasElement, px: number) => {
      el.width = Math.round(w * dpr);
      el.height = Math.round(px * dpr);
      el.style.width = `${w}px`;
      el.style.height = `${px}px`;
      const c = el.getContext('2d');
      if (c) c.setTransform(dpr, 0, 0, dpr, 0, 0);
      return c;
    };
    const ctx = size(canvas, h);
    if (!ctx) return;
    // The spill canvas is the band BELOW the widget, with its own origin at the
    // bottom edge. It lives outside the frame's clip (see .awx-clip), which is
    // the only reason a drop can be drawn past the edge at all; everything
    // inside the frame — including the scrim that keeps the readouts legible
    // over the particles — is clipped as before.
    const spillCtx = spill && spillRef.current ? size(spillRef.current, SPILL_BAND_PX) : null;

    const paint = (tSec: number) => {
      for (const c of [ctx, spillCtx]) {
        if (!c) continue;
        c.clearRect(0, 0, w, c === ctx ? h : SPILL_BAND_PX);
        // The frame-level pair is the stars and the wind streaks; every other
        // kind sets its own in drawParticle.
        c.strokeStyle = colors.spark;
        c.fillStyle = colors.spark;
        c.lineCap = 'round';
      }
      // The drift goes down first, so a falling flake passes in FRONT of it.
      drawDrift(ctx, w, h, driftRef.current, colors.snow);
      for (const p of particlesRef.current) {
        drawParticle(ctx, p, tSec, h, 0, colors);
        // Only what reaches the band is drawn twice, and the same geometry on
        // both contexts is what makes a streak crossing the edge continuous:
        // each canvas clips its own half of it.
        if (spillCtx && p.y + p.size > h - SPLASH_RISE_PX[1]) {
          drawParticle(spillCtx, p, tSec, h, -h, colors);
        }
      }
      ctx.globalAlpha = 1;
      if (spillCtx) spillCtx.globalAlpha = 1;
    };

    if (!moving || particlesRef.current.length === 0) {
      // Freeze: paint one frame and start no loop. This is the hidden-tab and
      // off-screen case — the field stays where it was, so scrolling back does
      // not pop a freshly seeded one into view. Reduced motion does not reach
      // here at all: it produces a plan with no particles, so this component
      // renders nothing (see the `still` comment in AnimatedWeatherWidget).
      paint(0);
      return;
    }

    let last = 0;
    let stopped = false;
    const step = (now: number) => {
      if (stopped) return;
      const t = now / 1000;
      // Clamp the delta: a tab that was backgrounded for an hour must not
      // teleport every particle on the first frame back.
      const dt = last === 0 ? 0 : Math.min(0.05, t - last);
      last = t;
      const driftTop = snowDepthCapPx(h) * driftRef.current;
      for (const p of particlesRef.current) {
        if (p.kind === 'star') continue;
        // A splashing drop is anchored on the edge for the length of its
        // splash and then goes back to the top. No allocation either way.
        if (p.splashT >= 0) {
          p.splashT += dt;
          if (p.splashT > SPLASH_SEC) {
            p.splashT = -1;
            recycle(p, w, spill);
          }
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'leaf') {
          p.rot += p.rotSpeed * dt;
          // A leaf that has left the box comes back in from the upwind edge
          // with a fresh character, rather than wrapping as the same leaf.
          const out = p.x - p.size > w || p.x + p.size < 0
            || p.y - p.size > h + p.spill || p.y + p.size < -h * 0.2;
          if (out) {
            p.x = p.vx >= 0 ? -p.size * 2 : w + p.size * 2;
            p.y = h * (0.1 + Math.random() * 0.8);
            // Same pairing as `recycle`: a leaf's spill is re-rolled with its
            // character, or the setting drains away over an afternoon.
            p.spill = spill ? between(SPILL_PX[0], SPILL_PX[1], Math.random()) : 0;
            rollLeaf(p, w, h);
          }
          continue;
        }
        if (p.splashes && p.kind === 'rain' && p.y >= h) {
          p.splashT = 0;
          p.y = h;
          continue;
        }
        // A settling flake lands ON the drift — which rises as it fills, so
        // late snow sits on top of early snow rather than sinking through it.
        if (p.settles && p.kind === 'snow' && p.y >= h - driftTop) {
          recycle(p, w, spill);
          continue;
        }
        // Wrap rather than allocate. `p.spill` is 0 unless the setting is on,
        // so this is the original edge by default.
        if (p.y - p.size > h + p.spill) { recycle(p, w, spill); }
        else if (p.y + p.size < 0) { p.y = h + p.size; }
        if (p.x - p.size > w) p.x = -p.size;
        else if (p.x + p.size < 0) p.x = w + p.size;
      }
      // The drift fills while flakes are landing on it and melts when they
      // stop, so changing the weather clears it rather than leaving a bar of
      // snow under a sunny sky. Both rates are per second, so a slow frame
      // advances it by the same amount a fast one does.
      if (snowing) {
        driftRef.current = Math.min(1, driftRef.current + dt / SNOW_FILL_SEC);
      } else if (driftRef.current > 0) {
        driftRef.current = Math.max(0, driftRef.current - dt / SNOW_MELT_SEC);
      }
      paint(t);
      frameRef.current = requestAnimationFrame(step);
    };
    frameRef.current = requestAnimationFrame(step);
    return () => {
      stopped = true;
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    // `colors` belongs here: the frozen branch above paints exactly one frame,
    // so without it a colour changed while the widget is off screen or on a
    // still sky would not appear until something else re-ran the effect. Its
    // identity is stable — the parent memoises it — so this does not restart
    // the animation loop on every render.
  }, [moving, width, height, layerKey, spill, spillRef, snowing, colors]);

  if (plan.particles.length === 0) return null;
  return <canvas ref={canvasRef} className="awx-canvas" aria-hidden="true" />;
};

/**
 * One outgoing sky, fading away over the new one.
 *
 * `background-image` does not interpolate, so the cross-fade cannot be a
 * transition on one layer: the new sky is painted underneath at full opacity
 * and the OLD one fades out on top of it. Mounting at opacity 1 and setting 0
 * in an effect is what gives the transition two values to move between — a
 * layer mounted straight at 0 never animates, which is the way this reads as
 * "working" while snapping.
 */
const FadingSky: React.FC<{ base: string; seconds: number; onDone: () => void }> = ({ base, seconds, onDone }) => {
  const [out, setOut] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setOut(true));
    const timer = setTimeout(onDone, seconds * 1000 + 120);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [seconds, onDone]);
  return <div className="awx-sky" style={{ backgroundImage: base, opacity: out ? 0 : 1 }} />;
};

export interface AnimatedWeatherSkyProps {
  condition: SkyCondition;
  phase: SkyPhase;
  plan: MotionPlan;
  width: number;
  height: number;
  glow: 'default' | 'wide' | 'compact';
  moving: boolean;
  /** The sun or the moon, when the layout has room for one. */
  body?: { kind: 'sun' | 'moon'; placement: CelestialPlacement; moonFraction: number } | null;
  /** 'always' keeps the CSS media-query backstop from stopping the layers. */
  motionAlways?: boolean;
  /** Seconds for the sky's cross-fade; 0 disables it. */
  dissolveSec?: number;
  /**
   * Which register the sky is painted in, and any colours the user chose.
   *
   * A bare palette id is still accepted — `SkyStyle` is the union — so this
   * prop did not change shape for any caller that was only setting a palette.
   */
  palette?: SkyStyle;
  /** What rain and snow are drawn in. See animatedWeatherParticleColors. */
  particleColors?: ParticlePaints;
}

export const AnimatedWeatherSky: React.FC<AnimatedWeatherSkyProps> = ({
  condition, phase, plan, width, height, glow, moving, body, motionAlways, dissolveSec, palette,
  particleColors,
}) => {
  const paints = particleColors ?? PARTICLE_COLORS;
  // The fog band is a CSS gradient, so its colour travels as three channels for
  // `rgba(var(--awx-fog-tint), var(--awx-fog-core))`. Substitution happens
  // before the value is parsed, which is what keeps this working on the old
  // WebViews the rest of this file is careful about.
  //
  // IT COMES OFF THE APPEARANCE, NOT A PROP, for the same reason the scrim
  // direction does: the fog is in the contrast model now (POT-3328), so the
  // colour painted here has to be the colour `sampleSkyAt` measured. A second
  // channel for it would be a way for the two to disagree.
  const fogTint = useMemo(() => {
    const rgb = resolveAppearance(palette).fogColor ?? parseHex(SKY_FOG_COLOR)!;
    return rgb.map(v => Math.round(v * 255)).join(', ');
  }, [palette]);
  const colors = useMemo(() => skyColors(condition, phase, palette), [condition, phase, palette]);
  const geometry = SKY_GLOWS[glow];
  const seconds = dissolveSec ?? SKY_DISSOLVE_SEC;
  const key = `${condition}/${phase}`;
  const base = skyBaseGradient(colors);

  // The outgoing skies, newest first. Normally zero or one; a sky that changes
  // twice inside one dissolve legitimately has two, and each removes itself.
  const [outgoing, setOutgoing] = useState<{ id: number; base: string }[]>([]);
  const lastKey = useRef(key);
  const lastBase = useRef(base);
  const nextId = useRef(0);
  useEffect(() => {
    if (lastKey.current !== key) {
      const previous = lastBase.current;
      lastKey.current = key;
      lastBase.current = base;
      if (seconds > 0 && moving) {
        const id = nextId.current++;
        setOutgoing(list => [{ id, base: previous }, ...list].slice(0, 2));
      }
    } else {
      lastBase.current = base;
    }
  }, [key, base, seconds, moving]);
  const dropOutgoing = useCallback((id: number) => {
    setOutgoing(list => list.filter(l => l.id !== id));
  }, []);

  // The three depths' colours, derived from this sky rather than tabled — see
  // cloudTints. The alpha each depth is drawn at comes with them.
  const tints = useMemo(
    () => cloudTints(condition, phase, CLOUD_DEPTHS, CLOUD_NIGHT_SCALE, palette),
    [condition, phase, palette],
  );

  const spillRef = useRef<HTMLCanvasElement | null>(null);

  // The three parts' boxes, straight from CLOUD_PARTS rather than hand-copied
  // into the stylesheet. Constant, so it is computed once.
  const cloudParts = useMemo(() => cloudPartBackground(), []);

  return (
    <div
      className={`awx-root${moving ? '' : ' awx-still'}${motionAlways ? ' awx-motion-always' : ''}`}
      style={{ '--awx-dissolve': `${seconds}s` } as React.CSSProperties}
      aria-hidden="true"
    >
      {/* Everything inside the widget's own frame. The clip is HERE rather than
        * on .awx-root so the spill band below can escape it — a cloud drifts
        * from -60% to 260% of its own width, so something has to clip. */}
      <div className="awx-clip">
        {/* The new sky underneath, at full opacity, with the old ones fading
          * away over it — see FadingSky for why it is this way round. */}
        <div className="awx-sky" style={{ backgroundImage: base, opacity: 1, transition: 'none' }} />
        {outgoing.map(layer => (
          <FadingSky
            key={layer.id}
            base={layer.base}
            seconds={seconds}
            onDone={() => dropOutgoing(layer.id)}
          />
        ))}
        <div className="awx-glow" style={{ backgroundImage: skyGlowGradient(geometry, colors.glow) }} />

        {/* Above the glow and BELOW the clouds, fog, particles and scrim — so a
          * cloud passes in front of the sun rather than behind it, and the same
          * scrim that keeps the readouts legible dims the disc with the sky. */}
        {body && (
          <CelestialBody
            kind={body.kind}
            placement={body.placement}
            condition={condition}
            moonFraction={body.moonFraction}
            width={width}
            height={height}
          />
        )}

        {plan.clouds.map((cloud, i) => {
          const depth = CLOUD_DEPTHS[cloud.depth];
          const tint = tints[cloud.depth];
          return (
            <div
              key={`cloud-${cloud.depth}-${i}`}
              className={`awx-cloud awx-cloud-${depth.name}${plan.cloudsReversed ? ' awx-cloud-rev' : ''}`}
              style={{
                top: `${cloud.topPx}px`,
                width: `${cloud.widthPx}px`,
                height: `${cloud.heightPx}px`,
                // Per cloud, and never above the depth's own alpha — see
                // CloudBand.alphaScale for why the jitter only goes down.
                opacity: Number((tint.alpha * cloud.alphaScale).toFixed(3)),
                '--awx-y0': `${cloud.riseFromPx}px`,
                '--awx-y1': `${cloud.riseToPx}px`,
                '--awx-period': `${cloud.periodSec}s`,
                '--awx-delay': `${cloud.delaySec}s`,
                '--awx-still-x': `${cloud.stillXPct}%`,
                '--awx-cloud-rgb': tint.rgb,
                '--awx-cloud-a': CLOUD_PART_ALPHA,
                '--awx-cloud-solid': `${Math.round(depth.solidStop * 100)}%`,
                '--awx-cloud-blur': `${depth.blurPx}px`,
                backgroundSize: cloudParts.size,
                backgroundPosition: cloudParts.position,
              } as React.CSSProperties}
            />
          );
        })}

        {/* The geometry and the alpha are BOTH from sky.ts, because both are in
          * the contrast model — see the fog header there. The bands used to
          * carry their own numbers here and a `phase === 'night' ? 0.18 : 0.34`
          * nothing measured, which is how `foggy` shipped at 2.19:1. */}
        {skyFogBands(condition).slice(0, plan.fogBands).map((band, i) => (
          <div
            key={`fog-${i}`}
            className="awx-fog"
            style={{
              top: `${band.top * 100}%`,
              height: `${band.height * 100}%`,
              '--awx-period': `${34 + i * 13}s`,
              '--awx-delay': `${-i * 7}s`,
              '--awx-fog-core': skyFogAlpha(condition, phase),
              '--awx-fog-tint': fogTint,
            } as React.CSSProperties}
          />
        ))}

        <ParticleCanvas
          plan={plan}
          width={width}
          height={height}
          moving={moving}
          spillRef={spillRef}
          colors={paints}
        />

        {plan.lightning && (
          <div className="awx-lightning" style={{ '--awx-period': '11s' } as React.CSSProperties} />
        )}

        {/* The scrim goes last so it sits over the particles too: rain in front
          * of the readouts would be as unreadable as a bright sky behind them. */}
        <div className="awx-scrim" style={{ backgroundImage: skyScrimGradient(colors) }} />
      </div>

      {/* The spill band: outside the clip, below the frame, and nothing else is
        * ever drawn here. On for new widgets and switchable per widget — see
        * `animatedWeatherSpill` in animatedWeather/config.ts for what the two
        * halves of that default are, and why unset still means off. */}
      {plan.spill && plan.particles.length > 0 && (
        <canvas
          ref={spillRef}
          className="awx-spill"
          style={{ top: `${Math.max(1, Math.round(height))}px` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
};
