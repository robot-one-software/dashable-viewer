'use client';

// Renders one animated background effect from src/lib/backgroundEffects as an
// absolutely-positioned layer BEHIND its siblings (z-index 0, first-child
// placement). container-type:size makes the effect's container-query units
// resolve against this layer, so the same effect scales correctly on a
// full-screen dashboard and inside a small visual box.
//
// The effect DOM is injected imperatively and only rewritten when the effect
// SETTINGS change — parent re-renders (entity updates, editor state) never
// touch the animated nodes, so CSS animations never restart mid-flight.

import React, { useEffect, useMemo, useRef } from 'react';
import { buildEffect, type BackgroundEffectConfig } from '@/lib/backgroundEffects';

interface BackgroundEffectLayerProps {
  config?: BackgroundEffectConfig | null;
  /** Stable id namespacing this instance's CSS (widget id, or 'dashbg'). */
  uid: string;
}

const signatureOf = (config: BackgroundEffectConfig | null | undefined): string =>
  config && config.type && config.type !== 'none'
    ? `${config.type}|${(config.colors || []).join(',')}|${config.density}|${config.speed}|${config.opacity}|${config.size}`
    : '';

const BackgroundEffectLayerInner: React.FC<BackgroundEffectLayerProps> = ({ config, uid }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const signature = signatureOf(config);
  const built = useMemo(
    () => (signature ? buildEffect(config, uid) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, uid],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!built) { host.innerHTML = ''; return; }
    host.style.opacity = String(built.opacity);
    host.innerHTML = `<style>${built.css}</style><div style="position:absolute;inset:0">${built.html}</div>`;
  }, [built]);

  if (!signature) return null;
  return (
    <div
      ref={hostRef}
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        containerType: 'size',
      } as React.CSSProperties}
    />
  );
};

// Memoized on the effect SIGNATURE (not object identity), so store updates
// that recreate an identical config object don't re-render the layer at all.
export const BackgroundEffectLayer = React.memo(
  BackgroundEffectLayerInner,
  (prev, next) => prev.uid === next.uid && signatureOf(prev.config) === signatureOf(next.config),
);

export default BackgroundEffectLayer;
