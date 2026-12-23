// The Breakdown widget's data: which entities it shows, their values right
// now, and how they are ordered, limited and coloured. Also the geometry and
// binning its chart kinds need.
//
// Pure module: no React, no '@/' value imports, unit-tested directly.

import type { BreakdownItemConfig, WidgetConfig } from '../types/dashboard';
import type { Point } from './chartData.ts';

export type BreakdownKind = 'donut' | 'pie' | 'radial' | 'ranked' | 'range' | 'heatmap' | 'dots';

export const BREAKDOWN_KINDS: Array<{ value: BreakdownKind; label: string }> = [
  { value: 'donut', label: 'Donut' }, { value: 'pie', label: 'Pie' }, { value: 'radial', label: 'Radial bars' },
  { value: 'ranked', label: 'Ranked bars' }, { value: 'range', label: 'Range bars' }, { value: 'heatmap', label: 'Heatmap' },
  { value: 'dots', label: 'Dot grid' },
];

export const BREAKDOWN_PALETTES: Record<string, { label: string; colors: string[] }> = {
  vivid: { label: 'Vivid', colors: ['#38bdf8', '#8b5cf6', '#34d399', '#fbbf24', '#f472b6', '#22d3ee', '#a3e635', '#fb7185'] },
  cool: { label: 'Cool', colors: ['#38bdf8', '#34d399', '#818cf8', '#22d3ee', '#a78bfa', '#2dd4bf', '#60a5fa', '#c084fc'] },
  warm: { label: 'Warm', colors: ['#fbbf24', '#fb923c', '#f87171', '#f472b6', '#facc15', '#fdba74', '#fb7185', '#e879f9'] },
  mint: { label: 'Mint', colors: ['#34d399', '#2dd4bf', '#a3e635', '#22d3ee', '#4ade80', '#5eead4', '#bef264', '#67e8f9'] },
  mono: { label: 'One hue', colors: [] },
};
export const OTHER_COLOR = '#64748b';
/** Low to high, for the heatmap when it is not coloured by value. */
export const HEAT_STOPS = ['#1e3a8a', '#0ea5e9', '#34d399', '#a3e635'];

/** The little the module needs to know about an entity. */
export interface BreakdownEntity { state: string; attributes?: Record<string, any> }
/** Where Home Assistant says each entity lives and how it is labelled. */
export interface BreakdownRegistry { entityAreas: Record<string, string>; entityLabels: Record<string, string[]> }

export interface BreakdownMember { key: string; entityId: string; attribute?: string; name?: string; color?: string }
export interface BreakdownRow {
  key: string;
  entityId?: string;
  name: string;
  /** NaN when the state is not a number (only the dot grid shows such rows). */
  value: number;
  active: boolean;
  color: string;
  unit: string;
  isOther?: boolean;
}

export const MAX_BREAKDOWN_MEMBERS = 60;

/** The entities a widget covers: its own list, or everything with a label or in an area. */
export function breakdownMembers(widget: WidgetConfig, entities: Record<string, BreakdownEntity>, registry: BreakdownRegistry | null): BreakdownMember[] {
  const source = widget.breakdownSource || 'list';
  if (source === 'list') {
    return (widget.breakdownItems || []).filter((i): i is BreakdownItemConfig & { entityId: string } => !!i?.entityId)
      .slice(0, MAX_BREAKDOWN_MEMBERS)
      .map(i => ({ key: i.id, entityId: i.entityId, attribute: i.attribute || undefined, name: i.name || undefined, color: i.color || undefined }));
  }
  if (!registry) return [];
  const wanted = source === 'label' ? widget.breakdownLabelId : widget.breakdownAreaId;
  if (!wanted) return [];
  const domain = widget.breakdownDomain || '';
  const deviceClass = widget.breakdownDeviceClass || '';
  const out: BreakdownMember[] = [];
  for (const entityId of Object.keys(entities).sort()) {
    const inGroup = source === 'label' ? (registry.entityLabels[entityId] || []).includes(wanted) : registry.entityAreas[entityId] === wanted;
    if (!inGroup) continue;
    if (domain && !entityId.startsWith(`${domain}.`)) continue;
    if (deviceClass && entities[entityId]?.attributes?.device_class !== deviceClass) continue;
    out.push({ key: entityId, entityId });
    if (out.length >= MAX_BREAKDOWN_MEMBERS) break;
  }
  return out;
}

const ACTIVE_STATES = new Set([
  'on', 'open', 'opening', 'home', 'unlocked', 'unlocking', 'playing', 'heat', 'cool', 'heating', 'cooling', 'heat_cool', 'auto', 'dry', 'fan_only',
  'detected', 'true', 'above_horizon', 'cleaning', 'active', 'charging', 'problem', 'triggered', 'armed_home', 'armed_away', 'armed_night', 'wet', 'unsafe', 'moving', 'running',
]);

/** Whether a state counts as "happening": on, open, home… or a number above zero, or one of the states the user listed. */
export function isActiveState(state: unknown, custom?: string): boolean {
  const s = String(state ?? '').trim().toLowerCase();
  if (custom && custom.trim()) return custom.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).includes(s);
  if (ACTIVE_STATES.has(s)) return true;
  const n = Number(s);
  return s !== '' && !isNaN(n) && n > 0;
}

/** Colours of a palette, long enough for `count` items ("One hue" fades the base colour). */
export function paletteColors(name: string | undefined, base: string, count: number): string[] {
  const palette = BREAKDOWN_PALETTES[name || 'vivid'] || BREAKDOWN_PALETTES.vivid;
  if (palette.colors.length) return Array.from({ length: count }, (_, i) => palette.colors[i % palette.colors.length]);
  return Array.from({ length: count }, (_, i) => fade(base, 1 - (i / Math.max(1, count)) * 0.72));
}

/** A colour at part strength, as an rgba() where the input can be read. */
export function fade(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${+alpha.toFixed(3)})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
  if (rgb) {
    const parts = rgb[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${+((parts[3] !== undefined ? parseFloat(parts[3]) : 1) * alpha).toFixed(3)})`;
  }
  return color;
}

export interface BuildRowsOptions {
  kind: BreakdownKind;
  sort: 'desc' | 'asc' | 'name' | 'none';
  /** Show at most this many (0 or undefined = all). */
  limit?: number;
  /** Fold whatever the limit cut off into one "Other" row (kinds that add up to a whole). */
  other: boolean;
  colors: (count: number) => string[];
  /** Colour from the value instead of the position (the "by value" mode). */
  colorOfValue?: (value: number) => string;
  activeState?: string;
  nameOf?: (entityId: string) => string;
}

/** The rows a breakdown draws, sorted, limited and coloured. */
export function buildRows(members: BreakdownMember[], entities: Record<string, BreakdownEntity>, o: BuildRowsOptions): BreakdownRow[] {
  let rows: BreakdownRow[] = [];
  for (const m of members) {
    const entity = entities[m.entityId];
    if (!entity) continue;
    const raw = m.attribute ? entity.attributes?.[m.attribute] : entity.state;
    const text = raw === undefined || raw === null ? '' : String(raw);
    const value = text.trim() === '' ? NaN : Number(text);
    // Everything but the dot grid compares numbers: a row without one has nothing to draw.
    if (o.kind !== 'dots' && isNaN(value)) continue;
    rows.push({
      key: m.key, entityId: m.entityId,
      name: m.name || entity.attributes?.friendly_name || o.nameOf?.(m.entityId) || m.entityId,
      value, active: isActiveState(raw, o.activeState), color: m.color || '',
      unit: m.attribute ? '' : String(entity.attributes?.unit_of_measurement || ''),
    });
  }
  if (o.kind === 'dots') {
    // Lit dots first, so the count reads from the top left.
    rows = [...rows.filter(r => r.active), ...rows.filter(r => !r.active)];
  } else if (o.sort === 'desc') rows.sort((a, b) => b.value - a.value);
  else if (o.sort === 'asc') rows.sort((a, b) => a.value - b.value);
  else if (o.sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));

  if (o.kind !== 'dots' && o.limit && o.limit > 0 && rows.length > o.limit) {
    const rest = rows.slice(o.limit);
    rows = rows.slice(0, o.limit);
    if (o.other && (o.kind === 'donut' || o.kind === 'pie' || o.kind === 'ranked')) {
      rows.push({ key: '__other', name: 'Other', value: rest.reduce((sum, r) => sum + r.value, 0), active: true, color: OTHER_COLOR, unit: rest[0]?.unit || '', isOther: true });
    }
  }
  const colors = o.colors(rows.length);
  return rows.map((r, i) => ({ ...r, color: r.color || (r.isOther ? OTHER_COLOR : o.colorOfValue ? o.colorOfValue(r.value) : colors[i]) }));
}

/** Start and end angle (degrees clockwise from 12 o'clock) of each slice of a whole. Negative values take no room. */
export function sliceAngles(values: number[], gapDeg = 0): Array<{ start: number; end: number }> {
  const shown = values.map(v => (v > 0 && isFinite(v) ? v : 0));
  const total = shown.reduce((a, b) => a + b, 0);
  const count = shown.filter(v => v > 0).length;
  if (total <= 0) return values.map(() => ({ start: 0, end: 0 }));
  const gap = count > 1 ? Math.min(gapDeg, (360 / count) * 0.5) : 0;
  const room = 360 - gap * count;
  let at = gap / 2;
  return shown.map(v => {
    if (v <= 0) return { start: at, end: at };
    const sweep = (v / total) * room;
    const slice = { start: at, end: at + sweep };
    at += sweep + gap;
    return slice;
  });
}

/** A filled wedge between two angles (a pie slice). */
export function wedgePath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const p = (deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`; };
  if (endDeg - startDeg >= 359.99) return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
  return `M${cx} ${cy}L${p(startDeg)}A${r} ${r} 0 ${endDeg - startDeg > 180 ? 1 : 0} 1 ${p(endDeg)}Z`;
}

export interface Heatmap { cells: Array<Array<number | null>>; min: number; max: number }

/** Hourly points folded into weekday rows (Monday first) by hour of the day, averaged. */
export function heatmapCells(points: Point[]): Heatmap {
  const sum = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const n = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const p of points) {
    if (p.v === null || isNaN(p.v)) continue;
    const d = new Date(p.t);
    const day = (d.getDay() + 6) % 7;
    sum[day][d.getHours()] += p.v; n[day][d.getHours()] += 1;
  }
  let min = Infinity, max = -Infinity;
  const cells = sum.map((row, day) => row.map((total, hour) => {
    if (!n[day][hour]) return null;
    const v = total / n[day][hour];
    min = Math.min(min, v); max = Math.max(max, v);
    return v;
  }));
  return { cells, min: isFinite(min) ? min : 0, max: isFinite(max) ? max : 1 };
}

/** Columns for a grid of `count` dots that best fills a box. */
export function dotColumns(count: number, width: number, height: number): number {
  if (count <= 0) return 1;
  let best = 1, bestSize = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const size = Math.min(width / cols, height / rows);
    if (size > bestSize + 1e-6) { bestSize = size; best = cols; }
  }
  return best;
}
