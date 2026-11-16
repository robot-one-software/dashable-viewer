import type { WidgetConfig } from '@/types/dashboard';

// Proportional scaling for grouped widgets.
//
// The old resize path recomputed each child from its CURRENT (already-rounded)
// values on every mouse-move tick, so rounding errors compounded and children
// drifted apart mid-drag. Everything here derives from a BASELINE — a deep
// clone of the group's subtree captured once at drag start — so any tick's
// layout is an exact function of (baseline × scale), never of the previous tick.

/** Snapshot of a group's subtree captured when a resize drag begins. */
export interface GroupResizeBaseline {
  width: number;
  height: number;
  /** Deep-cloned group + all descendants (from getAllWidgetsInGroup). */
  widgets: WidgetConfig[];
}

// Pixel-valued style keys that should scale with the group. The codebase names
// these consistently: *FontSize, *IconSize, *Size (artworkSize, dotSize…),
// *Radius (borderRadius…), *StrokeWidth/*BorderWidth/*Thickness.
const SCALABLE_KEY = /(fontsize|iconsize|size|radius|strokewidth|borderwidth|thickness)$/i;

// Recursively scale matching numeric style values anywhere in the config —
// this also catches typography overrides nested inside conditions/transforms.
const scaleStyleNumbersDeep = (node: any, factor: number): any => {
  if (Array.isArray(node)) return node.map(item => scaleStyleNumbersDeep(item, factor));
  if (node && typeof node === 'object') {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'number' && value > 0 && SCALABLE_KEY.test(key)) {
        // Keep one decimal so repeated scales don't quantize fonts to death.
        out[key] = Math.max(1, Math.round(value * factor * 10) / 10);
      } else {
        out[key] = scaleStyleNumbersDeep(value, factor);
      }
    }
    return out;
  }
  return node;
};

/**
 * Scale a SINGLE widget's pixel-valued style settings from a drag-start
 * baseline — for widgets whose content is sized in absolute pixels (weather
 * widgets: iconSize, fonts, offsets) and therefore doesn't track the box like
 * proportionally-rendered widgets do. Fonts/sizes/radii scale by the smaller
 * axis (same rule as group children); X/Y offsets scale per-axis since they're
 * positional. Returns only style fields — the caller supplies width/height.
 */
export const scaleWidgetStyles = (
  baseline: WidgetConfig,
  scaleX: number,
  scaleY: number,
): Partial<WidgetConfig> => {
  const styleFactor = Math.min(scaleX, scaleY);
  const scaled = scaleStyleNumbersDeep(baseline, styleFactor) as Record<string, any>;
  for (const [key, value] of Object.entries(baseline as Record<string, any>)) {
    if (typeof value !== 'number') continue;
    if (/offsetx$/i.test(key)) scaled[key] = Math.round(value * scaleX * 10) / 10;
    else if (/offsety$/i.test(key)) scaled[key] = Math.round(value * scaleY * 10) / 10;
  }
  const { id: _id, x: _x, y: _y, width: _w, height: _h, ...styles } = scaled;
  return styles as Partial<WidgetConfig>;
};

// Walk childWidgetIds + flipBackChildWidgetIds + views[].childWidgetIds so
// nested groups and flip-widget faces all scale together.
const collectDescendantIds = (byId: Map<string, WidgetConfig>, rootId: string, acc: Set<string>): void => {
  const w = byId.get(rootId);
  if (!w) return;
  const childIds = [
    ...(w.childWidgetIds || []),
    ...(w.flipBackChildWidgetIds || []),
    ...(w.views || []).flatMap(v => v.childWidgetIds || []),
  ];
  for (const id of childIds) {
    if (acc.has(id)) continue;
    acc.add(id);
    collectDescendantIds(byId, id, acc);
  }
};

/**
 * Compute fully-scaled replacements for every descendant of `groupId`, derived
 * entirely from the baseline. Child x/y are relative to their parent group, so
 * they scale directly by the same factors as the group's frame. Fonts and
 * other decoration scale by the smaller axis factor so a one-axis stretch
 * never overflows text out of its box.
 */
export const scaleGroupChildren = (
  baselineWidgets: WidgetConfig[],
  groupId: string,
  scaleX: number,
  scaleY: number,
): Map<string, WidgetConfig> => {
  const byId = new Map(baselineWidgets.map(w => [w.id, w] as const));
  const ids = new Set<string>();
  collectDescendantIds(byId, groupId, ids);

  const styleFactor = Math.min(scaleX, scaleY);

  const out = new Map<string, WidgetConfig>();
  ids.forEach(id => {
    const base = byId.get(id);
    if (!base) return;
    const styled = scaleStyleNumbersDeep(base, styleFactor) as WidgetConfig;
    out.set(id, {
      ...styled,
      x: Math.round((base.x ?? 0) * scaleX),
      y: Math.round((base.y ?? 0) * scaleY),
      width: Math.max(1, Math.round((base.width ?? 0) * scaleX)),
      height: Math.max(1, Math.round((base.height ?? 0) * scaleY)),
    });
  });
  return out;
};
