// What a sky measures, and which text colour it gets.
//
// Bill asked for per-colour overrides and was shown the three ways of keeping
// the widget readable afterwards. He picked two of them (POT-3231, 2026-11-26):
//
//   *"Let me pick any sky colour, show me what it measures, work the text
//   colour out for me"*
//
// This file is both halves of that sentence.
//
//   * `skyReadability` works the text colour out. Two candidates, light on a
//     darkening scrim and dark on a lightening one, each measured as a
//     COMPLETE SKY and the better one kept.
//   * `worstSkyReadability` is what the properties panel prints next to the
//     picker: the worst contrast the chosen colours produce anywhere, and which
//     sky produces it.
//
// THE POINT IS THAT THESE ARE THE SAME MEASUREMENT THE TEST MAKES. The contrast
// sweep in tests/unit/animatedWeatherSky.test.ts could guarantee WCAG AA
// because every colour in play was a constant of a known palette; a user-chosen
// sky is not in any sweep's fixtures and never can be. What replaces the
// fixture is this: the renderer, the panel and the test all run the same
// function over the same regions with the same glow and the same sun, so the
// number the user reads is the number the widget will draw.
//
// Plain TypeScript, no React and no `@/` alias, so `npm run test:unit` loads it.

import {
  SKY_CONDITIONS,
  SKY_FAMILIES,
  SKY_GLOW,
  SKY_GLOW_COMPACT,
  SKY_GLOW_WIDE,
  SKY_PHASES,
  SKY_TEXT_CANDIDATES,
  SKY_TEXT_SECONDARY_ALPHA,
  composite,
  contrastRatio,
  oklchToSrgb,
  resolveAppearance,
  sampleSkyAt,
  skyFamilyOf,
  toHex,
  type GlowGeometry,
  type Oklch,
  type ScrimDirection,
  type SkyCondition,
  type SkyFamily,
  type SkyPhase,
  type SkyStyle,
  withScrim,
} from './sky.ts';
import { textRegions, type LayoutMode } from './layout.ts';
import {
  CELESTIAL_MAX_REACH,
  CONTRAST_ASPECTS,
  celestialFitsLayout,
  celestialSweepPlacements,
  discContribution,
  discGeometry,
  moonGeometry,
  moonPaint,
  sunPaint,
  type CelestialPlacement,
  type DiscGeometry,
} from './celestial.ts';

/** WCAG 2.1 AA for text that is not large-scale. */
export const AA_NORMAL = 4.5;

/**
 * Samples per axis, per text region. 16 steps = 17 samples, the same grid the
 * contrast test sweeps — fine enough that the corner nearest the glow, which is
 * always the worst point, is sampled rather than interpolated.
 *
 * It is the same number in both places on purpose. A coarser grid here would
 * make the panel's number OPTIMISTIC relative to the test's, which is the one
 * direction a readability measurement must not be wrong in, and the gap would
 * be invisible: both would still print a plausible ratio.
 */
const STEPS = 16;

/** One point text can land on, and the discs that can reach it. */
interface Sample {
  x: number;
  y: number;
  /** Indices into `PLACEMENTS`, paired with the aspect that brings them in range. */
  discs: { placement: CelestialPlacement; aspect: number }[];
}

const PLACEMENTS = celestialSweepPlacements();

const SAMPLES_BY_MODE = new Map<LayoutMode, Sample[]>();

/**
 * The sample grid for a layout, with each point's reachable discs resolved once.
 *
 * THE DISC FILTER IS WHY THIS IS AFFORDABLE AT RENDER TIME. The naive sweep is
 * 578 points x 180 placements x 4 aspects, which measures at about 20 ms per sky
 * and 1.2 s for all sixty — fine for a test, not for a properties panel that
 * re-measures as a colour picker is dragged. But a disc is confined to the
 * upper-right band (CELESTIAL_BAND) and the readouts are not, so almost none of
 * those pairs can contribute anything: measured 2026-11-26, only 40 of the 578
 * points are within reach of ANY placement, and the average point has 0.73
 * candidates. Filtering on geometry alone — which is condition-independent, so
 * it can be cached — leaves about 420 disc evaluations per sky instead of
 * 416,160, and the result is EXACT rather than approximate, because a pair
 * outside `CELESTIAL_MAX_REACH` contributes zero alpha by construction.
 */
function samplesFor(mode: LayoutMode): Sample[] {
  const cached = SAMPLES_BY_MODE.get(mode);
  if (cached) return cached;
  const discsAllowed = celestialFitsLayout(mode);
  const out: Sample[] = [];
  for (const region of textRegions(mode)) {
    for (let i = 0; i <= STEPS; i++) {
      for (let j = 0; j <= STEPS; j++) {
        const x = region.x0 + ((region.x1 - region.x0) * i) / STEPS;
        const y = region.y0 + ((region.y1 - region.y0) * j) / STEPS;
        const discs: Sample['discs'] = [];
        if (discsAllowed) {
          for (const placement of PLACEMENTS) {
            for (const aspect of CONTRAST_ASPECTS) {
              const [sx, sy] = aspect >= 1 ? [aspect, 1] : [1, 1 / aspect];
              const d = Math.hypot((x - placement.x) * sx, (y - placement.y) * sy);
              if (d < CELESTIAL_MAX_REACH) discs.push({ placement, aspect });
            }
          }
        }
        out.push({ x, y, discs });
      }
    }
  }
  SAMPLES_BY_MODE.set(mode, out);
  return out;
}

/** Every (layout, glow) pair the widget can actually produce. */
export const READABILITY_CASES: readonly { label: string; mode: LayoutMode; glow: GlowGeometry }[] = [
  { label: 'stack / default sun', mode: 'stack', glow: SKY_GLOW },
  { label: 'stack / landscape sun', mode: 'stack', glow: SKY_GLOW_WIDE },
  { label: 'strip / compact sun', mode: 'strip', glow: SKY_GLOW_COMPACT },
];

export interface Measurement {
  /** The worst contrast ratio anywhere text can land. */
  ratio: number;
  x: number;
  y: number;
  /** Whether the worst point was the secondary (80% opacity) text. */
  secondary: boolean;
}

/**
 * The worst contrast one candidate text colour gets on one sky.
 *
 * The scrim travels with the candidate rather than being a separate decision.
 * The scrim's whole job is to push the lower sky AWAY from the text, so a dark
 * text colour over a darkening scrim measures a sky the widget would never
 * draw — and would make the dark candidate look worse than it is, which is how
 * a derivation ends up never flipping.
 */
function measure(
  condition: SkyCondition,
  phase: SkyPhase,
  mode: LayoutMode,
  glow: GlowGeometry,
  style: SkyStyle,
  candidate: { text: Oklch; scrim: ScrimDirection },
): Measurement {
  const scrimmed = withScrim(style, candidate.scrim);
  const sunColor = resolveAppearance(style).sunColor;
  const text = oklchToSrgb(candidate.text);
  const night = phase === 'night' || condition === 'clear-night';
  // One geometry per placement per sky, not per sample: the paint depends on
  // the condition and the placement, never on where the text is.
  const geometries = new Map<CelestialPlacement, DiscGeometry>();
  const geometryFor = (placement: CelestialPlacement): DiscGeometry => {
    let g = geometries.get(placement);
    if (!g) {
      g = night
        // The brightest moon is the full one; a crescent is dimmer, so the full
        // moon is the only case worth measuring.
        ? discGeometry(placement, moonPaint(moonGeometry(0.5), condition))
        : discGeometry(placement, sunPaint(placement, condition, sunColor));
      geometries.set(placement, g);
    }
    return g;
  };

  let worst: Measurement = { ratio: Infinity, x: 0, y: 0, secondary: false };
  const score = (bg: [number, number, number], x: number, y: number): void => {
    const primary = contrastRatio(text, bg);
    if (primary < worst.ratio) worst = { ratio: primary, x, y, secondary: false };
    const secondary = contrastRatio(composite(bg, text, SKY_TEXT_SECONDARY_ALPHA), bg);
    if (secondary < worst.ratio) worst = { ratio: secondary, x, y, secondary: true };
  };

  for (const sample of samplesFor(mode)) {
    const sky = sampleSkyAt(condition, phase, sample.x, sample.y, glow, scrimmed);
    score(sky, sample.x, sample.y);
    for (const { placement, aspect } of sample.discs) {
      const { rgb, alpha } = discContribution(geometryFor(placement), sample.x, sample.y, aspect);
      if (alpha <= 0) continue;
      score(composite(sky, rgb, alpha), sample.x, sample.y);
    }
  }
  return worst;
}

/**
 * Both candidates' worst contrast on one sky, in SKY_TEXT_CANDIDATES order.
 *
 * Exported for the property tests. `skyReadability` returns only the candidate
 * it picked, so without this a test asking "was a readable option available and
 * not taken?" would have to re-derive the alternative by hand — which is how a
 * test ends up asserting against a second implementation of the thing it is
 * checking rather than against the thing itself.
 */
export function candidateRatios(
  condition: SkyCondition,
  phase: SkyPhase,
  mode: LayoutMode,
  glow: GlowGeometry,
  style?: SkyStyle,
): number[] {
  return SKY_TEXT_CANDIDATES.map(c => measure(condition, phase, mode, glow, style, c).ratio);
}

export interface SkyReadability {
  text: Oklch;
  /** Ready for a `color` style. */
  textHex: string;
  scrim: ScrimDirection;
  /** The worst contrast this text gets on this sky, anywhere text can land. */
  ratio: number;
  /** Does it clear WCAG AA for body text? */
  ok: boolean;
  /** True when the derivation moved off the palette's own text colour. */
  derived: boolean;
}

/**
 * The text colour for one sky, derived from the sky itself.
 *
 * THE PALETTE'S OWN TEXT WINS UNLESS IT HAS STOPPED WORKING, and that rule is
 * the whole of the no-regression argument. All four shipped palettes clear AA
 * on all sixty skies — measured 4.51, 5.19, 8.05 and 5.55 at their floors — so
 * for any widget with no custom colour this function returns exactly what
 * `palette.text` returned before POT-3231, by construction rather than by
 * coincidence. It is only a chosen colour that can push the preferred candidate
 * under the bar, and only then does the other one get a look.
 *
 * Preferring rather than maximising also keeps the text STILL. Picking whichever
 * candidate scored higher would flip the readouts between near-white and
 * near-black as the weather changed, on skies where both were comfortably
 * readable — a dashboard that changes its mind about its own type colour at
 * dusk for no visible reason.
 */
export function skyReadability(
  condition: SkyCondition,
  phase: SkyPhase,
  mode: LayoutMode,
  glow: GlowGeometry,
  style?: SkyStyle,
): SkyReadability {
  const palette = resolveAppearance(style).palette;
  const sameColor = (a: Oklch, b: Oklch) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const preferred = SKY_TEXT_CANDIDATES.find(c => sameColor(c.text, palette.text))
    ?? { text: palette.text, scrim: palette.scrim };
  const first = measure(condition, phase, mode, glow, style, preferred);
  if (first.ratio >= AA_NORMAL) {
    return {
      text: preferred.text,
      textHex: toHex(oklchToSrgb(preferred.text)),
      scrim: preferred.scrim,
      ratio: first.ratio,
      ok: true,
      derived: false,
    };
  }
  const other = SKY_TEXT_CANDIDATES.find(c => !sameColor(c.text, preferred.text));
  if (!other) {
    return {
      text: preferred.text,
      textHex: toHex(oklchToSrgb(preferred.text)),
      scrim: preferred.scrim,
      ratio: first.ratio,
      ok: false,
      derived: false,
    };
  }
  const second = measure(condition, phase, mode, glow, style, other);
  // Strictly better, so a tie keeps the palette's own colour.
  const flip = second.ratio > first.ratio;
  const chosen = flip ? other : preferred;
  const ratio = flip ? second.ratio : first.ratio;
  return {
    text: chosen.text,
    textHex: toHex(oklchToSrgb(chosen.text)),
    scrim: chosen.scrim,
    ratio,
    ok: ratio >= AA_NORMAL,
    derived: flip,
  };
}

export interface WorstReadability {
  /** The worst ratio across every condition, phase and layout. */
  ratio: number;
  ok: boolean;
  condition: SkyCondition;
  phase: SkyPhase;
  /** Which layout and sun produced it. */
  label: string;
  /** Skies where the derivation had to leave the palette's text colour. */
  derivedCount: number;
  /** Skies that do not clear AA whichever text colour is used. */
  failing: { condition: SkyCondition; phase: SkyPhase; ratio: number }[];
}

export interface SkyColorReport {
  /** The worst sky anywhere, which is the headline number. */
  overall: WorstReadability;
  /** The worst sky within each colour group, so each picker can show its own. */
  byFamily: Record<SkyFamily, WorstReadability>;
}

/**
 * What a set of chosen colours measures, across every sky the widget can show.
 *
 * This is what the properties panel prints, and it is the WORST case rather
 * than the current sky's: a dashboard on a kitchen wall reaches every one of
 * these over a year, and the user is choosing colours now.
 *
 * ONE PASS FOR ALL EIGHT NUMBERS. The headline and the seven per-group figures
 * come out of the same sweep because the panel re-measures whenever a colour
 * changes — eight separate sweeps would be eight times 145 ms of blocked main
 * thread every time a picker settled.
 */
export function skyColorReport(style?: SkyStyle): SkyColorReport {
  const blank = (): WorstReadability => ({
    ratio: Infinity, ok: true, condition: SKY_CONDITIONS[0], phase: SKY_PHASES[0],
    label: '', derivedCount: 0, failing: [],
  });
  const overall = blank();
  const byFamily = Object.fromEntries(
    SKY_FAMILIES.map(f => [f, blank()]),
  ) as Record<SkyFamily, WorstReadability>;

  for (const condition of SKY_CONDITIONS) {
    const family = byFamily[skyFamilyOf(condition)];
    for (const phase of SKY_PHASES) {
      // The worst of the three (layout, sun) cases, because a widget can be
      // dragged into any of them without the colours being revisited.
      let sky = { ratio: Infinity, label: '', derived: false };
      for (const kase of READABILITY_CASES) {
        const r = skyReadability(condition, phase, kase.mode, kase.glow, style);
        if (r.ratio < sky.ratio) sky = { ratio: r.ratio, label: kase.label, derived: r.derived };
      }
      for (const target of [overall, family]) {
        if (sky.derived) target.derivedCount++;
        if (sky.ratio < AA_NORMAL) target.failing.push({ condition, phase, ratio: sky.ratio });
        if (sky.ratio < target.ratio) {
          target.ratio = sky.ratio;
          target.condition = condition;
          target.phase = phase;
          target.label = sky.label;
        }
      }
    }
  }
  for (const target of [overall, ...Object.values(byFamily)]) {
    target.ok = target.ratio >= AA_NORMAL;
  }
  return { overall, byFamily };
}

/** Just the headline. */
export function worstSkyReadability(style?: SkyStyle): WorstReadability {
  return skyColorReport(style).overall;
}
