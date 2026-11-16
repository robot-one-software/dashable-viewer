
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { getDaysInMonth, startOfMonth, getDay, format } from 'date-fns';
import { GripVertical } from 'lucide-react';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface CalendarWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULTS = {
  SHOW_MONTH: true,
  SHOW_DAY_HEADERS: true,
  MONTH_FONT_FAMILY: 'Inter',
  MONTH_FONT_SIZE: 20,
  MONTH_FONT_WEIGHT: '600',
  MONTH_COLOR: 'hsl(var(--foreground))',
  DAY_HEADER_FONT_FAMILY: 'Inter',
  DAY_HEADER_FONT_SIZE: 12,
  DAY_HEADER_FONT_WEIGHT: '500',
  DAY_HEADER_COLOR: 'hsl(var(--muted-foreground))',
  DAY_NUMBER_FONT_FAMILY: 'Inter',
  DAY_NUMBER_FONT_SIZE: 14,
  DAY_NUMBER_FONT_WEIGHT: '400',
  DAY_NUMBER_COLOR: 'hsl(var(--foreground))',
  CURRENT_DAY_BG_COLOR: 'hsl(var(--primary))',
  CURRENT_DAY_TEXT_COLOR: 'hsl(var(--primary-foreground))',
};

export const CalendarWidget: React.FC<CalendarWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const {
    showMonth = DEFAULTS.SHOW_MONTH,
    showDayHeaders = DEFAULTS.SHOW_DAY_HEADERS,
    monthFontFamily = DEFAULTS.MONTH_FONT_FAMILY,
    monthFontSize = DEFAULTS.MONTH_FONT_SIZE,
    monthFontWeight = DEFAULTS.MONTH_FONT_WEIGHT,
    monthColor = DEFAULTS.MONTH_COLOR,
    dayHeaderFontFamily = DEFAULTS.DAY_HEADER_FONT_FAMILY,
    dayHeaderFontSize = DEFAULTS.DAY_HEADER_FONT_SIZE,
    dayHeaderFontWeight = DEFAULTS.DAY_HEADER_FONT_WEIGHT,
    dayHeaderColor = DEFAULTS.DAY_HEADER_COLOR,
    dayNumberFontFamily = DEFAULTS.DAY_NUMBER_FONT_FAMILY,
    dayNumberFontSize = DEFAULTS.DAY_NUMBER_FONT_SIZE,
    dayNumberFontWeight = DEFAULTS.DAY_NUMBER_FONT_WEIGHT,
    dayNumberColor = DEFAULTS.DAY_NUMBER_COLOR,
    currentDayBackgroundColor = DEFAULTS.CURRENT_DAY_BG_COLOR,
    currentDayTextColor = DEFAULTS.CURRENT_DAY_TEXT_COLOR,
  } = widget;

  const today = new Date();
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();
  const currentDate = today.getDate();

  const calendarGrid = useMemo(() => {
    const firstDayOfMonth = getDay(startOfMonth(today)); // Sunday is 0
    const daysInMonth = getDaysInMonth(today);
    const grid: (number | null)[] = [];

    // Add padding for previous month's days
    for (let i = 0; i < firstDayOfMonth; i++) {
      grid.push(null);
    }

    // Add days of the current month
    for (let i = 1; i <= daysInMonth; i++) {
      grid.push(i);
    }
    return grid;
  }, [currentMonth, currentYear]);

  const renderContent = () => (
    <div className={cn("w-full h-full p-4 flex flex-col", isEditing && isDimmed && "opacity-50")}>
      {showMonth && (
        <h2
          className="text-center mb-4"
          style={{
            fontFamily: monthFontFamily,
            fontSize: `${monthFontSize}px`,
            fontWeight: monthFontWeight,
            color: monthColor,
          }}
        >
          {format(today, 'MMMM yyyy')}
        </h2>
      )}

      {showDayHeaders && (
        <div className="grid grid-cols-7 text-center mb-2">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
            <div
              key={index}
              className="text-xs"
              style={{
                fontFamily: dayHeaderFontFamily,
                fontSize: `${dayHeaderFontSize}px`,
                fontWeight: dayHeaderFontWeight,
                color: dayHeaderColor,
              }}
            >
              {day}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-7 gap-1 flex-grow">
        {calendarGrid.map((day, index) => (
          <div
            key={index}
            className="flex items-center justify-center aspect-square"
          >
            {day && (
              <div
                className={cn(
                  "flex items-center justify-center w-full h-full rounded-full",
                  day === currentDate && "is-today"
                )}
                style={{
                  fontFamily: dayNumberFontFamily,
                  fontSize: `${dayNumberFontSize}px`,
                  fontWeight: dayNumberFontWeight,
                  color: day === currentDate ? currentDayTextColor : dayNumberColor,
                  backgroundColor: day === currentDate ? currentDayBackgroundColor : 'transparent',
                }}
              >
                {day}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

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
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : widget.backgroundColor,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing && widget.buttonActionType ? (e) => { e.preventDefault(); runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation }); } : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        // The editor must draw what the live view and HA panel draw. The old
        // edit branch set a dashed style with NO width, so the editor showed
        // no border while every live surface drew one.
        widget.noBorder ? "border-transparent" : "border border-border",
        // A drop shadow around a transparent box silhouettes the invisible
        // frame (dark corner smudges) — only shadow a visible card.
        !widget.noBorder && !widget.transparentBackground && "shadow-sm",
      )}
      style={widgetContainerStyles}
    >
      <div className={cn("w-full h-full", animationClasses)} style={animationStyles}>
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
