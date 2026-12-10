
'use client';

import type React from 'react';
import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { AlertTriangle, GripVertical } from 'lucide-react';
import { PieChart, Pie, Cell } from 'recharts';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useSpring } from 'framer-motion';
import { colorAtValue, spectrumColors } from '@/lib/gaugeColor';
import { resolveWidgetNumber, timeValueTick, timeValueUnitLabel, isLiveTimeMode, hasTimeMode } from '@/lib/timeValue';
import { useNow } from '@/hooks/useNow';

// --- Organized Constants ---
const DEFAULTS = {
  MIN_VALUE: 0,
  MAX_VALUE: 100,
  UNIT: "%",
  SEGMENTS: [
    { color: '#22c55e', toValue: 60 },
    { color: '#facc15', toValue: 80 },
    { color: '#ef4444', toValue: 100 },
  ],
  NEEDLE_COLOR: '#6b7280',
  VALUE_FONT_SIZE: 24,
  VALUE_FONT_FAMILY: 'Inter',
  VALUE_FONT_WEIGHT: '700',
  UNIT_FONT_SIZE: 12,
  UNIT_FONT_FAMILY: 'Inter',
  UNIT_FONT_WEIGHT: '400',
  SHOW_MIN_MAX_LABELS: true,
  MIN_MAX_LABEL_FONT_SIZE: 10,
  MIN_MAX_LABEL_FONT_FAMILY: 'Inter',
  MIN_MAX_LABEL_FONT_WEIGHT: '400',
  VALUE_ATTRIBUTE_PATH: "state",
  GAUGE_OUTER_RADIUS_PERCENTAGE: 98,
  GAUGE_INNER_RADIUS_PERCENTAGE: 60,
};

const RADIAN = Math.PI / 180;
const GAUGE_START_ANGLE = 180;
const GAUGE_END_ANGLE = 0;

import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED, getNestedValueFromPath } from './widget-properties/properties-constants';


// --- Needle Component ---
interface CustomNeedleActiveShapeProps {
  cx?: number; cy?: number; innerRadius?: number; outerRadius?: number;
  startAngle?: number; endAngle?: number; midAngle?: number; payload?: any; index?: number;
  // Custom props
  currentGaugeValue: number; gaugeMinValue: number; gaugeMaxValue: number;
  gaugeBaseStartAngle: number; gaugeBaseEndAngle: number; needleColor: string;
}

const CustomNeedleActiveShape: React.FC<CustomNeedleActiveShapeProps> = (props) => {
  const {
    cx = 0, cy = 0, outerRadius = 0, currentGaugeValue, gaugeMinValue, gaugeMaxValue,
    gaugeBaseStartAngle, gaugeBaseEndAngle, needleColor,
  } = props;

  if (outerRadius <= 0) return null;

  const valueForRatio = Math.max(gaugeMinValue, Math.min(gaugeMaxValue, currentGaugeValue));
  const range = gaugeMaxValue - gaugeMinValue;
  const valueRatio = range === 0 ? 0 : (valueForRatio - gaugeMinValue) / range;

  const angleSweep = gaugeBaseEndAngle - gaugeBaseStartAngle;
  const actualNeedleAngleRad = (gaugeBaseStartAngle + valueRatio * angleSweep) * RADIAN;

  const needleLength = outerRadius * 0.85;
  const pivotRadius = Math.max(3, Math.min(outerRadius * 0.1, 8));

  const tipX = cx + needleLength * Math.cos(actualNeedleAngleRad);
  const tipY = cy - needleLength * Math.sin(actualNeedleAngleRad);

  const angleSin = Math.sin(actualNeedleAngleRad);
  const angleCos = Math.cos(actualNeedleAngleRad);
  const baseWidth = Math.max(4, pivotRadius * 1.2);

  const b1x = cx + (baseWidth / 2) * angleSin;
  const b1y = cy + (baseWidth / 2) * angleCos;
  const b2x = cx - (baseWidth / 2) * angleSin;
  const b2y = cy - (baseWidth / 2) * angleCos;

  const pathD = `M ${b1x} ${b1y} L ${tipX} ${tipY} L ${b2x} ${b2y} Z`;

  if (isNaN(tipX) || isNaN(tipY) || isNaN(b1x) || isNaN(b1y) || isNaN(b2x) || isNaN(b2y)) return null;

  return (
    <g>
      <path d={pathD} fill={needleColor} stroke={needleColor} strokeWidth="0.5" strokeLinejoin="round" />
      <circle cx={cx} cy={cy} r={pivotRadius} fill={needleColor} stroke="none" />
    </g>
  );
};


// --- Main Gauge Widget Component ---
interface GaugeWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onUpdateWidgetConfig: (widgetId: string, updates: Partial<WidgetConfig>) => void;
}

export const GaugeWidget: React.FC<GaugeWidgetProps> = ({
  widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);


  const now = useNow(timeValueTick(widget, widget.gaugeDecimals ?? 0));
  const liveTime = isLiveTimeMode(widget.valueTimeMode);
  const {
    entity, numericValue, minValue, maxValue, valueAttributePath, segments, unit, needleColor,
    valueToPassToNeedle, displayGaugeValue
  } = useMemo(() => {
    const currentEntity = widget.entityId ? effectiveEntities[widget.entityId] : null;
    const currentPath = widget.valueAttributePath || DEFAULTS.VALUE_ATTRIBUTE_PATH;
    const rawValue = getNestedValueFromPath(currentEntity, currentPath);
    // Time values ("00:20:20" as minutes, time since last_changed, …) resolve
    // here too; `now` only ticks in the live modes.
    const numValue = resolveWidgetNumber(widget, rawValue, currentEntity?.attributes?.unit_of_measurement, now) ?? NaN;

    const minVal = widget.minValue ?? DEFAULTS.MIN_VALUE;
    const maxVal = widget.maxValue ?? DEFAULTS.MAX_VALUE;

    const valToPass = isNaN(numValue) ? minVal : numValue;
    const displayVal = isNaN(numValue) ? minVal : Math.max(minVal, Math.min(maxVal, numValue));

    return {
      entity: currentEntity, numericValue: numValue, minValue: minVal, maxValue: maxVal, valueAttributePath: currentPath,
      segments: widget.segments || JSON.parse(JSON.stringify(DEFAULTS.SEGMENTS)),
      unit: widget.unit || timeValueUnitLabel(widget) || DEFAULTS.UNIT,
      needleColor: widget.needleColor || DEFAULTS.NEEDLE_COLOR,
      valueToPassToNeedle: valToPass, displayGaugeValue: displayVal,
    };
  }, [widget, effectiveEntities, now]);

  // --- Spring-animated value: the needle and value text morph instead of popping ---
  const springValue = useSpring(isNaN(numericValue) ? minValue : numericValue, {
    stiffness: 60, damping: 15, mass: 1,
  });
  const [sprungValue, setSprungValue] = useState(isNaN(numericValue) ? minValue : numericValue);
  useEffect(() => {
    // A live time value moves every tick; jumping keeps the pie from
    // re-rendering at animation-frame rate chasing a target that never settles.
    if (!isNaN(numericValue)) { if (liveTime) springValue.jump(numericValue); else springValue.set(numericValue); }
  }, [numericValue, springValue, liveTime]);
  useEffect(() => springValue.on('change', latest => setSprungValue(latest)), [springValue]);

  const arcMode = widget.gaugeArcMode || 'bands';
  const trackColor = widget.trackColor || 'hsl(var(--muted))';
  // Base colour for blending = the first (lowest) range's colour, matching the
  // linear gauge's "colours run base → range 1 → …" model.
  const blendBase = segments?.[0]?.color || '#22c55e';
  // Colour at the (sprung) value — drives 'fill' mode and value-follows-colour.
  const currentColor = colorAtValue(
    Math.max(minValue, Math.min(maxValue, sprungValue)), minValue, blendBase, segments || [],
  );
  const sprungFraction = maxValue > minValue
    ? Math.max(0, Math.min(1, (sprungValue - minValue) / (maxValue - minValue)))
    : 0;

  const gaugeArcData = useMemo(() => {
    const fallback = [{ name: 'full-range', value: Math.max(0.001, maxValue - minValue || 1), fill: trackColor }];
    if (minValue >= maxValue) return fallback;

    if (arcMode === 'blend' && segments?.length) {
      // Smooth gradient arc: many thin cells coloured by the shared blend model.
      // 120 cells over the 180° sweep = 1.5°/cell, visually continuous.
      const CELLS = 120;
      const colors = spectrumColors(minValue, maxValue, blendBase, segments, CELLS);
      return colors.map((fill, i) => ({ name: `blend-${i}`, value: 1, fill }));
    }

    if (arcMode === 'fill') {
      // Arc fills to the value in the current blended colour; rest is track.
      const filled = Math.max(0.0001, sprungFraction);
      const rest = Math.max(0.0001, 1 - sprungFraction);
      return [
        { name: 'filled', value: filled, fill: currentColor },
        { name: 'rest', value: rest, fill: trackColor },
      ];
    }

    // 'bands' (legacy): hard segment bands.
    if (!segments || segments.length === 0) return fallback;
    const sortedSegments = [...segments].sort((a, b) => a.toValue - b.toValue);
    const data = [];
    let lastToValue = minValue;

    for (const segment of sortedSegments) {
      if (segment.toValue > lastToValue) {
        const segmentVal = segment.toValue - lastToValue;
        if (segmentVal > 0.0001) {
          data.push({
            name: `Segment to ${segment.toValue}`,
            value: segmentVal,
            fill: segment.color,
          });
        }
        lastToValue = segment.toValue;
      }
    }

    if (lastToValue < maxValue) {
      const remainingVal = maxValue - lastToValue;
      if (remainingVal > 0.0001) {
        data.push({
          name: 'Remaining', value: remainingVal, fill: trackColor
        });
      }
    }

    return data.length > 0 ? data : fallback;
  }, [segments, minValue, maxValue, arcMode, blendBase, currentColor, sprungFraction, trackColor]);

  const {
    valFontSize, unFontSize, mmLabelFontSize, showMinMax,
    chartAreaWidth, chartAreaHeight, pieCx, pieCy,
    outerRadiusActual, innerRadiusActual, currentErrorMessage,
    isLayoutPossible,
  } = useMemo(() => {
    const w = widget.width || 0;
    const h = widget.height || 0;

    const valFs = widget.valueFontSize || DEFAULTS.VALUE_FONT_SIZE;
    const unFs = widget.unitFontSize || DEFAULTS.UNIT_FONT_SIZE;
    const mmLabelFs = widget.minMaxLabelFontSize || DEFAULTS.MIN_MAX_LABEL_FONT_SIZE;
    const showMM = widget.showMinMaxLabels ?? DEFAULTS.SHOW_MIN_MAX_LABELS;

    const editorHeight = 0; // Removed on-widget editor

    let textElementsHeight = (widget.showValue ?? true) ? Math.max(valFs, unFs) * 1.2 + 4 : 0;
    if (showMM) textElementsHeight += mmLabelFs * 1.2 + 10;

    const availableHeightForChartAndText = h - editorHeight;
    const chartAreaH = Math.max(20, availableHeightForChartAndText - textElementsHeight);
    const chartAreaW = w;

    let resolvedErrorMessage: string | null = null;
    if (isEditing && !isDimmed) {
      if (!entity && widget.entityId) resolvedErrorMessage = 'Entity not found';
      else if (!widget.entityId) resolvedErrorMessage = 'Configure entity';
      else if (!valueAttributePath) resolvedErrorMessage = 'Set Value Source Path';
      else if (isNaN(numericValue) && entity) resolvedErrorMessage = 'Value is not a number';
    }

    const minRequiredHeightForLayout = textElementsHeight + editorHeight + 20;
    const layoutPossible = h >= minRequiredHeightForLayout && w > 20;

    if (chartAreaH < 20 && !resolvedErrorMessage && layoutPossible) {
      resolvedErrorMessage = "Chart area too small. Adjust dimensions or font sizes.";
    } else if (!layoutPossible && isEditing && !isDimmed && !resolvedErrorMessage) {
      resolvedErrorMessage = "Widget too small for all elements.";
    }

    if ((w <= 0 || h <= 0) && !resolvedErrorMessage) {
      resolvedErrorMessage = "Widget dimensions invalid.";
    }

    const pCxVal = chartAreaW / 2;
    const pCyVal = chartAreaH;

    const outerRadiusPct = widget.outerRadiusPercentage ?? DEFAULTS.GAUGE_OUTER_RADIUS_PERCENTAGE;
    const innerRadiusPct = widget.innerRadiusPercentage ?? DEFAULTS.GAUGE_INNER_RADIUS_PERCENTAGE;

    const availableRadius = Math.min(chartAreaW / 2, chartAreaH);
    let outerRad = availableRadius * (outerRadiusPct / 100);
    let innerRad = availableRadius * (innerRadiusPct / 100);

    if (innerRad >= outerRad) {
      innerRad = Math.max(0, outerRad - (availableRadius * 0.05));
      if (outerRad === 0 && availableRadius > 0) outerRad = availableRadius * 0.05;
      else if (outerRad === 0) innerRad = 0;
    }

    if (outerRad <= 0 && !resolvedErrorMessage && layoutPossible) {
      resolvedErrorMessage = `Invalid radius. Increase widget size or adjust radii percentages.`;
    }

    return {
      valFontSize: valFs, unFontSize: unFs, mmLabelFontSize: mmLabelFs, showMinMax: showMM,
      chartAreaWidth: chartAreaW, chartAreaHeight: chartAreaH, pieCx: pCxVal, pieCy: pCyVal,
      outerRadiusActual: outerRad, innerRadiusActual: innerRad,
      currentErrorMessage: resolvedErrorMessage,
      isLayoutPossible: layoutPossible,
    };
  }, [widget, isEditing, isDimmed, entity, numericValue, valueAttributePath]);

  // Animation Logic
  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
  const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
  const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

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

  const animationStyles: React.CSSProperties = {
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties & Record<string, string>;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  const renderContent = () => {
    if (!isLayoutPossible && isEditing && !isDimmed) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center text-xs text-destructive p-1 text-center">
          <AlertTriangle className="w-5 h-5 mb-1" />
          <p>{currentErrorMessage || "Widget too small for all elements."}</p>
          <p>Please increase width/height.</p>
        </div>
      );
    }

    if (currentErrorMessage && !isEditing) {
      return <div className="w-full h-full flex items-center justify-center text-xs text-destructive p-1"><AlertTriangle className="w-4 h-4 mr-1" />{currentErrorMessage}</div>;
    }

    if (currentErrorMessage && isEditing && !isDimmed && !isLayoutPossible) {
      return (
        <div className="w-full h-full flex items-center justify-center text-xs text-destructive p-1">
          <AlertTriangle className="w-4 h-4 mr-1" /> {currentErrorMessage} (Layout Error)
        </div>
      );
    }

    if (typeof chartAreaHeight === 'undefined' || chartAreaHeight < 20 || typeof outerRadiusActual === 'undefined' || outerRadiusActual <= 0) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center text-xs text-destructive p-1 text-center">
          <AlertTriangle className="w-4 h-4 mr-1" />
          <p>{currentErrorMessage || "Error initializing gauge."}</p>
        </div>
      );
    }

    if (gaugeArcData.length === 0 || gaugeArcData.every(d => d.value <= 0)) {
      return (
        <div className="flex items-center justify-center w-full h-full text-xs text-destructive p-1">
          <AlertTriangle className="w-4 h-4 mr-1" /> No valid segment data for arc.
        </div>
      );
    }

    return (
      <div className="h-full w-full flex flex-col items-center text-foreground relative min-h-0">
        <div className="flex-grow w-full flex flex-col items-center justify-center min-h-0">
          {isEditing && currentErrorMessage && !isDimmed && isLayoutPossible && (
            <div className="absolute top-1 left-1 right-1 p-1 bg-destructive/20 text-destructive text-xs text-center rounded-sm z-10">
              <AlertTriangle className="inline w-3 h-3 mr-1" /> {currentErrorMessage}
            </div>
          )}

          <div style={{
            width: chartAreaWidth, height: chartAreaHeight, flexShrink: 1, minHeight: '20px',
            filter: widget.gaugeGlow ? `drop-shadow(0 0 8px ${arcMode === 'bands' ? currentColor : currentColor})` : undefined,
          }}>
            <PieChart width={chartAreaWidth} height={chartAreaHeight} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <Pie data={gaugeArcData} dataKey="value" cx={pieCx} cy={pieCy} startAngle={GAUGE_START_ANGLE} endAngle={GAUGE_END_ANGLE}
                innerRadius={innerRadiusActual} outerRadius={outerRadiusActual} paddingAngle={0} isAnimationActive={false}>
                {gaugeArcData.map((entry, index) => (
                  // In blend mode, stroking each thin cell with its own fill
                  // hides the anti-aliasing seams between neighbours.
                  <Cell key={`cell-arc-${index}`} fill={entry.fill} stroke={arcMode === 'blend' ? entry.fill : undefined} strokeWidth={arcMode === 'blend' ? 1 : 0} />
                ))}
              </Pie>
              <Pie data={[{ value: 1 }]} dataKey="value" cx={pieCx} cy={pieCy} startAngle={GAUGE_START_ANGLE} endAngle={GAUGE_END_ANGLE}
                innerRadius={0} outerRadius={outerRadiusActual} fill="none" stroke="none" isAnimationActive={false}
                activeIndex={0} activeShape={
                  <CustomNeedleActiveShape
                    currentGaugeValue={sprungValue}
                    gaugeMinValue={minValue}
                    gaugeMaxValue={maxValue}
                    gaugeBaseStartAngle={GAUGE_START_ANGLE}
                    gaugeBaseEndAngle={GAUGE_END_ANGLE}
                    needleColor={needleColor}
                  />}
              />
            </PieChart>
          </div>

          {(widget.showValue ?? true) && (
            <div className="text-center" style={{ marginTop: `4px`, flexShrink: 1 }}>
              <span style={{ fontSize: `${valFontSize}px`, fontFamily: widget.valueFontFamily || DEFAULTS.VALUE_FONT_FAMILY, fontWeight: widget.valueFontWeight || DEFAULTS.VALUE_FONT_WEIGHT, lineHeight: 1.1, color: widget.gaugeValueColorFollows ? currentColor : undefined, transition: 'color 0.2s linear' }}>
                {Math.max(minValue, Math.min(maxValue, sprungValue)).toLocaleString(undefined, {
                  // Explicit decimals when set; otherwise the legacy heuristic
                  // (1 for temperature paths, up to 2 elsewhere).
                  minimumFractionDigits: widget.gaugeDecimals ?? (hasTimeMode(widget.valueTimeMode) ? 0 : (valueAttributePath || "").includes("temperature") ? 1 : 0),
                  maximumFractionDigits: widget.gaugeDecimals ?? (hasTimeMode(widget.valueTimeMode) ? 0 : (valueAttributePath || "").includes("temperature") ? 1 : 2),
                })}
              </span>
              <span style={{ fontSize: `${unFontSize}px`, fontFamily: widget.unitFontFamily || DEFAULTS.UNIT_FONT_FAMILY, fontWeight: widget.unitFontWeight || DEFAULTS.UNIT_FONT_WEIGHT, color: 'hsl(var(--muted-foreground))', marginLeft: '4px', lineHeight: 1.1 }}>
                {unit}
              </span>
            </div>
          )}

          {showMinMax && (
            <div className="w-full flex justify-between" style={{ paddingLeft: `max(5px, ${chartAreaWidth * 0.05}px)`, paddingRight: `max(5px, ${chartAreaWidth * 0.05}px)`, marginTop: `2px`, flexShrink: 1 }}>
              <span style={{ fontSize: `${mmLabelFontSize}px`, fontFamily: widget.minMaxLabelFontFamily || DEFAULTS.MIN_MAX_LABEL_FONT_FAMILY, fontWeight: widget.minMaxLabelFontWeight || DEFAULTS.MIN_MAX_LABEL_FONT_WEIGHT, color: 'hsl(var(--muted-foreground))' }}>
                {minValue.toLocaleString()}
              </span>
              <span style={{ fontSize: `${mmLabelFontSize}px`, fontFamily: widget.minMaxLabelFontFamily || DEFAULTS.MIN_MAX_LABEL_FONT_FAMILY, fontWeight: widget.minMaxLabelFontWeight || DEFAULTS.MIN_MAX_LABEL_FONT_WEIGHT, color: 'hsl(var(--muted-foreground))' }}>
                {maxValue.toLocaleString()}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden from outer
        // Editor Selection Border
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow-hidden
          animationClasses,
          // Widget Visuals
          (isEditing && isDimmed) && "opacity-50",
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-card'),
          widget.noBorder
            ? 'border-transparent'
            : (isEditing ? "border-transparent" : (widget.transparentBackground ? "border-transparent" : "border border-border shadow-sm rounded-lg"))
        )}
        style={animationStyles}
      >
        {renderContent()}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

