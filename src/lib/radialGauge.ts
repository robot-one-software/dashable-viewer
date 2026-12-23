// Radial Gauge: settings and geometry.
//
// One model serves three stored widget types. A 'radial-gauge-widget' and a
// 'radial-progress-widget' store the same fields (a radial progress is a radial
// gauge with every newer field unset). A 'gauge-widget' (the older needle gauge)
// keeps its own stored fields and is read through the same model here, so
// existing dashboards draw as before and gain the newer options.
//
// Pure module: no React, no '@/' imports, unit-tested directly.

import type { RadialRingConfig, WidgetConfig } from '../types/dashboard';

export type RadialPreset = NonNullable<WidgetConfig['radialPreset']>;
export type RadialTrack = NonNullable<WidgetConfig['radialTrack']>;
export type RadialIndicator = NonNullable<WidgetConfig['radialIndicator']>;
export type RadialColorMode = NonNullable<WidgetConfig['radialColorMode']>;

export interface RadialFont { family: string; size: number; weight: string; color: string }

export interface RadialGaugeModel {
  min: number;
  max: number;
  /** Degrees clockwise from 12 o'clock. */
  startAngle: number;
  sweep: number;
  /** 1 = clockwise, -1 = counter-clockwise. */
  dir: 1 | -1;
  caps: 'round' | 'flat';
  indicator: RadialIndicator;
  track: RadialTrack;
  colorMode: RadialColorMode;
  color: string;
  endColor: string;
  trackColor: string;
  markerColor: string;
  segments: Array<{ color: string; toValue: number }>;
  /** Ring thickness as a percent of the diameter. */
  thicknessPct: number;
  /** Outer radius as a share of the space available (older gauges could shrink it). */
  radiusScale: number;
  segmentCount: number;
  segmentGapDeg: number;
  glow: boolean;
  overflow: 'stop' | 'lap' | 'color';
  overflowColor: string;
  valueDisplay: 'value' | 'percent' | 'surplus';
  valuePosition: 'center' | 'below';
  showMinMax: boolean;
  caption: string;
  showValue: boolean;
  showUnit: boolean;
  /** Unit text set on the widget itself ('' = take the entity's). */
  unitText: string;
  /** Fixed decimals, or null for "up to two". */
  decimals: number | null;
  /** The value text is held inside min..max (the older needle gauge did this). */
  clampText: boolean;
  valueColorFollows: boolean;
  valueFont: RadialFont;
  unitFont: RadialFont;
  minMaxFont: Omit<RadialFont, 'color'>;
  labelOffsetX: number;
  labelOffsetY: number;
  rings: RadialRingConfig[];
}

const GAUGE_DEFAULT_SEGMENTS = [
  { color: '#22c55e', toValue: 60 },
  { color: '#facc15', toValue: 80 },
  { color: '#ef4444', toValue: 100 },
];

const FOREGROUND = 'hsl(var(--foreground))';
const MUTED_FOREGROUND = 'hsl(var(--muted-foreground))';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && !isNaN(v) ? v : fallback);

/** Read any of the three stored widget types as one radial gauge. */
export function resolveRadialGauge(widget: WidgetConfig): RadialGaugeModel {
  const legacy = widget.type === 'gauge-widget';
  const arcMode = widget.gaugeArcMode || 'bands';
  const segments = Array.isArray(widget.segments) && widget.segments.length
    ? widget.segments
    : (legacy && widget.segments === undefined ? GAUGE_DEFAULT_SEGMENTS : []);

  const indicator: RadialIndicator = widget.radialIndicator ?? (legacy ? 'needle' : 'fill');
  const track: RadialTrack = widget.radialTrack
    ?? (legacy ? (arcMode === 'bands' ? 'bands' : arcMode === 'blend' ? 'blend' : 'solid')
      : (widget.radialSegmented ? 'segments' : 'solid'));

  const legacyThickness = (num(widget.outerRadiusPercentage, 98) - num(widget.innerRadiusPercentage, 60)) / 2;

  return {
    min: num(widget.minValue, 0),
    max: num(widget.maxValue, 100),
    startAngle: ((num(widget.radialStartAngle, legacy ? 270 : 0) % 360) + 360) % 360,
    sweep: clamp(num(widget.radialSweep, legacy ? 180 : 360), 30, 360),
    dir: widget.radialDirection === 'ccw' ? -1 : 1,
    caps: widget.radialCaps ?? (legacy || track === 'segments' || track === 'ticks' ? 'flat' : 'round'),
    indicator,
    track,
    colorMode: widget.radialColorMode ?? 'value',
    // With colour ranges and no colour of its own, the lowest range's colour is
    // the starting colour (as both older widgets drew it).
    color: widget.progressColor
      || (segments.length && (widget.radialColorMode ?? 'value') !== 'gradient' ? [...segments].sort((a, b) => a.toValue - b.toValue)[0].color : undefined)
      || (legacy ? '#22c55e' : 'hsl(var(--primary))'),
    endColor: widget.radialGradientEndColor || widget.progressColor || 'hsl(var(--primary))',
    trackColor: widget.trackColor || 'hsl(var(--muted))',
    markerColor: widget.needleColor || (indicator === 'dot' ? '#ffffff' : (legacy ? '#6b7280' : FOREGROUND)),
    segments,
    thicknessPct: clamp(num(widget.strokeWidthPercentage, legacy ? clamp(legacyThickness, 2, 45) : 15), 1, 45),
    radiusScale: legacy ? clamp(num(widget.outerRadiusPercentage, 98), 10, 100) / 100 : 1,
    segmentCount: Math.round(clamp(num(widget.radialSegmentCount, track === 'ticks' ? 60 : 24), 4, 120)),
    segmentGapDeg: clamp(num(widget.radialSegmentGapDeg, 2), 0, 8),
    glow: widget.radialGlow ?? (legacy ? !!widget.gaugeGlow : false),
    overflow: widget.radialOverflow ?? 'stop',
    overflowColor: widget.radialOverflowColor || '#f87171',
    valueDisplay: widget.radialValueDisplay ?? 'value',
    valuePosition: widget.radialValuePosition ?? (indicator === 'needle' ? 'below' : 'center'),
    showMinMax: widget.radialShowMinMax ?? (legacy ? (widget.showMinMaxLabels ?? true) : false),
    caption: widget.radialCaption || '',
    showValue: widget.showValue ?? true,
    showUnit: widget.showUnit ?? true,
    unitText: widget.unitText || (legacy ? (widget.unit || '') : ''),
    decimals: typeof widget.radialDecimalPlaces === 'number' ? widget.radialDecimalPlaces
      : (legacy ? (typeof widget.gaugeDecimals === 'number' ? widget.gaugeDecimals : null) : 0),
    clampText: legacy && (widget.radialOverflow ?? 'stop') === 'stop',
    valueColorFollows: widget.radialValueColorFollows ?? (legacy ? !!widget.gaugeValueColorFollows : false),
    valueFont: {
      family: widget.centerTextFontFamily || (legacy ? widget.valueFontFamily : undefined) || 'Inter',
      size: num(widget.centerTextFontSize, legacy ? num(widget.valueFontSize, 24) : 24),
      weight: widget.centerTextFontWeight || (legacy ? widget.valueFontWeight : undefined) || '700',
      color: widget.centerTextColor || FOREGROUND,
    },
    unitFont: {
      family: widget.unitTextFontFamily || (legacy ? widget.unitFontFamily : undefined) || 'Inter',
      size: num(widget.unitTextFontSize, legacy ? num(widget.unitFontSize, 12) : 12),
      weight: widget.unitTextFontWeight || (legacy ? widget.unitFontWeight : undefined) || '400',
      color: widget.unitTextColor || MUTED_FOREGROUND,
    },
    minMaxFont: {
      family: widget.minMaxLabelFontFamily || 'Inter',
      size: num(widget.minMaxLabelFontSize, 10),
      weight: widget.minMaxLabelFontWeight || '400',
    },
    labelOffsetX: num(widget.labelOffsetPercentageX, 0),
    labelOffsetY: num(widget.labelOffsetPercentageY, 0),
    rings: Array.isArray(widget.radialRings) ? widget.radialRings.slice(0, 3) : [],
  };
}

// ---------- geometry ----------

export interface Pt { x: number; y: number }

/** Point on a circle; 0 degrees is 12 o'clock and angles run clockwise. */
export const polar = (cx: number, cy: number, r: number, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** SVG path for the arc from a0 to a1 (degrees; a1 < a0 draws counter-clockwise). */
export function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  let span = a1 - a0;
  if (Math.abs(span) >= 359.99) span = 359.99 * Math.sign(span || 1);
  const p0 = polar(cx, cy, r, a0);
  const p1 = polar(cx, cy, r, a0 + span);
  const large = Math.abs(span) > 180 ? 1 : 0;
  const sweepFlag = span > 0 ? 1 : 0;
  return `M${r2(p0.x)} ${r2(p0.y)}A${r2(r)} ${r2(r)} 0 ${large} ${sweepFlag} ${r2(p1.x)} ${r2(p1.y)}`;
}

/** The angle (degrees) at a share t (0..1 and beyond) of the gauge's sweep. */
export const angleAt = (m: Pick<RadialGaugeModel, 'startAngle' | 'sweep' | 'dir'>, t: number): number =>
  m.startAngle + m.dir * m.sweep * t;

/**
 * The share of the sweep (0..1) under a point, for a dial that is dragged. A
 * point in the gap of an open arc belongs to whichever end is nearer.
 */
export function shareAtPoint(m: Pick<RadialGaugeModel, 'startAngle' | 'sweep' | 'dir'>, cx: number, cy: number, x: number, y: number): number {
  const angle = (Math.atan2(x - cx, cy - y) * 180) / Math.PI; // 0 at 12 o'clock, clockwise
  const along = (((m.dir * (angle - m.startAngle)) % 360) + 360) % 360;
  if (along <= m.sweep) return m.sweep > 0 ? along / m.sweep : 0;
  return along - m.sweep < (360 - m.sweep) / 2 ? 1 : 0;
}

/**
 * A drag never jumps across the ends: on a full circle the two ends touch, and
 * a finger crossing that point would otherwise flip the value from top to
 * bottom. A jump of more than half the range holds at the end it came from.
 */
export const dragShare = (previous: number | null, next: number): number =>
  previous !== null && Math.abs(next - previous) > 0.5 ? (previous > 0.5 ? 1 : 0) : next;

/** Share of the range a value covers. Not held to 0..1: past the maximum it exceeds 1. */
export function gaugeFraction(value: number, min: number, max: number): number {
  if (isNaN(value)) return 0;
  if (max <= min) return value >= min ? 1 : 0;
  return Math.max(0, (value - min) / (max - min));
}

/**
 * For "lap over": how far into the next lap the head sits (0..1]. 1.35 of the
 * range gives 0.35; exactly two full laps gives 1.
 */
export function lapHead(fraction: number): number {
  if (fraction <= 1) return 0;
  const extra = (fraction - 1) % 1;
  return extra === 0 ? 1 : extra;
}

export interface Box { minX: number; maxX: number; minY: number; maxY: number }

/**
 * The box (in units of the outer radius, centre at 0,0, y down) that holds the
 * arc. `inner` is the inner radius as a share of the outer one; `withCentre`
 * adds the centre point (a needle's pivot sits there).
 */
export function arcBounds(startAngle: number, sweep: number, dir: 1 | -1, inner: number, withCentre: boolean): Box {
  if (sweep >= 359.99) return { minX: -1, maxX: 1, minY: -1, maxY: 1 };
  const from = dir === 1 ? startAngle : startAngle - sweep;
  const to = from + sweep;
  const angles = [from, to];
  for (let a = Math.ceil(from / 90) * 90; a <= to; a += 90) angles.push(a);
  const box: Box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  const add = (p: Pt) => {
    box.minX = Math.min(box.minX, p.x); box.maxX = Math.max(box.maxX, p.x);
    box.minY = Math.min(box.minY, p.y); box.maxY = Math.max(box.maxY, p.y);
  };
  for (const a of angles) add(polar(0, 0, 1, a));
  add(polar(0, 0, inner, from));
  add(polar(0, 0, inner, to));
  if (withCentre) add({ x: 0, y: 0 });
  return box;
}

export interface RadialFit {
  cx: number;
  cy: number;
  /** Outer radius in px. */
  radius: number;
  /** Ring thickness in px. */
  thickness: number;
  /** Bottom edge of the arc's box in px (text placed "below" starts here). */
  arcBottom: number;
  arcTop: number;
}

/**
 * Size and place the arc inside a width x height box, leaving `reserveBottom`
 * px free under it (value text, min/max labels). A full ring uses the smaller
 * side; a partial arc grows to fill the box it actually needs.
 */
export function fitRadialGauge(
  m: Pick<RadialGaugeModel, 'startAngle' | 'sweep' | 'dir' | 'thicknessPct' | 'indicator' | 'caps' | 'radiusScale'>,
  width: number, height: number, reserveBottom = 0, pad = 0,
): RadialFit {
  const availW = Math.max(1, width - pad * 2);
  const availH = Math.max(1, height - pad * 2 - reserveBottom);
  const thicknessShare = (m.thicknessPct / 100) * 2;           // of the outer radius
  const inner = Math.max(0, 1 - thicknessShare);
  const box = arcBounds(m.startAngle, m.sweep, m.dir, inner, m.indicator === 'needle');
  // Round ends and a needle's pivot poke a little past the arc's own box.
  const capPad = m.sweep < 359.99 && m.caps === 'round' ? thicknessShare / 2 : 0;
  const pivotPad = m.indicator === 'needle' ? 0.1 : 0;
  const lowPad = Math.max(capPad, box.maxY <= 0.001 ? pivotPad : 0);
  const bw = (box.maxX - box.minX) + (m.sweep < 359.99 ? capPad * 2 : 0);
  const bh = (box.maxY - box.minY) + (m.sweep < 359.99 ? capPad + lowPad : 0);
  const radius = Math.max(1, Math.min(availW / bw, availH / bh)) * m.radiusScale;
  const boxCx = (box.minX + box.maxX) / 2;
  const top = box.minY - (m.sweep < 359.99 ? capPad : 0);
  const bottom = box.maxY + (m.sweep < 359.99 ? lowPad : 0);
  const cx = pad + availW / 2 - boxCx * radius;
  const cy = pad + availH / 2 - ((top + bottom) / 2) * radius;
  return {
    cx, cy, radius,
    thickness: Math.max(1, radius * thicknessShare),
    arcBottom: cy + bottom * radius,
    arcTop: cy + top * radius,
  };
}

/** Mid-line radius of each ring, outermost first. */
export function ringRadii(radius: number, thickness: number, count: number): number[] {
  const gap = Math.max(2, thickness * 0.22);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const r = radius - thickness / 2 - i * (thickness + gap);
    if (r - thickness / 2 <= 1) break;
    out.push(r);
  }
  return out;
}

/** Which colour band a share t of the range falls in (hard edges). */
export function bandColorAt(t: number, min: number, max: number, segments: Array<{ color: string; toValue: number }>, fallback: string): string {
  if (!segments.length) return fallback;
  const value = min + (max - min) * t;
  const sorted = [...segments].sort((a, b) => a.toValue - b.toValue);
  for (const s of sorted) if (value <= s.toValue) return s.color;
  return fallback;
}

/** The number shown in the middle. */
export function radialDisplayNumber(m: Pick<RadialGaugeModel, 'min' | 'max' | 'valueDisplay' | 'clampText'>, value: number): { value: number; prefix: string; percent: boolean } {
  const v = m.clampText ? clamp(value, m.min, m.max) : value;
  if (m.valueDisplay === 'percent') {
    return { value: m.max > m.min ? ((v - m.min) / (m.max - m.min)) * 100 : 0, prefix: '', percent: true };
  }
  if (m.valueDisplay === 'surplus' && v > m.max) return { value: v - m.max, prefix: '+', percent: false };
  return { value: v, prefix: '', percent: false };
}

// ---------- presets ----------

/** Shape presets. They set the shape, never the colours, entity or range. */
export const RADIAL_PRESETS: Record<RadialPreset, { label: string; hint: string; set: Partial<WidgetConfig> }> = {
  ring: {
    label: 'Ring', hint: 'A full circle that fills up',
    set: { radialStartAngle: 0, radialSweep: 360, radialDirection: 'cw', radialCaps: 'round', radialIndicator: 'fill', radialTrack: 'solid', strokeWidthPercentage: 10, radialValuePosition: 'center', radialShowMinMax: false },
  },
  dial: {
    label: 'Dial', hint: 'Three quarters of a circle, open at the bottom',
    set: { radialStartAngle: 225, radialSweep: 270, radialDirection: 'cw', radialCaps: 'round', radialIndicator: 'fill', radialTrack: 'solid', strokeWidthPercentage: 10, radialValuePosition: 'center', radialShowMinMax: false },
  },
  needle: {
    label: 'Needle', hint: 'Half circle with color bands and a needle',
    set: { radialStartAngle: 270, radialSweep: 180, radialDirection: 'cw', radialCaps: 'flat', radialIndicator: 'needle', radialTrack: 'bands', strokeWidthPercentage: 12, radialValuePosition: 'below', radialShowMinMax: true },
  },
  segments: {
    label: 'Segments', hint: 'A ring of blocks that light up',
    set: { radialStartAngle: 0, radialSweep: 360, radialDirection: 'cw', radialCaps: 'flat', radialIndicator: 'fill', radialTrack: 'segments', radialSegmentCount: 28, radialSegmentGapDeg: 3, strokeWidthPercentage: 11, radialValuePosition: 'center', radialShowMinMax: false },
  },
  ticks: {
    label: 'Ticks', hint: 'Fine lines, like a clock face',
    set: { radialStartAngle: 0, radialSweep: 360, radialDirection: 'cw', radialCaps: 'flat', radialIndicator: 'fill', radialTrack: 'ticks', radialSegmentCount: 60, strokeWidthPercentage: 12, radialValuePosition: 'center', radialShowMinMax: false },
  },
  dot: {
    label: 'Dot', hint: 'A thin arc with a marker for the value',
    set: { radialStartAngle: 225, radialSweep: 270, radialDirection: 'cw', radialCaps: 'round', radialIndicator: 'dot', radialTrack: 'solid', strokeWidthPercentage: 5, radialValuePosition: 'center', radialShowMinMax: false },
  },
};

/** What applying a preset writes: its shape, plus colour bands for a needle that has none. */
export function presetUpdates(widget: WidgetConfig, preset: RadialPreset): Partial<WidgetConfig> {
  const updates: Partial<WidgetConfig> = { ...RADIAL_PRESETS[preset].set, radialPreset: preset, radialSegmented: undefined };
  if (preset === 'needle' && !(Array.isArray(widget.segments) && widget.segments.length)) {
    const min = num(widget.minValue, 0), max = num(widget.maxValue, 100), span = max - min;
    updates.segments = GAUGE_DEFAULT_SEGMENTS.map(s => ({ color: s.color, toValue: min + (span * s.toValue) / 100 }));
  }
  return updates;
}

/** Twelve o'clock, three o'clock, ... for the "Start at" control. */
export const START_POSITIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: "12 o'clock (top)" },
  { value: 45, label: 'Top right' },
  { value: 90, label: "3 o'clock (right)" },
  { value: 135, label: 'Bottom right' },
  { value: 180, label: "6 o'clock (bottom)" },
  { value: 225, label: 'Bottom left' },
  { value: 270, label: "9 o'clock (left)" },
  { value: 315, label: 'Top left' },
];
