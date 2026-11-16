'use client';

import React, { useMemo, useCallback, useEffect, useState, useRef } from 'react';
import * as d3 from 'd3';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { AlertTriangle, GripVertical, Loader2, RefreshCw } from 'lucide-react';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import type { HAEntityState as HaApiHistoryPoint } from '@/types/home-assistant';
import { useAuth } from '@/contexts/AuthContext';
import { useSpring } from 'framer-motion';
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
    DEFAULT_CHART_DISPLAY_TYPE,
    DEFAULT_CHART_LINE_TYPE,
    DEFAULT_CHART_SMOOTHING_PERIOD_MINUTES,
    DEFAULT_ANIMATION_TYPE,
    DEFAULT_ANIMATION_DURATION,
    DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface InsightGraphWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed?: boolean;
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

// Helper Component for Smooth Value Animation
const AnimatedValue: React.FC<{
    value: number | null;
    fallback: string;
    style?: React.CSSProperties;
    className?: string;
    enabled?: boolean;
    increasingColor?: string;
    decreasingColor?: string;
    baseColor?: string;
}> = ({ value, fallback, style, className, enabled = true, increasingColor, decreasingColor, baseColor }) => {
    const isNumber = value !== null && !isNaN(value);

    // Trend Detection
    const prevValueRef = useRef<number | null>(value);
    const targetValueRef = useRef<number | null>(value);
    const [trendColor, setTrendColor] = useState<string | undefined>(undefined);

    useEffect(() => {
        targetValueRef.current = value;
    }, [value]);

    useEffect(() => {
        if (isNumber && value !== null) {
            if (prevValueRef.current !== null && prevValueRef.current !== value) {
                let newColor: string | undefined = undefined;
                if (value > prevValueRef.current && increasingColor) newColor = increasingColor;
                else if (value < prevValueRef.current && decreasingColor) newColor = decreasingColor;

                if (newColor) setTrendColor(newColor);
            }
            prevValueRef.current = value;
        }
    }, [value, isNumber, increasingColor, decreasingColor]);

    const motionValue = useSpring(isNumber ? value : 0, {
        stiffness: 60,
        damping: 15,
        mass: 1,
    });

    const [displayValue, setDisplayValue] = useState<string>(isNumber ? value!.toFixed(1) : fallback);

    // Sync Motion Value
    useEffect(() => {
        if (isNumber && enabled) {
            motionValue.set(value!);
        } else if (isNumber && !enabled) {
            setDisplayValue(value!.toFixed(1));
            setTrendColor(undefined); // Reset instantly if disabled
        }
    }, [value, isNumber, motionValue, enabled]);

    // Update Display from Motion Value
    useEffect(() => {
        if (!enabled) return;
        const unsubscribe = motionValue.on("change", (latest) => {
            if (isNumber && targetValueRef.current !== null) {
                const formatted = latest.toFixed(1);
                setDisplayValue(formatted);

                // Check if we have effectively reached the target
                if (Math.abs(latest - targetValueRef.current) < 0.1) {
                    setTrendColor(undefined);
                }
            }
        });
        return () => unsubscribe();
    }, [motionValue, isNumber, enabled]);

    const finalStyle = { ...style, color: trendColor || style?.color };

    // If source is not a number, show fallback directly
    if (!isNumber) {
        return <span style={finalStyle} className={className}>{fallback}</span>;
    }

    return <span style={finalStyle} className={className}>{displayValue}</span>;
}

// Optimized D3-Direct Component
const D3HighImpactChart: React.FC<{
    data: Array<{ time: number;[key: string]: number | any }>;
    configs: Array<any>;
    width: number;
    height: number;
    yDomain: [number | 'dataMin' | 'dataMax' | 'auto', number | 'dataMin' | 'dataMax' | 'auto'];
    isEditing: boolean;
    // Global defaults (can be overridden by series)
    showXAxis?: boolean;
    showYAxis?: boolean;
}> = ({ data, configs, width, height, yDomain, isEditing, showXAxis = false, showYAxis = false }) => {
    const svgRef = useRef<SVGSVGElement>(null);
    const initializedRef = useRef(false);

    // Main D3 Effect
    useEffect(() => {
        if (!svgRef.current || !data.length || width <= 0 || height <= 0) return;

        const svg = d3.select(svgRef.current);
        const margin = { top: 24, right: 0, bottom: showXAxis ? 20 : 10, left: showYAxis ? 40 : 0 };
        const innerWidth = width - margin.left - margin.right;
        const innerHeight = height - margin.top - margin.bottom;

        // 1. INITIAL SETUP (One-time Defs)
        // We need to clear if width/height changes significantly or if we want to be safe, but for performance we try to keep it. 
        // properly handling resize often requires clearing or updating. 
        // For simplicity in this cleanup: Clear all on re-render to ensure clean axes and no duplicates.
        svg.selectAll("*").remove();

        const defs = svg.append("defs");
        // Glows and Gradients
        configs.forEach((series, i) => {
            const color = series.color || DEFAULT_CHART_ENTITY_COLORS[i % DEFAULT_CHART_ENTITY_COLORS.length];
            const safeId = series.entityId.replace(/[^a-zA-Z0-9]/g, '-') + i;
            const scanSpeed = series.scanSpeed && series.scanSpeed > 0 ? series.scanSpeed : 4;

            // Dot Glow
            const dotGlow = defs.append("filter")
                .attr("id", `dot-glow-${safeId}`)
                .attr("x", "-150%").attr("y", "-150%").attr("width", "400%").attr("height", "400%");
            dotGlow.append("feGaussianBlur").attr("stdDeviation", "4").attr("result", "blur");
            const merge = dotGlow.append("feMerge");
            merge.append("feMergeNode").attr("in", "blur");
            merge.append("feMergeNode").attr("in", "SourceGraphic");

            // Comet Gradient
            const cometGrad = defs.append("linearGradient")
                .attr("id", `comet-grad-${safeId}`)
                .attr("x1", "0%").attr("y1", "0%").attr("x2", "100%").attr("y2", "0%");
            cometGrad.append("stop").attr("offset", "0%").attr("stop-color", "black");
            cometGrad.append("stop").attr("offset", "30%").attr("stop-color", "black");
            cometGrad.append("stop").attr("offset", "50%").attr("stop-color", "white").attr("stop-opacity", 0.6);
            cometGrad.append("stop").attr("offset", "70%").attr("stop-color", "black");
            cometGrad.append("stop").attr("offset", "100%").attr("stop-color", "black");

            // Scan Mask
            const mask = defs.append("mask").attr("id", `scan-mask-${safeId}`);
            mask.append("rect")
                .attr("x", -width)
                .attr("y", 0)
                .attr("width", width * 3)
                .attr("height", "100%")
                .attr("fill", `url(#comet-grad-${safeId})`)
                .append("animate")
                .attr("attributeName", "x")
                .attr("from", -width * 2)
                .attr("to", width)
                .attr("dur", `${scanSpeed}s`)
                .attr("repeatCount", "indefinite")
                .attr("calcMode", "linear");
        });

        // Container Group
        const g = svg.append("g")
            .attr("class", "chart-container")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        // Scales
        const xMin = d3.min(data, d => d.time) as number;
        const xMax = d3.max(data, d => d.time) as number;
        const xScale = d3.scaleLinear().domain([xMin, xMax]).range([0, innerWidth]);

        const yMinCalc = d3.min(data, d => {
            let m = Infinity;
            configs.forEach(c => {
                const k = c.entityId + (c.attribute || 'state');
                if (typeof d[k] === 'number' && d[k] < m) m = d[k];
            });
            return m === Infinity ? 0 : m;
        }) as number;

        const yMaxCalc = d3.max(data, d => {
            let m = -Infinity;
            configs.forEach(c => {
                const k = c.entityId + (c.attribute || 'state');
                if (typeof d[k] === 'number' && d[k] > m) m = d[k];
            });
            return m === -Infinity ? 100 : m;
        }) as number;

        const yPad = (yMaxCalc - yMinCalc) * 0.1 || 1;
        const yMin = (yDomain[0] === 'dataMin' || yDomain[0] === 'auto') ? yMinCalc - yPad : (Number(yDomain[0]) || 0);
        const yMax = (yDomain[1] === 'dataMax' || yDomain[1] === 'auto') ? yMaxCalc + yPad : (Number(yDomain[1]) || 100);
        const yScale = d3.scaleLinear().domain([yMin, yMax]).range([innerHeight, 0]);

        // Axes
        if (showXAxis) {
            g.append("g")
                .attr("transform", `translate(0,${innerHeight})`)
                .call(d3.axisBottom(xScale).ticks(5).tickFormat((d: any) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })))
                .attr("class", "text-[10px] text-muted-foreground")
                .select(".domain").remove();
        }
        if (showYAxis) {
            g.append("g")
                .call(d3.axisLeft(yScale).ticks(4))
                .attr("class", "text-[10px] text-muted-foreground")
                .select(".domain").remove();
        }

        // Render Series
        configs.forEach((series, i) => {
            const safeId = series.entityId.replace(/[^a-zA-Z0-9]/g, '-') + i;
            const key = series.entityId + (series.attribute || 'state');
            const color = series.color || DEFAULT_CHART_ENTITY_COLORS[i % DEFAULT_CHART_ENTITY_COLORS.length];

            // Per-Series Styles
            const seriesCurve = series.curveType || 'monotone';
            const seriesStrokeWidth = series.strokeWidth || 2;

            let curveFactory = d3.curveMonotoneX;
            if (seriesCurve === 'linear') curveFactory = d3.curveLinear;
            if (seriesCurve === 'step') curveFactory = d3.curveStepAfter;

            // Configs
            const showDot = series.showDot !== false;
            const showScan = series.showScan !== false;
            const dotColor = series.dotColor || '#FFFFFF';
            const dotSize = series.dotSize || 3.5;
            const dotSpeed = series.dotSpeed && series.dotSpeed > 0 ? series.dotSpeed : 4;

            // Current Dot Configs
            const showCurrentDot = series.showCurrentDot !== false;
            const currentDotColor = series.currentDotColor || color;
            const currentDotSize = series.currentDotSize || 4;
            const pulseCurrentDot = series.pulseCurrentDot === true;

            // Generators
            const lineGen = d3.line<any>()
                .defined(d => typeof d[key] === 'number')
                .x(d => xScale(d.time))
                .y(d => yScale(d[key] ?? yMin))
                .curve(curveFactory);

            const areaGen = d3.area<any>()
                .defined(d => typeof d[key] === 'number')
                .x(d => xScale(d.time))
                .y0(innerHeight)
                .y1(d => yScale(d[key] ?? yMin))
                .curve(curveFactory);

            // Group
            const seriesGroup = g.append("g").attr("class", `group-${safeId}`);
            seriesGroup.append("path").attr("class", "base-area");
            seriesGroup.append("path").attr("class", "scan-area");
            seriesGroup.append("path").attr("class", "main-line").attr("id", `path-${safeId}`);

            // Render Paths
            seriesGroup.select(".base-area")
                .datum(data)
                .attr("d", areaGen)
                .attr("fill", color)
                .attr("opacity", 0.1);

            seriesGroup.select(".scan-area")
                .datum(data)
                .attr("d", areaGen)
                .attr("fill", color)
                .attr("opacity", showScan ? 0.3 : 0)
                .attr("mask", `url(#scan-mask-${safeId})`);

            seriesGroup.select(".main-line")
                .datum(data)
                .attr("d", lineGen)
                .attr("fill", "none")
                .attr("stroke", color)
                .attr("stroke-width", seriesStrokeWidth)
                .attr("opacity", 1)
                .attr("stroke-linejoin", "round")
                .attr("stroke-linecap", "round");

            // Racing Dot
            const racer = seriesGroup.append("g").attr("class", "racer-group");
            racer.style("display", showDot ? "block" : "none");

            if (showDot) {
                const dot = racer.append("circle")
                    .attr("class", "racer-dot")
                    .attr("r", dotSize)
                    .attr("fill", dotColor)
                    .attr("filter", `url(#dot-glow-${safeId})`);

                racer.append("animateMotion")
                    .attr("dur", `${dotSpeed}s`)
                    .attr("repeatCount", "indefinite")
                    .append("mpath")
                    .attr("href", `#path-${safeId}`);
            }

            // End Dot (Current Value)
            const lastPt = data[data.length - 1];
            if (lastPt) {
                const cx = xScale(lastPt.time);
                const cy = yScale(lastPt[key] ?? yMin);
                const endDotGroup = seriesGroup.append("g").attr("class", "end-dot-group");

                endDotGroup.style("display", showCurrentDot ? "block" : "none");

                if (showCurrentDot) {
                    // Pulse Ring
                    const pulseRing = endDotGroup.append("circle")
                        .attr("class", "pulse-ring")
                        .attr("cx", cx)
                        .attr("cy", cy)
                        .attr("r", 0)
                        .attr("fill", currentDotColor)
                        .attr("opacity", 0);

                    if (pulseCurrentDot) {
                        pulseRing.append("animate").attr("attributeName", "r").attr("from", currentDotSize).attr("to", currentDotSize * 3).attr("dur", "1.5s").attr("repeatCount", "indefinite");
                        pulseRing.append("animate").attr("attributeName", "opacity").attr("from", 0.6).attr("to", 0).attr("dur", "1.5s").attr("repeatCount", "indefinite");
                    }

                    // Main Dot
                    endDotGroup.append("circle")
                        .attr("class", "end-dot")
                        .attr("cx", cx)
                        .attr("cy", cy)
                        .attr("r", currentDotSize)
                        .attr("fill", currentDotColor)
                        .attr("filter", `url(#dot-glow-${safeId})`)
                        .style("opacity", isEditing ? 0.7 : 1);
                }
            }
        });
    }, [data, width, height, JSON.stringify(configs), yDomain, showXAxis, showYAxis, isEditing]);

    return <svg ref={svgRef} width={width} height={height} className="overflow-visible" style={{ pointerEvents: 'none' }} />;
};


// Helper to clean up HA API URLs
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

export const InsightGraphWidget: React.FC<InsightGraphWidgetProps> = ({
    widget, isEditing, isDimmed, onMouseDown
}) => {
    const { currentUser } = useAuth();
    const { definedHaConfigs, isLoadingGlobalConfigs, storagePreference } = useHomeAssistant();
    const { entitiesByConnection } = useEntityStore();

    // Widget Config
    const {
        entityConfigs = DEFAULT_CHART_ENTITY_CONFIGS,
        timeRangeHours = DEFAULT_CHART_TIME_RANGE_HOURS,
        chartStrokeWidth = DEFAULT_CHART_STROKE_WIDTH,
        showLegend = DEFAULT_CHART_SHOW_LEGEND,
        showXAxis = DEFAULT_CHART_SHOW_X_AXIS,
        showYAxis = DEFAULT_CHART_SHOW_Y_AXIS,
        yAxisDomain = [DEFAULT_CHART_Y_AXIS_DOMAIN_MIN, DEFAULT_CHART_Y_AXIS_DOMAIN_MAX],
        noAttributes = DEFAULT_CHART_NO_ATTRIBUTES,
        significantChangesOnly = DEFAULT_CHART_SIGNIFICANT_CHANGES_ONLY,
        smoothingPeriodMinutes = DEFAULT_CHART_SMOOTHING_PERIOD_MINUTES,
        chartLineType = DEFAULT_CHART_LINE_TYPE,
    } = widget;

    const [rawHistoryData, setRawHistoryData] = useState<Array<Record<string, any>>>([]);
    const [chartData, setChartData] = useState<Array<any>>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const lastUpdateProcessedRef = useRef<number>(Date.now());
    const lastEntityStatesRef = useRef<Record<string, any>>({});


    const validConfigs = useMemo(() => (entityConfigs || []).filter(ec => ec.entityId), [entityConfigs]);

    // Derived Dimensions
    const width = widget.width;
    const height = widget.height;

    const targetConnectionId = useMemo(() => {
        if (widget.haConnectionId) return widget.haConnectionId;
        const potentialPrimary = definedHaConfigs.find(c => c.isPrimary && c.isEnabled);
        return potentialPrimary?.id || null;
    }, [widget.haConnectionId, definedHaConfigs]);

    const targetHaConfig = useMemo(() =>
        definedHaConfigs.find(c => c.id === targetConnectionId) || null
        , [targetConnectionId, definedHaConfigs]);

    const fetchData = useCallback(async () => {
        if (!targetHaConfig || validConfigs.length === 0) return;
        // Fetch history over the WebSocket connection (history/history_during_period).
        // The old REST call (/api/history/period + Bearer token) fails inside the
        // Home Assistant panel: there the connection is authenticated through `hass`
        // and no long-lived token exists (the seeded token is empty), so the Bearer
        // header is "Bearer " and HA returns 401. The WS command is authenticated by
        // the live connection and works in BOTH the cloud app and the HA panel.
        const { sendMessageToInstance } = useHaConnectionStore.getState().actions;

        try {
            setIsLoading(true);
            setError(null);

            const endTime = new Date();
            const promises = validConfigs.map(async (config) => {
                if (!config.entityId) return { key: '', points: [] };

                const seriesHours = config.timeRangeHours || timeRangeHours || 24;
                const startTime = new Date(endTime.getTime() - (seriesHours * 60 * 60 * 1000));

                const resp = await sendMessageToInstance(targetHaConfig.id, {
                    type: 'history/history_during_period',
                    start_time: startTime.toISOString(),
                    end_time: endTime.toISOString(),
                    entity_ids: [config.entityId],
                    minimal_response: true,
                    no_attributes: true,
                    significant_changes_only: false,
                } as any);
                if (!resp?.success) throw new Error(resp?.error?.message || 'History fetch failed');

                // WS returns a compact form keyed by entity_id:
                // { "<entity_id>": [{ s: state, lu: last_updated(sec), lc: last_changed(sec) }, ...] }
                const series: Array<{ s?: string; lu?: number; lc?: number }> = resp.result?.[config.entityId] || [];
                const seriesPoints: Array<{ time: number; value: number }> = [];
                series.forEach(p => {
                    const val = parseFloat(p.s ?? '');
                    const tSec = typeof p.lu === 'number' ? p.lu : (typeof p.lc === 'number' ? p.lc : undefined);
                    if (!isNaN(val) && tSec !== undefined) seriesPoints.push({ time: Math.round(tSec * 1000), value: val });
                });

                // Per-Series Smoothing
                let finalPoints = seriesPoints;
                const smoothingMin = config.smoothingPeriodMinutes || 0;
                if (smoothingMin > 0 && seriesPoints.length > 0) {
                    const windowMs = smoothingMin * 60 * 1000;
                    const smoothed: Array<{ time: number; value: number }> = [];
                    let bucketStart = seriesPoints[0].time;
                    let bucket: number[] = [];

                    seriesPoints.forEach(p => {
                        if (p.time - bucketStart > windowMs) {
                            if (bucket.length > 0) {
                                const avg = bucket.reduce((a, b) => a + b, 0) / bucket.length;
                                smoothed.push({ time: bucketStart + (windowMs / 2), value: avg });
                            }
                            bucketStart = p.time;
                            bucket = [p.value];
                        } else {
                            bucket.push(p.value);
                        }
                    });
                    // Last bucket
                    if (bucket.length > 0) {
                        const avg = bucket.reduce((a, b) => a + b, 0) / bucket.length;
                        smoothed.push({ time: bucketStart, value: avg });
                    }
                    finalPoints = smoothed;
                }

                const key = config.entityId + (config.attribute || 'state');
                return { key, points: finalPoints };
            });

            const results = await Promise.all(promises);

            // Normalize and Combine
            const combined: Array<Record<string, any>> = [];
            const allTimes = new Set<number>();
            results.forEach(r => r.points.forEach(p => allTimes.add(p.time)));
            const sortedTimes = Array.from(allTimes).sort((a, b) => a - b);

            // Forward Fill
            const lastVals: Record<string, number> = {};
            sortedTimes.forEach(t => {
                const row: Record<string, any> = { time: t };
                results.forEach(r => {
                    const pt = r.points.find(p => p.time === t);
                    if (pt) lastVals[r.key] = pt.value;
                    if (lastVals[r.key] !== undefined) row[r.key] = lastVals[r.key];
                });
                combined.push(row);
            });

            setRawHistoryData(combined);
        } catch (err) {
            console.error("Fetch error:", err);
            setError((err as Error).message);
        } finally { setIsLoading(false); }
    }, [targetHaConfig, JSON.stringify(validConfigs), timeRangeHours, currentUser, noAttributes, significantChangesOnly, storagePreference]);

    // History goes over the HA WebSocket, which is still connecting when the
    // page first loads — fetching immediately errored with "WebSocket not
    // connected" and never retried. Gate the fetch on the live connection
    // state so it fires as soon as the socket is (re)connected.
    const isConnectionReady = useHaConnectionStore(s =>
      targetConnectionId ? !!s.activeConnections.get(targetConnectionId)?.isConnected : false
    );
    useEffect(() => { if (targetHaConfig && isConnectionReady) fetchData(); }, [targetHaConfig, isConnectionReady, fetchData]);

    // Live Data Updates & Heartbeat
    useEffect(() => {
        console.log('[InsightGraph] Configs updated:', JSON.stringify(validConfigs.map(c => ({ id: c.entityId, curve: c.curveType, smooth: c.smoothingPeriodMinutes, hours: c.timeRangeHours }))));

        if (!targetConnectionId || !validConfigs.length) return;

        const handleLiveUpdate = () => {
            const liveEntities = entitiesByConnection.get(targetConnectionId);
            if (!liveEntities) return;

            const now = Date.now();
            const currentStates: Record<string, any> = {};
            let hasNewValues = false;

            validConfigs.forEach(c => {
                const eId = c.entityId || '';
                const ent = liveEntities[eId];
                if (ent) {
                    const key = eId + (c.attribute || 'state');
                    const val = parseFloat(ent.state);
                    // Allow 0 value
                    if (!isNaN(val)) {
                        currentStates[key] = val;
                        // Check for value change to trigger "Instant" update
                        if (Math.abs((lastEntityStatesRef.current[key] ?? -999999) - val) > 0.0001) {
                            hasNewValues = true;
                        }
                    }
                }
            });

            if (hasNewValues) {
                lastEntityStatesRef.current = { ...lastEntityStatesRef.current, ...currentStates };

                setRawHistoryData(prev => {
                    if (prev.length === 0) return prev;
                    if (now - lastUpdateProcessedRef.current < 100) return prev; // Throttle fast bursts

                    const lastPt = prev[prev.length - 1];
                    const newPt = { ...lastPt, time: now, ...currentStates };

                    lastUpdateProcessedRef.current = now;

                    const newData = [...prev, newPt];
                    const maxHours = Math.max(...validConfigs.map(c => c.timeRangeHours || timeRangeHours || 24));
                    const cutoff = now - (maxHours * 60 * 60 * 1000);
                    // Optimization: Only filter if needed
                    if (newData[0].time < cutoff) {
                        return newData.filter(d => d.time > cutoff);
                    }
                    return newData;
                });
            }
        };

        handleLiveUpdate();
        handleLiveUpdate();
    }, [entitiesByConnection, targetConnectionId, JSON.stringify(validConfigs), timeRangeHours]);

    // Heartbeat Effect (Keep graph scrolling even if no data changes)
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            if (now - lastUpdateProcessedRef.current > 2000) { // 2s silence
                // Only trigger re-render / check for pruning, DO NOT inject fake data.
                // Injecting fake data (repeating last point) creates flatlines if logic desyncs.
                // We rely on real live updates. If no updates, graph right edge stops moving (lag).

                setRawHistoryData(prev => {
                    if (prev.length === 0) return prev;

                    // Just prune old data to keep window correct
                    const maxHours = Math.max(...validConfigs.map(c => c.timeRangeHours || timeRangeHours || 24));
                    const cutoff = now - (maxHours * 60 * 60 * 1000);
                    if (prev[0].time < cutoff) {
                        // We clone creating new array reference to trigger D3 update if needed (e.g. x domain shift)
                        return prev.filter(d => d.time > cutoff);
                    }
                    return prev;
                });
            }
        }, 2000);
        return () => clearInterval(interval);
    }, [JSON.stringify(validConfigs), timeRangeHours]);


    // Data Processing Effect (Separated from Fetching)
    useEffect(() => {
        if (rawHistoryData.length === 0) { setChartData([]); return; }

        // Raw data is already smoothed per-series during fetch.
        // We just need to downsample for performance if too large.
        let finalData = rawHistoryData;

        if (finalData.length > 500) {
            const step = Math.ceil(finalData.length / 500);
            finalData = finalData.filter((_, i) => i % step === 0);
        }
        setChartData(finalData);
    }, [rawHistoryData]);

    if (validConfigs.length === 0) return <div style={{ width, height }} className="bg-card flex items-center justify-center text-muted-foreground">No Config</div>;

    // Animation Properties
    const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
    const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
    const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

    const inlineStyleVars: Record<string, any> = {
        '--animation-duration': `${animationDuration}s`,
        '--animation-rotation-speed': `${animationRotationSpeed}s`,
    };

    return (
        <div
            onMouseDown={isEditing ? onMouseDown : undefined}
            className={cn(
                "absolute overflow-hidden transition-all hover:scale-[1.01]",
                !widget.noBorder && "border border-white/10",
                !widget.backgroundColor ? "" : "bg-card/40 backdrop-blur-md", // Fix: No default background if transparent
                isEditing && "border-primary opacity-80",
                animationType === 'fade' && 'animate-fade-in-out',
                animationType === 'rotate' && 'animate-spin-continuous',
                animationType === 'shimmer' && 'animate-shimmer',
                animationType === 'glitch' && 'animate-glitch',
                animationType === 'bass' && 'animate-bass',
            )}
            style={{
                left: widget.x,
                top: widget.y,
                width,
                height,
                backgroundColor: widget.backgroundColor,
                borderTopLeftRadius: widget.borderRadiusTopLeft ?? widget.borderRadius ?? 12,
                borderTopRightRadius: widget.borderRadiusTopRight ?? widget.borderRadius ?? 12,
                borderBottomRightRadius: widget.borderRadiusBottomRight ?? widget.borderRadius ?? 12,
                borderBottomLeftRadius: widget.borderRadiusBottomLeft ?? widget.borderRadius ?? 12,
                ...inlineStyleVars
            } as React.CSSProperties}
        >
            {/* Header / Stats Overlay - Now with absolute positioning support */}
            {validConfigs.map((c: any, i) => {
                if (c.showLabel === false) return null;

                const color = c.color || DEFAULT_CHART_ENTITY_COLORS[i % 4];

                // Live Update Logic
                const liveEntities = targetConnectionId ? entitiesByConnection.get(targetConnectionId) : null;
                const liveEntity = c.entityId && liveEntities ? liveEntities[c.entityId] : null;

                let numericValue: number | null = null;
                let fallbackValue = '...';

                if (liveEntity) {
                    const rawVal = liveEntity.state;
                    const parsed = parseFloat(rawVal);
                    if (!isNaN(parsed)) numericValue = parsed;
                    else fallbackValue = rawVal;
                } else {
                    const key = c.entityId + (c.attribute || 'state');
                    const lastVal = chartData.length ? chartData[chartData.length - 1][key] : undefined;
                    if (typeof lastVal === 'number') numericValue = lastVal;
                    else if (lastVal !== undefined) fallbackValue = String(lastVal);
                }

                const isCustomPos = c.labelX !== undefined && c.labelY !== undefined;
                const posStyle: React.CSSProperties = isCustomPos ? {
                    position: 'absolute',
                    left: `${c.labelX}px`,
                    top: `${c.labelY}px`,
                    transform: 'translate(-0%, -0%)',
                    zIndex: 20
                } : {
                    position: 'absolute',
                    left: '16px',
                    top: `${16 + (i * 50)}px`,
                    zIndex: 20
                };

                const labelSize = c.labelFontSize ? `${c.labelFontSize}px` : '10px';
                const valueSize = c.valueFontSize ? `${c.valueFontSize}px` : '24px';

                const labelFontFamily = c.labelFontFamily || 'inherit';
                const labelFontWeight = c.labelFontWeight || 'normal';
                const valueFontFamily = c.valueFontFamily || 'inherit';
                const valueFontWeight = c.valueFontWeight || 'bold';

                const align = c.labelAlignment || 'left';
                const flexAlignClass = align === 'center' ? 'items-center' : align === 'right' ? 'items-end' : 'items-start';

                if (isCustomPos) {
                    if (align === 'center') posStyle.transform = 'translate(-50%, -0%)';
                    if (align === 'right') posStyle.transform = 'translate(-100%, -0%)';
                }

                return (
                    <div key={i} style={posStyle} className={cn("flex flex-col pointer-events-none transition-all duration-300", flexAlignClass)}>
                        <div className="flex items-center gap-2 mb-1">
                            {align !== 'right' && <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }} />}
                            <span className="uppercase tracking-widest text-muted-foreground" style={{ fontSize: labelSize, fontFamily: labelFontFamily, fontWeight: labelFontWeight }}>{c.name || c.entityId}</span>
                            {align === 'right' && <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }} />}
                        </div>
                        <div className="flex items-baseline gap-2">
                            <AnimatedValue
                                value={numericValue}
                                fallback={fallbackValue}
                                className="tracking-tighter leading-none text-foreground drop-shadow-md"
                                style={{ textShadow: `0 0 15px ${color}40`, fontSize: valueSize, fontFamily: valueFontFamily, fontWeight: valueFontWeight }}
                                enabled={c.animateValue !== false}
                                increasingColor={c.valueColorIncreasing}
                                decreasingColor={c.valueColorDecreasing}
                            />
                            <span className="font-bold text-muted-foreground" style={{ fontSize: labelSize }}>{c.unit_of_measurement || 'W'}</span>
                        </div>
                    </div>
                );
            })}

            {/* D3 Chart */}
            <D3HighImpactChart
                data={chartData}
                configs={validConfigs}
                width={width}
                height={height}
                yDomain={yAxisDomain as any}
                isEditing={isEditing}
                showXAxis={showXAxis}
                showYAxis={showYAxis}
            />

            {isLoading && !chartData.length && <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="animate-spin text-muted-foreground" /></div>}
            {error && <div className="absolute inset-0 flex items-center justify-center text-destructive text-xs p-2 text-center">{error}</div>}

            {isEditing && <div className="absolute top-2 right-2 p-1 text-primary cursor-grab"><GripVertical size={16} /></div>}
        </div>
    );
};
