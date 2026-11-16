
'use client';

import React, { useMemo, useCallback, useEffect, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, LineChart as LineChartIcon, Loader2, AreaChart as AreaChartIcon } from 'lucide-react';
import {
  Area, AreaChart, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import { ChartContainer, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import type { HAConnectionConfig, HAEntityState as HaApiHistoryPoint } from '@/types/home-assistant';
import { useAuth } from '@/contexts/AuthContext';
import {
  DEFAULT_CHART_ENTITY_CONFIGS,
  DEFAULT_CHART_TIME_RANGE_HOURS,
  DEFAULT_CHART_STROKE_WIDTH,
  DEFAULT_CHART_SHOW_LEGEND,
  DEFAULT_CHART_SHOW_X_AXIS,
  DEFAULT_CHART_SHOW_Y_AXIS,
  DEFAULT_CHART_SHOW_GRID,
  DEFAULT_CHART_X_AXIS_TICK_FORMAT,
  DEFAULT_CHART_Y_AXIS_DOMAIN_MIN,
  DEFAULT_CHART_Y_AXIS_DOMAIN_MAX,
  DEFAULT_CHART_ENTITY_COLORS,
  DEFAULT_CHART_NO_ATTRIBUTES,
  DEFAULT_CHART_SIGNIFICANT_CHANGES_ONLY,
  getFriendlyNameHelper,
  toCssVarSafeKey,
  DEFAULT_CHART_DISPLAY_TYPE,
  DEFAULT_CHART_LINE_TYPE,
  getNestedValueFromPath,
  DEFAULT_CHART_AREA_COLOR_1,
  DEFAULT_CHART_AREA_COLOR_2,
  DEFAULT_CHART_AREA_OPACITY,
} from './widget-properties/properties-constants';

interface HaHistoryLineChartWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const MAX_HISTORY_POINTS = 1000;

const getHttpBaseUrl = (wsOrHttpUrl: string | null | undefined): string | null => {
  if (!wsOrHttpUrl) return null;
  if (wsOrHttpUrl.startsWith('http://') || wsOrHttpUrl.startsWith('https://')) {
    if (wsOrHttpUrl.endsWith('/api/websocket')) return wsOrHttpUrl.substring(0, wsOrHttpUrl.length - '/api/websocket'.length);
    return wsOrHttpUrl;
  }
  let httpUrl = wsOrHttpUrl.replace(/^ws(s?):\/\//, 'http$1://');
  if (httpUrl.endsWith('/api/websocket')) httpUrl = httpUrl.substring(0, httpUrl.length - '/api/websocket'.length);
  return httpUrl;
};

export const HaHistoryLineChartWidget: React.FC<HaHistoryLineChartWidgetProps> = ({
  widget, isEditing, isDimmed, onMouseDown
}) => {
  const { currentUser } = useAuth();
  const {
    definedHaConfigs,
    activeConnections,
    isLoadingGlobalPreference,
    isLoadingGlobalConfigs,
    storagePreference,
    actions: haActions,
  } = useHomeAssistant();
  const { signPathForInstance } = haActions;
  const entitiesByConnection = useEntityStore((state) => state.entitiesByConnection);

  const [chartData, setChartData] = useState<Array<Record<string, any>>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const {
    entityConfigs = DEFAULT_CHART_ENTITY_CONFIGS,
    timeRangeHours = DEFAULT_CHART_TIME_RANGE_HOURS,
    chartStrokeWidth = DEFAULT_CHART_STROKE_WIDTH,
    showLegend = DEFAULT_CHART_SHOW_LEGEND,
    showXAxis = DEFAULT_CHART_SHOW_X_AXIS,
    showYAxis = DEFAULT_CHART_SHOW_Y_AXIS,
    showGrid = DEFAULT_CHART_SHOW_GRID,
    xAxisTickFormat = DEFAULT_CHART_X_AXIS_TICK_FORMAT,
    yAxisLabel,
    yAxisDomain = [DEFAULT_CHART_Y_AXIS_DOMAIN_MIN, DEFAULT_CHART_Y_AXIS_DOMAIN_MAX],
    noAttributes = DEFAULT_CHART_NO_ATTRIBUTES,
    significantChangesOnly = DEFAULT_CHART_SIGNIFICANT_CHANGES_ONLY,
    chartDisplayType = DEFAULT_CHART_DISPLAY_TYPE,
    chartLineType = DEFAULT_CHART_LINE_TYPE,
  } = widget;

  const effectiveTimeRangeHours = widget.timeRangeHours || DEFAULT_CHART_TIME_RANGE_HOURS;

  const validDisplayEntityConfigs = useMemo(() =>
    (entityConfigs || []).filter(ec => ec.entityId),
    [entityConfigs]);

  const stringifiedEntityConfigsForDep = useMemo(() => {
    return JSON.stringify((validDisplayEntityConfigs || []).map(ec => ({ entityId: ec.entityId, attribute: ec.attribute })));
  }, [validDisplayEntityConfigs]);

  const targetConnectionId = useMemo(() => {
    if (widget.haConnectionId) return widget.haConnectionId;
    const potentialPrimary = definedHaConfigs.find(c => c.isPrimary && c.isEnabled);
    return potentialPrimary?.id || null;
  }, [widget.haConnectionId, definedHaConfigs]);

  const targetHaConfig = useMemo(() => {
    if (!targetConnectionId) return null;
    return definedHaConfigs.find(c => c.id === targetConnectionId) || null;
  }, [targetConnectionId, definedHaConfigs]);

  const targetConnectionState = useMemo(() => {
    if (!targetConnectionId) return null;
    return activeConnections.get(targetConnectionId) || null;
  }, [targetConnectionId, activeConnections]);


  const fetchDataForSeries = useCallback(async (
    resolvedTargetHaConfig: HAConnectionConfig,
    resolvedHttpHaUrl: string,
    resolvedTokenToUse: string
  ) => {
    setChartData([]);

    let allSeriesData: Record<string, Array<{ time: number; value: number }>> = {};
    let fetchErrorOccurred = false;
    let cumulativeErrorMessages = "";

    await Promise.all(validDisplayEntityConfigs.map(async (config) => {
      if (!config.entityId) return;

      const dataKey = config.entityId + (config.attribute || 'state');
      let apiUrl = `${resolvedHttpHaUrl}/api/history/period/${new Date(Date.now() - effectiveTimeRangeHours * 3600 * 1000).toISOString()}?filter_entity_id=${config.entityId}`;
      if (noAttributes) apiUrl += '&no_attributes';
      if (significantChangesOnly) apiUrl += '&significant_changes_only';

      try {
        const response = await fetch(apiUrl, { headers: { Authorization: `Bearer ${resolvedTokenToUse}` } });
        if (!response.ok) throw new Error(`API error ${response.status} for ${config.entityId}`);
        const historyArrays: HaApiHistoryPoint[][] = await response.json();

        const seriesPoints: Array<{ time: number; value: number }> = [];
        if (historyArrays.length > 0 && historyArrays[0]) {
          let carriedAttributes = historyArrays[0][0]?.attributes || {};
          historyArrays[0].forEach(point => {
            if (point.attributes) carriedAttributes = { ...carriedAttributes, ...point.attributes };

            const sourceAttributes = point.attributes || carriedAttributes || {};
            const rawValue = getNestedValueFromPath({ state: point.state, attributes: sourceAttributes }, config.attribute ? `attributes.${config.attribute}` : 'state');
            const numericValue = parseFloat(String(rawValue));

            const timestampStr = point.last_changed;
            if (!isNaN(numericValue) && timestampStr) {
              const timeMs = new Date(timestampStr).getTime();
              if (!isNaN(timeMs)) seriesPoints.push({ time: timeMs, value: numericValue });
            }
          });
        }
        allSeriesData[dataKey] = seriesPoints;
      } catch (err) {
        fetchErrorOccurred = true;
        let detailedError = (err as Error).message;
        if (err instanceof TypeError && (err as TypeError).message.toLowerCase().includes('failed to fetch')) {
          detailedError = `Network/CORS error for ${config.entityId}. Check HA logs/config.`;
        }
        cumulativeErrorMessages += `Error for ${config.entityId}: ${detailedError} `;
        allSeriesData[dataKey] = [];
      }
    }));


    if (fetchErrorOccurred) {
      setError(cumulativeErrorMessages.trim() || "An unknown error occurred during data fetch.");
      setChartData([]);
    } else {
      const allTimestamps = new Set<number>();
      Object.values(allSeriesData).forEach(series => series.forEach(p => allTimestamps.add(p.time)));
      const sortedTimestamps = Array.from(allTimestamps).sort((a, b) => a - b);

      const lastKnownValues: Record<string, number | null> = {};
      validDisplayEntityConfigs.forEach(config => {
        if (config.entityId) {
          const dataKey = config.entityId + (config.attribute || 'state');
          lastKnownValues[dataKey] = null;
        }
      });

      const combinedData = sortedTimestamps.map(time => {
        const record: Record<string, any> = { time };
        validDisplayEntityConfigs.forEach(config => {
          const dataKey = config.entityId! + (config.attribute || 'state');
          const series = allSeriesData[dataKey] || [];
          const pointAtTime = series.find(p => p.time === time);

          if (pointAtTime !== undefined) {
            lastKnownValues[dataKey] = pointAtTime.value;
          }

          if (lastKnownValues[dataKey] !== null && !isNaN(lastKnownValues[dataKey] as number)) {
            record[dataKey] = lastKnownValues[dataKey];
          }
        });
        return record;
      });

      setChartData(combinedData);
      if (combinedData.length === 0 && validDisplayEntityConfigs.length > 0) {
        const entityIdsString = validDisplayEntityConfigs.map(cfg => cfg.entityId).join(', ');
        setError(`No numerical history found for ${entityIdsString} in the last ${effectiveTimeRangeHours} hours.`);
      } else {
        setError(null);
      }
    }
    setIsLoading(false);
  }, [
    effectiveTimeRangeHours,
    validDisplayEntityConfigs,
    noAttributes,
    significantChangesOnly,
  ]);

  // Effect for setting loading/error states based on connection and config availability
  useEffect(() => {
    if (isLoadingGlobalConfigs) {
      setIsLoading(true);
      setError("Loading HA configurations...");
      setChartData([]);
      return;
    }

    if (validDisplayEntityConfigs.length === 0) {
      setIsLoading(false);
      setError(isEditing && !isDimmed ? null : "No entities configured for chart.");
      setChartData([]);
      return;
    }

    if (!targetHaConfig) {
      setIsLoading(false);
      setError(widget.haConnectionId ? `Selected HA config (ID: ${widget.haConnectionId}) not found.` : "No primary/active HA configuration defined or available.");
      setChartData([]);
      return;
    }

    const httpHaUrl = getHttpBaseUrl(targetHaConfig.url);
    if (!httpHaUrl) {
      setIsLoading(false);
      setError(`Invalid URL for ${targetHaConfig.name}.`);
      setChartData([]);
      return;
    }

    if (targetConnectionState?.isConnecting) {
      setIsLoading(true);
      setError(`Connecting to "${targetHaConfig.name}"...`);
      setChartData([]);
      return;
    }

    if (!targetConnectionState?.isConnected) {
      setIsLoading(false);
      setError(`Instance "${targetHaConfig.name}" is not connected.`);
      setChartData([]);
      return;
    }

  }, [
    isLoadingGlobalConfigs,
    validDisplayEntityConfigs.length,
    targetHaConfig,
    targetConnectionState,
    widget.haConnectionId,
    isEditing, isDimmed,
  ]);


  // Effect for triggering data fetch
  useEffect(() => {
    let isMounted = true;

    const performFetch = async () => {
      if (isLoadingGlobalConfigs || validDisplayEntityConfigs.length === 0 || !targetHaConfig) {
        return;
      }
      const httpHaUrl = getHttpBaseUrl(targetHaConfig.url);
      if (!httpHaUrl || !targetConnectionState?.isConnected || targetConnectionState?.isConnecting) {
        return;
      }

      if (isMounted) {
        setIsLoading(true);
        setError(null);
      }

      let tokenToUse: string | undefined;

      try {
        if (storagePreference === 'local') {
          tokenToUse = targetHaConfig.token;
        } else {
          const { fetchCloudHaTokenWithCache } = await import('@/lib/haTokenCache');
          const idToken = await currentUser?.getIdToken().catch(() => null);
          tokenToUse = (await fetchCloudHaTokenWithCache(targetHaConfig.id, idToken || null)) || undefined;
        }

        if (!tokenToUse) {
          throw new Error(`Connection details: URL token is missing for ${targetHaConfig.name}.`);
        }

        await fetchDataForSeries(targetHaConfig, httpHaUrl, tokenToUse);

      } catch (err) {
        if (isMounted) {
          setError((err as Error).message);
          setIsLoading(false);
        }
      }
    };

    performFetch();

    return () => {
      isMounted = false;
    };
  }, [
    targetHaConfig,
    targetConnectionState?.isConnected,
    targetConnectionState?.isConnecting,
    storagePreference,
    currentUser,
    stringifiedEntityConfigsForDep,
    effectiveTimeRangeHours,
    noAttributes,
    significantChangesOnly,
    fetchDataForSeries,
    isLoadingGlobalConfigs,
    validDisplayEntityConfigs.length,
  ]);


  const liveEntities = useMemo(() => {
    if (!targetConnectionId) return {};
    return entitiesByConnection.get(targetConnectionId) || {};
  }, [targetConnectionId, entitiesByConnection]);


  useEffect(() => {
    if (isLoading || isLoadingGlobalConfigs || validDisplayEntityConfigs.length === 0 || !targetConnectionState?.isConnected) return;

    const liveDataUpdates: Record<string, { value: number; time: number }> = {};
    validDisplayEntityConfigs.forEach(config => {
      if (config.entityId && liveEntities[config.entityId]) {
        const liveEntity = liveEntities[config.entityId];
        let rawValue = getNestedValueFromPath(liveEntity, config.attribute ? `attributes.${config.attribute}` : 'state');
        const numericValue = parseFloat(String(rawValue));
        if (!isNaN(numericValue)) {
          liveDataUpdates[config.entityId + (config.attribute || 'state')] = { value: numericValue, time: new Date(liveEntity.last_updated).getTime() };
        }
      }
    });

    if (Object.keys(liveDataUpdates).length > 0) {
      setChartData(prevData => {
        const latestTimeInData = prevData.length > 0 ? prevData[prevData.length - 1].time : 0;
        let needsNewPoint = false;

        for (const dataKey in liveDataUpdates) {
          if (liveDataUpdates[dataKey].time > latestTimeInData) {
            needsNewPoint = true;
            break;
          }
        }

        if (needsNewPoint) {
          const newTime = Math.max(...Object.values(liveDataUpdates).map(upd => upd.time));
          let newDataPoint: Record<string, any> = { time: newTime };
          validDisplayEntityConfigs.forEach(config => {
            const fullDataKey = config.entityId + (config.attribute || 'state');
            if (liveDataUpdates[fullDataKey] && liveDataUpdates[fullDataKey].time === newTime) {
              newDataPoint![fullDataKey] = liveDataUpdates[fullDataKey].value;
            } else {
              const lastVal = prevData.length > 0 ? prevData[prevData.length - 1][fullDataKey] : null;
              if (lastVal !== null && lastVal !== undefined) {
                newDataPoint![fullDataKey] = lastVal;
              }
            }
          });
          let updatedData = [...prevData, newDataPoint!];
          const cutoffTime = Date.now() - effectiveTimeRangeHours * 3600 * 1000 - (5 * 60 * 1000);
          updatedData = updatedData.filter(d => d.time >= cutoffTime);
          if (updatedData.length > MAX_HISTORY_POINTS * validDisplayEntityConfigs.length) {
            updatedData = updatedData.slice(-MAX_HISTORY_POINTS * validDisplayEntityConfigs.length);
          }
          return updatedData;
        } else {
          return prevData.map(d => {
            let updatedPoint = { ...d };
            let pointUpdated = false;
            validDisplayEntityConfigs.forEach(config => {
              const fullDataKey = config.entityId + (config.attribute || 'state');
              if (liveDataUpdates[fullDataKey] && liveDataUpdates[fullDataKey].time === d.time) {
                updatedPoint[fullDataKey] = liveDataUpdates[fullDataKey].value;
                pointUpdated = true;
              }
            });
            return pointUpdated ? updatedPoint : d;
          });
        }
      });
    }
  }, [
    liveEntities, validDisplayEntityConfigs, isLoading, isLoadingGlobalConfigs,
    effectiveTimeRangeHours, noAttributes, targetConnectionState?.isConnected
  ]);

  // Revised Downsampling with Smooting
  const downsampledData = useMemo(() => {
    if (chartData.length <= 300) return chartData;

    const targetPoints = 300;

    // If we are in "Stepped" mode, averaging destroys the square wave nature. 
    // So we stick to simple decimation (picking every Nth point).
    if (chartLineType === 'step') {
      const step = Math.ceil(chartData.length / targetPoints);
      const decimated = chartData.filter((_, index) => index % step === 0);
      // Ensure last point
      if (chartData.length > 0 && decimated[decimated.length - 1] !== chartData[chartData.length - 1]) {
        decimated.push(chartData[chartData.length - 1]);
      }
      return decimated;
    }

    // For "Smooth" or "Linear", users typically want to reduce noise. 
    // We implement Bucket Averaging (mean of each bucket).
    const bucketSize = chartData.length / targetPoints;
    const averagedData: Array<Record<string, any>> = [];

    for (let i = 0; i < targetPoints; i++) {
      const startIndex = Math.floor(i * bucketSize);
      const endIndex = Math.min(Math.floor((i + 1) * bucketSize), chartData.length);

      if (startIndex >= endIndex) continue;

      const slice = chartData.slice(startIndex, endIndex);
      if (slice.length === 0) continue;

      const combinedPoint: Record<string, any> = { ...slice[0] };
      delete combinedPoint.time; // We'll recalculate time

      // Keys to average
      const keys = Object.keys(slice[0]).filter(k => k !== 'time');

      // Calculate average for each key
      keys.forEach(key => {
        let sum = 0;
        let count = 0;
        slice.forEach(p => {
          const val = p[key];
          if (typeof val === 'number') {
            sum += val;
            count++;
          }
        });
        if (count > 0) {
          combinedPoint[key] = sum / count;
        }
      });

      // Use middle time of bucket for better alignment
      combinedPoint.time = slice[Math.floor(slice.length / 2)].time;
      averagedData.push(combinedPoint);
    }

    return averagedData;
  }, [chartData, chartLineType]);


  const chartConfig = useMemo(() => {
    const config: ChartConfig = {};
    validDisplayEntityConfigs.forEach((ec, index) => {
      if (!ec.entityId) return;
      const dataKey = ec.entityId + (ec.attribute || 'state');
      const safeKey = toCssVarSafeKey(dataKey);
      const colorToUse = ec.color || DEFAULT_CHART_ENTITY_COLORS[index % DEFAULT_CHART_ENTITY_COLORS.length];
      config[safeKey] = {
        label: ec.name || getFriendlyNameHelper(ec.entityId, liveEntities) || `Entity ${index + 1}`,
        color: colorToUse,
      };
    });
    return config;
  }, [validDisplayEntityConfigs, liveEntities]);

  const chartElements = useMemo(() => {
    if (chartDisplayType === 'area') {
      return (
        <defs>
          {validDisplayEntityConfigs.map((ec, index) => {
            if (!ec.entityId) return null;
            const dataKey = ec.entityId + (ec.attribute || 'state');
            const safeKey = toCssVarSafeKey(dataKey);
            const uniqueGradientId = `colorUv-${safeKey}-${widget.id}`;
            const color1 = ec.areaColor1 || widget.chartAreaColor1 || DEFAULT_CHART_ENTITY_COLORS[(index + 1) % DEFAULT_CHART_ENTITY_COLORS.length];
            const color2 = ec.areaColor2 || widget.chartAreaColor2 || DEFAULT_CHART_ENTITY_COLORS[index % DEFAULT_CHART_ENTITY_COLORS.length];
            const opacity = ec.areaOpacity ?? widget.chartAreaOpacity ?? DEFAULT_CHART_AREA_OPACITY;

            return (
              <linearGradient key={`def-${dataKey}`} id={uniqueGradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={color1} stopOpacity={opacity} />
                <stop offset="95%" stopColor={color2} stopOpacity={opacity * 0.2} />
              </linearGradient>
            );
          })}
        </defs>
      );
    }
    return null;
  }, [validDisplayEntityConfigs, chartDisplayType, widget.chartAreaColor1, widget.chartAreaColor2, widget.chartAreaOpacity, widget.id]);

  const renderPreviewContent = () => {
    if (isLoading) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2"><Loader2 className="h-5 w-5 mr-2 animate-spin" />{error || "Loading chart data..."}</div>;
    }
    if (isEditing && validDisplayEntityConfigs.length === 0 && !isDimmed) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground p-2 text-center">
          <LineChartIcon className="w-1/4 h-1/4 mb-1 opacity-50" />
          <p className="text-xs">Configure HA entities for the chart in Properties.</p>
        </div>
      );
    }
    if (error && !isLoading) {
      const errorColorClass = (isEditing && !isDimmed && error && !error.includes("not connected") && !error.includes("not found") && !error.includes("No primary/active")) ? "text-amber-700" : "text-destructive";
      return <div className={cn("flex flex-col items-center justify-center h-full p-2 text-center", errorColorClass)}><AlertTriangle className="w-5 w-5 mb-1" />{error}</div>;
    }
    if (chartData.length === 0 && validDisplayEntityConfigs.length > 0 && !isLoading && !error) {
      const message = isEditing && !isDimmed ? "Waiting for data / No data in selected range." : "No data to display for selected entities/range.";
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2">{message}</div>;
    }

    const ChartComponent = chartDisplayType === 'area' ? AreaChart : LineChart;

    // Map user-friendly line type strings to Recharts curve types
    // 'linear' -> 'linear'
    // 'monotone' -> 'monotoneX' (smoother)
    // 'step' -> 'stepAfter' (standard digital logic: value holds until next change)
    const getRechartsCurveType = (type: string) => {
      switch (type) {
        case 'monotone': return 'monotoneX';
        case 'step': return 'stepAfter';
        case 'linear': return 'linear';
        default: return 'monotoneX';
      }
    };

    const activeCurveType = getRechartsCurveType(chartLineType);

    const renderSeries = () => {
      return validDisplayEntityConfigs.map((ec) => {
        if (!ec.entityId) return null;
        const dataKey = ec.entityId + (ec.attribute || 'state');
        const safeKey = toCssVarSafeKey(dataKey);
        const color = chartConfig[safeKey]?.color || '#ccc';
        const uniqueGradientId = `colorUv-${safeKey}-${widget.id}`;

        if (chartDisplayType === 'area') {
          return (
            <Area
              key={dataKey}
              type={activeCurveType as any}
              dataKey={dataKey}
              stroke={color}
              strokeWidth={chartStrokeWidth}
              fill={`url(#${uniqueGradientId})`}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              name={chartConfig[safeKey]?.label as string || dataKey}
              connectNulls={true}
              isAnimationActive={false} // Disable animation for performance updates
            />
          );
        }
        return (
          <Line
            key={dataKey}
            type={activeCurveType as any}
            dataKey={dataKey}
            stroke={color}
            strokeWidth={chartStrokeWidth}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
            name={chartConfig[safeKey]?.label as string || dataKey}
            connectNulls={true}
            isAnimationActive={false}
          />
        );
      });
    };

    return (
      <ChartContainer config={chartConfig} className="w-full h-full">
        <ChartComponent data={downsampledData} margin={{ top: 5, right: 20, left: showYAxis ? -20 : -50, bottom: showXAxis ? 5 : -10 }}>
          {chartElements}
          {showGrid && <CartesianGrid vertical={false} strokeDasharray="3 3" />}
          <XAxis hide={!showXAxis} dataKey="time" type="number" domain={['dataMin', 'dataMax']} tickLine={false} axisLine={false} tickMargin={8}
            tickFormatter={(value) => {
              const date = new Date(value);
              if (xAxisTickFormat === "MMM d") return `${date.toLocaleString('default', { month: 'short' })} ${date.getDate()}`;
              if (xAxisTickFormat === "HH:mm") return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
              return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
            }}
            fontSize={10}
          />
          <YAxis
            hide={!showYAxis}
            width={showYAxis ? 60 : 0}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            domain={yAxisDomain as [number | 'auto', number | 'auto']}
            label={yAxisLabel && showYAxis ? { value: yAxisLabel, angle: -90, position: 'insideLeft', dy: 40, fontSize: 11 } : undefined}
            fontSize={10} allowDecimals={true}
          />
          <Tooltip content={<ChartTooltipContent hideIndicator />} cursor
            formatter={(value, name, props) => {
              const numValue = typeof value === 'number' ? value : parseFloat(String(value));
              const originalDataKey = props.dataKey as string;
              const configKey = toCssVarSafeKey(originalDataKey);
              const legendLabel = chartConfig[configKey]?.label || originalDataKey;
              if (isNaN(numValue)) return [String(value), legendLabel];
              return [numValue.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 }), legendLabel];
            }}
          />
          {showLegend && <Legend verticalAlign="top" height={30} formatter={(value, entry: any) => {
            const safeKey = toCssVarSafeKey(entry.dataKey as string);
            return chartConfig[safeKey]?.label || value;
          }} />}
          {renderSeries()}
        </ChartComponent>
      </ChartContainer>
    );
  };

  const { backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft } = widget;

  const animationType = widget.animationType ?? 'none';
  const animationDuration = widget.animationDuration ?? 1;
  const animationRotationSpeed = widget.animationRotationSpeed ?? 2;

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

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    backgroundColor: widget.transparentBackground ? 'transparent' : backgroundColor || undefined,
    borderRadius: `${borderRadiusTopLeft ?? 0}px ${borderRadiusTopRight ?? 0}px ${borderRadiusBottomRight ?? 0}px ${borderRadiusBottomLeft ?? 0}px`,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden p-1",
        (isEditing && isDimmed) && "opacity-50",
        !backgroundColor && !widget.transparentBackground && 'bg-card',
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
        animationClasses
      )}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
