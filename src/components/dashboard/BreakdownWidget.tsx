'use client';

import type React from 'react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { interpolateRgb } from 'd3';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useChartSeries, useWidgetConnectionId } from '@/hooks/useChartSeries';
import { useHaRegistry } from '@/hooks/useHaRegistry';
import { loadRanges } from '@/lib/haHistory';
import { colorAtValue } from '@/lib/gaugeColor';
import { formatValue, RANGE_MS } from '@/lib/chartData';
import { unitSuffix } from '@/lib/chartModel';
import { arcPath, polar } from '@/lib/radialGauge';
import {
  breakdownMembers, buildRows, dotColumns, fade, heatmapCells, paletteColors, sliceAngles, wedgePath,
  HEAT_STOPS, type BreakdownKind, type BreakdownRow,
} from '@/lib/breakdown';
import { VizFrame, useResolvedColors } from './VizFrame';

interface BreakdownWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const SAMPLE_VALUES = [3.1, 2.4, 1.2, 0.8, 0.6];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A colour along a list of stops, t from 0 to 1. */
const alongStops = (stops: string[], t: number): string => {
  const at = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(at));
  return interpolateRgb(stops[i], stops[i + 1])(at - i);
};

const BreakdownWidgetInner: React.FC<BreakdownWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const rootRef = useRef<HTMLDivElement>(null);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const kind: BreakdownKind = widget.breakdownKind || 'donut';
  const source = widget.breakdownSource || 'list';
  const connectionId = useWidgetConnectionId(widget.haConnectionId);
  const registry = useHaRegistry(connectionId, source !== 'list' && kind !== 'heatmap');

  const base = widget.breakdownColor || (kind === 'dots' ? '#fbbf24' : '#38bdf8');
  const trackRaw = widget.breakdownTrackColor || 'rgba(148,163,184,0.16)';
  const segments = useMemo(() => widget.segments || [], [widget.segments]);
  const resolve = useResolvedColors(rootRef, [base, trackRaw, ...segments.map(s => s.color)]);
  const baseColor = resolve(base), trackColor = resolve(trackRaw);
  const colorMode = widget.breakdownColorMode || 'palette';

  // Which entities: recomputed when the settings, the registry or the number of
  // entities change, not on every state update in the house.
  const entityCount = Object.keys(effectiveEntities).length;
  const entitiesRef = useRef(effectiveEntities);
  entitiesRef.current = effectiveEntities;
  const members = useMemo(
    () => (kind === 'heatmap' ? [] : breakdownMembers(widget, entitiesRef.current, registry)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, widget.breakdownSource, widget.breakdownItems, widget.breakdownLabelId, widget.breakdownAreaId, widget.breakdownDomain, widget.breakdownDeviceClass, registry, entityCount],
  );
  const stateKey = members.map(m => { const e = effectiveEntities[m.entityId]; return e ? `${e.state}~${m.attribute ? e.attributes?.[m.attribute] : ''}~${e.attributes?.friendly_name}` : '-'; }).join('|');

  const placeholder = kind !== 'heatmap' && members.length === 0 && isEditing;
  const rows: BreakdownRow[] = useMemo(() => {
    const colors = (n: number) => (colorMode === 'single' ? new Array<string>(n).fill(baseColor) : paletteColors(widget.breakdownPalette, baseColor, n));
    if (placeholder) {
      const c = colors(SAMPLE_VALUES.length);
      return SAMPLE_VALUES.map((value, i) => ({ key: `s${i}`, name: `Item ${i + 1}`, value, active: i < 2, color: c[i], unit: '' }));
    }
    const lowest = widget.breakdownMin ?? 0;
    return buildRows(members, entitiesRef.current, {
      kind,
      sort: widget.breakdownSort || (kind === 'range' || kind === 'radial' ? 'none' : 'desc'),
      limit: widget.breakdownLimit,
      other: widget.breakdownOther ?? true,
      colors,
      colorOfValue: colorMode === 'value' ? v => colorAtValue(v, lowest, baseColor, segments.map(s => ({ ...s, color: resolve(s.color) }))) : undefined,
      activeState: widget.breakdownActiveState,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, stateKey, placeholder, kind, widget.breakdownSort, widget.breakdownLimit, widget.breakdownOther, widget.breakdownPalette, widget.breakdownMin, widget.breakdownActiveState, colorMode, baseColor, segments, resolve]);

  // ----- history for the two kinds that look back -----
  const heatEntity = kind === 'heatmap' && widget.entityId ? effectiveEntities[widget.entityId] : null;
  const heatCumulative = ['total_increasing', 'total'].includes(heatEntity?.attributes?.state_class);
  const heatRequests = useMemo(() => (kind === 'heatmap' && widget.entityId ? [{ entityId: widget.entityId }] : []), [kind, widget.entityId]);
  const heatPlan = useMemo(() => ({ bars: false, range: (widget.breakdownRange === '7d' ? '7d' : '30d') as '7d' | '30d', groupBy: 'hour' as const, aggregate: 'auto' as const, cumulative: heatCumulative }), [widget.breakdownRange, heatCumulative]);
  const heatData = useChartSeries({ haConnectionId: widget.haConnectionId, series: heatRequests, plan: heatPlan, enabled: kind === 'heatmap' });
  const heat = useMemo(() => {
    if (kind !== 'heatmap') return null;
    if (!widget.entityId && isEditing) {
      // A stand-in week: quiet nights, a morning and an evening peak.
      const now = Date.now();
      return heatmapCells(Array.from({ length: 168 }, (_, i) => { const t = now - i * 3_600_000; const h = new Date(t).getHours(); return { t, end: t, v: h < 6 ? 0.2 : 1 + Math.sin((h - 6) / 18 * Math.PI * 2 - 1) * 0.6 + ((i * 7919) % 13) / 26 }; }));
    }
    return heatmapCells(heatData.series[0] || []);
  }, [kind, widget.entityId, isEditing, heatData.series]);

  const [ranges, setRanges] = useState<Record<string, { min: number; max: number } | null>>({});
  const rangeIds = kind === 'range' ? rows.map(r => r.entityId).filter((id): id is string => !!id).join(',') : '';
  const rangeSpan = RANGE_MS[widget.breakdownRange === '7d' ? '7d' : widget.breakdownRange === '30d' ? '30d' : '24h'];
  useEffect(() => {
    if (!rangeIds || !connectionId) return;
    let alive = true;
    const run = () => {
      const now = Date.now();
      loadRanges(connectionId, rangeIds.split(','), now - rangeSpan, now).then(r => { if (alive) setRanges(r); }).catch(() => { /* the markers still show */ });
    };
    run();
    const timer = setInterval(run, 5 * 60_000);
    return () => { alive = false; clearInterval(timer); };
  }, [rangeIds, rangeSpan, connectionId]);

  // ----- shared measures and text -----
  const width = Math.max(1, widget.width), height = Math.max(1, widget.height);
  const pad = widget.transparentBackground ? 2 : Math.min(14, Math.max(6, Math.min(width, height) * 0.07));
  const innerW = Math.max(1, width - pad * 2), innerH = Math.max(1, height - pad * 2);
  const decimals = typeof widget.breakdownDecimals === 'number' ? widget.breakdownDecimals : null;
  const fmt = (v: number) => formatValue(v, decimals);
  const unit = widget.unitText ?? (kind === 'heatmap' ? (heatEntity?.attributes?.unit_of_measurement || '') : (rows.find(r => r.unit)?.unit || ''));
  const suffix = unitSuffix(unit) || (unit ? ` ${unit}` : '');
  const fs = Math.max(7, widget.fontSize || 12);
  const labelStyle: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: fs, fontWeight: widget.fontWeight || '500', color: widget.textColor || 'hsl(var(--muted-foreground))' };
  const valueStyle: React.CSSProperties = { fontFamily: widget.centerTextFontFamily || widget.fontFamily || 'Inter', fontSize: fs, fontWeight: 600, color: widget.centerTextColor || 'hsl(var(--foreground))', fontVariantNumeric: 'tabular-nums' };
  const bigStyle = (auto: number): React.CSSProperties => ({ fontFamily: widget.centerTextFontFamily || 'Inter', fontSize: widget.centerTextFontSize || auto, fontWeight: widget.centerTextFontWeight || '700', color: widget.centerTextColor || 'hsl(var(--foreground))', lineHeight: 1, fontVariantNumeric: 'tabular-nums' });
  const showValues = widget.breakdownShowValues ?? true;
  const rounded = widget.breakdownRounded ?? true;
  const thickness = Math.max(5, Math.min(100, widget.breakdownThickness ?? 50));

  const total = rows.reduce((sum, r) => sum + (isNaN(r.value) ? 0 : Math.max(0, r.value)), 0);
  const largest = rows.reduce((mx, r) => Math.max(mx, isNaN(r.value) ? 0 : r.value), 0);
  const scaleMin = widget.breakdownMin ?? 0;
  const scaleMax = widget.breakdownMax ?? (largest > scaleMin ? largest : scaleMin + 1);
  const share = (v: number) => Math.max(0, Math.min(1, (v - scaleMin) / Math.max(1e-9, scaleMax - scaleMin)));

  const message = placeholder ? (source === 'list' ? 'Add entities' : source === 'label' ? 'Pick a label' : 'Pick an area')
    : kind === 'heatmap' ? (!widget.entityId ? (isEditing ? 'Pick an entity' : null) : (heatData.plan && !heatData.loading && !(heatData.series[0] || []).some(p => p.v !== null) ? 'No history yet' : null))
      : rows.length === 0 && isEditing ? 'Nothing to show yet' : null;

  // ---------- the kinds ----------
  const legend = (dir: 'col' | 'wrap') => (
    <div className={dir === 'col' ? 'flex flex-col justify-center min-w-0 flex-1' : 'flex flex-wrap justify-center content-start min-w-0 w-full'} style={{ gap: dir === 'col' ? Math.max(3, fs * 0.5) : `${Math.max(2, fs * 0.3)}px ${fs}px`, overflow: 'hidden' }}>
      {rows.map(r => (
        <div key={r.key} className="flex items-center min-w-0" style={{ gap: fs * 0.55 }}>
          <span className="shrink-0" style={{ width: fs * 0.75, height: fs * 0.75, borderRadius: fs * 0.2, background: r.color }} />
          <span className="truncate" style={{ ...labelStyle, flex: dir === 'col' ? 1 : undefined, lineHeight: 1.25 }}>{r.name}</span>
          {showValues && <span className="shrink-0" style={{ ...valueStyle, lineHeight: 1.25, marginLeft: dir === 'col' ? fs * 0.5 : 0 }}>{fmt(r.value)}</span>}
        </div>
      ))}
    </div>
  );

  const renderPie = () => {
    const wanted = widget.breakdownLegend || 'auto';
    const where = wanted !== 'auto' ? wanted : innerW >= innerH * 1.45 && innerW >= 210 ? 'right' : innerH >= innerW * 1.3 ? 'below' : 'off';
    // Below: whole lines only, so no name is ever cut in half.
    const lineH = fs * 1.25 + Math.max(2, fs * 0.3);
    const legendRoom = where === 'below' ? Math.max(lineH, Math.min(Math.floor((innerH * 0.42) / lineH), Math.ceil(rows.length / Math.max(1, Math.floor(innerW / (fs * 9))))) * lineH) : 0;
    const size = Math.max(10, where === 'right' ? Math.min(innerH, innerW * 0.46) : Math.min(innerW, innerH - legendRoom - (where === 'below' ? 8 : 0)));
    const c = size / 2, R = size / 2 - 1;
    const donut = kind === 'donut';
    const stroke = donut ? Math.max(2, R * (thickness / 100) * 0.52) : 0;
    const r = R - stroke / 2;
    const gap = widget.breakdownGap ?? (donut ? 4 : 1.5);
    const capDeg = donut && rounded ? ((stroke / 2) / Math.max(1, r)) * (180 / Math.PI) : 0;
    const slices = sliceAngles(rows.map(r0 => r0.value), gap);
    const showTotal = donut && (widget.breakdownShowTotal ?? true);
    const hole = (R - stroke) * 2;
    const totalLabel = widget.breakdownTotalLabel ?? (unit ? `${unit} now` : 'total');
    return (
      <div className="w-full h-full flex items-center justify-center" style={{ flexDirection: where === 'below' ? 'column' : 'row', gap: where === 'off' ? 0 : Math.max(8, fs) }}>
        <div className="relative shrink-0" style={{ width: size, height: size }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
            {total <= 0 && <circle cx={c} cy={c} r={r} fill={donut ? 'none' : trackColor} stroke={donut ? trackColor : 'none'} strokeWidth={stroke} />}
            {rows.map((row, i) => {
              const s = slices[i];
              if (s.end - s.start <= 0) return null;
              if (!donut) return <path key={row.key} d={wedgePath(c, c, R, s.start, s.end)} fill={row.color}><title>{`${row.name}: ${fmt(row.value)}${suffix}`}</title></path>;
              // Round ends reach past the arc by half its thickness: pull them in so gaps stay even.
              const a0 = s.start + capDeg, a1 = s.end - capDeg;
              if (a1 <= a0) { const p = polar(c, c, r, (s.start + s.end) / 2); return <circle key={row.key} cx={p.x} cy={p.y} r={stroke / 2} fill={row.color} />; }
              return <path key={row.key} d={arcPath(c, c, r, a0, a1)} fill="none" stroke={row.color} strokeWidth={stroke} strokeLinecap={rounded ? 'round' : 'butt'}><title>{`${row.name}: ${fmt(row.value)}${suffix}`}</title></path>;
            })}
          </svg>
          {showTotal && hole > 28 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
              <span style={bigStyle(Math.max(10, hole * 0.3))}>{fmt(total)}</span>
              {totalLabel && hole > 60 && <span style={{ ...labelStyle, fontSize: Math.max(8, Math.min(fs, hole * 0.11)), marginTop: hole * 0.04, maxWidth: hole * 0.9 }} className="truncate">{totalLabel}</span>}
            </div>
          )}
        </div>
        {where === 'right' && legend('col')}
        {where === 'below' && <div style={{ maxHeight: legendRoom, overflow: 'hidden', width: '100%' }}>{legend('wrap')}</div>}
      </div>
    );
  };

  const renderRadial = () => {
    const shown = rows.slice(0, 8);
    const size = Math.max(10, Math.min(innerW, innerH));
    const c = size / 2, R = size / 2 - 1;
    const n = Math.max(1, shown.length);
    const band = (R * 0.68) / n;
    const stroke = Math.max(1.5, band * (thickness / 100) * 1.3);
    const sweep = 270;
    const names = band >= 9 && size >= 110;
    const nameSize = Math.max(7, Math.min(fs, band * 0.82));
    return (
      <div className="w-full h-full flex items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block" style={{ overflow: 'visible' }}>
          {shown.map((row, i) => {
            const r = R - stroke / 2 - i * band;
            const f = share(row.value);
            const start = polar(c, c, r, 0);
            return (
              <g key={row.key}>
                <path d={arcPath(c, c, r, 0, sweep)} fill="none" stroke={trackColor} strokeWidth={stroke} strokeLinecap={rounded ? 'round' : 'butt'} />
                {f > 0.004 && <path d={arcPath(c, c, r, 0, sweep * f)} fill="none" stroke={row.color} strokeWidth={stroke} strokeLinecap={rounded ? 'round' : 'butt'}><title>{`${row.name}: ${fmt(row.value)}${suffix}`}</title></path>}
                {names && (
                  <text x={start.x - stroke / 2 - 5} y={start.y} textAnchor="end" dominantBaseline="middle" style={{ ...labelStyle, fontSize: nameSize }} fill={labelStyle.color as string}>
                    {`${row.name.length > 14 ? `${row.name.slice(0, 13)}…` : row.name}${widget.breakdownShowValues ? ` ${fmt(row.value)}` : ''}`}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  const fitRows = (rowHeight: number) => rows.slice(0, Math.max(1, Math.floor(innerH / rowHeight)));

  const renderRanked = () => {
    const shown = fitRows(fs * 2.3);
    const barH = Math.max(2, Math.min(12, fs * 0.5 * (thickness / 50)));
    return (
      <div className="w-full h-full flex flex-col" style={{ justifyContent: shown.length > 1 ? 'space-between' : 'center' }}>
        {shown.map(row => (
          <div key={row.key} className="min-w-0">
            <div className="flex items-baseline justify-between min-w-0" style={{ gap: 8, marginBottom: Math.max(2, fs * 0.3) }}>
              <span className="truncate" style={{ ...labelStyle, lineHeight: 1.15 }}>{row.name}</span>
              {showValues && <span className="shrink-0" style={{ ...valueStyle, lineHeight: 1.15 }}>{`${fmt(row.value)}${suffix}`}</span>}
            </div>
            <div style={{ height: barH, borderRadius: rounded ? barH : 1, background: trackColor, overflow: 'hidden' }}>
              <div style={{ width: `${share(row.value) * 100}%`, height: '100%', borderRadius: rounded ? barH : 1, background: row.color, transition: 'width 0.5s ease' }} />
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderRange = () => {
    const shown = fitRows(fs * 1.9);
    // One scale for every row, wide enough for each low, high and current value.
    let lo = Infinity, hi = -Infinity;
    for (const row of shown) {
      const range = row.entityId ? ranges[row.entityId] : null;
      lo = Math.min(lo, row.value, range?.min ?? Infinity); hi = Math.max(hi, row.value, range?.max ?? -Infinity);
    }
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    const room = (hi - lo) * 0.12 || 1;
    const min = widget.breakdownMin ?? lo - room, max = widget.breakdownMax ?? hi + room;
    const at = (v: number) => Math.max(0, Math.min(1, (v - min) / Math.max(1e-9, max - min)));
    const barH = Math.max(3, Math.min(10, fs * 0.42 * (thickness / 50)));
    const dot = Math.max(8, barH * 2.1);
    const byValue = colorMode === 'value' && segments.length > 0;
    const scaleGradient = byValue
      ? `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => `${colorAtValue(min + ((max - min) * i) / 12, min, baseColor, segments.map(s => ({ ...s, color: resolve(s.color) })))} ${(i / 12) * 100}%`).join(', ')})`
      : null;
    const nameW = Math.min(innerW * 0.36, Math.max(...shown.map(r => r.name.length), 3) * fs * 0.56 + 6);
    return (
      <div className="w-full h-full flex flex-col" style={{ justifyContent: shown.length > 1 ? 'space-between' : 'center' }}>
        {shown.map(row => {
          const range = row.entityId ? ranges[row.entityId] : null;
          const a = range ? at(Math.min(range.min, row.value)) : null, b = range ? at(Math.max(range.max, row.value)) : null;
          return (
            <div key={row.key} className="flex items-center min-w-0" style={{ gap: fs * 0.8 }}>
              <span className="truncate shrink-0" style={{ ...labelStyle, width: nameW, lineHeight: 1.2 }}>{row.name}</span>
              <div className="relative flex-1" style={{ height: dot }}>
                <div className="absolute left-0 right-0" style={{ top: (dot - barH) / 2, height: barH, borderRadius: barH, background: trackColor }} />
                {a !== null && b !== null && b > a && (
                  <div className="absolute overflow-hidden" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%`, top: (dot - barH) / 2, height: barH, borderRadius: barH }} title={`${fmt(range!.min)} to ${fmt(range!.max)}${unit ? ` ${unit}` : ''}`}>
                    {/* Coloured by value: the whole scale's colours, seen through this row's stretch of it. */}
                    <div className="absolute top-0 bottom-0" style={scaleGradient ? { left: `${(-a / (b - a)) * 100}%`, width: `${(1 / (b - a)) * 100}%`, background: scaleGradient } : { left: 0, right: 0, background: row.color }} />
                  </div>
                )}
                <div className="absolute rounded-full" style={{ left: `calc(${at(row.value) * 100}% - ${dot / 2}px)`, top: 0, width: dot, height: dot, background: '#fff', boxShadow: '0 0 0 2px rgba(0,0,0,0.35), 0 1px 3px rgba(0,0,0,0.5)', transition: 'left 0.5s ease' }} />
              </div>
              {showValues && <span className="shrink-0 text-right" style={{ ...valueStyle, minWidth: fs * 2.6, lineHeight: 1.2 }}>{`${fmt(row.value)}${unit.length <= 2 ? unit : ''}`.trim()}</span>}
            </div>
          );
        })}
      </div>
    );
  };

  const renderHeatmap = () => {
    if (!heat) return null;
    const axis = fs * 0.8;
    const left = axis + 6, bottom = axis + 6;
    const gap = widget.breakdownGap ?? Math.max(1, Math.min(3, innerW / 180));
    const cw = (innerW - left - gap * 23) / 24, chh = (innerH - bottom - gap * 6) / 7;
    const span = heat.max - heat.min || 1;
    const lowest = widget.breakdownMin ?? heat.min;
    const paint = (v: number) => {
      const t = (v - heat.min) / span;
      if (colorMode === 'value' && segments.length) return colorAtValue(v, lowest, baseColor, segments.map(s => ({ ...s, color: resolve(s.color) })));
      if (colorMode === 'single') return fade(baseColor, 0.14 + 0.86 * t);
      return alongStops(HEAT_STOPS, t);
    };
    return (
      <svg width={innerW} height={innerH} viewBox={`0 0 ${innerW} ${innerH}`} className="block" style={{ opacity: !widget.entityId ? 0.45 : 1 }}>
        {heat.cells.map((row, day) => (
          <g key={day}>
            <text x={axis / 2} y={day * (chh + gap) + chh / 2} textAnchor="middle" dominantBaseline="middle" fill={labelStyle.color as string} style={{ fontSize: axis, fontFamily: labelStyle.fontFamily }}>{WEEKDAYS[day]}</text>
            {row.map((v, hour) => (
              <rect key={hour} x={left + hour * (cw + gap)} y={day * (chh + gap)} width={Math.max(0.5, cw)} height={Math.max(0.5, chh)} rx={rounded ? Math.min(3, cw / 4, chh / 4) : 0} fill={v === null ? trackColor : paint(v)}>
                {v !== null && <title>{`${WEEKDAY_NAMES[day]} ${String(hour).padStart(2, '0')}:00 · ${fmt(v)}${unit ? ` ${unit}` : ''}`}</title>}
              </rect>
            ))}
          </g>
        ))}
        {[0, 6, 12, 18, 24].map(h => (
          <text key={h} x={left + Math.min(h, 24) * (cw + gap) - (h === 24 ? gap : 0)} y={innerH - 1} textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'} fill={labelStyle.color as string} style={{ fontSize: axis, fontFamily: labelStyle.fontFamily }}>{String(h).padStart(2, '0')}</text>
        ))}
      </svg>
    );
  };

  const renderDots = () => {
    const count = rows.length, lit = rows.filter(r => r.active).length;
    const showText = widget.breakdownShowTotal ?? true;
    const side = showText && innerW >= innerH * 1.5;
    const textRoom = !showText ? 0 : side ? innerW * 0.42 : Math.min(innerH * 0.36, 64);
    const gridW = side ? innerW - textRoom : innerW, gridH = side ? innerH : innerH - textRoom;
    const cols = dotColumns(count, gridW, gridH);
    const rowCount = Math.max(1, Math.ceil(count / cols));
    const cell = Math.max(2, Math.min(gridW / cols, gridH / rowCount, 44));
    const gapFrac = Math.max(0, Math.min(0.6, (widget.breakdownGap ?? 28) / 100));
    const dot = cell * (1 - gapFrac);
    const big = side ? Math.min(textRoom * 0.42, innerH * 0.42) : textRoom * 0.5;
    const caption = widget.breakdownCaption ?? 'on';
    return (
      <div className="w-full h-full flex items-center justify-center" style={{ flexDirection: side ? 'row' : 'column', gap: side ? Math.max(8, innerW * 0.04) : 4 }}>
        <div className="grid shrink-0" style={{ gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gridAutoRows: `${cell}px` }}>
          {rows.map(row => (
            <div key={row.key} className="flex items-center justify-center" title={row.name}>
              <div style={{ width: dot, height: dot, borderRadius: rounded ? dot * 0.3 : 1, background: row.active ? (colorMode === 'palette' && widget.breakdownPalette ? row.color : baseColor) : trackColor, transition: 'background 0.3s ease' }} />
            </div>
          ))}
        </div>
        {showText && (
          <div className="flex flex-col min-w-0" style={{ alignItems: side ? 'flex-start' : 'center' }}>
            <div className="flex items-baseline whitespace-nowrap">
              <span style={bigStyle(Math.max(12, big))}>{lit}</span>
              <span style={{ ...labelStyle, fontSize: Math.max(9, (widget.centerTextFontSize || big) * 0.36), marginLeft: '0.35em' }}>{`of ${count}`}</span>
            </div>
            {caption && <span className="truncate max-w-full" style={{ ...labelStyle, fontSize: Math.max(8, Math.min(fs * 1.1, (widget.centerTextFontSize || big) * 0.34)), marginTop: 2 }}>{caption}</span>}
          </div>
        )}
      </div>
    );
  };

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown} rootRef={rootRef}>
      <div className="absolute" style={{ inset: pad, opacity: placeholder ? 0.4 : 1 }}>
        {kind === 'donut' || kind === 'pie' ? renderPie()
          : kind === 'radial' ? renderRadial()
            : kind === 'ranked' ? renderRanked()
              : kind === 'range' ? renderRange()
                : kind === 'heatmap' ? renderHeatmap()
                  : renderDots()}
      </div>
      {message && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-center px-2">
          <span className="rounded-md bg-background/70 px-2 py-0.5 text-muted-foreground" style={{ fontSize: Math.max(10, Math.min(13, height / 8)) }}>{message}</span>
        </div>
      )}
    </VizFrame>
  );
};

export const BreakdownWidget = memo(BreakdownWidgetInner);
export default BreakdownWidget;
