'use client';

import { useEffect, useRef, useState } from 'react';

// When the animated sky is allowed to move.
//
// A wall tablet shows one dashboard for months. The cheapest frame is the one
// that is never drawn, so the gate is deliberately conservative: motion is OFF
// unless all four of these hold.
//
//   1. the operating system is not asking for reduced motion;
//   2. the document is visible (the tab is foregrounded, the screen is awake);
//   3. the widget itself is on screen;
//   4. the widget's own motion setting is not 'off'.
//
// Each is a real case on a real dashboard — a kiosk cycling pages leaves nine
// of ten widgets off screen, and an HA panel in a background tab is the normal
// state of a phone.
//
// Two implementation notes that matter more than they look:
//
//   * `visibilitychange` is the ONLY reliable "the screen went to sleep" signal
//     available to a web page. `blur` fires for a focused input; `pagehide`
//     fires too late.
//   * The IntersectionObserver uses a 10% root margin, so a widget scrolling
//     into view has already started animating by the time it arrives rather
//     than popping into motion.

export type MotionSetting = 'auto' | 'always' | 'off';

export interface MotionGate {
  /** True when the widget may animate right now. */
  moving: boolean;
  /** True when the OS asked for reduced motion (shown in the properties panel). */
  prefersReduced: boolean;
  /** Why it is still: for the editor, never for the dashboard. */
  reason: 'moving' | 'reduced-motion' | 'tab-hidden' | 'off-screen' | 'switched-off';
}

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

/**
 * `setting` is the widget's own switch. 'always' overrides the OS preference —
 * which is a deliberate escape hatch rather than an oversight: some wall
 * tablets ship with reduce-motion on at the OS level and their owner still
 * wants the sky to move. It does NOT override the visibility or on-screen
 * gates, because those are about not burning a battery for nothing.
 */
export function useMotionGate(
  ref: React.RefObject<Element | null>,
  setting: MotionSetting = 'auto',
): MotionGate {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const [visible, setVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden');
  const [onScreen, setOnScreen] = useState(true);
  // Without an IntersectionObserver we cannot tell, so we assume on screen —
  // failing toward "it animates" is right here: a sky that never moves on an
  // older browser is a bug report, and a few extra frames is not.
  const observed = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      return;
    }
    const onChange = () => setReduced(mq.matches);
    onChange();
    // Safari before 14 has only the deprecated listener API.
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onChange = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    observed.current = true;
    const io = new IntersectionObserver(
      entries => { for (const e of entries) setOnScreen(e.isIntersecting); },
      { rootMargin: '10%', threshold: 0 },
    );
    io.observe(node);
    return () => { io.disconnect(); observed.current = false; };
  }, [ref]);

  const reason: MotionGate['reason'] =
    setting === 'off' ? 'switched-off'
      : reduced && setting !== 'always' ? 'reduced-motion'
        : !visible ? 'tab-hidden'
          : !onScreen ? 'off-screen'
            : 'moving';

  return { moving: reason === 'moving', prefersReduced: reduced, reason };
}
