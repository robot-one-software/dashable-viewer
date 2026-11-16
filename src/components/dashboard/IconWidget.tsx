
'use client';

import type React from 'react';
import { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { runWidgetTargetAction, runActionSequence } from '@/lib/widgetActions';
import { GripVertical, Smile } from 'lucide-react';
import { icons } from '@/components/icons';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED, DEFAULT_ICON_COLOR, DEFAULT_ICON_FILL_COLOR, DEFAULT_ICON_NAME, DEFAULT_ICON_SIZE_PX, DEFAULT_BACKGROUND_COLOR } from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { resolveDynamicColor } from '@/lib/dynamicColor';

interface IconWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onInitiateNavigation?: (href: string) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
}

export const IconWidget: React.FC<IconWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  onInitiateNavigation, callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  // Icons support the navigation-flavoured actions (chevrons make natural
  // page arrows) plus the widget-targeting actions (reveal/flip another widget).
  // Service calls remain button-widget territory.
  const hasClickAction = !isEditing &&
    (widget.buttonActionType === 'goToPage' ||
      widget.buttonActionType === 'toggleWidgetVisibility' ||
      widget.buttonActionType === 'flipWidget' ||
      widget.buttonActionType === 'multiAction' ||
      (widget.buttonActionType === 'navigateToDashboard' && !!widget.targetDashboardId));
  const handleActionClick = () => {
    if (isEditing) return;
    if (widget.buttonActionType === 'multiAction') {
      runActionSequence(widget.id, widget.widgetActions, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
      return;
    }
    if (runWidgetTargetAction({ ...widget, actionType: widget.buttonActionType })) return;
    if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) targetUrl += '?fullscreen=true';
      onInitiateNavigation(targetUrl);
    }
  };

  const computedStylesAndIcon = useMemo(() => {
    const defaults = {
      shouldHide: false,
      iconSourceType: widget.iconSourceType || 'lucide',
      emojiCharacter: widget.emojiCharacter || '🙂',
      iconName: widget.iconName || DEFAULT_ICON_NAME,
      iconColor: widget.iconColor || DEFAULT_ICON_COLOR,
      iconFillColor: widget.iconFillColor || DEFAULT_ICON_FILL_COLOR,
      iconSize: widget.iconSize || DEFAULT_ICON_SIZE_PX,
      backgroundColor: widget.backgroundColor,
      rotation: widget.rotation ?? 0,
      animationType: widget.animationType ?? DEFAULT_ANIMATION_TYPE,
      animationDuration: widget.animationDuration ?? DEFAULT_ANIMATION_DURATION,
      animationRotationSpeed: widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED,
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
    };

    let computedResult = { ...defaults };

    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs && widget.conditionalStylingConfigs.length > 0) {
      const connId = widget.haConnectionId || activeConnectionDetails?.id;
      const entities = connId ? entitiesByConnection.get(connId) || {} : {};

      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win for shared keys.
      for (const condition of widget.conditionalStylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = entities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath);
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
              computedResult = {
                shouldHide: computedResult.shouldHide || !!condition.hideWidget,
                iconSourceType: condition.iconSourceType || computedResult.iconSourceType,
                emojiCharacter: condition.emojiCharacter || computedResult.emojiCharacter,
                iconName: condition.iconName || computedResult.iconName,
                iconColor: condition.iconColor || computedResult.iconColor,
                iconFillColor: condition.iconFillColor || computedResult.iconFillColor,
                iconSize: condition.iconSize || computedResult.iconSize,
                backgroundColor: condition.backgroundColor || computedResult.backgroundColor,
                rotation: condition.rotation ?? computedResult.rotation,
                animationType: condition.animationType || computedResult.animationType,
                animationDuration: condition.animationDuration ?? computedResult.animationDuration,
                animationRotationSpeed: condition.animationRotationSpeed ?? computedResult.animationRotationSpeed,
                borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
                borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
                borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
                borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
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

  if (computedStylesAndIcon.shouldHide && !isEditing) {
    return null;
  }

  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const renderPreviewContent = () => {
    const {
      iconSourceType,
      emojiCharacter,
      iconName,
      iconColor: rawIconColor,
      iconFillColor,
      iconSize,
      animationType,
      animationDuration,
      animationRotationSpeed,
    } = computedStylesAndIcon;

    // Dynamic colour binding: "entity:light.x" → the light's live colour.
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    const iconColor = resolveDynamicColor(rawIconColor, connId ? entitiesByConnection.get(connId) || {} : {});

    const IconComponent = icons[iconName as keyof typeof icons] || Smile;

    const iconContainerClasses = cn(
      "w-full h-full flex items-center justify-center",
      animationType === 'fade' && 'animate-fade-in-out',
      animationType === 'rotate' && 'animate-spin-continuous',
      animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
      animationType === 'shimmer' && 'animate-shimmer',
      animationType === 'glitch' && 'animate-glitch',
      animationType === 'bass' && 'animate-bass',
    );

    const iconContainerStyles: React.CSSProperties = {
      '--animation-duration': `${animationDuration}s`,
      '--animation-rotation-speed': `${animationRotationSpeed}s`,
    } as React.CSSProperties & Record<string, string>;

    return (
      <div
        className={cn("w-full h-full flex items-center justify-center", (isEditing && isDimmed) && "opacity-50")}
        style={iconContainerStyles}
      >
        <div className={iconContainerClasses}>
          {iconSourceType === 'emoji' ? (
            <span style={{ fontSize: `${iconSize}px`, fontFamily: "'Noto Color Emoji', sans-serif", color: iconColor }}>
              {emojiCharacter}
            </span>
          ) : (
            <IconComponent color={iconColor} fill={iconFillColor} size={iconSize} />
          )}
        </div>
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft } = computedStylesAndIcon;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    backgroundColor: widget.transparentBackground ? 'transparent' : (backgroundColor || DEFAULT_BACKGROUND_COLOR),
    transform: `rotate(${computedStylesAndIcon.animationType === 'rotate' ? 0 : rotation}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={hasClickAction ? handleActionClick : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        "flex",
        hasClickAction && "cursor-pointer",
        (computedStylesAndIcon.shouldHide && isEditing) && "border-destructive border-dashed opacity-70",
        widget.noBorder ? 'border-transparent' : (
          isEditing
            ? (isDimmed ? "border-transparent" : "border-dashed border-primary")
            : "border-transparent"
        ),
      )}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {isEditing && computedStylesAndIcon.shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
