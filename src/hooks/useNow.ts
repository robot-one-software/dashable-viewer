'use client';

// A ticking "now" for widgets that show elapsed or remaining time. All
// subscribers on the same cadence share one interval (twenty gauges, one
// timer), ticks pause while the tab is hidden and resume with a fresh value
// when it is shown again. Pass null to not tick at all.

import { useEffect, useState } from 'react';

type Group = { timer: ReturnType<typeof setInterval>; subs: Set<() => void> };
const groups = new Map<number, Group>();

const subscribe = (ms: number, cb: () => void): (() => void) => {
  let group = groups.get(ms);
  if (!group) {
    const subs = new Set<() => void>();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      subs.forEach(fn => fn());
    }, ms);
    group = { timer, subs };
    groups.set(ms, group);
  }
  group.subs.add(cb);
  return () => {
    const g = groups.get(ms);
    if (!g) return;
    g.subs.delete(cb);
    if (g.subs.size === 0) { clearInterval(g.timer); groups.delete(ms); }
  };
};

export function useNow(intervalMs: number | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (intervalMs === null || intervalMs === undefined) return;
    const tick = () => setNow(Date.now());
    tick();
    const unsubscribe = subscribe(Math.max(16, Math.round(intervalMs)), tick);
    const onVisible = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', onVisible); };
  }, [intervalMs]);
  return now;
}
