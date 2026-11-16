// Shared colour engine for the gauge family (linear gauge, needle gauge,
// radial progress). One model everywhere: colours run base → range 1 → range 2
// … with smooth linear interpolation between each boundary, so a moving value
// morphs through the palette instead of snapping at thresholds.

import { interpolateRgb } from 'd3';

export interface GaugeSegment {
  color: string;
  toValue: number;
}

/** Resolve the gauge colour at `value`, blending smoothly across boundaries. */
export const colorAtValue = (
  value: number,
  minValue: number,
  baseColor: string,
  segments: GaugeSegment[],
): string => {
  if (!segments.length || isNaN(value)) return baseColor;
  const sorted = [...segments].sort((a, b) => a.toValue - b.toValue);
  const upperIndex = sorted.findIndex(s => value <= s.toValue);
  if (upperIndex === -1) return sorted[sorted.length - 1].color;
  const upper = sorted[upperIndex];
  const lowerValue = upperIndex > 0 ? sorted[upperIndex - 1].toValue : minValue;
  const lowerColor = upperIndex > 0 ? sorted[upperIndex - 1].color : baseColor;
  const range = upper.toValue - lowerValue;
  if (range <= 0) return upper.color;
  const t = Math.max(0, Math.min(1, (value - lowerValue) / range));
  return interpolateRgb(lowerColor, upper.color)(t);
};

/** Evenly-spaced spectrum colours across [min, max] — for painted-scale modes. */
export const spectrumColors = (
  minValue: number,
  maxValue: number,
  baseColor: string,
  segments: GaugeSegment[],
  count: number,
): string[] => {
  const range = maxValue - minValue;
  return Array.from({ length: count }, (_, i) =>
    colorAtValue(minValue + (range * (i + 0.5)) / count, minValue, baseColor, segments),
  );
};
