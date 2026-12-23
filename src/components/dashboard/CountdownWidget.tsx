'use client';

// Countdown: counts down to a moment, up from one, or shows a remaining time
// the entity already reports. Everything but React lives in src/lib/countdown.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetConfig, VisualBoxAction } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { useDashboardStore } from '@/stores/dashboardStore';
import { evaluateCondition, DEFAULT_VERTICAL_ALIGN, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useNow } from '@/hooks/useNow';
import { runActionSequence } from '@/lib/widgetActions';
import {
  normalizeCountdownConfig, resolveCountdown, formatCountdown, countdownTickMs, idleEditorText,
  legacyCompletionAction, TRIGGERED_HIDE_GRACE_MS, type CountdownTrigger,
} from '@/lib/countdown';
import { GripVertical } from 'lucide-react';
import { pickTextStyle, mergeTextStyle, textStyleCss } from '@/lib/textStyle';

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

export const CountdownWidget: React.FC<CountdownWidgetProps> = ({
  widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const cfg = useMemo(() => normalizeCountdownConfig(widget), [widget]);

  // "Start a Countdown" action: counts `seconds` down from the moment the
  // command fired and overrides the configured source while it runs. A command
  // that had already run out when we first saw it (page reload) is ignored.
  const countdownCmd = useDashboardStore(s => s.countdownCommands.get(widget.id));
  const [run, setRun] = useState<CountdownTrigger | null>(null);
  const consumedNonceRef = useRef(0);
  useEffect(() => {
    if (!countdownCmd || countdownCmd.nonce === consumedNonceRef.current) return;
    consumedNonceRef.current = countdownCmd.nonce;
    if (countdownCmd.at + countdownCmd.seconds * 1000 <= Date.now()) return;
    setRun({ at: countdownCmd.at, seconds: countdownCmd.seconds });
  }, [countdownCmd]);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    return selectedConnId ? entitiesByConnection.get(selectedConnId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);
  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  // Nothing moves while a triggered countdown waits, so don't tick then.
  const tickMs = cfg.source === 'triggered' && !run ? null : countdownTickMs(cfg.displayStyle, cfg.units);
  const now = useNow(tickMs);
  const resolution = resolveCountdown(cfg, entity, run, now);
  const { phase } = resolution;

  // Completion fires once, on the running → done transition we observe while
  // mounted. Mounting with a target already in the past fires nothing.
  const prevPhaseRef = useRef(phase);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase !== 'done' || prev !== 'running' || isEditing) return;
    const actions = widget.countdownCompletionActions?.length
      ? widget.countdownCompletionActions
      : (() => { const legacy = legacyCompletionAction(widget); return legacy ? [legacy as unknown as VisualBoxAction] : []; })();
    if (actions.length) {
      runActionSequence(`${widget.id}:countdown`, actions, {
        callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation,
      });
    }
  }, [phase, isEditing, widget, callService, onInitiateNavigation]);

  // Triggered run, auto-hide on: show the completion message briefly, then hide
  // and end the run. With auto-hide off the message stays until the next trigger.
  useEffect(() => {
    if (!run || phase !== 'done' || isEditing || !cfg.triggeredAutoHide) return;
    const target = run.at + run.seconds * 1000;
    if (now - target < TRIGGERED_HIDE_GRACE_MS) return;
    setRun(null);
    useDashboardStore.getState().applyVisibilityAction(widget.id, 'hide');
  }, [run, phase, now, isEditing, cfg.triggeredAutoHide, widget.id]);

  const computedStyles = useMemo(() => {
    let result = {
      textColor: widget.textColor || DEFAULT_TEXT_COLOR,
      backgroundColor: widget.backgroundColor,
      fontFamily: widget.fontFamily ?? DEFAULT_FONT_FAMILY,
      fontSize: widget.fontSize ?? DEFAULT_FONT_SIZE_PX,
      fontWeight: widget.fontWeight ?? DEFAULT_FONT_WEIGHT,
      textStyle: pickTextStyle(widget),
      textAlign: widget.textAlign ?? DEFAULT_TEXT_ALIGN,
      verticalAlign: widget.verticalAlign ?? DEFAULT_VERTICAL_ALIGN,
    };
    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs && phase !== 'idle') {
      // Every matching rule applies, later ones win per key.
      for (const condition of widget.conditionalStylingConfigs) {
        if (condition.disabled || condition.attributePath !== 'time_remaining_seconds') continue;
        if (!evaluateCondition(resolution.signedRemainingSeconds, condition.operator, condition.value)) continue;
        result = {
          ...result,
          textColor: condition.textColor ?? result.textColor,
          backgroundColor: condition.backgroundColor ?? result.backgroundColor,
          fontFamily: condition.fontFamily ?? result.fontFamily,
          fontSize: condition.fontSize ?? result.fontSize,
          fontWeight: condition.fontWeight ?? result.fontWeight,
          textStyle: mergeTextStyle(result.textStyle, condition),
          textAlign: condition.textAlign ?? result.textAlign,
          verticalAlign: condition.verticalAlign ?? result.verticalAlign,
        };
      }
    }
    return result;
  }, [widget, phase, resolution.signedRemainingSeconds]);

  const parts = useMemo(() => {
    if (phase === 'idle') {
      const text = isEditing ? idleEditorText(resolution, cfg) : cfg.idleText;
      return text ? [{ unit: 'text' as const, text }] : [];
    }
    if (phase === 'done') return cfg.completionBlank ? [] : [{ unit: 'text' as const, text: cfg.completionMessage }];
    return formatCountdown(resolution.displayMs, cfg.displayStyle, {
      units: cfg.units,
      clockShowHours: cfg.clockShowHours,
      maxParts: cfg.compactMaxParts,
      suffixes: {
        years: widget.yearsSuffix, months: widget.monthsSuffix, days: widget.daysSuffix, hours: widget.hoursSuffix,
        minutes: widget.minutesSuffix, seconds: widget.secondsSuffix, milliseconds: widget.millisecondsSuffix,
      },
      widths: {
        years: widget.yearsWidth, months: widget.monthsWidth, days: widget.daysWidth, hours: widget.hoursWidth,
        minutes: widget.minutesWidth, seconds: widget.secondsWidth, milliseconds: widget.millisecondsWidth,
      },
    });
  }, [phase, resolution, cfg, isEditing, widget]);

  const { fontFamily, fontSize, fontWeight, textAlign, verticalAlign } = computedStyles;
  const alignmentClasses = cn({
    'justify-start': verticalAlign === 'top',
    'justify-center': verticalAlign === 'middle',
    'justify-end': verticalAlign === 'bottom',
    'items-start text-left': textAlign === 'left',
    'items-center text-center': textAlign === 'center',
    'items-end text-right': textAlign === 'right',
  });

  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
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
  const animationStyles = {
    '--animation-duration': `${widget.animationDuration ?? DEFAULT_ANIMATION_DURATION}s`,
    '--animation-rotation-speed': `${widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED}s`,
  } as React.CSSProperties & Record<string, string>;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn('absolute group/widget flex', (isEditing && !isDimmed) ? 'border-dashed border-primary' : 'border-transparent')}
      style={{
        left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
      }}
    >
      <div
        className={cn('w-full h-full overflow-hidden', animationClasses, widget.noBorder ? 'border-transparent' : 'border border-border shadow-sm')}
        style={{
          ...animationStyles,
          backgroundColor: widget.transparentBackground ? 'transparent' : computedStyles.backgroundColor || 'hsl(var(--card))',
          borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
        }}
      >
        <div
          className={cn('h-full w-full flex flex-col p-2', alignmentClasses, isEditing && isDimmed && 'opacity-50')}
          style={{ fontFamily, fontSize: `${fontSize}px`, fontWeight, color: computedStyles.textColor, lineHeight: 1.2, ...textStyleCss(computedStyles.textStyle) }}
          title={parts.map(p => p.text).join('')}
        >
          <div className="flex flex-wrap gap-x-2">
            {parts.map((p, i) => (
              <span key={`${p.unit}-${i}`} style={p.width ? { display: 'inline-block', width: `${p.width}px` } : undefined}>{p.text}</span>
            ))}
          </div>
        </div>
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
