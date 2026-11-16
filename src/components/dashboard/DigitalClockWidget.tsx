
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import type React from 'react';
import { useState, useEffect } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import {
  DEFAULT_TRANSPARENT_BACKGROUND,
  DEFAULT_NO_BORDER,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface DigitalClockWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_SIZE_PX = 48;
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_TIMEZONE = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
const DEFAULT_SHOW_HOURS = true;
const DEFAULT_SHOW_MINUTES = true;
const DEFAULT_SHOW_SECONDS = false;
const DEFAULT_IS_24_HOUR = true;
const DEFAULT_SHOW_AM_PM = false; // This is explicitly for when 12-hour is chosen
const DEFAULT_TEXT_ALIGN = 'center' as WidgetConfig['textAlign'];


export const DigitalClockWidget: React.FC<DigitalClockWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const [currentTimeString, setCurrentTimeString] = useState('');

  const {
    fontFamily = DEFAULT_FONT_FAMILY,
    fontSize = DEFAULT_FONT_SIZE_PX,
    fontWeight = DEFAULT_FONT_WEIGHT,
    textColor = DEFAULT_TEXT_COLOR,
    timezone = DEFAULT_TIMEZONE,
    textAlign = DEFAULT_TEXT_ALIGN,
    timeFormat_showHours = DEFAULT_SHOW_HOURS,
    timeFormat_showMinutes = DEFAULT_SHOW_MINUTES,
    timeFormat_showSeconds = DEFAULT_SHOW_SECONDS,
    timeFormat_is24Hour = DEFAULT_IS_24_HOUR,
    timeFormat_showAmPm = DEFAULT_SHOW_AM_PM,
    transparentBackground = DEFAULT_TRANSPARENT_BACKGROUND,
    noBorder = DEFAULT_NO_BORDER,
  } = widget;

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const options: Intl.DateTimeFormatOptions = { timeZone: timezone };

      if (timeFormat_showHours) options.hour = 'numeric';
      if (timeFormat_showMinutes) options.minute = 'numeric';
      if (timeFormat_showSeconds) options.second = 'numeric';

      options.hour12 = !timeFormat_is24Hour;

      try {
        let formattedTime = now.toLocaleTimeString(undefined, options);

        if (!timeFormat_is24Hour) {
          if (timeFormat_showAmPm) {
            // Ensure AM/PM is uppercase regardless of locale default
            formattedTime = formattedTime.replace(/am/i, 'AM').replace(/pm/i, 'PM');
          } else {
            // Strip AM/PM if it shouldn't be shown
            formattedTime = formattedTime.replace(/\s*(AM|PM|am|pm)\s*$/i, '').trim();
          }
        }

        // If no parts are shown, display a placeholder
        if (!timeFormat_showHours && !timeFormat_showMinutes && !timeFormat_showSeconds) {
          formattedTime = isEditing ? "--:--" : "";
        }

        setCurrentTimeString(formattedTime);
      } catch (e) {
        console.error("Error formatting time for timezone:", timezone, e);
        setCurrentTimeString(isEditing ? "Invalid TZ" : "");
      }
    };

    updateClock(); // Initial update
    const intervalDuration = timeFormat_showSeconds ? 1000 : 60000;
    const intervalId = setInterval(updateClock, intervalDuration);

    return () => clearInterval(intervalId);
  }, [
    timezone,
    timeFormat_showHours,
    timeFormat_showMinutes,
    timeFormat_showSeconds,
    timeFormat_is24Hour,
    timeFormat_showAmPm,
    isEditing // Re-run if editing mode changes to update placeholder
  ]);

  const renderPreviewContent = () => {
    const currentTextAlign = textAlign || DEFAULT_TEXT_ALIGN;
    const textAlignClasses = cn({
      'justify-start text-left': currentTextAlign === 'left',
      'justify-center text-center': currentTextAlign === 'center',
      'justify-end text-right': currentTextAlign === 'right',
    });

    return (
      <div
        className={cn(
          "h-full w-full flex items-center p-2",
          textAlignClasses,
          isEditing && isDimmed && "opacity-50"
        )}
        style={{
          fontFamily: fontFamily,
          fontSize: `${fontSize}px`,
          fontWeight: fontWeight,
          color: textColor,
          lineHeight: 1,
        }}
        title={isEditing ? `Clock: ${timezone}` : currentTimeString}
      >
        <span className="truncate">
          {currentTimeString || (isEditing ? (timezone ? "00:00" : "Set TZ") : "")}
        </span>
      </div>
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
      onClick={!isEditing && widget.buttonActionType ? (e) => { e.preventDefault(); runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation }); } : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        // Editor Selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        isDimmed && "opacity-50" // Removed rounded-lg from outer (unless it clips selection border?)
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow-hidden
          animationClasses,
          // Widget Visuals
          transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-card shadow-sm'),
          noBorder ? 'border-transparent' : (isEditing ? "border-transparent" : (transparentBackground ? "border-transparent" : "border border-border")),
          !transparentBackground && !noBorder && "rounded-lg"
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
