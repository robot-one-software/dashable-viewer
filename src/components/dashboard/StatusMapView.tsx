'use client';

// The Status Grid drawn on a map of the world: one marker per place, sized by
// how much is there and coloured by how it is doing. Places close together
// merge into one marker with a count.

import type React from 'react';
import { memo, useMemo } from 'react';
import { countLevels, groupLevel, type StatusLevel, type StatusTile } from '@/lib/statusGrid';
import { clusterPlaces, fitView, landDots, landPath, mapFrame, WORLD_VIEW, type MapMarker, type PlacedGroup } from '@/lib/statusMap';
import { fitText } from '@/lib/statusTree';
import { landRings } from '@/lib/worldLand';

export interface TappedPlace { key: string; name: string; entityIds: string[] }

interface StatusMapViewProps {
  groups: PlacedGroup[];
  width: number;
  height: number;
  view: 'world' | 'fit';
  land: 'dots' | 'land';
  /** Lines from home to every other place. */
  links: boolean;
  /** The place the lines start from when home is not on the map. */
  hubId?: string;
  colors: Record<StatusLevel, string>;
  fontFamily: string;
  fontSize: number;
  fontWeight: string | number;
  textColor: string;
  labelMode: 'none' | 'name' | 'detail' | 'both';
  /** A few words on how a place is doing ("2 down", "All 5 up"). */
  summary: (tiles: StatusTile[]) => string;
  selected: string | null;
  onTap: (place: TappedPlace, event: React.MouseEvent) => void;
  interactive: boolean;
  /** Draw places nothing belongs to, so they can be seen while being set up. */
  showEmpty: boolean;
  pulse: boolean;
  moving: boolean;
  faded: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const DARK = '#0b0f18';
const HALO = 'rgba(8,11,18,0.72)';
const RING_ORDER: StatusLevel[] = ['ok', 'warn', 'bad', 'info', 'off'];
const keyOf = (marker: MapMarker) => marker.ids.join('+');

const StatusMapViewInner: React.FC<StatusMapViewProps> = ({
  groups, width, height, view, land, links, hubId, colors, fontFamily, fontSize, fontWeight, textColor, labelMode, summary,
  selected, onTap, interactive, showEmpty, pulse, moving, faded,
}) => {
  const drawn = useMemo(() => (showEmpty ? groups : groups.filter(g => g.tiles.length > 0)), [groups, showEmpty]);
  const spots = drawn.map(g => `${g.lat.toFixed(2)},${g.lon.toFixed(2)}`).join('|');
  const frame = useMemo(() => {
    const area = view === 'fit' ? fitView(drawn, width / Math.max(1, height)) : WORLD_VIEW;
    return mapFrame(area, width, height);
    // The places are stood for by their coordinates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, spots, width, height]);

  const pitch = clamp(frame.width / 140, 3.2, 7);
  const landShape = useMemo(() => {
    if (land === 'land') return landPath(landRings(), frame);
    let d = '';
    for (const dot of landDots(landRings(), frame, pitch)) d += `M${dot.x.toFixed(1)} ${dot.y.toFixed(1)}h.01`;
    return d;
  }, [land, frame, pitch]);

  const unit = clamp(Math.min(frame.width, frame.height) / 42, 4.5, 9);
  const markers = useMemo(() => {
    const all = clusterPlaces(drawn, frame, unit);
    // Trouble is drawn last, so it lies on top.
    const rank = (m: MapMarker) => { const level = groupLevel(m.tiles.map(t => t.level)); return level === 'bad' ? 2 : level === 'warn' ? 1 : 0; };
    return all.sort((a, b) => rank(a) - rank(b) || b.r - a.r);
  }, [drawn, frame, unit]);

  if (width <= 0 || height <= 0) return null;

  const labelSize = clamp(fontSize - 1, 9, 14);
  // The lines start from home: where the map is being watched from. With no home on it, from the first place.
  const hub = links ? (markers.find(m => m.ids.includes('home')) || markers.find(m => hubId && m.ids.includes(hubId)) || [...markers].sort((a, b) => b.tiles.length - a.tiles.length)[0]) : undefined;

  // ----- names, kept off one another -----
  const boxes: Array<{ x: number; y: number; w: number; h: number }> = markers.map(m => ({ x: m.x - m.r, y: m.y - m.r, w: m.r * 2, h: m.r * 2 }));
  const clash = (box: { x: number; y: number; w: number; h: number }, self: number) => boxes.some((other, i) => i !== self && box.x < other.x + other.w && box.x + box.w > other.x && box.y < other.y + other.h && box.y + box.h > other.y);
  const labels: Array<{ key: string; x: number; y: number; anchor: 'start' | 'end'; lines: string[] }> = [];
  if (labelMode !== 'none') {
    // The ones in trouble get first pick of the room.
    [...markers.keys()].reverse().forEach(index => {
      const m = markers[index];
      if (m.tiles.length === 0 && !showEmpty) return;
      const lines = [labelMode !== 'detail' ? m.name : '', labelMode !== 'name' && m.tiles.length ? summary(m.tiles) : ''].filter(Boolean).map(line => fitText(line, 130, labelSize));
      if (lines.length === 0) return;
      const w = Math.max(...lines.map(line => line.length)) * labelSize * 0.58 + 4, h = lines.length * labelSize * 1.2;
      const right = { x: m.x + m.r + 4, y: m.y - h / 2, w, h }, left = { x: m.x - m.r - 4 - w, y: m.y - h / 2, w, h };
      const fits = (box: typeof right) => box.x >= 0 && box.x + box.w <= width && !clash(box, index);
      const side = fits(right) ? 'start' : fits(left) ? 'end' : null;
      if (!side) return;
      const box = side === 'start' ? right : left;
      boxes.push(box);
      labels.push({ key: keyOf(m), x: side === 'start' ? box.x : box.x + box.w, y: m.y, anchor: side, lines });
    });
  }

  const marker = (m: MapMarker) => {
    const key = keyOf(m);
    const count = m.tiles.length;
    const counts = countLevels(m.tiles);
    const present = RING_ORDER.filter(level => counts[level] > 0);
    const level = groupLevel(m.tiles.map(t => t.level));
    const color = colors[level];
    const tappable = interactive && count > 0;
    const type = clamp(m.r * 0.95, 8, 15);
    const words = summary(m.tiles);
    let face: React.ReactNode;
    if (count === 0) face = <circle r={unit * 0.7} fill="none" stroke={textColor} strokeOpacity={0.45} strokeWidth={1.25} strokeDasharray="2 2" />;
    else if (present.length <= 1) {
      face = (
        <>
          <circle r={m.r} fill={color} stroke={DARK} strokeOpacity={0.55} strokeWidth={1.5} />
          {count > 1 && m.r >= 8 && <text textAnchor="middle" dominantBaseline="central" style={{ fontFamily, fontSize: type, fontWeight: 700, fill: '#ffffff' }}>{count}</text>}
        </>
      );
    } else {
      // More than one state here: a ring split by how many are in each, the count inside.
      const band = Math.max(2.5, m.r * 0.36), middle = m.r - band / 2, around = 2 * Math.PI * middle;
      let before = 0;
      face = (
        <>
          <circle r={m.r + 0.75} fill={DARK} />
          {present.map(part => {
            const length = (counts[part] / count) * around;
            const arc = <circle key={part} r={middle} fill="none" stroke={colors[part]} strokeWidth={band} strokeDasharray={`${Math.max(0, length - 1).toFixed(2)} ${(around - Math.max(0, length - 1)).toFixed(2)}`} strokeDashoffset={(-before).toFixed(2)} transform="rotate(-90)" data-map-share={part} />;
            before += length;
            return arc;
          })}
          {m.r >= 8 && <text textAnchor="middle" dominantBaseline="central" style={{ fontFamily, fontSize: type * 0.9, fontWeight: 700, fill: '#ffffff' }}>{count}</text>}
        </>
      );
    }
    return (
      <g
        key={key} transform={`translate(${m.x.toFixed(1)} ${m.y.toFixed(1)})`} role={tappable ? 'button' : undefined} aria-label={count ? `${m.name}: ${words}` : m.name}
        data-map-marker={key} data-map-count={count} data-level={count ? level : 'off'} style={{ cursor: tappable ? 'pointer' : 'default' }}
        onClick={tappable ? e => onTap({ key, name: m.name, entityIds: m.tiles.map(t => t.entityId) }, e) : undefined}
      >
        <title>{count ? `${m.name}: ${words}` : m.name}</title>
        {pulse && level === 'bad' && (
          <circle r={m.r} fill="none" stroke={color} strokeWidth={1.5}>
            <animate attributeName="r" values={`${m.r};${(m.r * 2.4).toFixed(1)}`} dur="1.8s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.8;0" dur="1.8s" repeatCount="indefinite" />
          </circle>
        )}
        {tappable && <circle r={Math.max(m.r, 12)} fill="transparent" />}
        {face}
        {selected === key && <circle r={m.r + 3.5} fill="none" stroke="#ffffff" strokeWidth={2} />}
      </g>
    );
  };

  const arc = (m: MapMarker) => {
    if (!hub || m === hub || m.tiles.length === 0) return null;
    const dx = m.x - hub.x, dy = m.y - hub.y, length = Math.hypot(dx, dy);
    if (length < 8) return null;
    // Bowed towards the top of the map, more over a longer run.
    const bow = Math.min(length * 0.22, frame.height * 0.3);
    const nx = -dy / length, ny = dx / length, up = ny > 0 ? -1 : 1;
    const cx = (hub.x + m.x) / 2 + nx * bow * up, cy = (hub.y + m.y) / 2 + ny * bow * up;
    const level = groupLevel(m.tiles.map(t => t.level));
    const trouble = level === 'bad' || level === 'warn';
    return (
      <path
        key={`arc-${keyOf(m)}`} d={`M${hub.x.toFixed(1)} ${hub.y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${m.x.toFixed(1)} ${m.y.toFixed(1)}`} fill="none"
        stroke={trouble ? colors[level] : colors.ok} strokeOpacity={trouble ? 0.9 : 0.55} strokeWidth={1.25} strokeLinecap="round" strokeDasharray="5 5" data-map-link={keyOf(m)} data-level={level}
      >
        {moving && level !== 'bad' && <animate attributeName="stroke-dashoffset" values="20;0" dur="1.6s" repeatCount="indefinite" />}
      </path>
    );
  };

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', opacity: faded ? 0.55 : 1 }} data-status-map={view} data-map-land={land}>
      {land === 'land'
        ? <path d={landShape} fill={textColor} fillOpacity={0.1} fillRule="evenodd" stroke={textColor} strokeOpacity={0.26} strokeWidth={0.75} strokeLinejoin="round" />
        : <path d={landShape} fill="none" stroke={textColor} strokeOpacity={0.24} strokeWidth={pitch * 0.56} strokeLinecap="round" />}
      <g>{markers.map(arc)}</g>
      {markers.map(marker)}
      <g style={{ pointerEvents: 'none' }}>
        {labels.map(label => (
          <text key={label.key} x={label.x} y={label.y - ((label.lines.length - 1) * labelSize * 1.2) / 2} textAnchor={label.anchor} dominantBaseline="central" style={{ fontFamily, fontSize: labelSize, fontWeight, fill: textColor, paintOrder: 'stroke', stroke: HALO, strokeWidth: 3, strokeLinejoin: 'round' }}>
            {label.lines.map((line, i) => <tspan key={i} x={label.x} dy={i === 0 ? 0 : labelSize * 1.2} style={i > 0 ? { fontWeight: 500, opacity: 0.75, fontSize: labelSize - 1 } : undefined}>{line}</tspan>)}
          </text>
        ))}
      </g>
    </svg>
  );
};

export const StatusMapView = memo(StatusMapViewInner);
