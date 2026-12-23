'use client';

import type React from 'react';
import { useMemo, useEffect, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useSpring } from 'framer-motion';
import { colorAtValue } from '@/lib/gaugeColor';
import { lapHead } from '@/lib/radialGauge';
import { useEntityExtras } from '@/hooks/useEntityExtras';
import { resolveWidgetNumber, timeValueTick, timeValueUnitLabel, isLiveTimeMode } from '@/lib/timeValue';
import { useNow } from '@/hooks/useNow';
import {
  getNestedValueFromPath,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';

interface LinearGaugeWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

export const LinearGaugeWidget: React.FC<LinearGaugeWidgetProps> = ({
  widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const conditionOverrides = useConditionOverrides(widget, effectiveEntities);

  // Standard conditional-styling pass (hide / background / position & size /
  // opacity / rotation), matching the other normalized widgets.
  const computedStyles = useMemo(() => {
    let result = {
      shouldHide: false,
      backgroundColor: widget.backgroundColor,
      opacity: widget.opacity ?? 1,
      rotation: widget.rotation ?? 0,
      x: widget.x, y: widget.y, width: widget.width, height: widget.height,
      animationType: widget.animationType ?? DEFAULT_ANIMATION_TYPE,
      animationDuration: widget.animationDuration ?? DEFAULT_ANIMATION_DURATION,
      animationRotationSpeed: widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED,
    };
    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      result = {
        shouldHide: result.shouldHide || !!condition.hideWidget,
        backgroundColor: condition.backgroundColor || result.backgroundColor,
        opacity: condition.opacity ?? result.opacity,
        rotation: condition.rotation ?? result.rotation,
        x: condition.x ?? result.x,
        y: condition.y ?? result.y,
        width: condition.width ?? result.width,
        height: condition.height ?? result.height,
        animationType: condition.animationType || result.animationType,
        animationDuration: condition.animationDuration ?? result.animationDuration,
        animationRotationSpeed: condition.animationRotationSpeed ?? result.animationRotationSpeed,
      };
    }
    return result;
  }, [widget, conditionOverrides]);

  // --- Config with defaults ---
  const entity = useEntityExtras(widget.entityId ? effectiveEntities[widget.entityId] : null, widget.entityId, widget.valueAttributePath);
  const rawValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
  const now = useNow(timeValueTick(widget, widget.linearGaugeDecimals ?? 0));
  const liveTime = isLiveTimeMode(widget.valueTimeMode);
  const numericValue = resolveWidgetNumber(widget, rawValue, entity?.attributes?.unit_of_measurement, now) ?? NaN;
  const minValue = widget.minValue ?? 0;
  const maxValue = widget.maxValue ?? 100;
  const segments = useMemo(() => widget.segments || [], [widget.segments]);
  const baseColor = widget.progressColor || '#22c55e';
  const trackColor = widget.trackColor || 'rgba(255,255,255,0.08)';
  const orientation = widget.linearGaugeOrientation || 'horizontal';
  const styleMode = widget.linearGaugeStyle || 'solid';
  const colorMode = widget.linearGaugeColorMode || 'value';
  const cellCount = Math.max(2, Math.min(100, widget.linearGaugeSegmentCount ?? 20));
  const cellGap = widget.linearGaugeSegmentGap ?? 3;
  const rounded = widget.linearGaugeRounded ?? true;
  const glow = widget.linearGaugeGlow ?? true;
  const thicknessPct = Math.max(10, Math.min(100, widget.linearGaugeThicknessPct ?? 100));
  const showTicks = widget.linearGaugeShowTicks ?? false;
  const tickCount = Math.max(1, Math.min(20, widget.linearGaugeTickCount ?? 5));
  const showTickLabels = widget.linearGaugeShowTickLabels ?? true;
  const tickFontSize = widget.linearGaugeTickFontSize ?? 9;
  const tickColor = widget.linearGaugeTickColor || 'rgba(255,255,255,0.45)';
  const decimals = widget.linearGaugeDecimals ?? 0;
  const showValue = widget.showValue ?? true;
  const showUnit = widget.showUnit ?? true;
  const unitText = widget.unitText || timeValueUnitLabel(widget) || entity?.attributes?.unit_of_measurement || '';
  const isHorizontal = orientation === 'horizontal';

  // --- Spring-animated value: live changes morph instead of popping ---
  const springValue = useSpring(isNaN(numericValue) ? minValue : numericValue, {
    stiffness: 60, damping: 15, mass: 1,
  });
  const [displayValue, setDisplayValue] = useState(isNaN(numericValue) ? minValue : numericValue);
  useEffect(() => {
    if (!isNaN(numericValue)) { if (liveTime) springValue.jump(numericValue); else springValue.set(numericValue); }
  }, [numericValue, springValue, liveTime]);
  useEffect(() => springValue.on('change', latest => setDisplayValue(latest)), [springValue]);

  const range = maxValue - minValue;
  const rawFraction = range > 0 ? Math.max(0, (displayValue - minValue) / range) : 0;
  const fraction = Math.min(1, rawFraction);
  const overflowMode = widget.linearGaugeOverflow || 'stop';
  const isOver = rawFraction > 1;
  // Colour follows the SPRING value, so it morphs through the ranges with the motion.
  const currentColor = isOver && overflowMode === 'color'
    ? (widget.linearGaugeOverflowColor || '#f87171')
    : colorAtValue(displayValue, minValue, baseColor, segments);

  // Markers: a goal line, a low-to-high band and a second value. Each reads a
  // fixed number or another entity, placed on the same min-to-max scale.
  const readNumber = (entityId: string | undefined, fixed: number | undefined): number | null => {
    if (entityId) {
      const n = parseFloat(String(effectiveEntities[entityId]?.state));
      return isNaN(n) ? null : n;
    }
    return typeof fixed === 'number' && !isNaN(fixed) ? fixed : null;
  };
  const onScale = (v: number) => (range > 0 ? Math.max(0, Math.min(1, (v - minValue) / range)) : 0);
  const goalValue = readNumber(widget.linearGaugeGoalEntityId, widget.linearGaugeGoalValue);
  const bandLow = readNumber(widget.linearGaugeRangeLowEntityId, widget.linearGaugeRangeLow);
  const bandHigh = readNumber(widget.linearGaugeRangeHighEntityId, widget.linearGaugeRangeHigh);
  const compareValue = readNumber(widget.linearGaugeCompareEntityId, undefined);
  const compareColor = widget.linearGaugeCompareColor || 'rgba(255,255,255,0.55)';

  // Spectrum gradient across the full scale, built from the same blend model.
  const spectrumGradient = useMemo(() => {
    if (colorMode !== 'spectrum') return null;
    const stops: string[] = [];
    const STOPS = 24;
    for (let i = 0; i <= STOPS; i++) {
      const v = minValue + (range * i) / STOPS;
      stops.push(`${colorAtValue(v, minValue, baseColor, segments)} ${(i / STOPS) * 100}%`);
    }
    return `linear-gradient(${isHorizontal ? 'to right' : 'to top'}, ${stops.join(', ')})`;
  }, [colorMode, minValue, range, baseColor, segments, isHorizontal]);

  // "Display as percent" shows position along the min→max range (0.25 on a
  // 0–1 gauge → 25%), which is what volume/brightness fractions usually want.
  const showAsPercent = widget.linearGaugeShowAsPercent ?? false;
  const showNA = isNaN(numericValue);
  const valueText = showNA
    ? (isEditing ? 'N/A' : '--')
    : showAsPercent
      ? (fraction * 100).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : displayValue.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const effectiveShowUnit = showAsPercent ? true : showUnit;
  const effectiveUnit = showAsPercent ? '%' : unitText;

  // --- Bar rendering (per style) ---
  const barRadius = rounded ? 999 : 3;

  const renderBar = () => {
    if (styleMode === 'solid') {
      const clip = isHorizontal
        ? `inset(0 ${100 - fraction * 100}% 0 0${rounded ? ' round 999px' : ''})`
        : `inset(${100 - fraction * 100}% 0 0 0${rounded ? ' round 999px' : ''})`;
      return (
        <div className="relative w-full h-full" style={{ borderRadius: barRadius, background: trackColor, overflow: 'hidden' }}>
          {colorMode === 'spectrum' && spectrumGradient && (
            <div className="absolute inset-0" style={{ background: spectrumGradient, opacity: 0.18 }} />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: colorMode === 'spectrum' && spectrumGradient ? spectrumGradient : currentColor,
              clipPath: clip,
              boxShadow: glow ? `0 0 14px 1px ${currentColor}` : undefined,
            }}
          />
        </div>
      );
    }

    // Cell-based styles: bars / dots / retro (lit = bar, unlit = dot).
    const litFloat = fraction * cellCount;
    const cells = Array.from({ length: cellCount }, (_, i) => {
      const lit = Math.max(0, Math.min(1, litFloat - i));
      const cellValue = minValue + (range * (i + 0.5)) / cellCount;
      const litColor = colorMode === 'spectrum'
        ? colorAtValue(cellValue, minValue, baseColor, segments)
        : currentColor;
      const isDot = styleMode === 'dots' || (styleMode === 'retro' && lit < 0.5);
      return { key: i, lit, litColor, isDot };
    });
    const orderedCells = isHorizontal ? cells : [...cells].reverse();

    return (
      <div
        className="w-full h-full flex items-center"
        style={{ flexDirection: isHorizontal ? 'row' : 'column', gap: cellGap }}
      >
        {orderedCells.map(cell => (
          <div key={cell.key} className="flex-1 flex items-center justify-center self-stretch" style={{ minWidth: 0, minHeight: 0 }}>
            <div
              style={{
                width: cell.isDot ? (isHorizontal ? '55%' : '55%') : '100%',
                height: cell.isDot ? undefined : '100%',
                aspectRatio: cell.isDot ? '1 / 1' : undefined,
                maxWidth: '100%', maxHeight: '100%',
                borderRadius: cell.isDot ? '50%' : (rounded ? 4 : 1),
                background: cell.lit > 0.02 ? cell.litColor : trackColor,
                opacity: cell.lit > 0.02 ? 0.35 + 0.65 * cell.lit : 1,
                boxShadow: glow && cell.lit > 0.6 ? `0 0 8px ${cell.litColor}` : undefined,
                transition: 'border-radius 0.25s ease',
              }}
            />
          </div>
        ))}
      </div>
    );
  };

  /** The low-to-high band. Drawn before the bar so the bar sits on top of it. */
  const renderBand = () => {
    if (bandLow === null || bandHigh === null) return null;
    const lo = onScale(Math.min(bandLow, bandHigh)), hi = onScale(Math.max(bandLow, bandHigh));
    if (hi <= lo) return null;
    return (
      <div
        className="absolute pointer-events-none"
        style={{
          ...(isHorizontal
            ? { left: `${lo * 100}%`, width: `${(hi - lo) * 100}%`, top: -3, bottom: -3 }
            : { bottom: `${lo * 100}%`, height: `${(hi - lo) * 100}%`, left: -3, right: -3 }),
          borderRadius: rounded ? 999 : 3,
          background: widget.linearGaugeRangeColor || 'rgba(255,255,255,0.16)',
        }}
      />
    );
  };

  /** What sits on top of the bar: the second lap past the maximum, and the goal line. */
  const renderMarkers = () => {
    const head = isOver && overflowMode === 'lap' && styleMode === 'solid' ? lapHead(rawFraction) : 0;
    const lapColor = colorMode === 'spectrum' ? colorAtValue(maxValue, minValue, baseColor, segments) : currentColor;
    return (
      <>
        {head > 0 && (
          <div
            className="absolute pointer-events-none"
            style={{
              ...(isHorizontal
                ? { left: 0, top: 0, bottom: 0, width: `${head * 100}%` }
                : { left: 0, right: 0, bottom: 0, height: `${head * 100}%` }),
              borderRadius: barRadius,
              // The second lap is a lighter tone of the bar, with a shadow where it leads.
              background: `linear-gradient(rgba(255,255,255,0.32), rgba(255,255,255,0.32)), ${lapColor}`,
              boxShadow: isHorizontal ? '3px 0 8px rgba(0,0,0,0.55)' : '0 -3px 8px rgba(0,0,0,0.55)',
            }}
          />
        )}
        {goalValue !== null && (
          <div
            className="absolute pointer-events-none"
            style={{
              ...(isHorizontal
                ? { left: `calc(${onScale(goalValue) * 100}% - 1px)`, top: -4, bottom: -4, width: 2 }
                : { bottom: `calc(${onScale(goalValue) * 100}% - 1px)`, left: -4, right: -4, height: 2 }),
              borderRadius: 1,
              background: widget.linearGaugeGoalColor || 'rgba(255,255,255,0.92)',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
            }}
          />
        )}
      </>
    );
  };

  /** The second value: a thin line beside the bar on the same scale. */
  const renderCompare = () => {
    if (compareValue === null) return null;
    const f = onScale(compareValue);
    return (
      <div
        className="relative overflow-hidden"
        style={isHorizontal ? { width: '100%', height: 4, borderRadius: 2, background: trackColor, flex: 'none' } : { height: '100%', width: 4, borderRadius: 2, background: trackColor, flex: 'none' }}
      >
        <div
          className="absolute"
          style={isHorizontal ? { left: 0, top: 0, bottom: 0, width: `${f * 100}%`, borderRadius: 2, background: compareColor } : { left: 0, right: 0, bottom: 0, height: `${f * 100}%`, borderRadius: 2, background: compareColor }}
        />
      </div>
    );
  };

  const renderTicks = () => {
    if (!showTicks) return null;
    const marks = Array.from({ length: tickCount + 1 }, (_, i) => {
      const frac = i / tickCount;
      const value = minValue + range * frac;
      const label = value.toLocaleString(undefined, { maximumFractionDigits: decimals });
      return { frac, label, key: i };
    });
    return (
      <div className="relative" style={isHorizontal ? { height: showTickLabels ? tickFontSize + 8 : 6, width: '100%' } : { width: showTickLabels ? tickFontSize * 2.6 : 6, height: '100%' }}>
        {marks.map(m => (
          <div
            key={m.key}
            className="absolute flex items-center"
            style={isHorizontal
              ? { left: `${m.frac * 100}%`, top: 0, transform: 'translateX(-50%)', flexDirection: 'column' }
              : { bottom: `${m.frac * 100}%`, left: 0, transform: 'translateY(50%)', flexDirection: 'row' }}
          >
            <div style={{ background: tickColor, width: isHorizontal ? 1 : 5, height: isHorizontal ? 5 : 1 }} />
            {showTickLabels && (
              <span style={{ fontSize: tickFontSize, color: tickColor, lineHeight: 1, marginTop: isHorizontal ? 2 : 0, marginLeft: isHorizontal ? 0 : 3, whiteSpace: 'nowrap' }}>
                {m.label}
              </span>
            )}
          </div>
        ))}
      </div>
    );
  };

  const labelEl = widget.labelText ? (
    <span
      className="truncate"
      style={{
        fontFamily: widget.fontFamily || 'Inter',
        fontSize: `${widget.fontSize || 13}px`,
        fontWeight: widget.fontWeight || '600',
        color: widget.textColor || 'rgba(255,255,255,0.85)',
        lineHeight: 1.1,
      }}
    >
      {widget.labelText}
    </span>
  ) : null;

  const valueEl = showValue ? (
    <span className="flex items-baseline truncate" style={{ lineHeight: 1.1 }}>
      <span
        style={{
          fontFamily: widget.centerTextFontFamily || 'Inter',
          fontSize: `${widget.centerTextFontSize || 16}px`,
          fontWeight: widget.centerTextFontWeight || '700',
          color: widget.centerTextColor || currentColor,
        }}
      >
        {valueText}
      </span>
      {effectiveShowUnit && effectiveUnit && (
        <span
          style={{
            fontFamily: widget.unitTextFontFamily || 'Inter',
            fontSize: `${widget.unitTextFontSize || 11}px`,
            fontWeight: widget.unitTextFontWeight || '500',
            color: widget.unitTextColor || 'rgba(255,255,255,0.55)',
            marginLeft: '0.25em',
          }}
        >
          {effectiveUnit}
        </span>
      )}
    </span>
  ) : null;

  if (computedStyles.shouldHide && !isEditing) return null;

  const errorMsg = isEditing && !isDimmed
    ? (!widget.entityId ? 'Configure entity'
      : !entity ? 'Entity not found'
      : maxValue <= minValue ? 'Max value <= Min value' : null)
    : null;

  const { animationType, animationDuration, animationRotationSpeed } = computedStyles;
  const animationClasses = cn(
    animationType === 'fade' && 'animate-fade-in-out',
    animationType === 'rotate' && 'animate-spin-continuous',
    animationType === 'shimmer' && 'animate-shimmer',
    animationType === 'glitch' && 'animate-glitch',
    animationType === 'bass' && 'animate-bass',
  );

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget flex',
        'widget-transition',
        isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent',
        (computedStyles.shouldHide && isEditing) && 'border-destructive border-dashed opacity-70',
      )}
      style={{
        left: computedStyles.x, top: computedStyles.y,
        width: computedStyles.width, height: computedStyles.height,
        transform: `rotate(${animationType === 'rotate' ? 0 : computedStyles.rotation}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
        opacity: computedStyles.opacity,
      }}
    >
      <div
        className={cn(
          'w-full h-full overflow-hidden',
          animationClasses,
          (isEditing && isDimmed) && 'opacity-50',
        )}
        style={{
          '--animation-duration': `${animationDuration}s`,
          '--animation-rotation-speed': `${animationRotationSpeed}s`,
          background: widget.transparentBackground ? 'transparent' : (computedStyles.backgroundColor || 'transparent'),
          borderRadius: `${widget.borderRadiusTopLeft ?? 12}px ${widget.borderRadiusTopRight ?? 12}px ${widget.borderRadiusBottomRight ?? 12}px ${widget.borderRadiusBottomLeft ?? 12}px`,
          padding: 8,
        } as React.CSSProperties}
      >
        {errorMsg ? (
          <div className="flex flex-col items-center justify-center h-full text-destructive p-1 text-center text-xs">
            <AlertTriangle className="w-5 h-5 mb-0.5" />{errorMsg}
          </div>
        ) : isHorizontal ? (
          <div className="w-full h-full flex flex-col justify-center" style={{ gap: 5 }}>
            {(labelEl || valueEl) && (
              <div className="flex items-baseline justify-between gap-2">{labelEl}<span className="ml-auto">{valueEl}</span></div>
            )}
            <div className="w-full flex-1 flex items-center" style={{ minHeight: 6 }}>
              <div className="w-full relative" style={{ height: `${thicknessPct}%` }}>{renderBand()}{renderBar()}{renderMarkers()}</div>
            </div>
            {renderCompare()}
            {renderTicks()}
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center" style={{ gap: 5 }}>
            {labelEl}
            <div className="flex-1 w-full flex justify-center items-stretch" style={{ minHeight: 0, gap: 4 }}>
              <div className="h-full relative" style={{ width: `${thicknessPct * 0.4}%`, minWidth: 8, maxWidth: '60%' }}>{renderBand()}{renderBar()}{renderMarkers()}</div>
              {renderCompare()}
              {renderTicks()}
            </div>
            {valueEl}
          </div>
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

export default LinearGaugeWidget;
