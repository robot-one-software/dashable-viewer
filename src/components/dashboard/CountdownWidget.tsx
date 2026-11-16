

'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage, DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { differenceInYears, differenceInMonths, differenceInDays, differenceInHours, differenceInMinutes, differenceInSeconds } from 'date-fns';
import { useDashboardStore } from '@/stores/dashboardStore';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_VERTICAL_ALIGN, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { runActionSequence } from '@/lib/widgetActions';
import { GripVertical } from 'lucide-react';

interface CountdownWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULT_FONT_SIZE_PX = 24;
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_WEIGHT = '600';
const DEFAULT_TEXT_ALIGN = 'center' as WidgetConfig['textAlign'];
const DEFAULT_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_UNITS: Array<'years' | 'months' | 'days' | 'hours' | 'minutes' | 'seconds'> = ['days', 'hours', 'minutes', 'seconds'];
const DEFAULT_COMPLETION_MESSAGE = "Time's up!";
const DEFAULT_MODE = 'countdown';

export const CountdownWidget: React.FC<CountdownWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const [displayParts, setDisplayParts] = useState<React.ReactNode[]>([]);
  const [hasActionFired, setHasActionFired] = useState(false);
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  // "Start a Countdown" action trigger: counts down `seconds` from the moment
  // the command fired. Overrides the configured data source while running.
  const countdownCmd = useDashboardStore(s => s.countdownCommands.get(widget.id));
  const [triggeredTarget, setTriggeredTarget] = useState<number | null>(null);
  const consumedNonceRef = useRef(0);
  useEffect(() => {
    if (!countdownCmd || countdownCmd.nonce === consumedNonceRef.current) return;
    consumedNonceRef.current = countdownCmd.nonce;
    setTriggeredTarget(countdownCmd.at + countdownCmd.seconds * 1000);
    setHasActionFired(false);
  }, [countdownCmd]);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  const computedStyles = useMemo(() => {
    const defaults = {
      textColor: widget.textColor || DEFAULT_TEXT_COLOR,
      backgroundColor: widget.backgroundColor,
      fontFamily: widget.fontFamily ?? DEFAULT_FONT_FAMILY,
      fontSize: widget.fontSize ?? DEFAULT_FONT_SIZE_PX,
      fontWeight: widget.fontWeight ?? DEFAULT_FONT_WEIGHT,
      textAlign: widget.textAlign ?? DEFAULT_TEXT_ALIGN,
      verticalAlign: widget.verticalAlign ?? DEFAULT_VERTICAL_ALIGN,
    };

    let computedResult = { ...defaults };

    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs) {
      const now = new Date();

      let targetTime: Date | null = null;
      if (widget.countdownDataSourceType === 'entity' && entity) {
        const entityValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
        if (entityValue) {
          const parsedDate = new Date(entityValue);
          if (!isNaN(parsedDate.getTime())) {
            targetTime = parsedDate;
          }
        }
      } else {
        targetTime = widget.countdownTarget ? new Date(widget.countdownTarget) : null;
      }

      if (targetTime) {
        const diffSeconds = (targetTime.getTime() - now.getTime()) / 1000;

        // Apply EVERY matching condition (not just the first) so different
        // conditions can stack; later matching conditions win per key.
        for (const condition of widget.conditionalStylingConfigs) {
          if (condition.attributePath === 'time_remaining_seconds') {
            if (evaluateCondition(diffSeconds, condition.operator, condition.value)) {
              computedResult = {
                ...computedResult,
                textColor: condition.textColor ?? computedResult.textColor,
                backgroundColor: condition.backgroundColor ?? computedResult.backgroundColor,
                fontFamily: condition.fontFamily ?? computedResult.fontFamily,
                fontSize: condition.fontSize ?? computedResult.fontSize,
                fontWeight: condition.fontWeight ?? computedResult.fontWeight,
                textAlign: condition.textAlign ?? computedResult.textAlign,
                verticalAlign: condition.verticalAlign ?? computedResult.verticalAlign,
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, entity, entitiesByConnection, activeConnectionDetails]);

  // This effect resets the action-fired flag whenever the target date changes.
  useEffect(() => {
    setHasActionFired(false);
  }, [widget.countdownTarget, widget.entityId, widget.valueAttributePath, widget.countdownDataSourceType]);

  useEffect(() => {
    const unitsToDisplay = widget.countdownUnits || DEFAULT_UNITS;
    const updateInterval = (unitsToDisplay as string[]).includes('milliseconds') ? 47 : 1000; // ~21fps for ms, 1fps otherwise

    const tick = () => {
      const now = new Date();
      let targetTime: Date | null = null;
      let error: string | null = null;

      if (triggeredTarget !== null) {
        targetTime = new Date(triggeredTarget);
      } else if (widget.countdownDataSourceType === 'triggered') {
        // Blank while idle in view mode (only the editor labels it so it can
        // be found on the canvas).
        setDisplayParts(isEditing ? [<span key="idle">Triggered countdown</span>] : []);
        return;
      } else if (widget.countdownDataSourceType === 'entity' && entity) {
        const entityValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
        if (entityValue) {
          const parsedDate = new Date(entityValue);
          if (!isNaN(parsedDate.getTime())) {
            targetTime = parsedDate;
          } else {
            error = 'Invalid Date from Entity';
          }
        } else {
          error = 'Entity state is empty';
        }
      } else if (widget.countdownDataSourceType !== 'entity') {
        targetTime = widget.countdownTarget ? new Date(widget.countdownTarget) : null;
      }

      if (error) {
        setDisplayParts([<span key="error">{error}</span>]);
        return;
      }

      if (!targetTime) {
        setDisplayParts([<span key="setup">Set Target</span>]);
        return;
      }

      const mode = triggeredTarget !== null ? 'countdown' : (widget.countdownMode || DEFAULT_MODE);
      let diff = targetTime.getTime() - now.getTime();
      if (mode === 'countup') {
        diff = -diff;
      }

      const isCompleted = diff <= 0;

      if (isCompleted) {
        setDisplayParts(widget.countdownCompletionBlank ? [] : [<span key="complete">{widget.countdownCompletionMessage || DEFAULT_COMPLETION_MESSAGE}</span>]);
        if (!hasActionFired && !isEditing) {
          const { countdownCompletionAction, countdownCompletionServiceDomain, countdownCompletionServiceName, countdownCompletionServiceData, countdownCompletionTargetDashboardId } = widget;
          if (widget.countdownCompletionActions?.length) {
            // Full multi-step sequence — same machinery as buttons/keypad.
            runActionSequence(`${widget.id}:countdown`, widget.countdownCompletionActions, {
              callService,
              defaultConnectionId: widget.haConnectionId || null,
              onInitiateNavigation,
            });
          } else if (countdownCompletionAction === 'serviceCall' && countdownCompletionServiceDomain && countdownCompletionServiceName) {
            let serviceData;
            try { serviceData = countdownCompletionServiceData ? JSON.parse(countdownCompletionServiceData) : undefined; } catch (e) { console.error("Invalid service data JSON", e); }
            callService(widget.haConnectionId || null, countdownCompletionServiceDomain, countdownCompletionServiceName, serviceData);
          } else if (countdownCompletionAction === 'navigateToDashboard' && countdownCompletionTargetDashboardId && onInitiateNavigation) {
            onInitiateNavigation(`/dashboard/${countdownCompletionTargetDashboardId}`);
          }
          setHasActionFired(true);
        }
        // Triggered run, auto-hide ON: keep the completion message up for 3s,
        // then hide the widget and end the run. With auto-hide OFF the run is
        // left in place so the completion message persists until the next
        // trigger — never reverting to the blank/idle state on its own.
        if (triggeredTarget !== null && widget.countdownTriggeredAutoHide !== false && !isEditing
            && now.getTime() - triggeredTarget > 3000) {
          setTriggeredTarget(null);
          useDashboardStore.getState().applyVisibilityAction(widget.id, 'hide');
        }
      } else {
        if (hasActionFired) {
          setHasActionFired(false);
        }

        if (unitsToDisplay.length === 1) {
          const unit = unitsToDisplay[0];
          let total = 0;
          let suffix = '';
          const targetDate = new Date(targetTime); // Ensure it's a Date object
          const nowDate = new Date(now);

          switch (unit) {
            case 'years': total = differenceInYears(targetDate, nowDate); suffix = widget.yearsSuffix ?? ' years'; break;
            case 'months': total = differenceInMonths(targetDate, nowDate); suffix = widget.monthsSuffix ?? ' months'; break;
            case 'days': total = differenceInDays(targetDate, nowDate); suffix = widget.daysSuffix ?? ' days'; break;
            case 'hours': total = differenceInHours(targetDate, nowDate); suffix = widget.hoursSuffix ?? ' hours'; break;
            case 'minutes': total = differenceInMinutes(targetDate, nowDate); suffix = widget.minutesSuffix ?? ' minutes'; break;
            case 'seconds': total = differenceInSeconds(targetDate, nowDate); suffix = widget.secondsSuffix ?? ' seconds'; break;
            case 'milliseconds': total = diff; suffix = widget.millisecondsSuffix ?? ' ms'; break;
          }
          if (mode === 'countup') total = -total;
          const displayValue = Math.abs(total).toLocaleString();
          setDisplayParts([<span key={unit}>{displayValue}{suffix}</span>]);
        } else {
          const parts: React.ReactNode[] = [];
          const unitsSet = new Set(unitsToDisplay);
          let tempRemainingMs = Math.abs(diff);

          if (unitsSet.has('years')) {
            const years = Math.floor(tempRemainingMs / (365.25 * 24 * 60 * 60 * 1000));
            parts.push(<span key="years" style={{ display: 'inline-block', width: widget.yearsWidth ? `${widget.yearsWidth}px` : 'auto' }}>{years}{widget.yearsSuffix ?? ' years'}</span>);
            tempRemainingMs %= (365.25 * 24 * 60 * 60 * 1000);
          }

          if (unitsSet.has('months')) {
            const months = Math.floor(tempRemainingMs / (30.4375 * 24 * 60 * 60 * 1000));
            parts.push(<span key="months" style={{ display: 'inline-block', width: widget.monthsWidth ? `${widget.monthsWidth}px` : 'auto' }}>{months}{widget.monthsSuffix ?? ' months'}</span>);
            tempRemainingMs %= (30.4375 * 24 * 60 * 60 * 1000);
          }

          if (unitsSet.has('days')) {
            const days = Math.floor(tempRemainingMs / (24 * 60 * 60 * 1000));
            parts.push(<span key="days" style={{ display: 'inline-block', width: widget.daysWidth ? `${widget.daysWidth}px` : 'auto' }}>{days}{widget.daysSuffix ?? ' days'}</span>);
            tempRemainingMs %= (24 * 60 * 60 * 1000);
          }

          if (unitsSet.has('hours')) {
            const hours = Math.floor(tempRemainingMs / (60 * 60 * 1000));
            parts.push(<span key="hours" style={{ display: 'inline-block', width: widget.hoursWidth ? `${widget.hoursWidth}px` : 'auto' }}>{hours}{widget.hoursSuffix ?? ' hours'}</span>);
            tempRemainingMs %= (60 * 60 * 1000);
          }

          if (unitsSet.has('minutes')) {
            const minutes = Math.floor(tempRemainingMs / (60 * 1000));
            parts.push(<span key="minutes" style={{ display: 'inline-block', width: widget.minutesWidth ? `${widget.minutesWidth}px` : 'auto' }}>{String(minutes).padStart(2, '0')}{widget.minutesSuffix ?? ' minutes'}</span>);
            tempRemainingMs %= (60 * 1000);
          }

          if (unitsSet.has('seconds')) {
            const seconds = Math.floor(tempRemainingMs / 1000);
            parts.push(<span key="seconds" style={{ display: 'inline-block', width: widget.secondsWidth ? `${widget.secondsWidth}px` : 'auto' }}>{String(seconds).padStart(2, '0')}{widget.secondsSuffix ?? ' seconds'}</span>);
            tempRemainingMs %= 1000;
          }

          if (unitsSet.has('milliseconds')) {
            const milliseconds = Math.floor(tempRemainingMs);
            parts.push(<span key="milliseconds" style={{ display: 'inline-block', width: widget.millisecondsWidth ? `${widget.millisecondsWidth}px` : 'auto' }}>{String(milliseconds).padStart(3, '0')}{widget.millisecondsSuffix ?? ' ms'}</span>);
          }

          setDisplayParts(parts);
        }
      }
    };
    tick(); // paint immediately — a 1s "Initializing…" flash otherwise
    const timerId = setInterval(tick, updateInterval);

    return () => clearInterval(timerId);
  }, [widget, entity, hasActionFired, isEditing, callService, onInitiateNavigation, triggeredTarget]);


  const renderPreviewContent = () => {
    const {
      fontFamily = DEFAULT_FONT_FAMILY,
      fontSize = DEFAULT_FONT_SIZE_PX,
      fontWeight = DEFAULT_FONT_WEIGHT,
      textAlign = DEFAULT_TEXT_ALIGN,
      verticalAlign = DEFAULT_VERTICAL_ALIGN,
    } = computedStyles;

    const alignmentClasses = cn({
      // Vertical alignment
      'justify-start': verticalAlign === 'top',
      'justify-center': verticalAlign === 'middle',
      'justify-end': verticalAlign === 'bottom',
      // Horizontal alignment
      'items-start text-left': textAlign === 'left',
      'items-center text-center': textAlign === 'center',
      'items-end text-right': textAlign === 'right',
    });

    return (
      <div
        className={cn(
          "h-full w-full flex flex-col p-2",
          alignmentClasses,
          isEditing && isDimmed && "opacity-50"
        )}
        style={{
          fontFamily: fontFamily,
          fontSize: `${fontSize}px`,
          fontWeight: fontWeight,
          color: computedStyles.textColor,
          lineHeight: 1.2,
        }}
        title={displayParts.map(p => (p as React.ReactElement)?.props.children).join('')}
      >
        <div className="flex flex-wrap gap-x-2">{displayParts.length > 0 ? displayParts : 'Initializing...'}</div>
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : computedStyles.backgroundColor || 'hsl(var(--card))',
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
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
        "flex",
        // Editor Selection
        (isEditing && !isDimmed) ? "border-dashed border-primary" : "border-transparent"
      )}
      style={{
        left: widgetContainerStyles.left,
        top: widgetContainerStyles.top,
        width: widgetContainerStyles.width,
        height: widgetContainerStyles.height,
        transform: widgetContainerStyles.transform,
        // Removed bg and radius from here
      }}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow
          animationClasses,
          widget.noBorder ? 'border-transparent' : "border border-border shadow-sm" // Visual border
        )}
        style={{
          ...animationStyles,
          backgroundColor: widgetContainerStyles.backgroundColor,
          borderRadius: widgetContainerStyles.borderRadius
        }}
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
