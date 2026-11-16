

'use client';

import type React from 'react';
import { useMemo, useEffect, useRef } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { DEFAULT_VERTICAL_ALIGN, getNestedValueFromPath, evaluateCondition, applyTransforms } from './widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useAudioScheduler } from '@/hooks/useAudioScheduler';
import { useAppConfigStore } from '@/stores/appConfigStore';
import { format } from 'date-fns';

interface AnnounceWidgetProps {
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

export const AnnounceWidget: React.FC<AnnounceWidgetProps> = ({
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
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  const { finalDisplayValue, computedStyles } = useMemo(() => {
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
      if (entity) {
        // Apply EVERY matching condition (not just the first) so different
        // conditions can stack; later matching conditions win per key.
        for (const condition of widget.conditionalStylingConfigs) {
          if (condition.entityId) {
            const monitoredEntity = effectiveEntities[condition.entityId];
            if (monitoredEntity) {
              const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath || 'state');
              if (evaluateCondition(actualValue, condition.operator, condition.value)) {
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
    }

    const rawValue = getNestedValueFromPath(entity, widget.valueAttributePath || 'state');
    const transformedValue = applyTransforms(rawValue, widget.transforms, effectiveEntities);

    return {
      finalDisplayValue: transformedValue,
      computedStyles: computedResult,
    };
  }, [widget, entity, effectiveEntities]);

  // Hook for audio scheduling and announcements
  const displayValueForAudio = typeof finalDisplayValue === 'object' && finalDisplayValue !== null
    ? String(finalDisplayValue.value)
    : String(finalDisplayValue);
  useAudioScheduler(widget.audioConfig, displayValueForAudio, geminiTtsAllowed);


  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const renderPreviewContent = () => {
    let stateToDisplay: string | number | boolean | null | undefined = 'N/A';
    let errorMsg: string | null = null;

    if (entity) {
      stateToDisplay = typeof finalDisplayValue === 'object' && finalDisplayValue !== null ? finalDisplayValue.value : finalDisplayValue;
    } else {
      if (widget.entityId && !isDimmed) {
        errorMsg = 'Entity not found';
        stateToDisplay = '';
      } else if (!widget.entityId && !isDimmed) {
        errorMsg = 'Select an entity';
        stateToDisplay = '';
      }
    }

    const {
      fontFamily = DEFAULT_FONT_FAMILY,
      fontSize = DEFAULT_FONT_SIZE_PX,
      fontWeight = DEFAULT_FONT_WEIGHT,
      textAlign = DEFAULT_TEXT_ALIGN,
      verticalAlign = DEFAULT_VERTICAL_ALIGN,
    } = computedStyles;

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
        <div className={cn("w-full flex-grow flex flex-col p-2", alignmentClasses)}>
          <div className={cn(isEditing && "pointer-events-none", "w-full")}>
            {isEditing && errorMsg && !isDimmed && (
              <div className={cn("flex flex-col items-center text-destructive w-full mb-1", alignmentClasses)}>
                <AlertTriangle className="w-4 h-4 opacity-75" />
                <p className={cn("text-xs")}>{errorMsg}</p>
              </div>
            )}
            {(!errorMsg || (isEditing && isDimmed && !errorMsg) || (!isEditing)) && (
              <p className={cn("break-all w-full")} style={{ fontSize: `${fontSize}px`, fontFamily: fontFamily, fontWeight: fontWeight, color: computedStyles.textColor }} title={String(stateToDisplay)}>
                {String(stateToDisplay)}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  };

  const { rotation, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft, borderColor, borderWidth } = widget;

  const animationType = widget.animationType ?? 'none';
  const animationDuration = widget.animationDuration ?? 1;
  const animationRotationSpeed = widget.animationRotationSpeed ?? 2;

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

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    borderRadius: `${borderRadiusTopLeft ?? 0}px ${borderRadiusTopRight ?? 0}px ${borderRadiusBottomRight ?? 0}px ${borderRadiusBottomLeft ?? 0}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : computedStyles.backgroundColor || undefined,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  if (borderWidth && borderWidth > 0 && borderColor) {
    widgetContainerStyles.border = `${borderWidth}px solid ${borderColor}`;
  }

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        "flex",
        (!computedStyles.backgroundColor && !widget.transparentBackground) && (isEditing ? 'bg-muted/30' : 'bg-transparent'),
        widget.noBorder ? 'border-transparent' : (isEditing ? (isDimmed ? "border-transparent" : "border-dashed border-primary") : "border border-transparent"),
        animationClasses
      )}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
