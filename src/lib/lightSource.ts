// Light Source widget: the geometry and CSS of a light drawn with gradients.
//
// Framework-free, no runtime imports (tests load it under
// `node --experimental-strip-types`). The widget (LightSourceWidget.tsx) feeds
// its config in and paints the returned rects/backgrounds; everything that can
// be wrong about a cone, a throw distance or a reflection is decided here, so
// `tests/unit/lightSource.test.ts` can pin it down without a browser.
//
// Same philosophy as src/lib/backgroundEffects.ts: pure CSS gradients, no
// canvas, no rAF loops, no blur filters over large areas (softness comes from
// gradient stops), so kiosk tablets stay cheap.

export type LightSourceType = 'point' | 'spot' | 'bar';
export type LightOrigin =
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'center' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right';
export type LightBlendMode = 'screen' | 'plus-lighter' | 'normal';
export type LightFlicker = 'none' | 'pulse' | 'candle' | 'flicker';
export type LightOffMode = 'hide' | 'dim';

export const LIGHT_SOURCE_DEFAULTS = {
  type: 'point' as LightSourceType,
  color: '#ffd27a',
  brightness: 80,
  beamAngle: 70,
  focus: 60,
  throw: 50,
  origin: 'center' as LightOrigin,
  spill: true,
  blend: 'screen' as LightBlendMode,
  reflection: false,
  reflectionFloor: 100,
  reflectionStrength: 40,
  reflectionLength: 40,
  flicker: 'none' as LightFlicker,
  flickerSpeed: 50,
  offMode: 'hide' as LightOffMode,
  offDim: 15,
  fadeMs: 600,
};

export const LIGHT_TYPE_OPTIONS: { value: LightSourceType; label: string; hint: string }[] = [
  { value: 'point', label: 'Point', hint: 'A bulb or orb: glows evenly in every direction.' },
  { value: 'spot', label: 'Spot', hint: 'A cone of light; set its beam angle and point it with rotation.' },
  { value: 'bar', label: 'Bar', hint: 'A strip light: light falls off one edge of the box.' },
];

export const LIGHT_BLEND_OPTIONS: { value: LightBlendMode; label: string }[] = [
  { value: 'screen', label: 'Screen (brightens what is beneath)' },
  { value: 'plus-lighter', label: 'Add (strongest)' },
  { value: 'normal', label: 'Normal (paints over)' },
];

export const LIGHT_FLICKER_OPTIONS: { value: LightFlicker; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'candle', label: 'Candle' },
  { value: 'flicker', label: 'Flicker' },
];

export const LIGHT_ORIGIN_OPTIONS: { value: LightOrigin; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top', label: 'Top' },
  { value: 'top-right', label: 'Top right' },
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'bottom-right', label: 'Bottom right' },
];

/**
 * Whether nothing should render behind the source edge unless the user says
 * otherwise: a spot or bar on a ceiling has no business glowing above it, but
 * a point light is a bulb and glows all round.
 */
export const defaultClipBehind = (type: LightSourceType): boolean => type !== 'point';

/** Where in the box (percent) the light emanates from. */
export const originPoint = (origin: LightOrigin): { x: number; y: number } => {
  const x = origin.endsWith('left') ? 0 : origin.endsWith('right') ? 100 : 50;
  const y = origin.startsWith('top') ? 0 : origin.startsWith('bottom') ? 100 : 50;
  return { x, y };
};

/**
 * The direction the light points, in CSS conic-gradient degrees (0 = up,
 * clockwise): away from the edge it sits on. A centred light points up, so
 * the widget's own rotation turns it like any lamp.
 */
export const originDirection = (origin: LightOrigin): number => {
  switch (origin) {
    case 'top': return 180;
    case 'bottom': return 0;
    case 'left': return 90;
    case 'right': return 270;
    case 'top-left': return 135;
    case 'top-right': return 225;
    case 'bottom-left': return 45;
    case 'bottom-right': return 315;
    default: return 0;
  }
};

export interface LightSourceParams {
  type: LightSourceType;
  color: string;
  /** 0–100 */
  brightness: number;
  /** Spot only, 5–360 degrees. */
  beamAngle: number;
  /** 0 = hard edge, 100 = very soft. */
  focus: number;
  /** 0–100 → the light reaches 0.5× to 3× the box's larger side. */
  throw: number;
  origin: LightOrigin;
  spill: boolean;
  /** Render nothing behind the edge(s) the origin sits on. No effect for a centred origin. */
  clipBehind: boolean;
  /** Hide the top of the light, as percent of the box height (0–90): the fitting covers the apex. */
  cropTop: number;
  blend: LightBlendMode;
  reflection: boolean;
  /** Floor line as percent of the box height: 100 = bottom edge, 300 = two box-heights below it. */
  reflectionFloor: number;
  /** 0–100 */
  reflectionStrength: number;
  /** How far below the floor line the reflection fades out, as percent of the reach. */
  reflectionLength: number;
  width: number;
  height: number;
}

export interface Rect { left: number; top: number; width: number; height: number }

export interface Pad { top: number; right: number; bottom: number; left: number }

export interface LightSourceStyle {
  /** How far (px) the light reaches from its origin. */
  reach: number;
  /** How far (px) the glow element extends past each side of the box; 0 when not spilling or clipped. */
  pad: Pad;
  /** The glow element, relative to the widget box. */
  glowRect: Rect;
  glowBackground: string;
  /** Cone mask for spots; undefined for a full circle or other types. */
  glowMask?: string;
  /** Bar end-fade mask; undefined for other types. */
  barMask?: string;
  /** 0–1 from brightness. */
  glowOpacity: number;
  reflection?: {
    /** Clips the mirrored copy to below the floor line. */
    containerRect: Rect;
    /** Top of the mirrored glow element inside the container (same size as glowRect). */
    innerTop: number;
    opacity: number;
    mask: string;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
const fixed = (n: number, d = 2) => Number(n.toFixed(d));

/** #rgb, #rrggbb, rgb(), rgba() → [r,g,b]; anything else → null. */
export const parseColor = (color: string | undefined): [number, number, number] | null => {
  if (!color) return null;
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(ch => ch + ch).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(c);
  if (rgb) return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
  return null;
};

const rgba = (rgb: [number, number, number], a: number) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${fixed(a, 3)})`;

/**
 * The falloff from the origin: full colour out to `core`, then an ease-out
 * fade to nothing at `reach`. Focus moves `core`: a hard light keeps most of
 * the reach at full strength; a soft one fades almost from the centre.
 * Returns [offsetPx, cssColor] pairs with offsets measured from the origin.
 */
const falloffStops = (color: string, reach: number, focus: number): [number, string][] => {
  const f = clamp(focus, 0, 100) / 100;
  const core = reach * (0.04 + 0.5 * (1 - f));
  const d = reach - core;
  const rgb = parseColor(color);
  if (!rgb) {
    return [[0, color], [core, color], [reach, 'transparent']];
  }
  return [
    [0, rgba(rgb, 1)],
    [core, rgba(rgb, 1)],
    [core + d * 0.3, rgba(rgb, 0.55)],
    [core + d * 0.65, rgba(rgb, 0.2)],
    [reach, rgba(rgb, 0)],
  ];
};

const px = (n: number) => `${fixed(n)}px`;

/** Bar emit direction from the origin: which way the light falls off. */
const barDirection = (origin: LightOrigin, w: number, h: number): 'down' | 'up' | 'right' | 'left' | 'both-v' | 'both-h' => {
  if (origin.startsWith('top')) return 'down';
  if (origin.startsWith('bottom')) return 'up';
  if (origin === 'left') return 'right';
  if (origin === 'right') return 'left';
  // Centre: the strip runs along the long side and lights both ways.
  return w >= h ? 'both-v' : 'both-h';
};

export function buildLightSourceStyle(p: LightSourceParams): LightSourceStyle {
  const w = Math.max(1, p.width);
  const h = Math.max(1, p.height);
  const reach = fixed((0.5 + 2.5 * (clamp(p.throw, 0, 100) / 100)) * Math.max(w, h));
  const o = originPoint(p.origin);
  // Spill extends the glow past every side, except the side(s) the origin sits
  // on when clipping behind the source.
  const side = (originOnThisSide: boolean) => (p.spill && !(p.clipBehind && originOnThisSide) ? reach : 0);
  const pad: Pad = { top: side(o.y === 0), right: side(o.x === 100), bottom: side(o.y === 100), left: side(o.x === 0) };
  // Crop top hides the apex: the glow element simply starts lower, and the
  // origin point (which may now lie above it) is expressed in its coordinates.
  const cropY = fixed((h * clamp(p.cropTop, 0, 90)) / 100);
  if (cropY > 0) pad.top = 0;
  const glowTop = cropY > 0 ? cropY : 0 - pad.top;
  const glowRect: Rect = { left: 0 - pad.left, top: glowTop, width: w + pad.left + pad.right, height: h + pad.bottom - glowTop };

  const gx = (w * o.x) / 100 + pad.left;
  const gy = fixed((h * o.y) / 100 - glowTop);
  const stops = falloffStops(p.color, reach, p.focus);

  let glowBackground: string;
  let glowMask: string | undefined;
  let barMask: string | undefined;

  if (p.type === 'bar') {
    const dir = barDirection(p.origin, w, h);
    const vertical = dir === 'down' || dir === 'up' || dir === 'both-v';
    // Position along the emit axis of the strip itself.
    const edge = vertical ? gy : gx;
    const toward = dir === 'down' || dir === 'right' || dir === 'both-v' || dir === 'both-h' ? 1 : -1;
    const oneSided = dir !== 'both-v' && dir !== 'both-h';
    const parts: string[] = [];
    if (oneSided) {
      // Nothing behind the strip, then the falloff in front of it.
      const behind = toward === 1 ? edge : edge;
      const sorted = stops.map(([off, c]) => [edge + toward * off, c] as [number, string])
        .sort((a, b) => a[0] - b[0]);
      if (toward === 1) parts.push(`transparent 0px`, `transparent ${px(behind)}`);
      for (const [off, c] of sorted) parts.push(`${c} ${px(off)}`);
      if (toward === -1) parts.push(`transparent ${px(behind)}`, `transparent 100%`);
    } else {
      // Symmetric about the strip.
      const mirrored = [...stops].reverse().map(([off, c]) => [edge - off, c] as [number, string]);
      const forward = stops.map(([off, c]) => [edge + off, c] as [number, string]);
      for (const [off, c] of [...mirrored, ...forward]) parts.push(`${c} ${px(off)}`);
    }
    glowBackground = `linear-gradient(${vertical ? 'to bottom' : 'to right'}, ${parts.join(', ')})`;
    // Soft ends: the strip fades out just past the box's ends along its length.
    const len = vertical ? w : h;
    const axis = vertical ? 'to right' : 'to bottom';
    const lead = vertical ? pad.left : 0 - glowTop;
    const fade = Math.max(8, len * 0.2);
    barMask = `linear-gradient(${axis}, transparent ${px(lead - fade)}, #000 ${px(lead + fade)}, #000 ${px(lead + len - fade)}, transparent ${px(lead + len + fade)})`;
  } else {
    glowBackground = `radial-gradient(circle ${px(reach)} at ${px(gx)} ${px(gy)}, ${stops.map(([off, c]) => `${c} ${px(off)}`).join(', ')})`;
    if (p.type === 'spot') {
      const angle = clamp(p.beamAngle, 5, 360);
      if (angle < 360) {
        const half = angle / 2;
        // Softness band each side of the cone; never wider than the leftover arc.
        const soft = fixed(Math.min((clamp(p.focus, 0, 100) / 100) * Math.min(half, 45), (360 - angle) / 2), 2);
        const start = fixed(originDirection(p.origin) - half - soft, 2);
        glowMask = soft > 0
          ? `conic-gradient(from ${start}deg at ${px(gx)} ${px(gy)}, transparent 0deg, #000 ${soft}deg, #000 ${fixed(soft + angle)}deg, transparent ${fixed(2 * soft + angle)}deg, transparent 360deg)`
          : `conic-gradient(from ${start}deg at ${px(gx)} ${px(gy)}, #000 0deg, #000 ${fixed(angle)}deg, transparent ${fixed(angle)}deg, transparent 360deg)`;
      }
    }
  }

  const style: LightSourceStyle = {
    reach,
    pad,
    glowRect,
    glowBackground,
    glowMask,
    barMask,
    glowOpacity: fixed(clamp(p.brightness, 0, 100) / 100, 3),
  };

  if (p.reflection) {
    // The floor may sit well below the box (a ceiling spot reflecting on the
    // floor), so it runs to 300% of the box height.
    const fy = fixed((h * clamp(p.reflectionFloor, 0, 300)) / 100);
    // Only the band just below the floor shows: the mirror puts the END of
    // the spread next to the floor and the bright source far away, so a short
    // fade shows the light landing, not the lamp.
    const length = fixed(Math.max(1, (reach * clamp(p.reflectionLength, 1, 100)) / 100));
    style.reflection = {
      containerRect: { left: 0 - pad.left, top: fy, width: w + pad.left + pad.right, height: length },
      // A glow-sized element flipped about its own top edge (scaleY(-1),
      // origin 0 0) lands box point y at container y = fy − y when its top
      // sits at fy − glowTop: a mirror about the floor line.
      innerTop: fixed(fy - glowTop),
      opacity: fixed((clamp(p.reflectionStrength, 0, 100) / 100) * 0.7, 3),
      mask: `linear-gradient(to bottom, #000 0px, transparent ${px(length)})`,
    };
  }

  return style;
}

/** CSS class for the flicker preset (keyframes live in globals.css). */
export const flickerClass = (flicker: LightFlicker | undefined): string | undefined => {
  switch (flicker) {
    case 'pulse': return 'ls-flicker-pulse';
    case 'candle': return 'ls-flicker-candle';
    case 'flicker': return 'ls-flicker-flicker';
    default: return undefined;
  }
};

/** Flicker speed 0–100 → one cycle in seconds (6 s slow … 0.4 s fast). */
export const flickerDurationSeconds = (speed: number | undefined): number =>
  fixed(6 - 5.6 * (clamp(speed ?? LIGHT_SOURCE_DEFAULTS.flickerSpeed, 0, 100) / 100), 2);
