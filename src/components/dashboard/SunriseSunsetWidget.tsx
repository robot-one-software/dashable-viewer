
'use client';

import type React from 'react';
import { useState, useEffect, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { formatInTimeZone } from 'date-fns-tz';
import { Sunrise, Sunset, Sun, Moon, GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore'; // Added
import { useHomeAssistant } from '@/hooks/useHomeAssistant'; // Added
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface SunriseSunsetWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>; // Fallback from DashboardCanvas
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULT_ENTITY_ID = 'sun.sun';
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_SIZE_PX = 12;
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_SUN_PATH_COLOR = '#FFD700';
const DEFAULT_MOON_PATH_COLOR = '#B0C4DE';
const DEFAULT_HORIZON_COLOR = 'hsl(var(--foreground))';
const DEFAULT_SUNRISE_ICON_COLOR = 'hsl(var(--accent))';
const DEFAULT_SUNSET_ICON_COLOR = 'hsl(var(--accent))';
const DEFAULT_TIME_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_FULL_ARC_FILL = true;
const DEFAULT_ARC_STROKE_WIDTH = 4;

// Helper to adjust event times to be relevant to the current "solar day"
const getRelevantEventTime = (eventTimeMs: number, nowMs: number, isSunriseBeforeSunsetForNextCycle: boolean): number => {
  const oneDayMs = 24 * 60 * 60 * 1000;
  // If the event is more than ~18 hours in the future, assume it's for the next cycle, pull it back.
  if (eventTimeMs - nowMs > 18 * 60 * 60 * 1000) {
    return eventTimeMs - oneDayMs;
  }
  // If the event is more than ~18 hours in the past, assume it's for the previous cycle, push it forward.
  // This case is less likely with next_* attributes but can help normalize.
  if (nowMs - eventTimeMs > 18 * 60 * 60 * 1000) {
    return eventTimeMs + oneDayMs;
  }

  // Specific fix for when next_rising is after next_setting (e.g., sunrise is tomorrow morning, sunset is this evening)
  // If we are calculating for daytime, and next_rising (sunriseMs) is for "tomorrow", we need "today's" sunrise.
  if (isSunriseBeforeSunsetForNextCycle === false && eventTimeMs > nowMs + 6 * 60 * 60 * 1000) { // if sunrise is >6h from now and next_rising > next_setting
    // this implies eventTimeMs (from next_rising) is "tomorrow's" sunrise
    // return eventTimeMs - oneDayMs;
  }


  return eventTimeMs;
};


export const SunriseSunsetWidget: React.FC<SunriseSunsetWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities, // Renamed fallback
  onMouseDown,
}) => {
  const [currentTime, setCurrentTime] = useState(new Date());

  const { entitiesByConnection } = useEntityStore(); // Added
  const { activeConnectionDetails } = useHomeAssistant(); // Added

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const effectiveEntities = useMemo(() => { // Added
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const entityId = widget.entityId || DEFAULT_ENTITY_ID;
  const entity = effectiveEntities[entityId]; // Updated to use effectiveEntities

  const renderPreviewContent = () => {
    if (!entity) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center">
          <AlertTriangle className="w-1/3 h-1/3 mb-1" />
          <p className="text-xs leading-tight">
            {isEditing ? `Entity "${entityId}" not found. Select in Properties.` : `Entity "${entityId}" not found.`}
          </p>
        </div>
      );
    }

    const {
      next_rising,
      next_setting,
    } = entity.attributes;
    const currentSunState = entity.state;

    if (!next_rising || !next_setting) {
      return <div className="flex items-center justify-center h-full text-muted-foreground">Waiting for sun data...</div>;
    }

    const nowMs = currentTime.getTime();
    const nextSunriseMs = new Date(next_rising).getTime();
    const nextSunsetMs = new Date(next_setting).getTime();
    const isDayTime = currentSunState === 'above_horizon';

    let progressAngle = 90; // Default to noon or nadir

    // Determine the effective start and end of the current day/night segment
    let periodStartMs: number;
    let periodEndMs: number;

    if (isDayTime) {
      // For daytime, the period ends at the upcoming sunset (nextSunsetMs).
      periodEndMs = nextSunsetMs;
      // The period started at the most recent sunrise.
      // If nextSunriseMs is in the future but *after* nextSunsetMs, it means nextSunriseMs is for "tomorrow",
      // so today's sunrise was ~24h before nextSunriseMs.
      // If nextSunriseMs is *before* nextSunsetMs, it could be today's sunrise if nowMs is after it.
      if (nextSunriseMs < nextSunsetMs && nextSunriseMs <= nowMs) {
        periodStartMs = nextSunriseMs; // next_rising was today's sunrise
      } else {
        // Estimate today's sunrise by subtracting a day from next_rising if next_rising is for tomorrow
        // or use next_rising if it's today but we're already past it (unlikely with next_* logic)
        // This case means next_rising is probably for tomorrow.
        periodStartMs = nextSunriseMs - 24 * 60 * 60 * 1000; // Estimate for "today's past sunrise"
        // If this estimate is *after* periodEnd (today's sunset), it's wrong, means very short day or polar day
        if (periodStartMs > periodEndMs) periodStartMs = nextSunriseMs; // fallback to next_rising if estimate is bad
      }

      const totalDaylightMinutes = (periodEndMs - periodStartMs) / (60 * 1000);
      if (totalDaylightMinutes > 0) {
        const minutesSinceSunrise = (nowMs - periodStartMs) / (60 * 1000);
        const progressRatio = Math.max(0, Math.min(1, minutesSinceSunrise / totalDaylightMinutes));
        progressAngle = 180 - (progressRatio * 180); // Sun moves from 180 (left) to 0 (right)
      } else {
        progressAngle = 90; // Default to noon if daylight duration is zero/negative
      }
    } else { // Night time
      // For nighttime, the period ends at the upcoming sunrise (nextSunriseMs).
      periodEndMs = nextSunriseMs;
      // The period started at the most recent sunset.
      // If nextSunsetMs is in the future but *after* nextSunriseMs, it means nextSunsetMs is for "tomorrow",
      // so today's sunset was ~24h before nextSunsetMs.
      // If nextSunsetMs is *before* nextSunriseMs, it could be today's sunset (if nowMs is after it).
      if (nextSunsetMs < nextSunriseMs && nextSunsetMs <= nowMs) {
        periodStartMs = nextSunsetMs; // next_setting was today's (or earlier) sunset
      } else {
        // This means next_setting is probably for "tomorrow" or current day but hasn't happened.
        // If current state is night, it must mean sunset has passed.
        periodStartMs = nextSunsetMs - 24 * 60 * 60 * 1000; // Estimate for "most recent sunset"
        // If this estimate is *after* periodEnd (next sunrise), it's wrong
        if (periodStartMs > periodEndMs) periodStartMs = nextSunsetMs; // fallback
      }

      // Ensure periodStart is before periodEnd for night by potentially adjusting periodEnd
      if (periodEndMs < periodStartMs) {
        periodEndMs += 24 * 60 * 60 * 1000; // Assume periodEnd (sunrise) is on the next calendar day
      }
      // Ensure nowMs is correctly positioned relative to periodStartMs if it crossed midnight
      let effectiveNowMs = nowMs;
      if (effectiveNowMs < periodStartMs && periodEndMs > periodStartMs + 12 * 60 * 60 * 1000) { // if now is early morning and period started prev evening
        effectiveNowMs += 24 * 60 * 60 * 1000;
      }


      const totalNightMinutes = (periodEndMs - periodStartMs) / (60 * 1000);
      if (totalNightMinutes > 0) {
        const minutesSinceSunset = (effectiveNowMs - periodStartMs) / (60 * 1000);
        const progressRatio = Math.max(0, Math.min(1, minutesSinceSunset / totalNightMinutes));
        progressAngle = 0 - (progressRatio * 180); // Moon moves from 0 (right) to -180 (left) below horizon
      } else {
        progressAngle = -90; // Default to nadir if night duration is zero/negative
      }
    }

    const userTimezone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';

    const svgWidth = widget.width;
    const svgHeight = widget.height;
    const centerX = svgWidth / 2;
    const centerY = svgHeight / 2;
    const radius = Math.min(centerX, centerY) * 0.80;
    const animatedIconSize = Math.max(16, radius * 0.22);

    const sunPathColor = widget.sunPathColor || DEFAULT_SUN_PATH_COLOR;
    const moonPathColor = widget.moonPathColor || DEFAULT_MOON_PATH_COLOR;
    const horizonColor = widget.horizonColor || DEFAULT_HORIZON_COLOR;
    const sunriseIconColor = widget.sunriseIconColor || DEFAULT_SUNRISE_ICON_COLOR;
    const sunsetIconColor = widget.sunsetIconColor || DEFAULT_SUNSET_ICON_COLOR;
    const timeTextColor = widget.timeTextColor || DEFAULT_TIME_TEXT_COLOR;
    const fontFamily = widget.fontFamily || DEFAULT_FONT_FAMILY;
    const fontSize = widget.fontSize || DEFAULT_FONT_SIZE_PX;
    const fontWeight = widget.fontWeight || DEFAULT_FONT_WEIGHT;
    const fullArcFill = widget.fullArcFill ?? DEFAULT_FULL_ARC_FILL;
    const arcStrokeWidth = widget.arcStrokeWidth || DEFAULT_ARC_STROKE_WIDTH;

    const degToRad = (deg: number) => (deg * Math.PI) / 180;
    const iconX = centerX + radius * Math.cos(degToRad(progressAngle));
    const iconY = centerY - radius * Math.sin(degToRad(progressAngle));

    const startXHorizonLeft = centerX - radius;
    const startXHorizonRight = centerX + radius;

    let pathD = "";
    const largeArcFlag = 0;
    const sweepFlag = 1;

    if (isDayTime) {
      if (fullArcFill) {
        pathD = `M ${centerX} ${centerY} L ${startXHorizonLeft} ${centerY} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${iconX} ${iconY} Z`;
      } else {
        pathD = `M ${startXHorizonLeft} ${centerY} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${iconX} ${iconY}`;
      }
    } else {
      if (fullArcFill) {
        pathD = `M ${centerX} ${centerY} L ${startXHorizonRight} ${centerY} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${iconX} ${iconY} Z`;
      } else {
        pathD = `M ${startXHorizonRight} ${centerY} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${iconX} ${iconY}`;
      }
    }

    const staticIconSize = fontSize * 1.3;

    const sunriseGroupYAnchor = centerY - radius * 0.45;
    const sunsetGroupYAnchor = centerY + radius * 0.45;

    const sunriseIconActualY = sunriseGroupYAnchor - staticIconSize - (fontSize * 0.1);
    const sunriseTextActualY = sunriseGroupYAnchor + (fontSize * 0.1);

    const sunsetIconActualY = sunsetGroupYAnchor - staticIconSize - (fontSize * 0.1);
    const sunsetTextActualY = sunsetGroupYAnchor + (fontSize * 0.1);

    return (
      <svg width={svgWidth} height={svgHeight} viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className={cn(isEditing && isDimmed && "opacity-50")}
      >
        <path d={`M ${startXHorizonLeft} ${centerY} A ${radius} ${radius} 0 0 1 ${startXHorizonRight} ${centerY}`} fill="hsl(var(--muted))" fillOpacity="0.1" stroke="none" />
        <path d={`M ${startXHorizonLeft} ${centerY} A ${radius} ${radius} 0 0 0 ${startXHorizonRight} ${centerY}`} fill="hsl(var(--muted))" fillOpacity="0.2" stroke="none" />

        <path
          d={pathD}
          fill={fullArcFill ? (isDayTime ? sunPathColor : moonPathColor) : "none"}
          stroke={!fullArcFill ? (isDayTime ? sunPathColor : moonPathColor) : "none"}
          strokeWidth={!fullArcFill ? arcStrokeWidth : 0}
          opacity="0.7"
        />

        <line x1={startXHorizonLeft} y1={centerY} x2={startXHorizonRight} y2={centerY} stroke={horizonColor} strokeWidth="1.5" />

        {isDayTime ? (
          <Sun x={iconX - animatedIconSize / 2} y={iconY - animatedIconSize / 2} width={animatedIconSize} height={animatedIconSize} color={sunPathColor} />
        ) : (
          <Moon x={iconX - animatedIconSize / 2} y={iconY - animatedIconSize / 2} width={animatedIconSize} height={animatedIconSize} color={moonPathColor} fill={moonPathColor} />
        )}

        <Sunrise
          x={centerX - staticIconSize / 2}
          y={sunriseIconActualY}
          width={staticIconSize} height={staticIconSize}
          color={sunriseIconColor} />
        <text
          x={centerX}
          y={sunriseTextActualY}
          dominantBaseline="hanging"
          fill={timeTextColor} fontSize={fontSize} fontFamily={fontFamily} fontWeight={fontWeight}
          textAnchor="middle"
        >
          {formatInTimeZone(new Date(next_rising), userTimezone, 'HH:mm')}
        </text>

        <Sunset
          x={centerX - staticIconSize / 2}
          y={sunsetIconActualY}
          width={staticIconSize} height={staticIconSize}
          color={sunsetIconColor} />
        <text
          x={centerX}
          y={sunsetTextActualY}
          dominantBaseline="hanging"
          fill={timeTextColor} fontSize={fontSize} fontFamily={fontFamily} fontWeight={fontWeight}
          textAnchor="middle"
        >
          {formatInTimeZone(new Date(next_setting), userTimezone, 'HH:mm')}
        </text>
      </svg>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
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
        "absolute group/widget", // Removed overflow-hidden
        // Editor Selection
        (isEditing && !isDimmed) ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow here
          animationClasses,
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-card'), // Moved visual styles here
          widget.noBorder ? 'border-transparent' : "border border-border shadow-sm rounded-lg"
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
