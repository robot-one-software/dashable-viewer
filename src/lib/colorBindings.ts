// Colours that follow an entity: a background that takes a team's colour, a
// button that takes the colour another system gives it, a border that follows a
// light. A binding names one colour setting of the widget and where its value
// comes from; the renderer resolves the bindings and hands the widget its
// config with those colours filled in, so every widget type honours them.
// Conditional styling is applied afterwards and wins where both set a colour.
//
// Pure: no React, no stores.

import type { ColorBinding } from '@/types/dashboard';
import { readEntityPath, type ConditionEntity } from './conditions.ts';

/** The colour settings a binding can drive, as the panel offers them. Any colour key of a widget works. */
export const COLOR_BINDING_TARGETS: { value: string; label: string }[] = [
  { value: 'backgroundColor', label: 'Background' },
  { value: 'textColor', label: 'Text' },
  { value: 'borderColor', label: 'Border' },
  { value: 'iconColor', label: 'Icon' },
  { value: 'progressColor', label: 'Gauge fill' },
  { value: 'barColor', label: 'Slider bar' },
  { value: 'chartColor', label: 'Chart' },
];

const NAMED = new Set(['red', 'green', 'blue', 'white', 'black', 'yellow', 'orange', 'purple', 'pink', 'cyan', 'magenta', 'gray', 'grey', 'teal',
  'navy', 'maroon', 'olive', 'lime', 'silver', 'gold', 'brown', 'transparent']);
const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const hex2 = (n: number) => byte(n).toString(16).padStart(2, '0');

/**
 * A CSS colour from whatever an entity reports: "#1d4ed8", "1d4ed8" (no hash),
 * "rgb(…)", "29, 78, 216", [29, 78, 216], { r, g, b }, 0x1d4ed8 as a number, or
 * a list of colours (`index` picks one; the first by default). Null when the
 * value is not a colour, so a fallback can take over.
 */
export function parseColorValue(raw: unknown, index = 0): string | null {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 && raw <= 0xffffff ? `#${raw.toString(16).padStart(6, '0')}` : null;
  if (Array.isArray(raw)) {
    if ((raw.length === 3 || raw.length === 4) && raw.every(v => typeof v === 'number' && Number.isFinite(v))) {
      const [r, g, b] = raw as number[];
      return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    }
    return parseColorValue(raw[Math.max(0, Math.min(raw.length - 1, Math.round(index) || 0))]);
  }
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    return [o.r, o.g, o.b].every(v => typeof v === 'number' && Number.isFinite(v)) ? `#${hex2(o.r as number)}${hex2(o.g as number)}${hex2(o.b as number)}` : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
  if (hex) return `#${hex[1].toLowerCase()}`;
  if (/^(rgb|hsl)a?\([^()]+\)$/i.test(text)) return text;
  const triple = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/.exec(text);
  if (triple) return `#${hex2(Number(triple[1]))}${hex2(Number(triple[2]))}${hex2(Number(triple[3]))}`;
  return NAMED.has(text.toLowerCase()) ? text.toLowerCase() : null;
}

/** [r, g, b] of a "#rgb" / "#rrggbb" colour; null for anything else. */
const rgbOf = (color: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

/** Black or white, whichever reads better on the colour (white when it cannot be told). */
export function contrastOn(color: string): string {
  const rgb = rgbOf(color);
  if (!rgb) return '#ffffff';
  const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111827' : '#ffffff';
}

const withAlpha = (color: string, alpha?: number): string => {
  if (alpha === undefined || alpha === null || !(alpha >= 0) || alpha >= 1) return color;
  const rgb = rgbOf(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.round(alpha * 100) / 100})` : color;
};

/**
 * The colours the bindings give right now, keyed by the setting each drives.
 * A binding whose entity has no usable colour gives its fallback, or nothing
 * (the widget keeps its own colour). Null when there is nothing to apply.
 */
export function resolveColorBindings(
  bindings: ColorBinding[] | undefined,
  entities: Record<string, ConditionEntity | undefined>,
  ownEntityId?: string,
): Record<string, string> | null {
  if (!bindings?.length) return null;
  let out: Record<string, string> | null = null;
  for (const b of bindings) {
    if (!b || !b.target) continue;
    const id = b.entityId || ownEntityId;
    const found = id ? parseColorValue(readEntityPath(entities[id], b.attributePath || 'state'), b.index) : null;
    const base = found ?? (b.fallback ? parseColorValue(b.fallback) ?? b.fallback : null);
    if (!base) continue;
    (out ??= {})[b.target] = withAlpha(b.mode === 'contrast' ? contrastOn(base) : base, b.alpha);
  }
  return out;
}
