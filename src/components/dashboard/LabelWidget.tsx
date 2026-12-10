
'use client';

import type React from 'react';
import { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import {
  DEFAULT_LABEL_TEXT_COLOR,
  DEFAULT_VERTICAL_ALIGN,
  getNestedValueFromPath,
  evaluateCondition,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useDashboardStore } from '@/stores/dashboardStore';
import { OverflowText } from './shared/OverflowText';

interface LabelWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const MIN_CONTENT_WIDTH_PX = 30;
const MIN_PREVIEW_HEIGHT_EDIT_MODE = 20;
const DEFAULT_FONT_SIZE_PX = 14;
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_ALIGN = 'left' as WidgetConfig['textAlign'];

export const LabelWidget: React.FC<LabelWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { selectedWidgetIds } = useDashboardStore();
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const computedStylesAndText = useMemo(() => {
    const defaults = {
      shouldHide: false,
      labelText: widget.labelText || '',
      textAlign: widget.textAlign || DEFAULT_TEXT_ALIGN,
      verticalAlign: widget.verticalAlign || DEFAULT_VERTICAL_ALIGN,
      textColor: widget.textColor || DEFAULT_LABEL_TEXT_COLOR,
      backgroundColor: widget.backgroundColor,
      fontSize: widget.fontSize || DEFAULT_FONT_SIZE_PX,
      fontFamily: widget.fontFamily || DEFAULT_FONT_FAMILY,
      fontWeight: widget.fontWeight || DEFAULT_FONT_WEIGHT,
      rotation: widget.rotation || 0,
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      animationType: widget.animationType ?? DEFAULT_ANIMATION_TYPE,
      animationDuration: widget.animationDuration ?? DEFAULT_ANIMATION_DURATION,
      animationRotationSpeed: widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED,
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
    };

    let computedResult = { ...defaults };

    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs && widget.conditionalStylingConfigs.length > 0) {
      const connId = widget.haConnectionId || activeConnectionDetails?.id;
      const entities = connId ? entitiesByConnection.get(connId) || {} : {};

      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win per key.
      for (const condition of widget.conditionalStylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = entities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath);
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
              computedResult = {
                ...computedResult,
                shouldHide: computedResult.shouldHide || !!condition.hideWidget,
                labelText: condition.labelText !== undefined ? condition.labelText : computedResult.labelText,
                textAlign: condition.textAlign || computedResult.textAlign,
                verticalAlign: condition.verticalAlign || computedResult.verticalAlign,
                textColor: condition.textColor || computedResult.textColor,
                backgroundColor: condition.backgroundColor || computedResult.backgroundColor,
                fontSize: condition.fontSize || computedResult.fontSize,
                fontFamily: condition.fontFamily || computedResult.fontFamily,
                fontWeight: condition.fontWeight || computedResult.fontWeight,
                rotation: condition.rotation || computedResult.rotation,
                borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
                borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
                borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
                borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
                animationType: condition.animationType || computedResult.animationType,
                animationDuration: condition.animationDuration ?? computedResult.animationDuration,
                animationRotationSpeed: condition.animationRotationSpeed ?? computedResult.animationRotationSpeed,
                flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
                flipVertical: condition.flipVertical ?? computedResult.flipVertical,
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, entitiesByConnection, activeConnectionDetails]);


  if (computedStylesAndText.shouldHide && !isEditing) {
    return null;
  }

  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const renderPreviewContent = () => {
    const fontStyles = {
      fontSize: `${computedStylesAndText.fontSize}px`,
      fontFamily: computedStylesAndText.fontFamily,
      fontWeight: computedStylesAndText.fontWeight,
    };

    const containerClasses = cn(
      "h-full w-full flex p-1 overflow-hidden",
      {
        // The placeholder keeps the flex alignment; the real text aligns
        // itself inside OverflowText (which fills the box to measure overflow).
        'items-start': computedStylesAndText.verticalAlign === 'top',
        'items-center': computedStylesAndText.verticalAlign === 'middle',
        'items-end': computedStylesAndText.verticalAlign === 'bottom',
        'justify-start': computedStylesAndText.textAlign === 'left',
        'justify-center': computedStylesAndText.textAlign === 'center',
        'justify-end': computedStylesAndText.textAlign === 'right',
      },
      (isEditing && isDimmed) && "opacity-50"
    );

    const paragraphClasses = cn(
      "whitespace-pre-wrap break-words",
      {
        'text-left': computedStylesAndText.textAlign === 'left',
        'text-center': computedStylesAndText.textAlign === 'center',
        'text-right': computedStylesAndText.textAlign === 'right',
      }
    );

    return (
      <div className={containerClasses}>
        {isEditing && !computedStylesAndText.labelText && !isDimmed && (
          <p style={{ ...fontStyles, color: 'hsl(var(--muted-foreground))' }} className={paragraphClasses}>
            Enter label text...
          </p>
        )}
        {(computedStylesAndText.labelText || (isEditing && isDimmed && computedStylesAndText.labelText) || !isEditing) && (
          <OverflowText
            flow={widget.textFlow}
            behavior={widget.textOverflowBehavior}
            speed={widget.textScrollSpeed}
            pauseMs={widget.textScrollPauseMs}
            align={computedStylesAndText.textAlign as 'left' | 'center' | 'right' | undefined}
            verticalAlign={computedStylesAndText.verticalAlign as 'top' | 'middle' | 'bottom' | undefined}
            title={computedStylesAndText.labelText}
            wrapWhiteSpace="pre-wrap"
            textClassName={paragraphClasses}
            textStyle={{ ...fontStyles, color: computedStylesAndText.textColor }}
          >
            {computedStylesAndText.labelText || (isEditing && isDimmed && computedStylesAndText.labelText ? computedStylesAndText.labelText : '')}
          </OverflowText>
        )}
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft, animationType, animationDuration, animationRotationSpeed } = computedStylesAndText;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width || MIN_CONTENT_WIDTH_PX}px`,
    height: `${widget.height || MIN_PREVIEW_HEIGHT_EDIT_MODE}px`,
    transform: `${animationType !== 'rotate' ? `rotate(${rotation}deg)` : ''} scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`.trim(),
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : backgroundColor || undefined,
    // Whole-widget fade (background AND text) — works on transparent
    // backgrounds too. Editor clamps to 30% so it stays selectable.
    opacity: widget.backgroundOpacity !== undefined && widget.backgroundOpacity < 100
      ? Math.max(isEditing ? 30 : 0, widget.backgroundOpacity) / 100
      : undefined,
  };

  const inlineStyleVars: Record<string, any> = {
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  };

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden widget-transition",
        (!backgroundColor && !widget.transparentBackground) && (isEditing ? 'bg-muted/30' : 'bg-transparent'),
        widget.noBorder ? 'border-transparent' : (
          isEditing
            ? isDimmed
              ? "border-transparent"
              : "border-dashed border-primary"
            : "border-transparent"
        ),
        (computedStylesAndText.shouldHide && isEditing) && "border-destructive border-dashed opacity-70",
        "select-none", // Prevent text selection
        (!isEditing && widget.enableClickThrough) && "pointer-events-none", // Click-through if enabled
        animationType === 'fade' && 'animate-fade-in-out',
        animationType === 'rotate' && 'animate-spin-continuous',
        animationType === 'shimmer' && 'animate-shimmer',
        animationType === 'glitch' && 'animate-glitch',
        animationType === 'bass' && 'animate-bass',
      )}
      style={{ ...widgetContainerStyles, ...inlineStyleVars } as React.CSSProperties}
    >
      {renderPreviewContent()}
      {isEditing && computedStylesAndText.shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
      {showDragHandle && (
        <div className="absolute top-0.5 right-0.5 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
