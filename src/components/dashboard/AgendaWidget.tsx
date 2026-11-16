
'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { cn } from '@/lib/utils';
import { format, isToday, isValid } from 'date-fns';
import { GripVertical, AlertTriangle, Loader2 } from 'lucide-react';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface AgendaWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULTS = {
  headerText: 'Calendar Plan',
  upcomingEventsText: 'Upcoming Events',
  daysToFetch: 7,
  refreshIntervalMinutes: 15,
  eventTimeFormat: '', // Default to just time for today
  allDayEventTimeFormat: '', // Default to date for all-day or future
  headerTitleColor: '#FFFFFF',
  planBgColor1: '#3B5998',
  planBgColor2: '#8FBC8F',
  planTitleColor: '#FFFFFF',
  planDateColor: '#FFFFFF',
  eventsTitleColor: 'hsl(var(--muted-foreground))',
  eventTimeColor: 'hsl(var(--foreground))',
  eventSummaryColor: 'hsl(var(--muted-foreground))',
  eventHoverBgColor1: 'hsl(var(--accent))',
  eventHoverBgColor2: 'hsl(var(--accent))',
  eventHoverTextColor: 'hsl(var(--accent-foreground))',
  activeDotColor: 'hsl(var(--primary))',
  inactiveDotColor: 'hsl(var(--muted-foreground))',
  fontFamily: 'Inter',
  headerTitleFontSize: 20,
  headerTitleFontWeight: '700',
  planDateFontSize: 20,
  planDateFontWeight: '400',
  eventTimeFontSize: 14,
  eventTimeFontWeight: '400',
  eventSummaryFontSize: 12,
  eventSummaryFontWeight: '400',
  planTransparentBackground: false,
  planNoBorder: false,
  showHeaderText: true,
  showUpcomingEventsTitle: true,
  showTodaysDate: true,
};


export const AgendaWidget: React.FC<AgendaWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { haConnectionId, calendarEntityId, agendaDaysToFetch, agendaRefreshInterval } = widget;
  const { activeConnectionDetails, activeConnections, actions } = useHomeAssistant();
  const { fetchCalendarEventsForInstance } = actions;

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectionId = haConnectionId || activeConnectionDetails?.id;
  const connectionState = connectionId ? activeConnections.get(connectionId) : null;
  const calendarEvents = connectionId && calendarEntityId ? connectionState?.calendarEvents?.get(calendarEntityId) || [] : [];

  const daysToFetch = agendaDaysToFetch || DEFAULTS.daysToFetch;
  const refreshInterval = (agendaRefreshInterval || DEFAULTS.refreshIntervalMinutes) * 60 * 1000;

  const fetchEvents = useCallback(() => {
    if (isEditing || !connectionId || !calendarEntityId || !connectionState?.isConnected) return;
    setIsLoading(true);
    setError(null);

    const start = new Date();
    start.setHours(0, 0, 0, 0); // Start of today

    const end = new Date(start);
    end.setDate(start.getDate() + daysToFetch); // End of the fetch period

    fetchCalendarEventsForInstance(connectionId, calendarEntityId, start, end)
      .catch((err) => {
        setError((err as Error).message);
        console.error("Error fetching calendar events:", err);
      })
      .finally(() => setIsLoading(false));
  }, [isEditing, connectionId, calendarEntityId, connectionState?.isConnected, daysToFetch, fetchCalendarEventsForInstance]);

  useEffect(() => {
    fetchEvents(); // Fetch on mount/change
    const interval = setInterval(fetchEvents, refreshInterval);
    return () => clearInterval(interval);
  }, [fetchEvents, refreshInterval]);

  const sortedEvents = useMemo(() =>
    calendarEvents
      .map(event => {
        const startDateTime = event.start?.dateTime || event.start?.date;
        const start_time = startDateTime ? new Date(startDateTime).getTime() : 0;
        const allDay = !event.start?.dateTime;
        const endRaw = event.end?.dateTime || event.end?.date;
        // End fallback: 1h for timed events without one; HA all-day ends are
        // exclusive next-day dates, so the raw value already works as-is.
        const end_time = endRaw ? new Date(endRaw).getTime() : start_time + (allDay ? 24 : 1) * 3600e3;
        return { ...event, start_time, end_time, allDay };
      })
      .sort((a, b) => a.start_time - b.start_time),
    [calendarEvents]
  );

  // Timeline awareness (now line + past/current styling): tick every 30s so
  // statuses and the line move on their own. Only armed when a timeline
  // feature is actually enabled — the default agenda stays render-quiet.
  const timelineActive = !!widget.agendaShowNowLine
    || (widget.agendaPastStyle && widget.agendaPastStyle !== 'normal')
    || (widget.agendaCurrentStyle && widget.agendaCurrentStyle !== 'normal')
    || !!widget.agendaCurrentBadge;
  const [nowTs, setNowTs] = useState(() => Date.now());
  useEffect(() => {
    if (!timelineActive) return;
    setNowTs(Date.now());
    const iv = setInterval(() => setNowTs(Date.now()), 30000);
    return () => clearInterval(iv);
  }, [timelineActive]);

  const renderContent = () => {
    if (isEditing && !calendarEntityId) {
      return <div className="flex flex-col items-center justify-center h-full text-center text-xs p-2 text-amber-700"><AlertTriangle className="w-6 h-6 mb-1" />Select a Calendar entity in Properties.</div>
    }
    if (isLoading) {
      return <div className="flex flex-col items-center justify-center h-full text-center text-xs p-2"><Loader2 className="w-6 h-6 animate-spin" /></div>
    }
    if (error) {
      return <div className="flex flex-col items-center justify-center h-full text-center text-xs p-2 text-destructive"><AlertTriangle className="w-6 h-6 mb-1" />{error}</div>
    }

    const {
      headerText = DEFAULTS.headerText,
      upcomingEventsText = DEFAULTS.upcomingEventsText,
      eventTimeFormat = DEFAULTS.eventTimeFormat,
      allDayEventTimeFormat = DEFAULTS.allDayEventTimeFormat,
      headerTitleColor = DEFAULTS.headerTitleColor,
      planBgColor1 = DEFAULTS.planBgColor1,
      planBgColor2 = DEFAULTS.planBgColor2,
      planTitleColor = DEFAULTS.planTitleColor,
      planDateColor = DEFAULTS.planDateColor,
      planTransparentBackground = DEFAULTS.planTransparentBackground,
      planNoBorder = DEFAULTS.planNoBorder,
      eventsTitleColor = DEFAULTS.eventsTitleColor,
      eventTimeColor = DEFAULTS.eventTimeColor,
      eventSummaryColor = DEFAULTS.eventSummaryColor,
      eventHoverBgColor1 = DEFAULTS.eventHoverBgColor1,
      eventHoverBgColor2 = DEFAULTS.eventHoverBgColor2,
      eventHoverTextColor = DEFAULTS.eventHoverTextColor,
      activeDotColor = DEFAULTS.activeDotColor,
      inactiveDotColor = DEFAULTS.inactiveDotColor,
      headerTitleFontFamily = DEFAULTS.fontFamily,
      headerTitleFontSize = DEFAULTS.headerTitleFontSize,
      headerTitleFontWeight = DEFAULTS.headerTitleFontWeight,
      planDateFontFamily = DEFAULTS.fontFamily,
      planDateFontSize = DEFAULTS.planDateFontSize,
      planDateFontWeight = DEFAULTS.planDateFontWeight,
      eventTimeFontFamily = DEFAULTS.fontFamily,
      eventTimeFontSize = DEFAULTS.eventTimeFontSize,
      eventTimeFontWeight = DEFAULTS.eventTimeFontWeight,
      eventSummaryFontFamily = DEFAULTS.fontFamily,
      eventSummaryFontSize = DEFAULTS.eventSummaryFontSize,
      eventSummaryFontWeight = DEFAULTS.eventSummaryFontWeight,
      showHeaderText = DEFAULTS.showHeaderText,
      showUpcomingEventsTitle = DEFAULTS.showUpcomingEventsTitle,
      showTodaysDate = DEFAULTS.showTodaysDate,
    } = widget;

    const planDivStyle: React.CSSProperties = {
      color: '#fff',
    };
    if (planTransparentBackground) {
      planDivStyle.backgroundImage = 'none';
      planDivStyle.backgroundColor = 'transparent';
    } else {
      planDivStyle.backgroundImage = `linear-gradient(-222deg, ${planBgColor1}, ${planBgColor2})`;
    }

    return (
      <div className="p-5 h-full flex flex-col text-foreground">
        {showHeaderText && (
          <div className="pb-2 flex-shrink-0" style={{ borderBottom: '2px solid rgba(128, 128, 128, 0.2)' }}>
            <h1 className="font-bold" style={{ color: headerTitleColor, fontSize: `${headerTitleFontSize}px`, fontWeight: headerTitleFontWeight, fontFamily: headerTitleFontFamily }}>{headerText}</h1>
          </div>
        )}
        {showTodaysDate && (
          <div className="my-5 flex-shrink-0">
            <div className={cn("rounded-lg p-5 text-white", !planNoBorder && "shadow-lg")} style={planDivStyle}>
              <p style={{ color: planTitleColor }}>Today</p>
              <p className="my-2.5" style={{ color: planDateColor, fontSize: `${planDateFontSize}px`, fontFamily: planDateFontFamily, fontWeight: planDateFontWeight }}>{format(new Date(), 'do MMMM yyyy')}</p>
            </div>
          </div>
        )}
        <div className={cn("flex-grow flex flex-col min-h-0", !showTodaysDate && "mt-5")}>
          {showUpcomingEventsTitle && (
            <p className="text-sm flex-shrink-0" style={{ color: eventsTitleColor }}>{upcomingEventsText}</p>
          )}
          <div className="overflow-y-auto mt-2 pr-2">
            {sortedEvents.length > 0 ? (() => {
              const pastStyle = widget.agendaPastStyle || 'normal';
              const currentStyle = widget.agendaCurrentStyle || 'normal';
              const currentColor = widget.agendaCurrentColor || 'hsl(var(--primary))';
              const nowLineColor = widget.agendaNowLineColor || '#ef4444';
              const pastOpacity = Math.min(100, Math.max(10, widget.agendaPastOpacity ?? 45)) / 100;

              // The "you are here" divider goes before the first event that
              // starts after now (or at the very end when everything started).
              let nowLineIndex = -1;
              if (widget.agendaShowNowLine) {
                nowLineIndex = sortedEvents.findIndex(ev => ev.start_time > nowTs);
                if (nowLineIndex === -1) nowLineIndex = sortedEvents.length;
              }
              const nowLine = (
                <div key="agenda-now-line" className="my-1.5 flex select-none items-center gap-2" aria-hidden>
                  <div className="h-px flex-1" style={{ backgroundColor: nowLineColor }} />
                  {widget.agendaNowLineShowTime !== false && (
                    <span style={{ color: nowLineColor, fontSize: 10, fontWeight: 700, letterSpacing: 0.5 }}>
                      {format(new Date(nowTs), 'p')}
                    </span>
                  )}
                  <div className="h-px flex-1" style={{ backgroundColor: nowLineColor }} />
                </div>
              );

              const rows: React.ReactNode[] = [];
              sortedEvents.forEach((event, index) => {
                if (widget.agendaShowNowLine && index === nowLineIndex) rows.push(nowLine);

                const eventDate = new Date(event.start_time);
                if (!isValid(eventDate)) {
                  rows.push(<div key={`${event.summary}-${index}`} className="text-xs text-destructive">Invalid event date</div>);
                  return;
                }
                const status: 'past' | 'current' | 'future' = !timelineActive ? 'future'
                  : event.end_time <= nowTs ? 'past'
                  : event.start_time <= nowTs ? 'current'
                  : 'future';
                if (status === 'past' && pastStyle === 'hide') return;

                const isEventToday = isToday(eventDate);

                let timeFormatString: string;
                if (event.start.dateTime) { // Timed event
                  timeFormatString = eventTimeFormat || (isEventToday ? 'p' : 'MMM d, p');
                } else { // All-day event
                  timeFormatString = allDayEventTimeFormat || (isEventToday ? "'All Day'" : 'MMM d');
                }

                let formattedTime: string;
                try {
                  formattedTime = format(eventDate, timeFormatString);
                } catch (e) {
                  console.error(`Error formatting date for event:`, event, e);
                  formattedTime = "Invalid Date";
                }

                const isPastDim = status === 'past' && (pastStyle === 'dim' || pastStyle === 'dimStrike');
                const isStruck = status === 'past' && (pastStyle === 'strike' || pastStyle === 'dimStrike');
                const rowExtra: React.CSSProperties = {
                  ...(isPastDim ? { opacity: pastOpacity } : {}),
                  ...(status === 'current' && currentStyle === 'tint'
                    ? { backgroundColor: `color-mix(in srgb, ${currentColor} 18%, transparent)` } : {}),
                  ...(status === 'current' && currentStyle === 'outline'
                    ? { border: `1px solid ${currentColor}` } : {}),
                };
                const dotColor = status === 'current' ? currentColor
                  : status === 'past' && pastStyle !== 'normal' ? inactiveDotColor
                  : isEventToday ? activeDotColor : inactiveDotColor;
                const strikeStyle: React.CSSProperties = isStruck ? { textDecoration: 'line-through' } : {};

                rows.push(
                  <div key={`${event.summary}-${index}`} className="my-3 p-1.5 rounded-md cursor-pointer group hover:shadow-lg transition-all"
                    style={{ '--hover-bg': `linear-gradient(-222deg, ${eventHoverBgColor1}, ${eventHoverBgColor2})`, '--hover-text': eventHoverTextColor, ...rowExtra } as React.CSSProperties}
                    onMouseOver={(e) => {
                      const target = e.currentTarget;
                      const hoverBg = target.style.getPropertyValue('--hover-bg');
                      target.style.backgroundImage = hoverBg;
                      target.querySelectorAll('[data-hover-text]').forEach(el => ((el as HTMLElement).style.color = target.style.getPropertyValue('--hover-text')));
                    }}
                    onMouseOut={(e) => {
                      const target = e.currentTarget;
                      target.style.backgroundImage = '';
                      target.querySelectorAll('[data-hover-text]').forEach(el => ((el as HTMLElement).style.color = ''));
                    }}
                  >
                    <div className="flex items-center">
                      <div className={cn("w-2.5 h-2.5 rounded-full group-hover:bg-white", status === 'current' && 'animate-pulse')} style={{ backgroundColor: dotColor }} />
                      <div data-hover-text className="ml-2.5 transition-colors" style={{ color: eventTimeColor, fontSize: `${eventTimeFontSize}px`, fontFamily: eventTimeFontFamily, fontWeight: eventTimeFontWeight, ...strikeStyle }}>
                        {formattedTime}
                      </div>
                      {status === 'current' && widget.agendaCurrentBadge && (
                        <span className="ml-2 shrink-0" style={{ backgroundColor: currentColor, color: '#fff', fontSize: 9, fontWeight: 700, borderRadius: 999, padding: '1px 6px', letterSpacing: 0.5 }}>NOW</span>
                      )}
                    </div>
                    <div data-hover-text className="ml-7 transition-colors" style={{ color: eventSummaryColor, fontSize: `${eventSummaryFontSize}px`, fontFamily: eventSummaryFontFamily, fontWeight: eventSummaryFontWeight, ...strikeStyle }}>
                      {event.summary}
                    </div>
                  </div>
                );
              });
              if (widget.agendaShowNowLine && nowLineIndex === sortedEvents.length) rows.push(nowLine);
              return rows;
            })() : (
              <p className="text-xs text-center py-4" style={{ color: eventsTitleColor }}>No upcoming events in the next {daysToFetch} days.</p>
            )}
          </div>
        </div>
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
      className={cn(
        "absolute group/widget", // Removed overflow-hidden, bg-card, border logic
        // Editor Selection Border
        (isEditing && !isDimmed) ? "border-dashed border-primary" : "border-transparent",
        isDimmed && "opacity-50"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden rounded-lg",
          animationClasses,
          // A drop shadow around a TRANSPARENT box silhouettes the invisible
          // rounded frame (dark smudges at the corners) — only shadow a
          // visible card.
          !widget.transparentBackground && !widget.noBorder && "shadow-md",
          widget.transparentBackground ? "bg-transparent" : "bg-card", // Moved bg logic here
          widget.noBorder ? 'border-transparent' : "border border-border" // Moved border logic here (except editor selection)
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

export default AgendaWidget;
