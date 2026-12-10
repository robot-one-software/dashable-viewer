'use client';

// Scene lighting for a picture: the same tint and key light as the layer, but
// applied through an SVG filter on the picture's own pixels. A masked overlay
// needs the picture as a CSS mask, and browsers refuse a cross-origin image
// there (Home Assistant's /local files, cloud storage), so the overlay simply
// vanished. A filter reads the rendered element instead, so it works for any
// origin, for processed frames and for video, and keeps the alpha channel:
// transparent surround stays transparent. The look eases over the configured
// fade with a small tween, since filter attributes do not transition in CSS.

import React, { useEffect, useRef, useState } from 'react';
import type { SceneLook } from '@/lib/sceneLighting';

const parseRgb = (css: string): [number, number, number] => {
  const m = css.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpRgb = (a: string, b: string, t: number) => {
  const [r1, g1, b1] = parseRgb(a); const [r2, g2, b2] = parseRgb(b);
  return `rgb(${Math.round(lerp(r1, r2, t))}, ${Math.round(lerp(g1, g2, t))}, ${Math.round(lerp(b1, b2, t))})`;
};
const lerpLook = (a: SceneLook, b: SceneLook, t: number): SceneLook => ({
  tintColor: lerpRgb(a.tintColor, b.tintColor, t),
  tintOpacity: lerp(a.tintOpacity, b.tintOpacity, t),
  keyColor: lerpRgb(a.keyColor, b.keyColor, t),
  keyX: lerp(a.keyX, b.keyX, t),
  keyY: lerp(a.keyY, b.keyY, t),
  keyOpacity: lerp(a.keyOpacity, b.keyOpacity, t),
  keyRadius: lerp(a.keyRadius, b.keyRadius, t),
});
const sameLook = (a: SceneLook | null, b: SceneLook | null) =>
  a === b || (!!a && !!b && a.tintColor === b.tintColor && a.tintOpacity === b.tintOpacity && a.keyColor === b.keyColor
    && a.keyX === b.keyX && a.keyY === b.keyY && a.keyOpacity === b.keyOpacity && a.keyRadius === b.keyRadius);

/** Eases from the shown look to a new target over `ms`; null (lighting off) applies at once. */
export function useTweenedLook(target: SceneLook | null, ms: number): SceneLook | null {
  const [shown, setShown] = useState<SceneLook | null>(target);
  const shownRef = useRef<SceneLook | null>(target);
  const frame = useRef<number | null>(null);
  useEffect(() => {
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    const from = shownRef.current;
    if (!target || !from || ms <= 0 || sameLook(from, target)) {
      shownRef.current = target; setShown(target); return;
    }
    const started = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / ms);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const next = t >= 1 ? target : lerpLook(from, target, eased);
      shownRef.current = next; setShown(next);
      if (t < 1) frame.current = requestAnimationFrame(step); else frame.current = null;
    };
    frame.current = requestAnimationFrame(step);
    return () => { if (frame.current !== null) cancelAnimationFrame(frame.current); };
  }, [target, ms]);
  return shown;
}

/** A DOM id safe for url(#…). */
export const sceneFilterId = (widgetId: string) => `scene-light-${widgetId.replace(/[^A-Za-z0-9_-]/g, '-')}`;

/**
 * The filter definition. Apply `filter: url(#id)` to the element that paints
 * the picture. Multiply tint on the picture's colour, a screened point light
 * for the key light, then the picture's own alpha restored.
 */
export const SceneLightingFilterDefs: React.FC<{ id: string; look: SceneLook }> = ({ id, look }) => {
  const keyOn = look.keyOpacity > 0.001;
  return (
    <svg width="0" height="0" aria-hidden style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB" primitiveUnits="objectBoundingBox">
        <feFlood floodColor={look.tintColor} floodOpacity={look.tintOpacity} result="tint" />
        <feBlend in="tint" in2="SourceGraphic" mode="multiply" result="tinted" />
        {keyOn && (
          <>
            {/* A flat surface lit by a point light gives a soft disc around (keyX, keyY);
                the light's height sets its reach and a gamma on the colour sharpens the
                cosine falloff towards the radial gradient the overlay layer draws. */}
            <feFlood floodColor="#000" floodOpacity="1" result="flat" />
            <feDiffuseLighting in="flat" lightingColor={look.keyColor} surfaceScale="0" diffuseConstant="1" result="key">
              <fePointLight x={look.keyX} y={look.keyY} z={Math.max(0.05, look.keyRadius / 100) * 0.5} />
            </feDiffuseLighting>
            <feComponentTransfer in="key" result="keyScaled">
              <feFuncR type="gamma" amplitude="1" exponent="2.2" offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent="2.2" offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent="2.2" offset="0" />
              <feFuncA type="linear" slope={look.keyOpacity} intercept="0" />
            </feComponentTransfer>
            <feBlend in="keyScaled" in2="tinted" mode="screen" result="lit" />
          </>
        )}
        <feComposite in={keyOn ? 'lit' : 'tinted'} in2="SourceGraphic" operator="in" />
      </filter>
    </svg>
  );
};
