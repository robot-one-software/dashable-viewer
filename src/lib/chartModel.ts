// The Chart widget's settings with every default filled in, shared by the
// widget and its settings panel so both always agree on what "not set" means.
//
// Pure module: no React, no '@/' value imports.

import type { WidgetConfig } from '../types/dashboard';
import type { ChartAggregate, ChartGroupBy, ChartRange, PlanOptions } from './chartData.ts';

export type ChartKind = 'area' | 'line' | 'bars' | 'step' | 'timeline';

export const CHART_PALETTE = ['#38bdf8', '#a78bfa', '#34d399', '#fb923c', '#f472b6', '#facc15', '#22d3ee', '#f87171'];

export interface ChartSeriesModel { key: string; entityId: string; attribute?: string; name?: string; color: string }

export interface ChartModel {
  kind: ChartKind;
  range: ChartRange;
  series: ChartSeriesModel[];
  plan: Omit<PlanOptions, 'now'>;
  bare: boolean;
  smooth: boolean;
  colorMode: 'solid' | 'gradient' | 'value';
  endColor: string;
  fill: boolean;
  fillOpacity: number;
  lineWidth: number;
  nowDot: boolean;
  extremes: boolean;
  compare: boolean;
  showXAxis: boolean;
  showYAxis: boolean;
  showGrid: boolean;
  showLegend: boolean;
  hover: boolean;
  axisColor: string;
  axisFontSize: number;
}

/** 'attributes.temperature' → 'temperature'; 'state' and nested paths → the state. */
export function attributeOfPath(path?: string): string | undefined {
  if (!path || !path.startsWith('attributes.')) return undefined;
  const rest = path.slice('attributes.'.length);
  return rest && !rest.includes('.') ? rest : undefined;
}

export const MAX_CHART_SERIES = 4;

/**
 * `cumulative`: the first entity counts up (an energy, water or gas meter), so
 * the number worth charting is how much it rose in each stretch of time.
 */
export function resolveChart(widget: WidgetConfig, cumulative = false): ChartModel {
  const kind: ChartKind = widget.chartKind || 'area';
  const series: ChartSeriesModel[] = [];
  if (widget.entityId) {
    series.push({ key: 'main', entityId: widget.entityId, attribute: attributeOfPath(widget.valueAttributePath), name: widget.chartSeriesName, color: widget.chartColor || CHART_PALETTE[0] });
  }
  for (const extra of widget.chartSeries || []) {
    if (!extra?.entityId || series.length >= MAX_CHART_SERIES) continue;
    series.push({ key: extra.id, entityId: extra.entityId, attribute: extra.attribute || undefined, name: extra.name, color: extra.color || CHART_PALETTE[series.length % CHART_PALETTE.length] });
  }
  const bars = kind === 'bars';
  const chosenRange = widget.chartRange && widget.chartRange !== 'auto' ? widget.chartRange : null;
  // Left on Auto: a day of history, or a week of daily totals for a meter shown as bars.
  const range: ChartRange = chosenRange || (bars && cumulative ? '7d' : '24h');
  const chosenAggregate = widget.chartAggregate && widget.chartAggregate !== 'auto' ? widget.chartAggregate : null;
  // A stepped line shows the values as they were set, not an average that would round the corners off.
  const aggregate: ChartAggregate | 'auto' = chosenAggregate || (kind === 'step' ? 'last' : 'auto');
  const groupBy: ChartGroupBy | 'auto' = widget.chartGroupBy || 'auto';
  const bare = !!widget.chartBare;
  return {
    kind, range, series,
    plan: { bars, range, groupBy, aggregate, cumulative },
    bare,
    smooth: (widget.chartCurve || 'smooth') === 'smooth',
    colorMode: widget.chartColorMode || 'solid',
    endColor: widget.chartGradientEndColor || '#8b5cf6',
    fill: widget.chartFill ?? (kind === 'area' || kind === 'step'),
    fillOpacity: Math.max(0, Math.min(1, widget.chartFillOpacity ?? 0.35)),
    lineWidth: Math.max(0.5, Math.min(8, widget.chartLineWidth ?? 2)),
    nowDot: widget.chartNowDot ?? (kind !== 'bars' && kind !== 'timeline' && !bare),
    extremes: !!widget.chartExtremes,
    compare: !!widget.chartCompare && kind !== 'timeline',
    showXAxis: !bare && (widget.showXAxis ?? true),
    showYAxis: !bare && kind !== 'timeline' && (widget.showYAxis ?? true),
    showGrid: !bare && kind !== 'timeline' && (widget.showGrid ?? true),
    showLegend: !bare && kind !== 'timeline' && (widget.showLegend ?? series.length > 1),
    hover: widget.chartHover ?? !bare,
    axisColor: widget.chartAxisColor || 'hsl(var(--muted-foreground))',
    axisFontSize: Math.max(6, Math.min(24, widget.chartAxisFontSize ?? 10)),
  };
}

/** A unit as it reads best after an axis number: "24°", "4 kW", "62%". */
export function unitSuffix(unit?: string | null): string {
  if (!unit) return '';
  if (unit === '°C' || unit === '°F' || unit === '°') return '°';
  if (unit === '%') return '%';
  return unit.length <= 4 ? ` ${unit}` : '';
}
