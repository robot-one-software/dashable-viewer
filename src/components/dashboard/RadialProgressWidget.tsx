
'use client';

import type React from 'react';
import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, Minus } from 'lucide-react';
import { PieChart, Pie, Cell } from 'recharts';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useSpring } from 'framer-motion';
import { colorAtValue } from '@/lib/gaugeColor';
import {
  DEFAULT_RADIAL_MIN_VALUE,
  DEFAULT_RADIAL_MAX_VALUE,
  DEFAULT_RADIAL_PROGRESS_COLOR,
  DEFAULT_RADIAL_TRACK_COLOR,
  DEFAULT_RADIAL_CENTER_TEXT_COLOR,
  DEFAULT_RADIAL_CENTER_TEXT_FONT_SIZE_PX,
  DEFAULT_RADIAL_CENTER_TEXT_FONT_FAMILY,
  DEFAULT_RADIAL_CENTER_TEXT_FONT_WEIGHT,
  DEFAULT_RADIAL_SHOW_UNIT,
  DEFAULT_RADIAL_UNIT_TEXT,
  DEFAULT_RADIAL_UNIT_TEXT_COLOR,
  DEFAULT_RADIAL_UNIT_TEXT_FONT_SIZE_PX,
  DEFAULT_RADIAL_UNIT_TEXT_FONT_FAMILY,
  DEFAULT_RADIAL_UNIT_TEXT_FONT_WEIGHT,
  DEFAULT_RADIAL_STROKE_WIDTH_PERCENTAGE,
  DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_Y,
  DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_X,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface RadialProgressWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const getNestedValueFromPath = (entity: DisplayEntity | null, path?: string): any => {
  if (!entity || !path) return undefined;
  if (path.toLowerCase() === "state") {
    return entity.state;
  }
  if (path.toLowerCase().startsWith('attributes.')) {
    const attributePath = path.substring('attributes.'.length);
    if (!attributePath) return undefined;
    return attributePath.split('.').reduce((acc: any, part: string) => acc && acc[part], entity.attributes);
  }
  return undefined;
};

export const RadialProgressWidget: React.FC<RadialProgressWidgetProps> = ({
  widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const {
    entity, numericValue, minValue, maxValue,
    baseProgressColor, trackColor, segments,
    centerTextColor, centerTextFontSize, centerTextFontFamily, centerTextFontWeight,
    showUnit, unitText, unitTextColor, unitTextFontSize, unitTextFontFamily, unitTextFontWeight,
    strokeWidthPercentage, labelOffsetPercentageY, labelOffsetPercentageX, radialDecimalPlaces,
    showValue,
  } = useMemo(() => {
    const currentEntity = widget.entityId ? effectiveEntities[widget.entityId] : null;
    const currentPath = widget.valueAttributePath || 'state';
    const rawValue = getNestedValueFromPath(currentEntity, currentPath);
    const numVal = typeof rawValue === 'number' ? rawValue : parseFloat(String(rawValue));

    return {
      entity: currentEntity, numericValue: numVal,
      minValue: widget.minValue ?? DEFAULT_RADIAL_MIN_VALUE,
      maxValue: widget.maxValue ?? DEFAULT_RADIAL_MAX_VALUE,
      baseProgressColor: widget.progressColor || DEFAULT_RADIAL_PROGRESS_COLOR,
      trackColor: widget.trackColor || DEFAULT_RADIAL_TRACK_COLOR,
      segments: widget.segments || [],
      centerTextColor: widget.centerTextColor || DEFAULT_RADIAL_CENTER_TEXT_COLOR,
      centerTextFontSize: widget.centerTextFontSize || DEFAULT_RADIAL_CENTER_TEXT_FONT_SIZE_PX,
      centerTextFontFamily: widget.centerTextFontFamily || DEFAULT_RADIAL_CENTER_TEXT_FONT_FAMILY,
      centerTextFontWeight: widget.centerTextFontWeight || DEFAULT_RADIAL_CENTER_TEXT_FONT_WEIGHT,
      showUnit: widget.showUnit ?? DEFAULT_RADIAL_SHOW_UNIT,
      showValue: widget.showValue ?? true,
      unitText: widget.unitText || (currentEntity?.attributes.unit_of_measurement) || DEFAULT_RADIAL_UNIT_TEXT,
      unitTextColor: widget.unitTextColor || DEFAULT_RADIAL_UNIT_TEXT_COLOR,
      unitTextFontSize: widget.unitTextFontSize || DEFAULT_RADIAL_UNIT_TEXT_FONT_SIZE_PX,
      unitTextFontFamily: widget.unitTextFontFamily || DEFAULT_RADIAL_UNIT_TEXT_FONT_FAMILY,
      unitTextFontWeight: widget.unitTextFontWeight || DEFAULT_RADIAL_UNIT_TEXT_FONT_WEIGHT,
      strokeWidthPercentage: widget.strokeWidthPercentage ?? DEFAULT_RADIAL_STROKE_WIDTH_PERCENTAGE,
      labelOffsetPercentageY: widget.labelOffsetPercentageY ?? DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_Y,
      labelOffsetPercentageX: widget.labelOffsetPercentageX ?? DEFAULT_RADIAL_LABEL_OFFSET_PERCENTAGE_X,
      radialDecimalPlaces: widget.radialDecimalPlaces ?? 0,
    };
  }, [widget, effectiveEntities]);

  // Framer Motion Spring for Smooth Value Transition
  const springValue = useSpring(isNaN(numericValue) ? minValue : numericValue, {
    stiffness: 60,
    damping: 15,
    mass: 1,
  });

  const [displayValue, setDisplayValue] = useState(isNaN(numericValue) ? minValue : numericValue);

  // Sync spring to numericValue updates
  useEffect(() => {
    if (!isNaN(numericValue)) {
      springValue.set(numericValue);
    }
  }, [numericValue, springValue]);

  // Subscribe to spring changes to force re-render
  useEffect(() => {
    const unsubscribe = springValue.on("change", (latest) => {
      setDisplayValue(latest);
    });
    return () => unsubscribe();
  }, [springValue]);


  // Colour at the (sprung) value — shared blend model across the gauge family.
  const finalProgressColor = useMemo(
    () => colorAtValue(displayValue, minValue, baseProgressColor, segments || []),
    [displayValue, segments, baseProgressColor, minValue],
  );

  const renderPreviewContent = () => {
    const widgetSize = Math.min(widget.width, widget.height);
    const chartDiameter = widgetSize; // Use the full smaller dimension
    const actualStrokeWidth = chartDiameter * (strokeWidthPercentage / 100);
    const outerRadius = chartDiameter / 2;
    const innerRadius = Math.max(0, outerRadius - actualStrokeWidth);

    // Use displayValue for visual, but numericValue check for "N/A" text state if needed?
    // Actually, simply using displayValue is fine. If the source is N/A (NaN), displayValue starts as MinValue or NaN.

    const showNA = isNaN(numericValue); // If the actual source is invalid, show N/A text, even if we are animating (though we probably aren't).

    const currentDisplayValue = showNA ? (isEditing ? "N/A" : "--") : displayValue.toLocaleString(undefined, {
      minimumFractionDigits: radialDecimalPlaces,
      maximumFractionDigits: radialDecimalPlaces,
    });

    let progressPercentage = 0;
    // Calculate percentage based on displayValue
    if (!isNaN(displayValue) && maxValue > minValue) {
      progressPercentage = Math.max(0, Math.min(100, ((displayValue - minValue) / (maxValue - minValue)) * 100));
    } else if (!isNaN(displayValue) && displayValue >= minValue) {
      progressPercentage = 100;
    }

    const endAngle = 90 - (progressPercentage / 100 * 360);
    const pieData = [{ name: 'value', value: progressPercentage }];
    const trackData = [{ name: 'track', value: 100 }];

    const cx = widgetSize / 2;
    const cy = widgetSize / 2;
    const labelYAdjust = (chartDiameter / 2) * (labelOffsetPercentageY / 100);
    const labelXAdjust = (chartDiameter / 2) * (labelOffsetPercentageX / 100);

    let errorMsg: string | null = null;
    if (isEditing && !isDimmed) {
      if (!entity && widget.entityId) errorMsg = 'Entity not found';
      else if (!widget.entityId) errorMsg = 'Configure entity';
      // else if (isNaN(numericValue) && entity) errorMsg = 'Value not a number'; // Relaxed check to allow viewing
      else if (maxValue <= minValue) errorMsg = 'Max value <= Min value';
      if (innerRadius <= 0 && chartDiameter > 0 && !errorMsg) errorMsg = 'Adjust stroke or size';
    }

    if (errorMsg && isEditing && !isDimmed) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive p-1 text-center text-xs">
          <AlertTriangle className="w-1/3 h-1/3 mb-0.5" />
          {errorMsg}
        </div>
      );
    }

    // Cell-based ring for the spectrum and segmented modes: the ring is split
    // into cells; lit cells take either the current colour or their position's
    // spectrum colour, unlit cells take the track colour.
    const colorMode = widget.radialColorMode || 'value';
    const segmented = widget.radialSegmented ?? false;
    const useCells = colorMode === 'spectrum' || segmented;
    const cellCount = segmented ? Math.max(4, Math.min(72, widget.radialSegmentCount ?? 24)) : 90;
    const cellPad = segmented ? Math.max(0, Math.min(8, widget.radialSegmentGapDeg ?? 2)) : 0;
    const litFloat = (progressPercentage / 100) * cellCount;
    const valueSpan = (maxValue - minValue) || 1;
    const cellData = useCells
      ? Array.from({ length: cellCount }, (_, i) => {
          const lit = Math.max(0, Math.min(1, litFloat - i));
          const cellValue = minValue + (valueSpan * (i + 0.5)) / cellCount;
          const litColor = colorMode === 'spectrum'
            ? colorAtValue(cellValue, minValue, widget.progressColor || baseProgressColor, segments || [])
            : finalProgressColor;
          // Partially-lit boundary cell blends toward the track for smooth motion.
          const fill = lit >= 1 ? litColor : lit <= 0 ? trackColor : litColor;
          return { name: `c${i}`, value: 1, fill, fillOpacity: lit > 0 && lit < 1 ? 0.35 + 0.65 * lit : 1 };
        })
      : null;

    return (
      <div className={cn("w-full h-full flex items-center justify-center", (isEditing && isDimmed) && "opacity-50")}>
        <div
          className="relative"
          style={{
            width: widgetSize, height: widgetSize,
            filter: widget.radialGlow ? `drop-shadow(0 0 8px ${finalProgressColor})` : undefined,
          }}
        >
          {/* NOTE: recharts does not see Pie children through React fragments —
              keep each branch as a whole PieChart with direct Pie children. */}
          {cellData ? (
            <PieChart width={widgetSize} height={widgetSize} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <Pie
                data={cellData} dataKey="value" cx={cx} cy={cy}
                startAngle={90} endAngle={-270} innerRadius={innerRadius} outerRadius={outerRadius}
                stroke="none" isAnimationActive={false} paddingAngle={cellPad}
              >
                {cellData.map((entry, index) => (
                  <Cell
                    key={`radial-cell-${index}`}
                    fill={entry.fill}
                    fillOpacity={entry.fillOpacity}
                    // On gapless spectrum rings, stroking each cell with its own
                    // fill hides the anti-aliasing seams between neighbours.
                    stroke={cellPad === 0 ? entry.fill : undefined}
                    strokeWidth={cellPad === 0 ? 1 : 0}
                  />
                ))}
              </Pie>
            </PieChart>
          ) : (
            <PieChart width={widgetSize} height={widgetSize} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
              <Pie
                data={trackData} dataKey="value" cx={cx} cy={cy}
                startAngle={90} endAngle={-270} innerRadius={innerRadius} outerRadius={outerRadius}
                fill={trackColor} stroke="none" isAnimationActive={false} cornerRadius={actualStrokeWidth / 2}
              />
              <Pie
                data={pieData} dataKey="value" cx={cx} cy={cy}
                startAngle={90} endAngle={endAngle} innerRadius={innerRadius} outerRadius={outerRadius}
                fill={finalProgressColor} stroke="none"
                isAnimationActive={false} // Disable Recharts animation, we are driving it via state
                cornerRadius={actualStrokeWidth / 2}
              />
            </PieChart>
          )}
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{
              fontFamily: centerTextFontFamily,
              color: widget.radialValueColorFollows ? finalProgressColor : centerTextColor,
              transition: widget.radialValueColorFollows ? 'color 0.2s linear' : undefined,
              transform: `translateX(${labelXAdjust}px) translateY(${labelYAdjust}px)`
            }}
          >
            <div className="flex flex-row items-baseline">
              {showValue && (
                <span
                  style={{
                    fontSize: `${centerTextFontSize}px`,
                    fontWeight: centerTextFontWeight,
                    lineHeight: 1,
                  }}
                  className="truncate"
                  title={String(currentDisplayValue)}
                >
                  {currentDisplayValue}
                </span>
              )}
              {showUnit && unitText && (
                <span
                  style={{
                    fontSize: `${unitTextFontSize}px`,
                    fontFamily: unitTextFontFamily,
                    fontWeight: unitTextFontWeight,
                    color: unitTextColor,
                    lineHeight: 1,
                    marginLeft: showValue ? '0.2em' : 0,
                  }}
                  className="truncate"
                >
                  {unitText}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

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

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden from outer
        "flex items-center justify-center",
        // Editor Selection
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
          widget.noBorder ? 'border-transparent' : (isEditing ? "border-transparent" : "border border-border shadow-sm rounded-lg")
        )}
        style={animationStyles}
      >
        {renderPreviewContent()}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default RadialProgressWidget;
