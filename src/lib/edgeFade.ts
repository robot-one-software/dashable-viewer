// Edge fade: a widget dissolves into the canvas instead of ending at a hard
// edge. Pure: turns a config into the CSS mask the widget applies to its
// visual content. Used by the Visual Box (a sky box behind a cut-out house
// blends back into the dashboard); built so the Image widget can share it.

export type EdgeFadeMode = 'linear' | 'radial' | 'edges';
/** linear: the side (or corner) that fades OUT. */
export type EdgeFadeDirection = 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type EdgeFadeRadialShape = 'ellipse' | 'circle' | 'ellipse-corners';

const clamp = (n: number | undefined, lo: number, hi: number, dflt: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;

export interface EdgeFadeConfig {
  enabled: boolean;
  mode: EdgeFadeMode;
  /** linear only (default bottom). */
  direction?: EdgeFadeDirection;
  /** linear/radial: 0–100, solid up to here, then fading to the far edge (default 40). */
  start?: number;
  /** 0–100: how far gone the far edge is; 100 = fully transparent (default 100). */
  strength?: number;
  /** radial: centre, 0–100 % of the box (default 50/50). */
  centerX?: number;
  centerY?: number;
  /** radial (default ellipse: reaches the nearest edges, corners fade fully). */
  radialShape?: EdgeFadeRadialShape;
  /** edges: how much of each side fades, 0–50 % (default 20). */
  feather?: number;
  /** edges: which sides fade (default all four). */
  sides?: { top?: boolean; right?: boolean; bottom?: boolean; left?: boolean };
  /** Pixels the painted box grows on every side, so the fade runs out past the widget's bounds (default 0). */
  spill?: number;
  /** linear and radial: also fade every edge in by this much (0–50 %), so no side stays hard (default 0). */
  soften?: number;
}

export const EDGE_FADE_MAX_SPILL = 600;
/** The spill a config asks for, 0 when the fade is off. */
export const edgeFadeSpill = (cfg: EdgeFadeConfig | null | undefined): number =>
  cfg?.enabled ? clamp(cfg.spill, 0, EDGE_FADE_MAX_SPILL, 0) : 0;

export const EDGE_FADE_DEFAULTS = {
  mode: 'linear' as EdgeFadeMode,
  direction: 'bottom' as EdgeFadeDirection,
  start: 40,
  strength: 100,
  centerX: 50,
  centerY: 50,
  radialShape: 'ellipse' as EdgeFadeRadialShape,
  feather: 20,
  sides: { top: true, right: true, bottom: true, left: true },
};

export const EDGE_FADE_MODE_OPTIONS: { value: EdgeFadeMode; label: string; hint: string }[] = [
  { value: 'linear', label: 'One direction', hint: 'Solid on one side, fading out towards the other side or a corner.' },
  { value: 'radial', label: 'Radial', hint: 'Solid in the middle, fading out towards the edges all round.' },
  { value: 'edges', label: 'Edges', hint: 'Each chosen side fades in from its edge; the middle stays solid.' },
];

export const EDGE_FADE_DIRECTION_OPTIONS: { value: EdgeFadeDirection; label: string }[] = [
  { value: 'top', label: 'Fade out towards the top' },
  { value: 'bottom', label: 'Fade out towards the bottom' },
  { value: 'left', label: 'Fade out towards the left' },
  { value: 'right', label: 'Fade out towards the right' },
  { value: 'top-left', label: 'Fade out towards the top left' },
  { value: 'top-right', label: 'Fade out towards the top right' },
  { value: 'bottom-left', label: 'Fade out towards the bottom left' },
  { value: 'bottom-right', label: 'Fade out towards the bottom right' },
];

export const EDGE_FADE_RADIAL_OPTIONS: { value: EdgeFadeRadialShape; label: string }[] = [
  { value: 'ellipse', label: 'Ellipse to the edges (corners fade fully)' },
  { value: 'circle', label: 'Circle to the nearest edge' },
  { value: 'ellipse-corners', label: 'Ellipse to the corners' },
];

/** The mask colour at a fully faded point: black at (1 − strength). */
const edgeColor = (strength: number) => `rgba(0,0,0,${(1 - strength / 100).toFixed(3)})`;

export interface EdgeFadeMask {
  maskImage: string;
  /** Set when two gradients must intersect (edges mode on both axes). */
  maskComposite?: 'intersect';
  webkitMaskComposite?: 'source-in';
}

/** The CSS mask for a config, or null when the fade is off or would change nothing. */
export function edgeFadeMask(cfg: EdgeFadeConfig | null | undefined): EdgeFadeMask | null {
  if (!cfg?.enabled) return null;
  const strength = clamp(cfg.strength, 0, 100, EDGE_FADE_DEFAULTS.strength);
  if (strength === 0) return null;
  const far = edgeColor(strength);
  const mode = cfg.mode ?? EDGE_FADE_DEFAULTS.mode;

  // Soften: every edge also fades in, so a one-direction or radial fade
  // leaves no hard side (its far sides, or the corners a radial misses).
  const soften = clamp(cfg.soften, 0, 50, 0);
  const softened = (main: string): EdgeFadeMask => {
    if (soften === 0) return { maskImage: main };
    const h = `linear-gradient(to right, ${far} 0%, black ${soften}%, black ${100 - soften}%, ${far} 100%)`;
    const v = `linear-gradient(to bottom, ${far} 0%, black ${soften}%, black ${100 - soften}%, ${far} 100%)`;
    return { maskImage: `${main}, ${h}, ${v}`, maskComposite: 'intersect', webkitMaskComposite: 'source-in' };
  };

  if (mode === 'linear') {
    const start = clamp(cfg.start, 0, 99, EDGE_FADE_DEFAULTS.start);
    const dir = (cfg.direction ?? EDGE_FADE_DEFAULTS.direction).replace('-', ' ');
    return softened(`linear-gradient(to ${dir}, black ${start}%, ${far} 100%)`);
  }

  if (mode === 'radial') {
    const start = clamp(cfg.start, 0, 99, EDGE_FADE_DEFAULTS.start);
    const cx = clamp(cfg.centerX, 0, 100, EDGE_FADE_DEFAULTS.centerX);
    const cy = clamp(cfg.centerY, 0, 100, EDGE_FADE_DEFAULTS.centerY);
    const shape = cfg.radialShape ?? EDGE_FADE_DEFAULTS.radialShape;
    const size = shape === 'circle' ? 'circle closest-side' : shape === 'ellipse-corners' ? 'ellipse farthest-corner' : 'ellipse closest-side';
    return softened(`radial-gradient(${size} at ${cx}% ${cy}%, black ${start}%, ${far} 100%)`);
  }

  // edges: one gradient per axis, intersected.
  const feather = clamp(cfg.feather, 0, 50, EDGE_FADE_DEFAULTS.feather);
  const sides = { ...EDGE_FADE_DEFAULTS.sides, ...(cfg.sides ?? {}) };
  const axis = (a: boolean | undefined, b: boolean | undefined, dir: string) => {
    if (!a && !b) return null;
    const stops = [
      a ? `${far} 0%, black ${feather}%` : 'black 0%',
      b ? `black ${100 - feather}%, ${far} 100%` : 'black 100%',
    ];
    return `linear-gradient(to ${dir}, ${stops.join(', ')})`;
  };
  const horizontal = axis(sides.left, sides.right, 'right');
  const vertical = axis(sides.top, sides.bottom, 'bottom');
  if (!horizontal && !vertical) return null;
  if (horizontal && vertical) return { maskImage: `${horizontal}, ${vertical}`, maskComposite: 'intersect', webkitMaskComposite: 'source-in' };
  return { maskImage: (horizontal ?? vertical) as string };
}

/** Inline style for the element that carries the fade. */
export function edgeFadeStyle(cfg: EdgeFadeConfig | null | undefined): Record<string, string> | undefined {
  const m = edgeFadeMask(cfg);
  if (!m) return undefined;
  const style: Record<string, string> = {
    maskImage: m.maskImage, WebkitMaskImage: m.maskImage,
    maskSize: '100% 100%', WebkitMaskSize: '100% 100%',
    maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat',
  };
  if (m.maskComposite) { style.maskComposite = m.maskComposite; style.WebkitMaskComposite = m.webkitMaskComposite as string; }
  return style;
}
