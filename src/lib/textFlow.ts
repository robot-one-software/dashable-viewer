// Text flow: how a widget's text behaves when it does not fit its box.
// Pure helpers for OverflowText.tsx (keyframes, durations, gaps, line clamp),
// with no DOM access so they run under node:test.

export type TextFlow = 'wrap' | 'single-line';
export type TextOverflowBehavior = 'clip' | 'ellipsis' | 'bounce' | 'marquee';
export type TextAxis = 'x' | 'y';

export const TEXT_FLOW_DEFAULTS = {
  flow: 'wrap' as TextFlow,
  behavior: 'clip' as TextOverflowBehavior,
  /** pixels per second */
  speed: 40,
  /** pause at each end of a bounce, and before each marquee loop */
  pauseMs: 1500,
};

export const TEXT_FLOW_OPTIONS: { value: TextFlow; label: string; hint: string }[] = [
  { value: 'wrap', label: 'Wrap', hint: 'Text wraps onto new lines. Overflow is measured top to bottom.' },
  { value: 'single-line', label: 'Single line', hint: 'Text stays on one line. Overflow is measured left to right.' },
];

export const TEXT_OVERFLOW_OPTIONS: { value: TextOverflowBehavior; label: string; hint: string }[] = [
  { value: 'clip', label: 'Clip', hint: 'Cut off at the edge of the box.' },
  { value: 'ellipsis', label: 'Ellipsis', hint: 'Cut off with an ellipsis (…).' },
  { value: 'bounce', label: 'Bounce', hint: 'Slides to the far end, pauses, and slides back, so the whole text can be read.' },
  { value: 'marquee', label: 'Marquee', hint: 'Scrolls continuously, looping with a gap.' },
];

/**
 * Does this mode need the measuring layout (a box that fills its parent so the
 * overflow can be read)? Clip, and a single-line ellipsis, are plain CSS and
 * keep the widget's original flow — so existing dashboards render unchanged.
 */
export const textFlowNeedsMeasure = (flow: TextFlow | undefined, behavior: TextOverflowBehavior | undefined): boolean => {
  const b = behavior ?? TEXT_FLOW_DEFAULTS.behavior;
  const f = flow ?? TEXT_FLOW_DEFAULTS.flow;
  return b === 'bounce' || b === 'marquee' || (b === 'ellipsis' && f === 'wrap');
};

/** The axis text moves along: single lines scroll sideways, wrapped text scrolls up. */
export const axisForFlow = (flow: TextFlow): TextAxis => (flow === 'single-line' ? 'x' : 'y');

/** Does the content exceed the box? One pixel of slack absorbs rounding. */
export const isOverflowing = (contentSize: number, boxSize: number): boolean => contentSize - boxSize > 1;

/** The gap between a marquee's copies: a quarter of the box, at least 48 px. */
export const marqueeGap = (boxSize: number): number => Math.max(48, Math.round(boxSize * 0.25));

/** How many whole lines fit in the box (for a wrapped ellipsis). */
export const lineClampFor = (boxHeight: number, lineHeight: number): number =>
  Math.max(1, Math.floor(boxHeight / Math.max(1, lineHeight)));

export interface TextAnimation {
  keyframes: Array<{ transform: string; offset?: number; easing?: string }>;
  /** ms */
  duration: number;
}

const translate = (axis: TextAxis, px: number) => (axis === 'x' ? `translateX(${-px}px)` : `translateY(${-px}px)`);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Bounce: pause at the start, travel to the far end, pause, travel back.
 * `distance` is the overflow in px. Travel time comes from the speed.
 */
export function bounceAnimation(distance: number, speed: number, pauseMs: number, axis: TextAxis): TextAnimation {
  const d = Math.max(0, distance);
  const travel = (d / Math.max(1, speed)) * 1000;
  const pause = Math.max(0, pauseMs);
  const duration = Math.max(1, 2 * travel + 2 * pause);
  const p = pause / duration;
  const t = travel / duration;
  return {
    duration,
    keyframes: [
      { transform: translate(axis, 0), offset: 0 },
      { transform: translate(axis, 0), offset: r3(p), easing: 'ease-in-out' },
      { transform: translate(axis, d), offset: r3(p + t) },
      { transform: translate(axis, d), offset: r3(2 * p + t), easing: 'ease-in-out' },
      { transform: translate(axis, 0), offset: 1 },
    ],
  };
}

/**
 * Marquee: a pause, then one copy's length plus the gap scrolls past at a
 * constant speed; the second copy is then exactly where the first began, so
 * the loop is seamless.
 */
export function marqueeAnimation(contentSize: number, gap: number, speed: number, pauseMs: number, axis: TextAxis): TextAnimation {
  const distance = Math.max(0, contentSize) + Math.max(0, gap);
  const travel = (distance / Math.max(1, speed)) * 1000;
  const pause = Math.max(0, pauseMs);
  const duration = Math.max(1, travel + pause);
  return {
    duration,
    keyframes: [
      { transform: translate(axis, 0), offset: 0 },
      { transform: translate(axis, 0), offset: r3(pause / duration), easing: 'linear' },
      { transform: translate(axis, distance), offset: 1 },
    ],
  };
}
