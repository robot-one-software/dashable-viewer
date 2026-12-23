'use client';

import type React from 'react';
import { memo, useId, useMemo, useRef, useState } from 'react';
import { area as d3Area, line as d3Line, curveLinear, curveMonotoneX, curveStepAfter } from 'd3';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useChartSeries } from '@/hooks/useChartSeries';
import { colorAtValue } from '@/lib/gaugeColor';
import {
  bucketEdges, extremes, formatMoment, formatTime, formatValue, niceDomain, planChart, sampleSeries, stateSpans, timeTicks, valueTicks,
  type Point,
} from '@/lib/chartData';
import { resolveChart, unitSuffix, type ChartModel } from '@/lib/chartModel';
import { VizFrame, useResolvedColors } from './VizFrame';

interface ChartWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

interface DrawnSeries { key: string; name: string; color: string; points: Point[]; live: number | null; unit: string }

const numberOf = (raw: unknown): number | null => {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return isNaN(n) ? null : n;
};

/** Where a point sits in time: the middle of its bucket, kept inside the window. */
const pointTime = (p: Point, start: number, end: number) => Math.max(start, Math.min(end, (p.t + Math.min(p.end, end)) / 2));

const ChartWidgetInner: React.FC<ChartWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const rootRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const mainEntity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const stateClass = mainEntity?.attributes?.state_class;
  const cumulative = (stateClass === 'total_increasing' || stateClass === 'total') && !widget.valueAttributePath?.startsWith('attributes.');
  const m: ChartModel = useMemo(() => resolveChart(widget, cumulative), [widget, cumulative]);

  const requests = useMemo(() => m.series.map(s => ({ entityId: s.entityId, attribute: s.attribute })), [m.series]);
  const data = useChartSeries({
    haConnectionId: widget.haConnectionId,
    series: requests,
    plan: m.plan,
    states: m.kind === 'timeline',
    compare: m.compare,
  });

  const resolve = useResolvedColors(rootRef, [m.axisColor, m.endColor, widget.chartGoalColor || '', ...m.series.map(s => s.color), ...(widget.segments || []).map(s => s.color)]);
  const axisColor = resolve(m.axisColor);

  const width = Math.max(1, widget.width), height = Math.max(1, widget.height);
  // Nothing chosen yet: the editor shows a stand-in curve so the widget has a shape to place and style.
  const placeholder = m.series.length === 0;
  const plan = useMemo(() => data.plan ?? planChart({ ...m.plan, now: Date.now() }), [data.plan, m.plan]);
  const aggregate = plan.aggregate;
  const liveTip = aggregate === 'mean' || aggregate === 'last';

  const drawn: DrawnSeries[] = useMemo(() => {
    if (placeholder) return !isEditing ? [] : [{ key: 'sample', name: '', color: resolve(widget.chartColor || '#38bdf8'), points: sampleSeries(plan), live: null, unit: '' }];
    return m.series.map((s, i) => {
      const entity = effectiveEntities[s.entityId];
      const live = entity ? numberOf(s.attribute ? entity.attributes?.[s.attribute] : entity.state) : null;
      return {
        key: s.key,
        name: s.name || entity?.attributes?.friendly_name || s.entityId,
        color: resolve(s.color),
        points: data.series[i] || [],
        live,
        unit: (i === 0 && widget.unitText) || (s.attribute ? '' : entity?.attributes?.unit_of_measurement) || '',
      };
    });
  }, [placeholder, isEditing, m.series, data.series, effectiveEntities, plan, resolve, widget.chartColor, widget.unitText]);

  const unit = drawn[0]?.unit || '';
  const suffix = unitSuffix(unit);
  const decimals = typeof widget.chartDecimals === 'number' ? widget.chartDecimals : null;
  const goal = widget.chartGoalEntityId ? numberOf(effectiveEntities[widget.chartGoalEntityId]?.state) : (typeof widget.chartGoalValue === 'number' ? widget.chartGoalValue : null);
  const segments = useMemo(() => widget.segments || [], [widget.segments]);
  const isBars = m.kind === 'bars';
  const isTimeline = m.kind === 'timeline';

  // ----- the plotted values (the tip of a line follows the live state) -----
  const plotted: Array<Array<{ t: number; v: number | null; i: number }>> = useMemo(() => drawn.map(s => {
    const pts = s.points.map((p, i) => ({ t: isBars ? p.t : pointTime(p, plan.start, plan.end), v: p.v, i }));
    if (!isBars && liveTip && s.live !== null && pts.length) {
      pts[pts.length - 1] = { ...pts[pts.length - 1], t: plan.end, v: s.live };
    }
    return pts;
  }), [drawn, isBars, liveTip, plan.start, plan.end]);
  const comparePlotted = useMemo(() => (data.compare || []).map(points => points.map((p, i) => ({ t: isBars ? p.t : pointTime(p, plan.start, plan.end), v: p.v, i }))), [data.compare, isBars, plan.start, plan.end]);

  const hasData = isTimeline ? data.states.some(rows => rows.length > 0) : plotted.some(pts => pts.some(p => p.v !== null));

  // ----- scales -----
  const yDomain = useMemo((): [number, number] => {
    const values: Array<number | null> = [];
    plotted.forEach(pts => pts.forEach(p => values.push(p.v)));
    comparePlotted.forEach(pts => pts.forEach(p => values.push(p.v)));
    if (goal !== null) values.push(goal);
    if (m.bare && !isBars) {
      // Edge to edge: the line uses the full height, with a little air.
      let lo = Infinity, hi = -Infinity;
      for (const v of values) { if (v === null) continue; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!isFinite(lo)) return [0, 1];
      const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.1 || 1;
      return [widget.chartYMin ?? lo - pad, widget.chartYMax ?? hi + pad];
    }
    return niceDomain(values, { includeZero: isBars, min: widget.chartYMin, max: widget.chartYMax });
  }, [plotted, comparePlotted, goal, m.bare, isBars, widget.chartYMin, widget.chartYMax]);

  const yTicks = useMemo(() => valueTicks(yDomain[0], yDomain[1], Math.max(2, Math.min(4, Math.floor(height / 60)))), [yDomain, height]);
  const tickText = (v: number) => `${formatValue(v, decimals)}${v === 0 ? '' : suffix}`;
  const fs = m.axisFontSize;

  const edges = useMemo(() => bucketEdges(plan), [plan]);
  const xStart = isBars && edges.length ? edges[0].t : plan.start;
  const xEnd = isBars && edges.length ? edges[edges.length - 1].end : plan.end;

  // Timeline rows.
  const rows = useMemo(() => (isTimeline ? m.series.map((s, i) => ({
    key: s.key,
    name: drawn[i]?.name || s.entityId,
    color: drawn[i]?.color || s.color,
    spans: stateSpans(data.states[i] || [], plan.start, plan.end),
  })) : []), [isTimeline, m.series, drawn, data.states, plan.start, plan.end]);
  const rowLabelWidth = isTimeline && !m.bare ? Math.min(width * 0.4, Math.max(0, ...rows.map(r => r.name.length)) * fs * 0.58 + 10) : 0;

  const yLabelWidth = m.showYAxis ? Math.max(...yTicks.map(v => tickText(v).length), 1) * fs * 0.6 + 12 : 0;
  const dotR = Math.max(3, m.lineWidth * 1.6);
  const pad = m.bare
    ? { l: 0, r: m.nowDot ? dotR + 3 : 0, t: isBars ? 0 : m.lineWidth + (m.nowDot || m.extremes ? dotR + (m.extremes ? fs + 2 : 0) : 0), b: isBars || m.fill ? 0 : m.lineWidth }
    : {
      l: isTimeline ? rowLabelWidth + 8 : (m.showYAxis ? yLabelWidth : 8),
      r: m.nowDot && !isBars ? dotR + 6 : 8,
      t: (m.showLegend ? fs + 12 : 0) + Math.max(fs * 0.6 + 6, m.extremes ? fs + 8 : 0),
      b: m.showXAxis ? fs + 10 : 8,
    };
  const plotW = Math.max(1, width - pad.l - pad.r), plotH = Math.max(1, height - pad.t - pad.b);
  const x = (t: number) => pad.l + ((t - xStart) / Math.max(1, xEnd - xStart)) * plotW;
  const y = (v: number) => pad.t + plotH - ((v - yDomain[0]) / Math.max(1e-9, yDomain[1] - yDomain[0])) * plotH;
  const baseline = y(Math.max(yDomain[0], Math.min(yDomain[1], 0)));

  // ----- paths -----
  const curve = m.kind === 'step' ? curveStepAfter : (m.smooth ? curveMonotoneX : curveLinear);
  const paths = useMemo(() => {
    if (isBars || isTimeline) return [];
    type P = { t: number; v: number | null };
    const lineGen = d3Line<P>().defined(p => p.v !== null).x(p => x(p.t)).y(p => y(p.v as number)).curve(curve);
    const areaGen = d3Area<P>().defined(p => p.v !== null).x(p => x(p.t)).y0(pad.t + plotH).y1(p => y(p.v as number)).curve(curve);
    return plotted.map(pts => ({ line: lineGen(pts) || '', area: m.fill ? areaGen(pts) || '' : '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotted, isBars, isTimeline, curve, m.fill, width, height, yDomain, xStart, xEnd, pad.l, pad.r, pad.t, pad.b]);
  const comparePaths = useMemo(() => {
    if (isBars || isTimeline) return [];
    type P = { t: number; v: number | null };
    const lineGen = d3Line<P>().defined(p => p.v !== null).x(p => x(p.t)).y(p => y(p.v as number)).curve(curve);
    return comparePlotted.map(pts => lineGen(pts) || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparePlotted, isBars, isTimeline, curve, width, height, yDomain, xStart, xEnd, pad.l, pad.r, pad.t, pad.b]);

  // ----- colour -----
  const paintOf = (index: number) => {
    if (m.colorMode === 'gradient' && index === 0) return `url(#cg-${uid})`;
    if (m.colorMode === 'value' && index === 0) return `url(#cv-${uid})`;
    return drawn[index].color;
  };
  const valueStops = useMemo(() => {
    if (m.colorMode !== 'value' || !drawn[0]) return [];
    const base = drawn[0].color;
    return Array.from({ length: 13 }, (_, i) => {
      const v = yDomain[1] - ((yDomain[1] - yDomain[0]) * i) / 12;
      return { offset: i / 12, color: colorAtValue(v, yDomain[0], base, segments.map(s => ({ ...s, color: resolve(s.color) }))) };
    });
  }, [m.colorMode, drawn, yDomain, segments, resolve]);
  const barColor = (index: number, v: number) => (m.colorMode === 'value' && index === 0
    ? colorAtValue(v, yDomain[0], drawn[0].color, segments.map(s => ({ ...s, color: resolve(s.color) })))
    : m.colorMode === 'gradient' && index === 0 ? `url(#cb-${uid})` : drawn[index].color);

  // ----- x labels -----
  const xLabels = useMemo(() => {
    if (!m.showXAxis) return [];
    const span = xEnd - xStart;
    const room = Math.max(2, Math.floor(plotW / (fs * 6.2)));
    if (isBars) {
      const every = Math.max(1, Math.ceil(edges.length / room));
      return edges.map((e, i) => ({ e, i })).filter(({ i }) => (edges.length - 1 - i) % every === 0)
        .map(({ e }) => ({ px: x((e.t + e.end) / 2), text: formatTime(e.t, Math.max(span, plan.bucketMs * 3)), anchor: 'middle' as const }));
    }
    const ticks = timeTicks(xStart, xEnd, room).filter(t => x(xEnd) - x(t) > fs * 4.2).map(t => ({ px: x(t), text: formatTime(t, span), anchor: 'middle' as const }));
    const first = ticks[0];
    if (first && first.px - pad.l < fs * 1.5) first.anchor = 'start' as never;
    return [...ticks, { px: x(xEnd), text: 'now', anchor: 'end' as const }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.showXAxis, xStart, xEnd, plotW, fs, isBars, edges, plan.bucketMs, pad.l]);

  // ----- hover read-out -----
  const hoverable = m.hover && !isEditing && !isTimeline && hasData && !placeholder;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!hoverable) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
    const ref = plotted[0] || [];
    if (!ref.length) return;
    let best = 0, bestDist = Infinity;
    ref.forEach((p, i) => {
      const cx = isBars ? x((edges[i]?.t ?? p.t) + ((edges[i]?.end ?? p.t) - (edges[i]?.t ?? p.t)) / 2) : x(p.t);
      const d = Math.abs(cx - px);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    setHover(best);
  };
  const hoverX = hover !== null && plotted[0]?.[hover]
    ? (isBars ? x(((edges[hover]?.t ?? 0) + (edges[hover]?.end ?? 0)) / 2) : x(plotted[0][hover].t))
    : null;

  const ext = m.extremes && !isBars && !isTimeline && plotted[0] ? extremes(plotted[0].map(p => ({ t: p.t, end: p.t, v: p.v }))) : null;
  const fmt = (v: number) => formatValue(v, decimals);

  const message = placeholder
    ? (isEditing ? 'Pick an entity' : null)
    : data.error && !hasData ? (isEditing ? data.error : null)
      : !hasData && !data.loading && data.plan ? 'No history yet' : null;

  // Bars: geometry per bucket.
  const groupCount = Math.max(1, drawn.length);
  const bucketPx = edges.length ? plotW / edges.length : plotW;
  const barGap = Math.min(6, Math.max(1, bucketPx * 0.22));
  const barW = Math.max(1, (bucketPx - barGap) / groupCount);
  const barRadius = Math.min(barW / 2, 4);
  const barPath = (bx: number, top: number, bottom: number) => {
    const h = Math.abs(bottom - top);
    const r = Math.min(barRadius, h);
    if (top <= bottom) return `M${bx},${bottom}V${top + r}Q${bx},${top} ${bx + r},${top}H${bx + barW - r}Q${bx + barW},${top} ${bx + barW},${top + r}V${bottom}Z`;
    return `M${bx},${bottom}V${top - r}Q${bx},${top} ${bx + r},${top}H${bx + barW - r}Q${bx + barW},${top} ${bx + barW},${top - r}V${bottom}Z`;
  };

  const rowGap = 8;
  const rowH = rows.length ? Math.max(4, Math.min(26, (plotH - rowGap * (rows.length - 1)) / rows.length)) : 0;
  const rowsTop = pad.t + Math.max(0, (plotH - (rowH * rows.length + rowGap * (rows.length - 1))) / 2);

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown} rootRef={rootRef}>
      <svg
        width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 block"
        style={{ opacity: placeholder ? 0.35 : 1, touchAction: 'pan-y' }}
        onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`cg-${uid}`} gradientUnits="userSpaceOnUse" x1={pad.l} y1={0} x2={pad.l + plotW} y2={0}>
            <stop offset="0" stopColor={drawn[0]?.color} /><stop offset="1" stopColor={resolve(m.endColor)} />
          </linearGradient>
          <linearGradient id={`cb-${uid}`} gradientUnits="userSpaceOnUse" x1={0} y1={pad.t + plotH} x2={0} y2={pad.t}>
            <stop offset="0" stopColor={drawn[0]?.color} /><stop offset="1" stopColor={resolve(m.endColor)} />
          </linearGradient>
          <linearGradient id={`cv-${uid}`} gradientUnits="userSpaceOnUse" x1={0} y1={pad.t} x2={0} y2={pad.t + plotH}>
            {valueStops.map(s => <stop key={s.offset} offset={s.offset} stopColor={s.color} />)}
          </linearGradient>
          {/* The fill under a line fades out towards the bottom, whatever paints it. */}
          <linearGradient id={`cf-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity={drawn.length > 1 ? m.fillOpacity * 0.6 : m.fillOpacity} /><stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id={`cm-${uid}`} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
            <rect x={0} y={pad.t} width={width} height={plotH} fill={`url(#cf-${uid})`} />
          </mask>
        </defs>

        {/* grid and y axis */}
        {!isTimeline && (m.showGrid || m.showYAxis) && yTicks.map(v => (
          <g key={v}>
            {m.showGrid && <line x1={pad.l} x2={pad.l + plotW} y1={y(v)} y2={y(v)} stroke={axisColor} strokeOpacity={0.16} strokeDasharray="2 4" />}
            {m.showYAxis && <text x={pad.l - 6} y={y(v)} textAnchor="end" dominantBaseline="middle" fill={axisColor} fillOpacity={0.85} style={{ fontSize: fs, fontVariantNumeric: 'tabular-nums' }}>{tickText(v)}</text>}
          </g>
        ))}
        {m.showXAxis && xLabels.map((l, i) => {
          // A centred label that would run off either side is pinned to that side instead.
          const half = l.text.length * fs * 0.29;
          const anchor = l.anchor !== 'middle' ? l.anchor : l.px + half > width - 2 ? 'end' : l.px - half < 2 ? 'start' : 'middle';
          const px = anchor === 'end' ? Math.min(l.px + half, width - 3) : anchor === 'start' && l.anchor === 'middle' ? Math.max(l.px - half, 3) : l.px;
          return <text key={i} x={px} y={height - 4} textAnchor={anchor} fill={axisColor} fillOpacity={0.85} style={{ fontSize: fs }}>{l.text}</text>;
        })}

        {/* state timeline */}
        {isTimeline && rows.map((row, r) => {
          const top = rowsTop + r * (rowH + rowGap);
          return (
            <g key={row.key}>
              {!m.bare && <text x={pad.l - 8} y={top + rowH / 2} textAnchor="end" dominantBaseline="middle" fill={axisColor} style={{ fontSize: fs + 1 }}>{row.name.length * fs * 0.58 > rowLabelWidth ? `${row.name.slice(0, Math.max(3, Math.floor(rowLabelWidth / (fs * 0.58)) - 1))}…` : row.name}</text>}
              <rect x={pad.l} y={top} width={plotW} height={rowH} rx={rowH / 2.6} fill={axisColor} fillOpacity={0.13} />
              {row.spans.map((sp, i) => {
                const x0 = x(sp.from), w = Math.max(3, x(sp.to) - x0);
                return <rect key={i} x={Math.min(x0, pad.l + plotW - w)} y={top} width={w} height={rowH} rx={Math.min(rowH / 2.6, w / 2)} fill={row.color}><title>{`${sp.state} · ${formatMoment(sp.from, 0)}`}</title></rect>;
              })}
            </g>
          );
        })}

        {/* bars */}
        {isBars && comparePlotted.map((pts, s) => pts.map((p, i) => (p.v === null || !edges[i] ? null : (
          <path key={`c${s}-${i}`} d={barPath(x(edges[i].t) + barGap / 2 + s * barW, y(p.v), baseline)} fill={drawn[s]?.color} fillOpacity={0.16} />
        ))))}
        {isBars && plotted.map((pts, s) => pts.map((p, i) => (p.v === null || !edges[i] ? null : (
          <path
            key={`${s}-${i}`} d={barPath(x(edges[i].t) + barGap / 2 + s * barW, y(p.v), baseline)} fill={barColor(s, p.v)}
            // The bar still filling up (this hour, today) is the bright one.
            fillOpacity={hover === i ? 1 : (i === pts.length - 1 ? 1 : 0.72)}
          />
        ))))}
        {/* The period before, as a mark across each bar: above the bar means it was higher then. */}
        {isBars && comparePlotted.map((pts, s) => pts.map((p, i) => (p.v === null || !edges[i] ? null : (
          <line
            key={`m${s}-${i}`} x1={x(edges[i].t) + barGap / 2 + s * barW - 1} x2={x(edges[i].t) + barGap / 2 + (s + 1) * barW + 1} y1={y(p.v)} y2={y(p.v)}
            stroke="hsl(var(--foreground))" strokeOpacity={0.85} strokeWidth={1.5} strokeLinecap="round"
          />
        ))))}

        {/* lines */}
        {!isBars && !isTimeline && comparePaths.map((d, i) => (
          <path key={`c${i}`} d={d} fill="none" stroke={drawn.length > 1 ? drawn[i]?.color : axisColor} strokeOpacity={0.55} strokeWidth={Math.max(1, m.lineWidth * 0.7)} strokeDasharray="3 4" strokeLinecap="round" />
        ))}
        {!isBars && !isTimeline && paths.map((p, i) => (
          <g key={drawn[i].key}>
            {p.area && <path d={p.area} fill={paintOf(i)} mask={`url(#cm-${uid})`} />}
            <path d={p.line} fill="none" stroke={paintOf(i)} strokeWidth={m.lineWidth} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        ))}

        {/* goal line */}
        {goal !== null && !isTimeline && goal >= yDomain[0] && goal <= yDomain[1] && (
          <g>
            <line x1={pad.l} x2={pad.l + plotW} y1={y(goal)} y2={y(goal)} stroke={resolve(widget.chartGoalColor || 'rgba(255,255,255,0.7)')} strokeWidth={1} strokeDasharray="5 4" />
            {!m.bare && <text x={pad.l + plotW} y={y(goal) - 4} textAnchor="end" fill={resolve(widget.chartGoalColor || 'rgba(255,255,255,0.7)')} style={{ fontSize: fs }}>{`${fmt(goal)}${suffix}`}</text>}
          </g>
        )}

        {/* low and high */}
        {ext && plotted[0] && ([ext.max, ext.min] as const).map((index, k) => {
          const p = plotted[0][index];
          if (p.v === null || ext.max === ext.min) return null;
          const px = x(p.t), py = y(p.v);
          const labelY = k === 0 ? py - dotR - 4 : py + dotR + fs + 1;
          return (
            <g key={k}>
              <circle cx={px} cy={py} r={dotR} fill="hsl(var(--background))" stroke={drawn[0].color} strokeWidth={1.5} />
              <text x={Math.max(pad.l + 10, Math.min(pad.l + plotW - 10, px))} y={labelY} textAnchor="middle" fill="hsl(var(--foreground))" style={{ fontSize: fs, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(p.v)}</text>
            </g>
          );
        })}

        {/* "now" dot */}
        {m.nowDot && !isBars && !isTimeline && !placeholder && plotted.map((pts, i) => {
          let last = pts.length - 1;
          while (last >= 0 && pts[last].v === null) last--;
          if (last < 0) return null;
          const px = x(pts[last].t), py = y(pts[last].v as number);
          return (
            <g key={drawn[i].key}>
              <circle cx={px} cy={py} r={dotR * 2.2} fill={drawn[i].color} fillOpacity={0.22} />
              <circle cx={px} cy={py} r={dotR} fill="#fff" stroke={m.colorMode === 'gradient' && i === 0 ? resolve(m.endColor) : drawn[i].color} strokeWidth={Math.max(1.5, dotR * 0.5)} />
            </g>
          );
        })}

        {/* hover guide */}
        {hoverX !== null && hover !== null && !isBars && (
          <g pointerEvents="none">
            <line x1={hoverX} x2={hoverX} y1={pad.t} y2={pad.t + plotH} stroke={axisColor} strokeOpacity={0.5} />
            {plotted.map((pts, i) => (pts[hover]?.v === null || pts[hover] === undefined ? null : <circle key={i} cx={hoverX} cy={y(pts[hover].v as number)} r={3.5} fill={drawn[i].color} stroke="hsl(var(--background))" strokeWidth={1.5} />))}
          </g>
        )}
      </svg>

      {m.showLegend && !placeholder && (
        <div className="absolute flex items-center gap-3 pointer-events-none overflow-hidden whitespace-nowrap" style={{ left: pad.l, right: 8, top: 5, fontSize: fs + 1, color: axisColor }}>
          {drawn.map(s => (
            <span key={s.key} className="flex items-center gap-1.5 min-w-0">
              <span className="inline-block rounded-full shrink-0" style={{ width: 7, height: 7, background: s.color }} />
              <span className="truncate">{s.name}</span>
            </span>
          ))}
        </div>
      )}

      {hoverX !== null && hover !== null && plotted[0]?.[hover] && (
        <div
          className="absolute pointer-events-none rounded-md border border-border bg-popover/95 text-popover-foreground shadow-md px-2 py-1"
          style={{ top: 4, ...(hoverX > width / 2 ? { left: Math.max(4, pad.l) } : { right: 4 }), fontSize: 11, lineHeight: 1.35, maxWidth: width - 8 }}
        >
          <div className="text-muted-foreground whitespace-nowrap">{formatMoment(isBars ? (edges[hover]?.t ?? plotted[0][hover].t) : plotted[0][hover].t, isBars ? plan.bucketMs : 0)}</div>
          {plotted.map((pts, i) => (pts[hover]?.v === null || pts[hover] === undefined ? null : (
            <div key={i} className="flex items-center gap-1.5 whitespace-nowrap font-semibold" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {drawn.length > 1 && <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: drawn[i].color }} />}
              {`${fmt(pts[hover].v as number)}${drawn[i].unit ? ` ${drawn[i].unit}` : ''}`}
            </div>
          )))}
        </div>
      )}

      {message && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-muted-foreground text-center px-2" style={{ fontSize: Math.max(10, Math.min(13, height / 8)) }}>{message}</div>
      )}
    </VizFrame>
  );
};

export const ChartWidget = memo(ChartWidgetInner);
export default ChartWidget;
