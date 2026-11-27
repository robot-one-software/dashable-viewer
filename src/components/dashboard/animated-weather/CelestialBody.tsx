'use client';

import React from 'react';
import {
  BLOOM_PERIOD_SEC,
  BLOOM_PULSE,
  BLOOM_PULSE_ALPHA,
  BLOOM_SCALE,
  CELESTIAL_BAND,
  DISC_CORE_STOP,
  moonGeometry,
  moonShadowOffset,
  moonPaint,
  sunPaint,
  type CelestialPlacement,
} from '@/lib/animatedWeather/celestial';
import type { SkyCondition } from '@/lib/animatedWeather/sky';

// The sun or the moon, drawn where the sky says it is.
//
// SVG, and NOTHING ANIMATED. It is redrawn when the sun entity moves — which
// Home Assistant reports every couple of minutes — and costs nothing in
// between. The widget's rAF budget is spent entirely on the particles, and a
// sun that re-rendered per frame would double it for no visible gain: the real
// sun moves a quarter of a degree a minute.
//
// The moon's terminator is two shapes, not a picture. A lit disc with a shadow
// disc offset across it gives every phase from the same primitive, so a
// crescent is genuinely the right crescent rather than one of eight icons —
// and `moonGeometry` is unit tested against real almanac new and full moons.
// At the quarters the terminator is a straight line, which two circles cannot
// express, so that case is a half-disc instead.

export interface CelestialBodyProps {
  kind: 'sun' | 'moon';
  placement: CelestialPlacement;
  condition: SkyCondition;
  /** 0-1 position in the lunar cycle; ignored for the sun. */
  moonFraction: number;
  /** Box size in CSS px, to turn fractions into a circle rather than an oval. */
  width: number;
  height: number;
}

export const CelestialBody: React.FC<CelestialBodyProps> = ({
  kind, placement, condition, moonFraction, width, height,
}) => {
  if (!placement.visible || width <= 0 || height <= 0) return null;

  const moon = moonGeometry(moonFraction);
  const paint = kind === 'sun' ? sunPaint(placement, condition) : moonPaint(moon, condition);
  if (paint.opacity <= 0.02) return null;

  // The radius is a fraction of the SMALLER side, so the disc is a circle at
  // any aspect — the same convention `discContribution` models for the
  // contrast sweep, which is why the two cannot disagree.
  const minSide = Math.min(width, height);
  const r = CELESTIAL_BAND.radius * minSide;
  const cx = placement.x * width;
  const cy = placement.y * height;
  const haloR = r * paint.haloScale;
  const id = `awx-${kind}-${Math.round(cx)}-${Math.round(cy)}`;
  const bloomR = r * BLOOM_SCALE;

  return (
    <>
    {/* THE BLOOM IS A DIV, NOT ANOTHER SVG STOP, and that is what makes the
      * pulse free. A `transform` / `opacity` keyframe on a div is handed to
      * the compositor; the same animation on an SVG <circle> needs
      * `transform-box: fill-box` to have a sane origin, which is exactly the
      * property the old WebViews this widget exists for do not have.
      *
      * It sits UNDER the disc, so what you see is the part past the rim —
      * which is the "gradient or opacity past the edge of the sun" that was
      * missing. The old halo spent 59% of itself hidden behind the disc. */}
    <div
      className="awx-bloom"
      aria-hidden="true"
      style={{
        left: cx - bloomR,
        top: cy - bloomR,
        width: bloomR * 2,
        height: bloomR * 2,
        '--awx-bloom': paint.bloom,
        '--awx-bloom-from': BLOOM_PULSE[0],
        '--awx-bloom-to': BLOOM_PULSE[1],
        '--awx-bloom-a0': BLOOM_PULSE_ALPHA[0],
        '--awx-bloom-a1': BLOOM_PULSE_ALPHA[1],
        '--awx-period': `${BLOOM_PERIOD_SEC}s`,
      } as React.CSSProperties}
    />
    <svg
      className="awx-body"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: paint.opacity }}
    >
      {/* No <title>: this svg is aria-hidden, like the rest of the sky, so a
        * title here is announced to nobody and only shows as a hover tooltip
        * on a dashboard nobody hovers. It also made the panel's "no text takes
        * a theme colour" check count five phantom text nodes. The sky is
        * decoration; the readouts carry the data. */}
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop offset="0%" stopColor={paint.halo} />
          <stop offset="100%" stopColor={paint.halo} stopOpacity="0" />
        </radialGradient>
        {/* The disc's own gradient: flat `core` out to DISC_CORE_STOP, then down
          * to the rim. Flat in the middle on purpose — that is what keeps the
          * contrast sweep's uniform-`core` model an upper bound on what is
          * drawn here (see DiscPaint.coreRim). */}
        <radialGradient id={`${id}-disc`}>
          <stop offset="0%" stopColor={paint.core} />
          <stop offset={`${Math.round(DISC_CORE_STOP * 100)}%`} stopColor={paint.core} />
          <stop offset="100%" stopColor={paint.coreRim} />
        </radialGradient>
        {kind === 'moon' && !moon.straight && (
          // The shadow disc, as a mask: white keeps, black cuts away. Offset
          // across the moon by `offset` radii, from the side the sun is not on.
          <mask id={`${id}-phase`}>
            <rect x="0" y="0" width={width} height={height} fill="black" />
            <circle cx={cx} cy={cy} r={r} fill="white" />
            <circle cx={cx + moonShadowOffset(moon, r)} cy={cy} r={r} fill="black" />
          </mask>
        )}
        {kind === 'moon' && moon.straight && (
          // A quarter moon's terminator is a straight line; two circles cannot
          // draw it, so the lit half is a rectangle clip instead.
          <mask id={`${id}-phase`}>
            <rect x="0" y="0" width={width} height={height} fill="black" />
            <circle cx={cx} cy={cy} r={r} fill="white" />
            <rect
              x={moon.waxing ? cx - r - 1 : cx}
              y={cy - r - 1}
              width={r + 1}
              height={2 * r + 2}
              fill="black"
            />
          </mask>
        )}
      </defs>

      <circle cx={cx} cy={cy} r={haloR} fill={`url(#${id}-halo)`} />
      {/* Through heavy cloud there is no rim — just a brighter patch of sky.
        * A hard-edged circle at 16% opacity reads as a smudge on the widget,
        * which is what every rainy sky looked like before this. */}
      {!paint.edged ? null : kind === 'sun' ? (
        <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-disc)`} />
      ) : (
        <>
          {/* The unlit disc, barely there, so a crescent still reads as a
            * sphere rather than a sliver floating in the dark. */}
          <circle cx={cx} cy={cy} r={r} fill={paint.core} opacity={0.14} />
          <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-disc)`} mask={`url(#${id}-phase)`} />
        </>
      )}
    </svg>
    </>
  );
};
