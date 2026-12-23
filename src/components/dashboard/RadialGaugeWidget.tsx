'use client';

import type React from 'react';
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { interpolateRgb } from 'd3';
import { useSpring } from 'framer-motion';
import { AlertTriangle, GripVertical } from 'lucide-react';
import type { RadialRingConfig, WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useNow } from '@/hooks/useNow';
import { colorAtValue } from '@/lib/gaugeColor';
import { useEntityExtras } from '@/hooks/useEntityExtras';
import { entityControl, snapToStep } from '@/lib/entityControl';
import { localPoint } from '@/lib/pointerLocal';
import { resolveWidgetNumber, timeValueTick, timeValueUnitLabel, isLiveTimeMode } from '@/lib/timeValue';
import {
  resolveRadialGauge, fitRadialGauge, ringRadii, arcBounds, arcPath, polar, angleAt, gaugeFraction, lapHead,
  bandColorAt, radialDisplayNumber, type RadialGaugeModel, shareAtPoint, dragShare,
} from '@/lib/radialGauge';
import {
  getNestedValueFromPath, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface RadialGaugeWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** Needed only by a dial (radialControl), which sets the entity's number. */
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, unknown>, target?: { entity_id?: string | string[] }) => Promise<unknown>;
}

/** Degrees per piece when an arc is painted in changing colours. */
const STEP_DEG = 3;
/** Finer pieces for colour ranges painted over the whole arc, which never move. */
const PAINT_STEP_DEG = 2;

/** A value that eases to its target, so rings and needles glide instead of jumping. */
function useSprungValue(target: number, fallback: number, jump: boolean): number {
  const start = isNaN(target) ? fallback : target;
  const spring = useSpring(start, { stiffness: 60, damping: 15, mass: 1 });
  const [value, setValue] = useState(start);
  useEffect(() => {
    if (isNaN(target)) return;
    // A value that moves every tick (a live countdown) would never settle.
    if (jump) spring.jump(target); else spring.set(target);
  }, [target, spring, jump]);
  useEffect(() => spring.on('change', latest => setValue(latest)), [spring]);
  return value;
}

/**
 * Theme colours arrive as 'hsl(var(--primary))', which cannot be blended in
 * script. Ask the browser what each one is here and now.
 */
function useResolvedColors(ref: React.RefObject<HTMLElement | null>, colors: string[]): (color: string) => string {
  const key = colors.join('|');
  const [resolved, setResolved] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const el = ref.current;
    const themed = colors.filter(c => c && c.includes('var('));
    if (!el || themed.length === 0) { setResolved(prev => (Object.keys(prev).length ? {} : prev)); return; }
    const out: Record<string, string> = {};
    const probe = document.createElement('span');
    probe.style.display = 'none';
    el.appendChild(probe);
    for (const c of themed) {
      probe.style.color = '';
      probe.style.color = c;
      const computed = getComputedStyle(probe).color;
      if (computed) out[c] = computed;
    }
    el.removeChild(probe);
    setResolved(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => (color: string) => resolved[color] || color, [resolved]);
}

type Paint = { constant: string | null; at: (t: number) => string };

/** How a ring is coloured along its length. */
function makePaint(
  m: Pick<RadialGaugeModel, 'colorMode' | 'track' | 'segments'>,
  min: number, max: number, color: string, endColor: string, trackColor: string, value: number,
): Paint {
  const span = max - min;
  if (m.track === 'bands') return { constant: null, at: t => bandColorAt(t, min, max, m.segments, trackColor) };
  if (m.track === 'blend') return { constant: null, at: t => colorAtValue(min + span * t, min, color, m.segments) };
  if (m.colorMode === 'gradient') {
    if (color === endColor) return { constant: color, at: () => color };
    const mix = interpolateRgb(color, endColor);
    return { constant: null, at: t => mix(Math.max(0, Math.min(1, t))) };
  }
  if (m.colorMode === 'spectrum' && m.segments.length) {
    return { constant: null, at: t => colorAtValue(min + span * t, min, color, m.segments) };
  }
  const now = colorAtValue(Math.max(min, Math.min(max, value)), min, color, m.segments);
  return { constant: now, at: () => now };
}

interface RingArtProps {
  cx: number; cy: number; r: number; thickness: number;
  model: RadialGaugeModel;
  /** Share of the range, not held to 1. */
  fraction: number;
  paint: Paint;
  trackColor: string;
  overflowColor: string;
  markerColor: string;
  /** Only the first ring carries the needle. */
  needle: boolean;
  outerRadius: number;
  shadowId: string;
}

/** One ring: its track, its fill and its marker. Pure drawing. */
const RingArt: React.FC<RingArtProps> = memo(({
  cx, cy, r, thickness, model: m, fraction, paint: basePaint, trackColor, overflowColor, markerColor, needle, outerRadius, shadowId,
}) => {
  const over = fraction > 1;
  const shown = Math.min(1, fraction);
  const paint: Paint = over && m.overflow === 'color' ? { constant: overflowColor, at: () => overflowColor } : basePaint;
  const round = m.caps === 'round';
  const full = m.sweep >= 359.99;
  const a = (t: number) => angleAt(m, t);
  const colorNow = paint.at(shown);
  const painted = m.track === 'bands' || m.track === 'blend';
  const cells = m.track === 'segments' || m.track === 'ticks';
  const fills = m.indicator === 'fill' || (m.indicator === 'needle' && !painted) || m.indicator === 'dot';
  // The track sits still and never glows; the lit part and the marker do.
  const track: React.ReactNode[] = [];
  const lit: React.ReactNode[] = [];
  const overlap = 0.6 / m.sweep;

  /** Arc from t0 to t1 in short pieces, each its own colour. `join` starts a hair early to meet what came before. */
  const pieces = (t0: number, t1: number, colorAt: (t: number) => string, key: string, join = false, step = STEP_DEG): React.ReactNode[] => {
    if (t1 - t0 <= 0) return [];
    const count = Math.max(1, Math.ceil(((t1 - t0) * m.sweep) / step));
    const size = (t1 - t0) / count;
    const out: React.ReactNode[] = [];
    for (let i = 0; i < count; i++) {
      const from = t0 + size * i - (i === 0 && join ? overlap : 0);
      const to = Math.min(t1, t0 + size * (i + 1) + (i < count - 1 ? overlap : 0));
      out.push(<path key={`${key}-${i}`} d={arcPath(cx, cy, r, a(from), a(to))} stroke={colorAt(t0 + size * (i + 0.5))} strokeWidth={thickness} fill="none" />);
    }
    return out;
  };
  const cap = (t: number, color: string, key: string) => {
    const p = polar(cx, cy, r, a(t));
    return <circle key={key} cx={p.x} cy={p.y} r={thickness / 2} fill={color} />;
  };
  /** A filled arc with the chosen ends. One path when the colour never changes. */
  const fillArc = (t1: number, key: string): React.ReactNode[] => {
    if (t1 <= 0) return [];
    if (paint.constant) {
      return [<path key={key} d={arcPath(cx, cy, r, a(0), a(t1))} stroke={paint.constant} strokeWidth={thickness} fill="none" strokeLinecap={round ? 'round' : 'butt'} />];
    }
    const out = pieces(0, t1, paint.at, key);
    if (round) out.push(cap(0, paint.at(0), `${key}-c0`), cap(t1, paint.at(t1), `${key}-c1`));
    return out;
  };

  // ----- track -----
  if (m.track === 'solid') {
    track.push(<path key="track" d={arcPath(cx, cy, r, a(0), a(1))} stroke={trackColor} strokeWidth={thickness} fill="none" strokeLinecap={round && !full ? 'round' : 'butt'} />);
  } else if (cells) {
    const n = m.segmentCount;
    const litCells = shown * n;
    for (let i = 0; i < n; i++) {
      const amount = Math.max(0, Math.min(1, litCells - i));
      const color = amount > 0 ? paint.at((i + 0.5) / n) : trackColor;
      // The cell at the boundary fades in, so the edge moves smoothly.
      const opacity = amount > 0 && amount < 1 ? 0.35 + 0.65 * amount : 1;
      const target = amount > 0 ? lit : track;
      if (m.track === 'ticks') {
        const angle = a((i + 0.5) / n);
        const p0 = polar(cx, cy, r - thickness / 2, angle);
        const p1 = polar(cx, cy, r + thickness / 2, angle);
        const width = Math.max(1, Math.min(thickness * 0.18, ((2 * Math.PI * r * m.sweep) / 360 / n) * 0.4));
        target.push(<line key={`tick-${i}`} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke={color} strokeWidth={width} strokeLinecap="round" opacity={opacity} />);
      } else {
        const gap = Math.min(m.segmentGapDeg / m.sweep, (1 / n) * 0.6);
        target.push(<path key={`cell-${i}`} d={arcPath(cx, cy, r, a(i / n + gap / 2), a((i + 1) / n - gap / 2))} stroke={color} strokeWidth={thickness} fill="none" opacity={opacity} />);
      }
    }
  } else if (painted) {
    // The colour ranges cover the whole arc. With a fill indicator the part
    // past the value is dimmed; with a needle or dot they stay fully lit.
    if (m.indicator === 'fill') {
      track.push(<g key="paint-dim" opacity={0.28}>{pieces(0, 1, paint.at, 'paint', false, PAINT_STEP_DEG)}</g>);
      lit.push(...pieces(0, shown, paint.at, 'paint-lit', false, PAINT_STEP_DEG));
    } else {
      track.push(...pieces(0, 1, paint.at, 'paint', false, PAINT_STEP_DEG));
    }
  }

  // ----- fill -----
  if (fills && !cells && !painted) {
    if (m.indicator === 'dot') {
      // A dot gauge keeps the arc quiet so the marker stands out.
      lit.push(<g key="fill-dim" opacity={0.45}>{fillArc(shown, 'fill')}</g>);
    } else if (over && m.overflow === 'lap') {
      // Lapping: the ring is full and its colours are anchored to the head, so
      // the bright end always overlaps the start, with a shadow under it.
      const head = lapHead(fraction);
      const anchored = (t: number) => paint.at((((t - head) % 1) + 1) % 1);
      const tail = Math.min(head, 0.5, 70 / m.sweep);
      const lead = Math.min(0.04, (thickness * 0.35) / Math.max(1, (2 * Math.PI * r * m.sweep) / 360));
      if (paint.constant) {
        lit.push(<path key="full" d={arcPath(cx, cy, r, a(0), a(1))} stroke={paint.constant} strokeWidth={thickness} fill="none" strokeLinecap={round && !full ? 'round' : 'butt'} />);
      } else {
        lit.push(...pieces(head, 1, anchored, 'lap-a'), ...pieces(0, head - tail, anchored, 'lap-b', full));
        if (round && !full) lit.push(cap(1, anchored(1), 'lap-c1'), cap(0, anchored(0), 'lap-c0'));
      }
      const sp = polar(cx, cy, r, a(head + lead));
      lit.push(<circle key="lap-shadow" cx={sp.x} cy={sp.y} r={thickness * 0.56} fill="#000" opacity={0.55} filter={`url(#${shadowId})`} />);
      const headColor = (t: number) => (paint.constant ? paint.constant : paint.at(1 - (head - t)));
      lit.push(...pieces(head - tail, head, headColor, 'lap-head', head - tail > 0));
      if (round) lit.push(cap(head, headColor(head), 'lap-cap'));
    } else {
      lit.push(...fillArc(shown, 'fill'));
    }
  }

  // ----- marker -----
  if (m.indicator === 'dot') {
    const p = polar(cx, cy, r, a(shown));
    const radius = Math.max(3, thickness * 0.75);
    lit.push(<circle key="dot" cx={p.x} cy={p.y} r={radius} fill={markerColor} style={{ filter: `drop-shadow(0 0 ${Math.max(3, radius)}px ${colorNow})` }} />);
  }
  let needleArt: React.ReactNode = null;
  if (needle && m.indicator === 'needle') {
    const angle = (a(shown) * Math.PI) / 180;
    const length = outerRadius * 0.85;
    const pivot = Math.max(3, Math.min(outerRadius * 0.1, 8));
    const base = Math.max(4, pivot * 1.2) / 2;
    const dx = Math.sin(angle), dy = -Math.cos(angle);
    const tip = { x: cx + dx * length, y: cy + dy * length };
    const d = `M ${cx - dy * base} ${cy + dx * base} L ${tip.x} ${tip.y} L ${cx + dy * base} ${cy - dx * base} Z`;
    needleArt = (
      <g key="needle">
        <path d={d} fill={markerColor} stroke={markerColor} strokeWidth={0.5} strokeLinejoin="round" />
        <circle cx={cx} cy={cy} r={pivot} fill={markerColor} />
      </g>
    );
  }
  const glow = m.glow ? { filter: `drop-shadow(0 0 ${Math.max(4, Math.min(12, thickness * 0.7))}px ${over && m.overflow === 'color' ? overflowColor : colorNow})` } : undefined;
  return (
    <>
      <g>{track}</g>
      <g style={glow}>{lit}</g>
      {needleArt}
    </>
  );
});
RingArt.displayName = 'RingArt';

interface ExtraRingProps extends Omit<RingArtProps, 'fraction' | 'paint' | 'needle'> {
  ring: RadialRingConfig;
  entities: Record<string, DisplayEntity>;
  resolve: (color: string) => string;
}

/** An inner ring with its own entity, range and colours. */
const ExtraRing: React.FC<ExtraRingProps> = ({ ring, entities, resolve, model, ...art }) => {
  const entity = ring.entityId ? entities[ring.entityId] : null;
  const raw = getNestedValueFromPath(entity, ring.valueAttributePath || 'state');
  const parsed = typeof raw === 'number' ? raw : parseFloat(String(raw));
  const min = ring.minValue ?? model.min;
  const max = ring.maxValue ?? model.max;
  const value = useSprungValue(parsed, min, false);
  const color = resolve(ring.color || model.color);
  const endColor = resolve(ring.endColor || ring.color || model.endColor);
  // An inner ring takes its own colours; the first ring's colour ranges do not apply to it.
  const ringModel = useMemo<RadialGaugeModel>(() => ({
    ...model, segments: [], indicator: model.indicator === 'needle' ? 'fill' : model.indicator,
    track: model.track === 'bands' || model.track === 'blend' ? 'solid' : model.track,
    colorMode: color === endColor ? 'value' : 'gradient',
  }), [model, color, endColor]);
  const paint = useMemo(() => makePaint(ringModel, min, max, color, endColor, art.trackColor, value), [ringModel, min, max, color, endColor, art.trackColor, value]);
  return <RingArt {...art} model={ringModel} fraction={isNaN(parsed) ? 0 : gaugeFraction(value, min, max)} paint={paint} needle={false} />;
};

export const RadialGaugeWidget: React.FC<RadialGaugeWidgetProps> = ({
  widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown, callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const shadowId = `rg-shadow-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const rootRef = useRef<HTMLDivElement>(null);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const entity = useEntityExtras(widget.entityId ? effectiveEntities[widget.entityId] : null, widget.entityId, widget.valueAttributePath);
  // A dial: what the entity lets a control set, and the range it sets it in.
  const control = useMemo(() => (widget.radialControl ? entityControl(entity, widget.valueAttributePath) : null), [widget.radialControl, entity, widget.valueAttributePath]);
  const ownRange = !!widget.rangeFromEntity && !!control && Number.isFinite(control.min) && Number.isFinite(control.max) && control.max > control.min;
  const m = useMemo(() => {
    const model = resolveRadialGauge(widget);
    return ownRange && control ? { ...model, min: control.min, max: control.max } : model;
  }, [widget, ownRange, control]);
  const now = useNow(timeValueTick(widget, m.decimals ?? 0));
  const liveTime = isLiveTimeMode(widget.valueTimeMode);

  const rawValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
  const reportedValue = resolveWidgetNumber(widget, rawValue, entity?.attributes?.unit_of_measurement, now) ?? (control?.value ?? NaN);

  // While a finger is on the dial it shows the finger's value; after it lifts,
  // the value sent stays up until Home Assistant reports it (or gives up).
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [sentValue, setSentValue] = useState<number | null>(null);
  const dragShareRef = useRef<number | null>(null);
  useEffect(() => {
    if (sentValue === null) return;
    if (Math.abs(reportedValue - sentValue) < 1e-6) { setSentValue(null); return; }
    const t = setTimeout(() => setSentValue(null), 4000);
    return () => clearTimeout(t);
  }, [sentValue, reportedValue]);
  const numericValue = dragValue ?? sentValue ?? reportedValue;
  const value = useSprungValue(numericValue, m.min, liveTime || dragValue !== null);

  const resolve = useResolvedColors(rootRef, [
    m.color, m.endColor, m.trackColor, m.overflowColor, m.markerColor,
    ...m.segments.map(s => s.color),
    ...m.rings.flatMap(r => [r.color || '', r.endColor || '']),
  ]);
  const color = resolve(m.color);
  const endColor = resolve(m.endColor);
  const trackColor = resolve(m.trackColor);
  const overflowColor = resolve(m.overflowColor);
  const paintModel = useMemo(() => ({ ...m, segments: m.segments.map(s => ({ ...s, color: resolve(s.color) })) }), [m, resolve]);
  const paint = useMemo(
    () => makePaint(paintModel, m.min, m.max, color, endColor, trackColor, value),
    [paintModel, m.min, m.max, color, endColor, trackColor, value],
  );

  const fraction = isNaN(numericValue) ? 0 : gaugeFraction(value, m.min, m.max);
  const over = fraction > 1;
  const colorNow = over && m.overflow === 'color' ? overflowColor : paint.at(Math.min(1, fraction));

  // ----- text -----
  const shownNumber = radialDisplayNumber(m, value);
  const digits = m.decimals === null
    ? { minimumFractionDigits: 0, maximumFractionDigits: (widget.valueAttributePath || '').toLowerCase().includes('temperature') ? 1 : 2 }
    : { minimumFractionDigits: m.decimals, maximumFractionDigits: m.decimals };
  const valueText = isNaN(numericValue) ? (isEditing ? 'N/A' : '--') : shownNumber.prefix + shownNumber.value.toLocaleString(undefined, digits);
  const unitText = shownNumber.percent ? '%' : (m.unitText || timeValueUnitLabel(widget) || entity?.attributes?.unit_of_measurement || control?.unit || '%');
  const hasText = m.showValue || (m.showUnit && !!unitText) || !!m.caption;
  const valueLine = Math.max(m.showValue ? m.valueFont.size : 0, m.showUnit ? m.unitFont.size : 0);
  const captionLine = m.caption ? m.unitFont.size * 1.35 : 0;
  const textHeight = hasText ? valueLine * 1.1 + captionLine : 0;

  // ----- layout -----
  const width = widget.width || 0;
  const height = widget.height || 0;
  const below = m.valuePosition === 'below' && hasText;
  // An arc open at the bottom (a dial) has room for the text inside its own
  // box; a half circle or less needs space kept free under it.
  const openBelow = useMemo(() => arcBounds(m.startAngle, m.sweep, m.dir, 1, false).maxY > 0.5, [m.startAngle, m.sweep, m.dir]);
  const minMaxBlock = m.showMinMax && !openBelow ? m.minMaxFont.size * 1.5 : 0;
  const reserve = Math.max(below && !openBelow ? textHeight + 8 : 0, minMaxBlock);
  const fit = useMemo(() => fitRadialGauge(m, width, height, reserve), [m, width, height, reserve]);
  const radii = useMemo(() => ringRadii(fit.radius, fit.thickness, 1 + m.rings.length), [fit.radius, fit.thickness, m.rings.length]);

  const offsetX = fit.radius * (m.labelOffsetX / 100);
  const offsetY = fit.radius * (m.labelOffsetY / 100);
  // Centred text sits on the circle's centre, but never hangs under the arc's
  // own box (a half circle keeps it inside the arch).
  const textCentreY = below
    ? (openBelow ? fit.cy + fit.radius * 0.5 : fit.arcBottom + 5 + textHeight / 2)
    : Math.min(fit.cy, fit.arcBottom - textHeight / 2);

  let errorMsg: string | null = null;
  if (isEditing && !isDimmed) {
    if (!widget.entityId) errorMsg = 'Configure entity';
    else if (!entity) errorMsg = 'Entity not found';
    else if (m.max <= m.min) errorMsg = 'Max value <= Min value';
  }

  const minMaxLabel = (t: 0 | 1) => {
    const angle = angleAt(m, t);
    const end = polar(fit.cx, fit.cy, radii[0] ?? fit.radius, angle);
    // Step back from the start (and on past the end) along the arc's direction.
    const rad = (angle * Math.PI) / 180;
    const sign = (t === 0 ? -1 : 1) * m.dir;
    const step = m.minMaxFont.size * 0.95 + (m.caps === 'round' ? fit.thickness / 2 : 0);
    return { x: end.x + Math.cos(rad) * sign * step, y: end.y + Math.sin(rad) * sign * step };
  };

  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
  const animationClasses = cn(
    animationType === 'fade' && 'animate-fade-in-out',
    animationType === 'rotate' && 'animate-spin-continuous',
    animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
    animationType === 'shimmer' && 'animate-shimmer',
    animationType === 'glitch' && 'animate-glitch',
    animationType === 'bass' && 'animate-bass',
    (animationType as string) === 'pulse' && 'animate-pulse',
    (animationType as string) === 'bounce' && 'animate-bounce',
  );
  const animationStyles = {
    '--animation-duration': `${widget.animationDuration ?? DEFAULT_ANIMATION_DURATION}s`,
    '--animation-rotation-speed': `${widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED}s`,
  } as React.CSSProperties;

  const bare = !!widget.transparentBackground && !!widget.noBorder;

  // ----- a dial: drag the ring to set the entity's number -----
  const canDrag = !isEditing && !!control && !!callService && !errorMsg;
  const ringRadius = radii[0] ?? fit.radius;
  const valueUnder = (event: React.PointerEvent<HTMLDivElement>, start: boolean): number | null => {
    const el = rootRef.current;
    if (!el || !control) return null;
    const p = localPoint(el, event.clientX, event.clientY);
    // A press away from the ring (on the number in the middle) is not a drag.
    if (start && Math.abs(Math.hypot(p.x - fit.cx, p.y - fit.cy) - ringRadius) > Math.max(24, fit.thickness * 1.5)) return null;
    const share = dragShare(start ? null : dragShareRef.current, shareAtPoint(m, fit.cx, fit.cy, p.x, p.y));
    dragShareRef.current = share;
    return snapToStep(m.min + share * (m.max - m.min), { min: m.min, max: m.max, step: control.step });
  };
  const dragHandlers = canDrag ? {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      const next = valueUnder(event, true);
      if (next === null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragValue(next);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (dragValue === null) return;
      const next = valueUnder(event, false);
      if (next !== null) setDragValue(next);
    },
    onPointerUp: () => {
      if (dragValue === null || !control || !callService) return;
      const call = control.set(dragValue);
      if (call) {
        setSentValue(dragValue);
        callService(widget.haConnectionId || null, call.domain, call.service, call.data, { entity_id: widget.entityId })
          .catch(err => { setSentValue(null); console.error('Dial: could not set the value', err); });
      }
      setDragValue(null);
    },
    onPointerCancel: () => setDragValue(null),
  } : {};

  return (
    <div
      ref={rootRef}
      onMouseDown={isEditing ? onMouseDown : undefined}
      {...dragHandlers}
      className={cn('absolute group/widget flex items-center justify-center', isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent', canDrag && 'cursor-pointer select-none')}
      style={{
        // A dial is dragged, so the page must not scroll under the finger.
        touchAction: canDrag ? 'none' : undefined,
        left: `${widget.x}px`, top: `${widget.y}px`, width: `${width}px`, height: `${height}px`,
        transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
      }}
    >
      <div
        className={cn(
          'relative w-full h-full',
          // A glow must be free to spill past the edge unless the widget draws its own card.
          !bare && 'overflow-hidden',
          animationClasses,
          (isEditing && isDimmed) && 'opacity-50',
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-card'),
          widget.noBorder ? 'border-transparent' : (isEditing ? 'border-transparent' : 'border border-border shadow-sm rounded-lg'),
        )}
        style={animationStyles}
      >
        {errorMsg ? (
          <div className="flex flex-col items-center justify-center h-full text-destructive p-1 text-center text-xs">
            <AlertTriangle className="w-1/3 h-1/3 mb-0.5" />
            {errorMsg}
          </div>
        ) : (
          <>
            <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 block" style={{ overflow: 'visible' }} aria-hidden>
              <defs>
                <filter id={shadowId} x="-100%" y="-100%" width="300%" height="300%">
                  <feGaussianBlur stdDeviation={Math.max(1, fit.thickness * 0.14)} />
                </filter>
              </defs>
              <g>
                {radii.map((r, i) => (i === 0 ? (
                  <RingArt
                    key="ring-0" cx={fit.cx} cy={fit.cy} r={r} thickness={fit.thickness} model={paintModel} fraction={fraction} paint={paint}
                    trackColor={trackColor} overflowColor={overflowColor} markerColor={resolve(m.markerColor)} needle outerRadius={fit.radius} shadowId={shadowId}
                  />
                ) : (
                  <ExtraRing
                    key={m.rings[i - 1].id} ring={m.rings[i - 1]} entities={effectiveEntities} resolve={resolve}
                    cx={fit.cx} cy={fit.cy} r={r} thickness={fit.thickness} model={paintModel}
                    trackColor={trackColor} overflowColor={overflowColor} markerColor={resolve(m.markerColor)} outerRadius={fit.radius} shadowId={shadowId}
                  />
                )))}
              </g>
              {widget.radialControl && m.indicator === 'fill' && !isNaN(numericValue) && (() => {
                // Something to take hold of: a filled ring alone does not look movable.
                const p = polar(fit.cx, fit.cy, ringRadius, angleAt(m, Math.min(1, fraction)));
                const knob = Math.max(5, fit.thickness * 0.72);
                return <circle cx={p.x} cy={p.y} r={knob} fill={resolve(m.markerColor)} stroke="rgba(0,0,0,0.25)" strokeWidth={1} style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.45))' }} />;
              })()}
              {m.showMinMax && ([0, 1] as const).map(t => {
                const p = minMaxLabel(t);
                return (
                  <text
                    key={t} x={p.x} y={p.y} textAnchor="middle" dominantBaseline="middle" fill="hsl(var(--muted-foreground))"
                    style={{ fontSize: m.minMaxFont.size, fontFamily: m.minMaxFont.family, fontWeight: m.minMaxFont.weight as React.CSSProperties['fontWeight'] }}
                  >
                    {(t === 0 ? m.min : m.max).toLocaleString()}
                  </text>
                );
              })}
            </svg>
            {hasText && (
              <div
                className="absolute pointer-events-none flex flex-col items-center"
                style={{
                  left: fit.cx + offsetX, top: textCentreY + offsetY, transform: 'translate(-50%, -50%)',
                  fontFamily: m.valueFont.family,
                  color: m.valueColorFollows ? colorNow : m.valueFont.color,
                  transition: m.valueColorFollows ? 'color 0.2s linear' : undefined,
                  maxWidth: width,
                }}
              >
                <div className="flex flex-row items-baseline whitespace-nowrap">
                  {m.showValue && (
                    <span style={{ fontSize: m.valueFont.size, fontWeight: m.valueFont.weight as React.CSSProperties['fontWeight'], lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{valueText}</span>
                  )}
                  {m.showUnit && unitText && (
                    <span style={{ fontSize: m.unitFont.size, fontFamily: m.unitFont.family, fontWeight: m.unitFont.weight as React.CSSProperties['fontWeight'], color: m.unitFont.color, lineHeight: 1, marginLeft: m.showValue ? '0.2em' : 0 }}>{unitText}</span>
                  )}
                </div>
                {m.caption && (
                  <span className="whitespace-nowrap" style={{ fontSize: m.unitFont.size, fontFamily: m.unitFont.family, fontWeight: m.unitFont.weight as React.CSSProperties['fontWeight'], color: m.unitFont.color, lineHeight: 1.35 }}>{m.caption}</span>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default RadialGaugeWidget;
