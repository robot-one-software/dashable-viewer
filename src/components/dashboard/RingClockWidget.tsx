

'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { WidgetConfig, HACallServiceMessage } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { format } from 'date-fns';
import {
  DEFAULT_RING_CLOCK_ON_TEXT_COLOR,
  DEFAULT_RING_CLOCK_ON_TEXT_SHADOW,
  DEFAULT_RING_CLOCK_OFF_TEXT_COLOR,
  DEFAULT_RING_CLOCK_OFF_TEXT_SHADOW,
  DEFAULT_RING_COLOR,
  DEFAULT_ACTIVE_RING_COLOR,
  DEFAULT_RING_CLOCK_GLOW_COLOR,
  DEFAULT_RING_CLOCK_SHOW_DATE,
  DEFAULT_RING_CLOCK_DAY_OF_WEEK_FORMAT,
  DEFAULT_RING_CLOCK_MONTH_FORMAT,
  DEFAULT_RING_CLOCK_DAY_OF_MONTH_FORMAT,
  DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_FAMILY,
  DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_SIZE,
  DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_WEIGHT,
  DEFAULT_RING_CLOCK_DAY_OF_WEEK_COLOR,
  DEFAULT_RING_CLOCK_MONTH_FONT_FAMILY,
  DEFAULT_RING_CLOCK_MONTH_FONT_SIZE,
  DEFAULT_RING_CLOCK_MONTH_FONT_WEIGHT,
  DEFAULT_RING_CLOCK_MONTH_COLOR,
  DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_FAMILY,
  DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_SIZE,
  DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_WEIGHT,
  DEFAULT_RING_CLOCK_DAY_OF_MONTH_COLOR,
  getNestedValueFromPath,
  evaluateCondition,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';

interface RingClockWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

export const RingClockWidget: React.FC<RingClockWidgetProps> = ({ widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation }) => {
  const [time, setTime] = useState(new Date());

  const { dashboardConfig, updateWidget: updateTargetWidget, selectedWidgetIds } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, { x: number; y: number; width: number; height: number; }>>({});
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  useEffect(() => {
    if (isEditing) return;
    const timerId = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timerId);
  }, [isEditing]);

  const { finalIsOn, shouldHide } = useMemo(() => {
    const { ringClockDefaultState, conditionalStylingEnabled, conditionalStylingConfigs } = widget;
    let isOn = ringClockDefaultState === 'on';
    let hide = false;

    if (conditionalStylingEnabled && conditionalStylingConfigs) {
      const connId = widget.haConnectionId || activeConnectionDetails?.id;
      const entities = connId ? entitiesByConnection.get(connId) || {} : {};

      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win for shared keys.
      for (const condition of conditionalStylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = entities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath || 'state');
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
              if (condition.hideWidget) {
                hide = true;
              }
              if (condition.ringClockOnOffState === 'on') {
                isOn = true;
              } else if (condition.ringClockOnOffState === 'off') {
                isOn = false;
              }
            }
          }
        }
      }
    }
    return { finalIsOn: isOn, shouldHide: hide };
  }, [widget, entitiesByConnection, activeConnectionDetails]);

  const handleClick = useCallback(async () => {
    if (isEditing || !widget.buttonActionType) return;

    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) {
        targetUrl += '?fullscreen=true';
      }
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      if (!widget.actionTargetWidgetId || dashboardConfig?.widgets === undefined) return;
      const targetWidget = dashboardConfig.widgets.find(w => w.id === widget.actionTargetWidgetId);
      if (!targetWidget) return;

      const originalState = toggledWidgetOriginalStates[targetWidget.id];
      if (originalState) {
        updateTargetWidget(targetWidget.id, originalState);
        setToggledWidgetOriginalStates(prev => {
          const newState = { ...prev };
          delete newState[targetWidget.id];
          return newState;
        });
      } else {
        const currentProps = { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height };
        setToggledWidgetOriginalStates(prev => ({ ...prev, [targetWidget.id!]: currentProps }));
        const toggledProps: Partial<WidgetConfig> = {};
        if (widget.actionToggledX !== undefined) toggledProps.x = widget.actionToggledX;
        if (widget.actionToggledY !== undefined) toggledProps.y = widget.actionToggledY;
        if (widget.actionToggledWidth !== undefined) toggledProps.width = widget.actionToggledWidth;
        if (widget.actionToggledHeight !== undefined) toggledProps.height = widget.actionToggledHeight;
        if (Object.keys(toggledProps).length > 0) {
          updateTargetWidget(targetWidget.id, toggledProps);
        }
      }
    } else if (widget.buttonActionType === 'serviceCall') {
      const connectionIdToUse = widget.haConnectionId || null;
      if (!widget.serviceDomain || !widget.serviceName) return;

      let parsedServiceData;
      if (widget.serviceData) { try { parsedServiceData = JSON.parse(widget.serviceData); } catch (e) { console.error("Invalid JSON in serviceData:", e); return; } }

      const target: HACallServiceMessage['target'] = {};
      if (widget.entityId) target.entity_id = widget.entityId;

      try {
        await callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined);
      } catch (error) {
        console.error(`Error calling service ${widget.serviceDomain}.${widget.serviceName}:`, error);
      }
    }
  }, [isEditing, widget, callService, onInitiateNavigation, dashboardConfig, updateTargetWidget, toggledWidgetOriginalStates]);

  if (shouldHide && !isEditing) {
    return null;
  }

  const {
    ringClockShowDate = DEFAULT_RING_CLOCK_SHOW_DATE,
    ringClockDayOfWeekFormat = DEFAULT_RING_CLOCK_DAY_OF_WEEK_FORMAT,
    ringClockMonthFormat = DEFAULT_RING_CLOCK_MONTH_FORMAT,
    ringClockDayOfMonthFormat = DEFAULT_RING_CLOCK_DAY_OF_MONTH_FORMAT,
    ringClockDayOfWeekFontFamily = DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_FAMILY,
    ringClockDayOfWeekFontSize = DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_SIZE,
    ringClockDayOfWeekFontWeight = DEFAULT_RING_CLOCK_DAY_OF_WEEK_FONT_WEIGHT,
    ringClockDayOfWeekColor = DEFAULT_RING_CLOCK_DAY_OF_WEEK_COLOR,
    ringClockMonthFontFamily = DEFAULT_RING_CLOCK_MONTH_FONT_FAMILY,
    ringClockMonthFontSize = DEFAULT_RING_CLOCK_MONTH_FONT_SIZE,
    ringClockMonthFontWeight = DEFAULT_RING_CLOCK_MONTH_FONT_WEIGHT,
    ringClockMonthColor = DEFAULT_RING_CLOCK_MONTH_COLOR,
    ringClockDayOfMonthFontFamily = DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_FAMILY,
    ringClockDayOfMonthFontSize = DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_SIZE,
    ringClockDayOfMonthFontWeight = DEFAULT_RING_CLOCK_DAY_OF_MONTH_FONT_WEIGHT,
    ringClockDayOfMonthColor = DEFAULT_RING_CLOCK_DAY_OF_MONTH_COLOR,
    ringColor = DEFAULT_RING_COLOR,
    activeRingColor = DEFAULT_ACTIVE_RING_COLOR,
    ringClockGlowColor = DEFAULT_RING_CLOCK_GLOW_COLOR,
  } = widget;

  const secondsDeg = -((time.getSeconds() % 60) * 6);
  const minutesDeg = -((time.getMinutes() % 60) * 6);
  const hoursDeg = -((time.getHours() % 24) * 15);

  const renderRing = (count: number, rotation: number, activeIndex: number, radius: number) => {
    const items = Array.from({ length: count }, (_, i) => i);
    const itemRotationDeg = 360 / count;

    return (
      <ul style={{
        position: 'absolute', margin: 0, padding: 0, top: '50%', left: '50%',
        width: '20px', height: '20px', listStyle: 'none', marginTop: '-10px',
        marginLeft: '-10px', transition: 'all .5s cubic-bezier(0.5, -0.5, 0.500, 1.5)',
        transform: `rotateZ(${rotation}deg)`
      }}>
        {items.map(i => {
          const D = i < 10 ? '0' + i : String(i);
          const isActive = i === activeIndex;
          return (
            <li
              key={i}
              style={{
                position: 'absolute', width: '20px', height: '20px',
                lineHeight: '20px', textAlign: 'right', transformOrigin: '50%',
                transition: 'all .25s linear .25s',
                transform: `rotateZ(${itemRotationDeg * i}deg) translateX(${radius}px)`,
                color: isActive ? activeRingColor : ringColor,
                opacity: isActive ? 1 : 0.8,
                fontWeight: isActive ? 700 : 400,
                fontSize: isActive ? '18px' : '1em',
              }}
            >
              {D}
            </li>
          );
        })}
      </ul>
    );
  };

  const clockDivStyle: React.CSSProperties = {
    position: 'absolute', top: '50%', left: '50%', width: '460px', height: '460px',
    borderRadius: '50%', transform: 'translate(-50%, -50%)', zIndex: 1,
  };

  const baseSize = Math.min(widget.width, widget.height);
  const scaleFactor = baseSize / 500;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`, top: `${widget.y}px`,
    width: `${widget.width}px`, height: `${widget.height}px`,
    fontFamily: "'PT Mono', monospace",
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

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={handleClick}
      className={cn("absolute group/widget overflow-hidden", isDimmed && "opacity-50", !isEditing && widget.buttonActionType && "cursor-pointer")}
      style={widgetContainerStyles}
    >
      <div
        className={cn("w-full h-full relative", animationClasses)}
        style={{ ...animationStyles, transform: `scale(${scaleFactor})` }}
      >
        <div id="clock" style={clockDivStyle}>
          {renderRing(60, secondsDeg, time.getSeconds(), 200)}
          {renderRing(60, minutesDeg, time.getMinutes(), 170)}
          {renderRing(24, hoursDeg, time.getHours(), 140)}
        </div>

        {ringClockShowDate && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-10 text-center">
            <span style={{
              fontFamily: ringClockDayOfWeekFontFamily,
              fontSize: `${ringClockDayOfWeekFontSize}px`,
              fontWeight: ringClockDayOfWeekFontWeight,
              color: ringClockDayOfWeekColor,
              lineHeight: 1.1,
            }}>
              {format(time, ringClockDayOfWeekFormat)}
            </span>
            <span style={{
              fontFamily: ringClockMonthFontFamily,
              fontSize: `${ringClockMonthFontSize}px`,
              fontWeight: ringClockMonthFontWeight,
              color: ringClockMonthColor,
              lineHeight: 1.1,
            }}>
              {format(time, ringClockMonthFormat)}
            </span>
            <span style={{
              fontFamily: ringClockDayOfMonthFontFamily,
              fontSize: `${ringClockDayOfMonthFontSize}px`,
              fontWeight: ringClockDayOfMonthFontWeight,
              color: ringClockDayOfMonthColor,
              lineHeight: 1.1,
            }}>
              {format(time, ringClockDayOfMonthFormat)}
            </span>
          </div>
        )}
      </div>
      {(shouldHide && isEditing) && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default RingClockWidget;
