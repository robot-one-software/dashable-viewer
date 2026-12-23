

'use client';

import type React from 'react';
import { useMemo, useEffect, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
import { DEFAULT_VERTICAL_ALIGN, getNestedValueFromPath, applyTransforms, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useAudioScheduler } from '@/hooks/useAudioScheduler';
import { useAppConfigStore } from '@/stores/appConfigStore';
import { format } from 'date-fns';
import { useAutoHide } from '@/hooks/useAutoHide';
import { OverflowText } from './shared/OverflowText';
import { useNow } from '@/hooks/useNow';
import { useEntityExtras } from '@/hooks/useEntityExtras';
import { isExtrasPath } from '@/lib/entityExtras';
import { textFlowNeedsMeasure } from '@/lib/textFlow';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';
import { pickTextStyle, mergeTextStyle, textStyleCss } from '@/lib/textStyle';

interface EntityValueWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULT_FONT_SIZE_PX = 24;
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_ALIGN = 'left' as WidgetConfig['textAlign'];
const DEFAULT_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_SHOW_UNIT = false;

export const EntityValueWidget: React.FC<EntityValueWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { selectedWidgetIds } = useDashboardStore();
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const { userLimits } = useAppConfigStore();
  const geminiTtsAllowed = !!userLimits?.geminiTtsEnabled;


  const effectiveEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    if (connId) {
      return entitiesByConnection.get(connId) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  // A `pair:<id>` virtual device resolves to whichever source is live, so the
  // value follows the active player.
  const mediaPairs = useMediaPairsStore(s => s.pairs);
  const reportedEntity = resolveMediaRef(widget.entityId, effectiveEntities, mediaPairs)?.entity ?? null;
  // A track's live position and a weather forecast are read like any other value.
  const entity = useEntityExtras(reportedEntity, reportedEntity?.id || widget.entityId, widget.valueAttributePath);

  // Inline sparkline: last N hours of numeric history behind the value, via
  // the WS history command (works in the cloud app AND the HA panel — the
  // REST history endpoint 401s inside the panel).
  const [sparkPoints, setSparkPoints] = useState<Array<{ t: number; v: number }> | null>(null);
  const sparkTargetId = widget.sparklineEnabled ? (entity?.id || widget.entityId) : undefined;
  const sparkHours = Math.max(1, widget.sparklineHours ?? 24);
  useEffect(() => {
    if (!sparkTargetId) { setSparkPoints(null); return; }
    let alive = true;
    const fetchSpark = async () => {
      try {
        const st = useHaConnectionStore.getState();
        const connId = widget.haConnectionId || activeConnectionDetails?.id;
        if (!connId) return;
        const end = new Date();
        const start = new Date(end.getTime() - sparkHours * 3600 * 1000);
        const resp: any = await st.actions.sendMessageToInstance(connId, {
          type: 'history/history_during_period',
          start_time: start.toISOString(),
          end_time: end.toISOString(),
          entity_ids: [sparkTargetId],
          minimal_response: true,
          no_attributes: true,
          significant_changes_only: false,
        } as any);
        if (!alive || !resp?.success) return;
        const series: Array<{ s?: string; lu?: number; lc?: number }> = resp.result?.[sparkTargetId] || [];
        const pts: Array<{ t: number; v: number }> = [];
        series.forEach(pt => {
          const v = parseFloat(pt.s ?? '');
          const tSec = typeof pt.lu === 'number' ? pt.lu : pt.lc;
          if (!Number.isNaN(v) && typeof tSec === 'number') pts.push({ t: tSec * 1000, v });
        });
        setSparkPoints(pts.length > 1 ? pts : null);
      } catch { /* history unavailable — just no sparkline */ }
    };
    fetchSpark();
    const iv = setInterval(fetchSpark, 5 * 60 * 1000);
    return () => { alive = false; clearInterval(iv); };
  }, [sparkTargetId, sparkHours, widget.haConnectionId, activeConnectionDetails?.id]);

  // A "time since/until" transform moves on its own; tick once a second only then.
  const hasLiveTimeTransform = !!widget.transforms?.some(t => t.type === 'time' && t.mode !== 'duration');
  const now = useNow(hasLiveTimeTransform ? 1000 : null);
  const conditionOverrides = useConditionOverrides(widget, effectiveEntities);
  const { finalDisplayValue, finalUnit, computedStyles } = useMemo(() => {
    const defaults = {
      shouldHide: false,
      textColor: widget.textColor || DEFAULT_TEXT_COLOR,
      backgroundColor: widget.backgroundColor,
      fontFamily: widget.fontFamily ?? DEFAULT_FONT_FAMILY,
      fontSize: widget.fontSize ?? DEFAULT_FONT_SIZE_PX,
      fontWeight: widget.fontWeight ?? DEFAULT_FONT_WEIGHT,
      textStyle: pickTextStyle(widget),
      textAlign: widget.textAlign ?? DEFAULT_TEXT_ALIGN,
      verticalAlign: widget.verticalAlign ?? DEFAULT_VERTICAL_ALIGN,
      x: widget.x, y: widget.y,
      width: widget.width, height: widget.height,
      rotation: widget.rotation,
      flipHorizontal: widget.flipHorizontal,
      flipVertical: widget.flipVertical,
    };

    let computedResult = { ...defaults };

    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      computedResult = {
        ...computedResult,
        shouldHide: computedResult.shouldHide || !!condition.hideWidget,
        textColor: condition.textColor ?? computedResult.textColor,
        backgroundColor: condition.backgroundColor ?? computedResult.backgroundColor,
        fontFamily: condition.fontFamily ?? computedResult.fontFamily,
        fontSize: condition.fontSize ?? computedResult.fontSize,
        fontWeight: condition.fontWeight ?? computedResult.fontWeight,
        textStyle: mergeTextStyle(computedResult.textStyle, condition),
        textAlign: condition.textAlign ?? computedResult.textAlign,
        verticalAlign: condition.verticalAlign ?? computedResult.verticalAlign,
        x: condition.x ?? computedResult.x,
        y: condition.y ?? computedResult.y,
        width: condition.width ?? computedResult.width,
        height: condition.height ?? computedResult.height,
        rotation: condition.rotation ?? computedResult.rotation,
        flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
        flipVertical: condition.flipVertical ?? computedResult.flipVertical,
      };

    }

    const readValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
    // A forecast day the integration does not report, or a player with no
    // track: show a dash, not the word "undefined".
    const rawValue = (readValue === undefined || readValue === null) && isExtrasPath(widget.valueAttributePath) ? '–' : readValue;
    const transformedResult = applyTransforms(rawValue, widget.transforms, effectiveEntities, { unitOfMeasurement: entity?.attributes?.unit_of_measurement, nowMs: now });

    let displayValue: any;
    let unit: string | undefined;

    if (typeof transformedResult === 'object' && transformedResult !== null && 'value' in transformedResult) {
      displayValue = transformedResult.value;
      unit = transformedResult.unit;
    } else {
      displayValue = transformedResult;
    }

    return {
      finalDisplayValue: displayValue,
      finalUnit: unit,
      computedStyles: computedResult
    };
  }, [conditionOverrides, widget, entity, effectiveEntities, now]);

  // Hook for audio scheduling and announcements
  useAudioScheduler(widget.audioConfig, String(finalDisplayValue), geminiTtsAllowed);


  // Auto-hide: shared with the Group widget (src/hooks/useAutoHide).
  const { isRendered, animationClass } = useAutoHide({
    enabled: widget.autoHideEnabled,
    timeoutSeconds: widget.autoHideTimeoutSeconds,
    trigger: widget.autoHideTrigger,
    animation: widget.autoHideAnimation,
    entity,
    isEditing,
  });


  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  if (((computedStyles.shouldHide || !isRendered)) && !isEditing) {
    return null;
  }

  const animationDurationMs = 300;
  const animationStyle = { '--image-transition-duration': `${animationDurationMs}ms` } as React.CSSProperties & Record<string, any>;

  const renderPreviewContent = () => {
    let stateToDisplay: string | number | boolean | null | undefined = 'N/A';
    let unitOfMeasurement = '';
    let errorMsg: string | null = null;

    if (entity) {
      stateToDisplay = finalDisplayValue;

      if (widget.showUnit) {
        unitOfMeasurement = finalUnit ?? entity.attributes?.unit_of_measurement ?? '';
      }
    } else {
      if (widget.entityId && !isDimmed) {
        errorMsg = 'Entity not found';
        stateToDisplay = '';
      } else if (!widget.entityId && !isDimmed) {
        errorMsg = 'Select an entity';
        stateToDisplay = '';
      }
    }

    // Read typography from the computed result so conditional overrides
    // (font family/size/weight/alignment) take effect.
    const {
      fontFamily = DEFAULT_FONT_FAMILY,
      fontSize = DEFAULT_FONT_SIZE_PX,
      fontWeight = DEFAULT_FONT_WEIGHT,
      textAlign = DEFAULT_TEXT_ALIGN,
      verticalAlign = DEFAULT_VERTICAL_ALIGN,
    } = computedStyles;

    // Bounce/marquee/wrapped ellipsis need a box that fills the widget to
    // measure overflow; every other mode keeps the original flow.
    const measuredText = textFlowNeedsMeasure(widget.textFlow, widget.textOverflowBehavior);
    const alignmentClasses = cn({
      'justify-start': verticalAlign === 'top',
      'justify-center': verticalAlign === 'middle',
      'justify-end': verticalAlign === 'bottom',
      'items-start text-left': textAlign === 'left',
      'items-center text-center': textAlign === 'center',
      'items-end text-right': textAlign === 'right',
    });

    return (
      <div className={cn("h-full w-full flex flex-col", alignmentClasses, (isEditing && isDimmed) && "opacity-50")}>
        <div className={cn("w-full flex-grow flex flex-col p-2", measuredText && "min-h-0", alignmentClasses)}>
          <div className={cn(isEditing && "pointer-events-none", "w-full", measuredText && "flex-1 min-h-0 flex flex-col")}>
            {isEditing && errorMsg && !isDimmed && (
              <div className={cn("flex flex-col items-center text-destructive w-full mb-1", alignmentClasses)}>
                <AlertTriangle className="w-4 h-4 opacity-75" />
                <p className={cn("text-xs")}>{errorMsg}</p>
              </div>
            )}
            {(!errorMsg || (isEditing && isDimmed && !errorMsg) || (!isEditing)) && (
              <OverflowText
                flow={widget.textFlow}
                behavior={widget.textOverflowBehavior}
                speed={widget.textScrollSpeed}
                pauseMs={widget.textScrollPauseMs}
                align={textAlign}
                verticalAlign={verticalAlign}
                title={String(stateToDisplay)}
                textClassName="break-words w-full"
                textStyle={{ fontSize: `${fontSize}px`, fontFamily: fontFamily, fontWeight: fontWeight, color: computedStyles.textColor, ...textStyleCss(computedStyles.textStyle) }}
              >
                {String(stateToDisplay)}
                {unitOfMeasurement && (
                  <span className="font-normal text-muted-foreground ml-1" style={{ fontSize: `${(fontSize) * 0.75}px` }}>
                    {unitOfMeasurement}
                  </span>
                )}
              </OverflowText>
            )}
          </div>
        </div>
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, backgroundColor, x, y, width, height } = computedStyles;
  const { borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft, borderColor, borderWidth } = widget;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `rotate(${rotation || 0}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
  };

  const visualStyles: React.CSSProperties = {
    borderRadius: `${borderRadiusTopLeft ?? 0}px ${borderRadiusTopRight ?? 0}px ${borderRadiusBottomRight ?? 0}px ${borderRadiusBottomLeft ?? 0}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : backgroundColor || undefined,
    // Whole-widget fade (background AND text) — works on transparent
    // backgrounds too. Editor clamps to 30% so it stays selectable.
    opacity: widget.backgroundOpacity !== undefined && widget.backgroundOpacity < 100
      ? Math.max(isEditing ? 30 : 0, widget.backgroundOpacity) / 100
      : undefined,
  };

  if (borderWidth && borderWidth > 0 && borderColor) {
    visualStyles.border = `${borderWidth}px solid ${borderColor}`;
  }

  // Animation Logic (Widget Level)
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
      className={cn(
        "absolute group/widget widget-transition", // Removed overflow-hidden from outer, might need it on inner
        "flex",
        // Editor Selection Border
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        (computedStyles.shouldHide && isEditing) && "border-destructive border-dashed opacity-70",
        animationClass
      )}
      style={{ ...widgetContainerStyles, ...animationStyle }}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden relative", // Added overflow-hidden
          animationClasses,
          // Widget Visuals
          (!computedStyles.backgroundColor && !widget.transparentBackground) && (isEditing ? 'bg-muted/30' : 'bg-transparent'),
          widget.noBorder ? 'border-transparent' : "border-transparent" // Border handled via style or logic above
        )}
        style={{ ...visualStyles, ...animationStyles }}
      >
        {widget.sparklineEnabled && sparkPoints && sparkPoints.length > 1 && (() => {
          const w = Math.max(1, widget.width);
          const pct = widget.sparklineHeightPct ?? (widget.sparklineOnly ? 100 : 38);
          const sh = Math.max(12, widget.height * (Math.max(5, Math.min(100, pct)) / 100));
          const vs = sparkPoints.map(p => p.v);
          const min = Math.min(...vs), max = Math.max(...vs);
          const span = max - min || 1;
          const t0 = sparkPoints[0].t;
          const tSpan = sparkPoints[sparkPoints.length - 1].t - t0 || 1;
          const pts = sparkPoints.map(p =>
            `${(((p.t - t0) / tSpan) * w).toFixed(1)},${(sh - 1.5 - ((p.v - min) / span) * (sh - 3)).toFixed(1)}`
          ).join(' ');
          const color = widget.sparklineColor || (computedStyles as any).textColor || widget.textColor || 'hsl(var(--primary))';
          return (
            <svg
              className="absolute bottom-0 left-0 pointer-events-none"
              width={w} height={sh} viewBox={`0 0 ${w} ${sh}`} preserveAspectRatio="none"
              aria-hidden
            >
              <polygon points={`0,${sh} ${pts} ${w},${sh}`} fill={color} opacity={0.14} />
              <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" opacity={0.6} />
            </svg>
          );
        })()}
        {!(widget.sparklineEnabled && widget.sparklineOnly) && renderPreviewContent()}
      </div>
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
      {isEditing && computedStyles.shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
    </div>
  );
};
