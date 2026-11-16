'use client';

// visionOS-style depth for widgets: "recessed" carves the widget into the
// canvas (visible bezel walls + wall-cast inner shadow + rim light), "raised"
// lifts it (dual ambient+contact drop shadow + top edge highlight). Rendered
// as non-interactive companion layers matched to the widget's frame — works
// for ANY widget without touching its component, in editor, kiosk and panel.
//
// Realism rules baked in (why the old single-inset-shadow "sunken" look failed):
// - the bezel has visible WALL THICKNESS, gradient-shaded by one consistent
//   top-left light;
// - shadows come in pairs (soft depth + tight contact) plus an opposite rim
//   highlight — a single blurry shadow reads as a vignette, not depth.

import React from 'react';
import type { WidgetConfig } from '@/types/dashboard';

/** Parse #rgb/#rrggbb and shift toward white (pct>0) or black (pct<0). */
const shade = (color: string | undefined, pct: number): string | null => {
  if (!color) return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const num = parseInt(hex, 16);
  const ch = (v: number) => {
    const t = pct > 0 ? 255 : 0;
    const p = Math.abs(pct) / 100;
    return Math.round(v + (t - v) * p);
  };
  const r = ch((num >> 16) & 0xff), g = ch((num >> 8) & 0xff), b = ch(num & 0xff);
  return `rgb(${r}, ${g}, ${b})`;
};

const frameStyle = (widget: WidgetConfig): React.CSSProperties => {
  // Mirror the widget's own transform stack (same composition order as
  // VisualBoxWidget) so the tray tilts WITH the widget under perspective
  // instead of staying flat behind it.
  const t: string[] = [];
  if (widget.perspective) t.push(`perspective(${widget.perspective}px)`);
  if (widget.rotateX) t.push(`rotateX(${widget.rotateX}deg)`);
  if (widget.rotateY) t.push(`rotateY(${widget.rotateY}deg)`);
  if (widget.rotateZ) t.push(`rotateZ(${widget.rotateZ}deg)`);
  if (widget.rotation) t.push(`rotate(${widget.rotation}deg)`);
  return {
    position: 'absolute',
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    pointerEvents: 'none',
    transform: t.length ? t.join(' ') : undefined,
    transformOrigin: 'center',
    zIndex: widget.zIndex,
  };
};

/** Behind the widget: the drop shadows that lift a "raised" widget off the canvas. */
export const DepthBackLayer: React.FC<{ widget: WidgetConfig; pressed?: boolean }> = ({ widget, pressed }) => {
  if (widget.depthEffect !== 'raised') return null;
  const i = Math.max(0, Math.min(100, widget.depthIntensity ?? 50)) / 100;
  // Pressed (button push): the slab drops toward the canvas, so the shadows
  // contract to a tight contact shadow; the transition sells the motion.
  const k = pressed ? 0.3 : 1;
  return (
    <div
      aria-hidden
      style={{
        ...frameStyle(widget),
        // Dual shadow: wide soft ambient + tight contact — offset down-right
        // to match the shared top-left light.
        boxShadow: `${(4 + 8 * i) * k}px ${(8 + 18 * i) * k}px ${(18 + 30 * i) * k}px rgba(0,0,0,${0.16 + 0.3 * i}), ${(1 + 2 * i) * k}px ${(2 + 4 * i) * k}px ${(4 + 6 * i) * k}px rgba(0,0,0,${0.14 + 0.24 * i})`,
        transition: 'box-shadow 110ms ease',
      }}
    />
  );
};

/** Above the widget: recessed bezel walls + inner shadows, or the raised edge highlight. */
export const DepthFrontLayer: React.FC<{ widget: WidgetConfig; pressed?: boolean }> = ({ widget, pressed }) => {
  const mode = widget.depthEffect;
  if (mode !== 'recessed' && mode !== 'raised') return null;
  const i = Math.max(0, Math.min(100, widget.depthIntensity ?? 50)) / 100;
  const base = frameStyle(widget);

  const rad = (d: number) => (d * Math.PI) / 180;
  const sinX = Math.sin(rad(widget.rotateX || 0));
  const sinY = Math.sin(rad(widget.rotateY || 0));

  if (mode === 'raised') {
    // Tilt-exposed OUTER side walls: a raised slab shows the side face on the
    // side rotated toward the viewer (top face when the top tips toward you,
    // etc. — the inverse mapping of a recess). Drawn as a variable-thickness
    // ring OUTSIDE the frame so it hugs the rounded corners.
    const slab = (4 + 10 * i) * (pressed ? 0.3 : 1);
    const cap = (v: number) => Math.min(slab * 2.4, Math.max(0, v * slab));
    const rT = cap(-sinX), rB = cap(sinX), rR = cap(-sinY), rL = cap(sinY);
    const raisedColor = widget.depthFrameColor || widget.backgroundColor;
    const sideNear = shade(raisedColor, -16) || `rgba(0,0,0,${0.35 + 0.2 * i})`;
    const sideFar = shade(raisedColor, -38) || `rgba(0,0,0,${0.5 + 0.22 * i})`;
    const corner = (r: number | undefined, a: number, b: number) => `${(r ?? 0) + Math.max(a, b)}px`;
    return (
      <div aria-hidden style={base}>
        {(rT + rB + rR + rL) > 0.5 && (
          <div style={{
            position: 'absolute',
            inset: `${-rT}px ${-rR}px ${-rB}px ${-rL}px`,
            borderRadius: `${corner(widget.borderRadiusTopLeft, rT, rL)} ${corner(widget.borderRadiusTopRight, rT, rR)} ${corner(widget.borderRadiusBottomRight, rB, rR)} ${corner(widget.borderRadiusBottomLeft, rB, rL)}`,
            paddingTop: `${rT}px`, paddingRight: `${rR}px`, paddingBottom: `${rB}px`, paddingLeft: `${rL}px`,
            background: `radial-gradient(closest-side, ${sideNear} 82%, ${sideFar} 100%)`,
            transition: 'inset 110ms ease, padding 110ms ease',
            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
            boxSizing: 'border-box',
          }} />
        )}
        {/* Lit top edge + faint darker bottom edge complete the lift. */}
        <div style={{
          position: 'absolute', inset: 0, borderRadius: 'inherit',
          boxShadow: `inset 0 1px 0 rgba(255,255,255,${0.1 + 0.18 * i}), inset 0 -1px 0 rgba(0,0,0,${0.08 + 0.14 * i})`,
        }} />
      </div>
    );
  }

  // --- recessed ---
  const bezel = Math.max(2, Math.min(40, widget.depthBezel ?? 10));
  const frameColor = widget.depthFrameColor || widget.backgroundColor;
  const lit = shade(frameColor, 16);
  const dark = shade(frameColor, -26);
  // Color-matched walls when we can parse the color; translucent shading
  // (works over any backdrop) otherwise.
  const ringGradient = lit && dark
    ? `linear-gradient(155deg, ${lit} 0%, ${shade(frameColor, 2)} 45%, ${dark} 100%)`
    : `linear-gradient(155deg, rgba(255,255,255,${0.16 + 0.1 * i}) 0%, rgba(255,255,255,0.03) 40%, rgba(0,0,0,${0.28 + 0.2 * i}) 100%)`;

  const innerRadius = (r: number | undefined) => `${Math.max(0, (r ?? 0) - bezel * 0.6)}px`;

  // Tilt-exposed inner walls (recessed): the wall on the side rotated toward
  // the viewer shows between rim and floor. Mapping via surface normals:
  // rotateX>0 tips the top AWAY (you view from below) → the TOP inner wall
  // shows; top toward you (rotateX<0) → BOTTOM wall. rotateY>0 (right edge
  // away) → RIGHT wall; rotateY<0 → LEFT wall.
  const wallDepth = bezel * (1.2 + 1.6 * i);
  const capBand = (v: number) => Math.min(bezel * 3, Math.max(0, v));
  const wTop = capBand(sinX * wallDepth);
  const wBottom = capBand(-sinX * wallDepth);
  const wRight = capBand(sinY * wallDepth);
  const wLeft = capBand(-sinY * wallDepth);
  const wallNear = lit && dark ? shade(frameColor, -34)! : `rgba(0,0,0,${0.4 + 0.25 * i})`;
  const wallFar = lit && dark ? shade(frameColor, -52)! : `rgba(0,0,0,${0.55 + 0.25 * i})`;

  return (
    <div aria-hidden style={base}>
      {/* Tilt-exposed inner walls: a variable-thickness ring that follows the
          rounded corners and tapers to the far side. Extended `ov` outward on
          all sides and rendered UNDER the bezel ring so the bezel paints over
          the overlap — the wall meets the rim with no anti-aliasing seam, and
          the outer corner radii are concentric with the bezel's inner hole. */}
      {(wTop + wBottom + wRight + wLeft) > 0.5 && (() => {
        const ov = 2;
        const wallCorner = (r: number | undefined) => `${Math.max(0, (r ?? 0) - (bezel - ov))}px`;
        return (
          <div style={{
            position: 'absolute',
            inset: `${bezel - ov}px`,
            borderRadius: `${wallCorner(widget.borderRadiusTopLeft)} ${wallCorner(widget.borderRadiusTopRight)} ${wallCorner(widget.borderRadiusBottomRight)} ${wallCorner(widget.borderRadiusBottomLeft)}`,
            paddingTop: `${wTop + ov}px`,
            paddingRight: `${wRight + ov}px`,
            paddingBottom: `${wBottom + ov}px`,
            paddingLeft: `${wLeft + ov}px`,
            background: `radial-gradient(closest-side, ${wallFar} 68%, ${wallNear} 100%)`,
            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
            boxSizing: 'border-box',
          }} />
        );
      })()}
      {/* Bezel ring with gradient-shaded wall thickness (masked to a ring). */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          padding: `${bezel}px`,
          background: ringGradient,
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
          boxSizing: 'border-box',
        }}
      />
      {/* Wall lip: a hairline at the ring's outer edge grounds it on the canvas. */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          boxShadow: `inset 0 1px 1px rgba(255,255,255,${0.1 + 0.12 * i}), inset 0 -1px 1px rgba(0,0,0,${0.12 + 0.12 * i})`,
        }}
      />
      {/* Recessed content shadows: top wall casts down onto the content; the
          bottom inner edge catches a rim light. */}
      <div
        style={{
          position: 'absolute',
          inset: `${bezel}px`,
          borderRadius: `${innerRadius(widget.borderRadiusTopLeft)} ${innerRadius(widget.borderRadiusTopRight)} ${innerRadius(widget.borderRadiusBottomRight)} ${innerRadius(widget.borderRadiusBottomLeft)}`,
          boxShadow: `inset ${2 + 3 * i}px ${4 + 8 * i}px ${8 + 14 * i}px rgba(0,0,0,${0.2 + 0.32 * i}), inset 0 1px 3px rgba(0,0,0,${0.14 + 0.2 * i}), inset ${-1 - i}px ${-1 - 2 * i}px ${3 + 4 * i}px rgba(255,255,255,${0.05 + 0.1 * i})`,
        }}
      />
    </div>
  );
};
