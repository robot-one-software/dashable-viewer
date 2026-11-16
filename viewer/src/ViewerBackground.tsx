'use client';

// Renders the dashboard's animated background effect (floating dots / modern
// gradient / animated gradient). The CSS lives in the bundled globals.css; the
// web app applies these classes + CSS variables (and, for the modern gradient,
// an extra DOM structure) on a full-viewport container. The viewer never did,
// so wallpapers/animations didn't carry over. This replicates that exactly,
// filling the whole panel behind the (transparent) dashboard canvas.

import React from 'react';
import type { DashboardConfig } from '@/types/dashboard';
import { hexToRgba } from '@/lib/utils';

// Legacy boolean effects only — the new backgroundEffect system renders
// INSIDE the dashboard canvas (see ViewerCanvas), above the solid background
// colour and behind widgets, not panel-wide.
export const hasBackgroundEffect = (c: DashboardConfig): boolean =>
  !!(c.enableFloatingDotsEffect || c.enableModernGradientEffect || c.enableAnimatedGradientEffect);

export const ViewerBackground: React.FC<{ config: DashboardConfig }> = ({ config }) => {
  if (!hasBackgroundEffect(config)) return null;

  const style: React.CSSProperties & Record<string, string | number | undefined> = {
    position: 'absolute',
    inset: 0,
    zIndex: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
  };
  let className = '';

  // Mirror the precedence in the web app (modern > animated > floating).
  if (config.enableModernGradientEffect && config.modernGradientSphere1Speed) {
    className = 'with-modern-gradient';
    style['--sphere1-duration'] = `${config.modernGradientSphere1Speed}s`;
    style['--sphere2-duration'] = `${config.modernGradientSphere2Speed}s`;
    style['--sphere3-duration'] = `${config.modernGradientSphere3Speed}s`;
    style['--glow-duration'] = `${config.modernGradientGlowSpeed}s`;
    style['--sphere1-c1-rgba'] = hexToRgba(config.modernGradientSphere1HexColor1 || '#ffffff', 0.8);
    style['--sphere1-c2-rgba'] = hexToRgba(config.modernGradientSphere1HexColor2 || '#ffffff', 0.4);
    style['--sphere2-c1-rgba'] = hexToRgba(config.modernGradientSphere2HexColor1 || '#ffffff', 0.8);
    style['--sphere2-c2-rgba'] = hexToRgba(config.modernGradientSphere2HexColor2 || '#ffffff', 0.4);
    style['--sphere3-c1-rgba'] = hexToRgba(config.modernGradientSphere3HexColor1 || '#ffffff', 0.5);
    style['--sphere3-c2-rgba'] = hexToRgba(config.modernGradientSphere3HexColor2 || '#ffffff', 0.3);
    style['--glow-color-rgba'] = hexToRgba(config.modernGradientGlowHexColor || '#ffffff', 0.15);
  } else if (config.enableAnimatedGradientEffect && config.animatedGradientSpeed) {
    className = 'with-animated-gradient';
    style['--animated-gradient-duration'] = `${config.animatedGradientSpeed}s`;
    style['--animated-gradient-c1'] = config.animatedGradientColor1;
    style['--animated-gradient-c2'] = config.animatedGradientColor2;
    style['--animated-gradient-c3'] = config.animatedGradientColor3;
    style['--animated-gradient-c4'] = config.animatedGradientColor4;
  } else if (config.enableFloatingDotsEffect) {
    className = 'with-floating-dots';
    style['--floating-dots-duration-1'] = `${config.floatingDotsAnimationSpeed1 ?? 44}s`;
    style['--floating-dots-duration-2'] = `${config.floatingDotsAnimationSpeed2 ?? 42}s`;
    style.backgroundColor = config.dashboardBackgroundColor || undefined;
  } else {
    return null;
  }

  return (
    <div className={className} style={style}>
      {config.enableModernGradientEffect && (
        <div className="gradient-background-container-wrapper">
          <div className="gradient-background">
            <div className="gradient-sphere sphere-1" />
            <div className="gradient-sphere sphere-2" />
            <div className="gradient-sphere sphere-3" />
          </div>
          <div className="noise-overlay" />
          <div className="grid-overlay" />
          <div className="glow" />
        </div>
      )}
    </div>
  );
};
