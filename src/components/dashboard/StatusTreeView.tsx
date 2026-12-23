'use client';

// The Status Grid drawn as a tree: every node a shape coloured by how it is
// doing, joined to what it hangs off. Top-down, left-to-right or in rings.

import type React from 'react';
import { memo, useMemo } from 'react';
import type { StatusLevel, StatusShape } from '@/lib/statusGrid';
import { fitText, layoutTree, type StatusTree, type TreeNode, type TreeShape } from '@/lib/statusTree';

interface StatusTreeViewProps {
  tree: StatusTree;
  width: number;
  height: number;
  shape: TreeShape;
  nodeShape: StatusShape;
  nodeStyle: 'filled' | 'soft' | 'outline';
  colors: Record<StatusLevel, string>;
  fontFamily: string;
  fontSize: number;
  fontWeight: string | number;
  textColor: string;
  /** What to write beside a node: its name, its value, or nothing. */
  labelMode: 'none' | 'name' | 'detail' | 'both';
  maxSize?: number;
  showClientCount: boolean;
  selected: string | null;
  onTap: (entityId: string, event: React.MouseEvent) => void;
  interactive: boolean;
  pulse: boolean;
  dimOk: boolean;
  faded: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const LINE = 'rgba(255,255,255,0.24)';
const HALO = 'rgba(8,11,18,0.72)';

const hexagon = (r: number) => [0, 1, 2, 3, 4, 5].map(k => { const a = (Math.PI / 3) * k - Math.PI / 2; return `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`; }).join(' ');

const StatusTreeViewInner: React.FC<StatusTreeViewProps> = ({
  tree, width, height, shape, nodeShape, nodeStyle, colors, fontFamily, fontSize, fontWeight, textColor, labelMode, maxSize, showClientCount,
  selected, onTap, interactive, pulse, dimOk, faded,
}) => {
  const layout = useMemo(() => layoutTree(tree, width, height, shape, { maxSize, fontSize, labels: labelMode !== 'none' }), [tree, width, height, shape, maxSize, fontSize, labelMode]);
  const { size, points, step } = layout;
  if (!tree.root || size <= 0) return null;

  // A made-up top is the tree's verdict, so it is the largest thing on it; a stand-in or a group is smaller than a real one.
  const sizeOf = (node: TreeNode) => (node.kind === 'client' ? size * 0.5 : node.kind === 'tile' ? size : node.kind === 'root' ? size * 1.3 : size * 0.78);
  const stroke = clamp(size * 0.07, 1, 3);
  const text = (node: TreeNode) => (labelMode === 'detail' ? node.tile?.detail || node.name : node.name);
  const labelStyle: React.CSSProperties = { fontFamily, fontSize: layout.labelSize, fontWeight, fill: textColor, paintOrder: 'stroke', stroke: HALO, strokeWidth: 3, strokeLinejoin: 'round' };
  const below = layout.labels && shape === 'down' ? layout.labelSize * 1.35 + 2 : 0;

  // ----- links -----
  const link = (node: TreeNode) => {
    const parent = tree.nodes[node.parent!];
    const a = points[parent.id], b = points[node.id];
    const ra = sizeOf(parent) / 2 + 2, rb = sizeOf(node) / 2 + 2;
    let d: string;
    if (shape === 'down') {
      const y1 = a.y + ra + below, y2 = b.y - rb, mid = (y1 + y2) / 2;
      d = `M${a.x.toFixed(1)} ${y1.toFixed(1)}C${a.x.toFixed(1)} ${mid.toFixed(1)} ${b.x.toFixed(1)} ${mid.toFixed(1)} ${b.x.toFixed(1)} ${y2.toFixed(1)}`;
    } else if (shape === 'across') {
      const x1 = a.x + ra, x2 = b.x - rb, mid = (x1 + x2) / 2;
      d = `M${x1.toFixed(1)} ${a.y.toFixed(1)}C${mid.toFixed(1)} ${a.y.toFixed(1)} ${mid.toFixed(1)} ${b.y.toFixed(1)} ${x2.toFixed(1)} ${b.y.toFixed(1)}`;
    } else {
      const along = (from: { x: number; y: number }, to: { x: number; y: number }, by: number) => { const len = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: from.x + ((to.x - from.x) / len) * by, y: from.y + ((to.y - from.y) / len) * by }; };
      // Straight spokes: they stay readable however widely a parent's children are spread.
      const p1 = along(a, b, ra), p2 = along(b, a, rb);
      d = `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    const trouble = node.level === 'bad' || node.level === 'warn';
    return (
      <path
        key={`link-${node.id}`} d={d} fill="none" stroke={trouble ? colors[node.level] : LINE} strokeOpacity={trouble ? 0.85 : 1}
        strokeWidth={node.kind === 'client' ? Math.max(0.75, stroke * 0.6) : stroke} strokeLinecap="round" strokeDasharray={node.level === 'bad' ? `${stroke * 2.5} ${stroke * 2.5}` : undefined}
        data-tree-link={node.id} data-level={node.level}
      />
    );
  };

  // ----- nodes -----
  const body = (node: TreeNode) => {
    const d = sizeOf(node), r = d / 2;
    const color = colors[node.level];
    const made = node.kind !== 'tile' && node.kind !== 'client';
    const look = node.kind === 'root' ? 'filled' : made ? 'soft' : node.kind === 'client' ? 'filled' : nodeStyle;
    const edge = look === 'outline' && (node.level === 'bad' || node.level === 'warn') ? stroke * 1.5 : stroke;
    const common = {
      fill: color, fillOpacity: look === 'filled' ? 1 : look === 'soft' ? 0.22 : 0.08,
      stroke: color, strokeWidth: node.kind === 'client' ? 0 : edge, strokeLinejoin: 'round' as const, strokeDasharray: node.kind === 'device' ? `${edge * 1.5} ${edge * 1.5}` : undefined,
    };
    const beat = pulse && node.level === 'bad' && !made ? <animate attributeName="opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite" /> : null;
    const inner = Math.max(0.5, r - edge / 2);
    const kind = node.kind === 'client' || made ? 'circle' : nodeShape;
    if (kind === 'hexagon') return <polygon points={hexagon(inner)} {...common}>{beat}</polygon>;
    if (kind === 'square') return <rect x={-inner} y={-inner} width={inner * 2} height={inner * 2} rx={d * 0.2} {...common}>{beat}</rect>;
    return <circle r={inner} {...common}>{beat}</circle>;
  };

  const label = (node: TreeNode) => {
    if (!layout.labels) return null;
    const p = points[node.id];
    const r = sizeOf(node) / 2;
    const words = text(node);
    if (shape === 'down') {
      if (node.kind === 'client' && layout.labelWidth < 44) return null;
      return <text x={p.x} y={p.y + r + layout.labelSize * 1.05 + 1} textAnchor="middle" style={labelStyle}>{fitText(words, layout.labelWidth, layout.labelSize)}</text>;
    }
    if (shape === 'across') {
      if (node.children.length === 0) return <text x={p.x + r + 5} y={p.y} dominantBaseline="central" style={labelStyle}>{fitText(words, Math.max(layout.labelWidth, width - p.x - r - 6), layout.labelSize)}</text>;
      return <text x={p.x} y={p.y - r - 4} textAnchor={node.depth === 0 ? 'start' : 'middle'} dx={node.depth === 0 ? -r : 0} style={{ ...labelStyle, fontSize: Math.max(8, layout.labelSize - 1), opacity: 0.85 }}>{fitText(words, Math.max(30, step - 8), layout.labelSize - 1)}</text>;
    }
    // Rings: the rim's names run outwards along their spokes; the ones inside sit beside their node when the rings are far enough apart.
    if (layout.rim && node.children.length === 0 && node.depth > 0) {
      const degrees = (p.angle! * 180) / Math.PI;
      const flip = Math.cos(p.angle!) < 0;
      return (
        <text
          transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${(flip ? degrees + 180 : degrees).toFixed(1)})`} x={flip ? -(r + 4) : r + 4} y={0}
          textAnchor={flip ? 'end' : 'start'} dominantBaseline="central" style={labelStyle}
        >{fitText(words, layout.labelWidth - 4, layout.labelSize)}</text>
      );
    }
    if (node.kind === 'client' || (node.depth > 0 && step < (layout.rim ? 44 : 30))) return null;
    // Under the shape, or over it when something else is in the way below; left off when both are taken.
    const type = Math.max(8, layout.labelSize - 1);
    const cut = fitText(words, Math.max(40, step * 1.4), type);
    const half = (cut.length * type * 0.58) / 2;
    const free = (top: number) => !tree.order.some(other => {
      if (other === node.id) return false;
      const q = points[other], reach = sizeOf(tree.nodes[other]) / 2;
      return q.x + reach > p.x - half && q.x - reach < p.x + half && q.y + reach > top && q.y - reach < top + type * 1.1;
    });
    const under = p.y + r + 2, over = p.y - r - 2 - type * 1.1;
    const top = free(under) ? under : free(over) ? over : null;
    if (top === null) return null;
    return <text x={p.x} y={top + type * 0.9} textAnchor="middle" style={{ ...labelStyle, fontSize: type }}>{cut}</text>;
  };

  const badge = (node: TreeNode) => {
    if (!showClientCount || !node.clients || size < 14) return null;
    const r = sizeOf(node) / 2;
    const type = clamp(size * 0.32, 7, 11);
    const words = String(node.clients);
    const w = Math.max(type * 1.5, words.length * type * 0.62 + type * 0.7);
    return (
      <g transform={`translate(${(r * 0.72).toFixed(1)} ${(-r * 0.72).toFixed(1)})`} data-tree-clients={node.clients}>
        <rect x={-w / 2} y={-type * 0.75} width={w} height={type * 1.5} rx={type * 0.75} fill="#0b0f18" stroke="rgba(255,255,255,0.35)" strokeWidth={1} />
        <text textAnchor="middle" dominantBaseline="central" style={{ fontFamily, fontSize: type, fontWeight: 700, fill: '#ffffff' }}>{words}</text>
      </g>
    );
  };

  const nodes = tree.order.map(id => tree.nodes[id]);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', overflow: 'visible', opacity: faded ? 0.55 : 1 }} data-status-tree={shape}>
      <g>{nodes.filter(node => node.parent).map(link)}</g>
      {nodes.map(node => {
        const p = points[node.id];
        const tappable = interactive && !!node.entityId;
        const state = node.tile?.stateText;
        return (
          <g
            key={node.id} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`} opacity={dimOk && node.level === 'ok' && node.kind !== 'root' ? 0.4 : 1}
            role={node.entityId ? 'button' : undefined} aria-label={state ? `${node.name}: ${state}` : node.name}
            data-status-tile={node.kind === 'tile' ? node.id : undefined} data-tree-node={node.kind} data-tree-id={node.id} data-tree-parent={node.parent || undefined} data-level={node.level}
            style={{ cursor: tappable ? 'pointer' : 'default' }} onClick={tappable ? e => onTap(node.entityId!, e) : undefined}
          >
            <title>{state ? `${node.name}: ${state}` : node.name}</title>
            {/* A wider target than the shape, for fingers. */}
            {tappable && <circle r={Math.max(sizeOf(node) / 2, 11)} fill="transparent" />}
            {body(node)}
            {selected === node.id && <circle r={sizeOf(node) / 2 + 3} fill="none" stroke="#ffffff" strokeWidth={2} />}
            {badge(node)}
          </g>
        );
      })}
      <g style={{ pointerEvents: 'none' }}>{nodes.map(node => <g key={`label-${node.id}`}>{label(node)}</g>)}</g>
    </svg>
  );
};

export const StatusTreeView = memo(StatusTreeViewInner);
