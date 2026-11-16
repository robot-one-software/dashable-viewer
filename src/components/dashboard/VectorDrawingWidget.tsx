
'use client';

import React, { useMemo, useCallback, useState } from 'react';
import type { WidgetConfig, VisualBoxAction, ActionToggleTarget, HACallServiceMessage, DashboardConfig as AppDashboardConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { hexToRgba } from '@/lib/utils';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { getNestedValueFromPath, evaluateCondition } from './widget-properties/properties-constants';

interface VectorDrawingWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const calculateDynamicShadow = (widget: WidgetConfig): string => {
  const isLifted = widget.enableLiftedPanelEffect;
  const isSunken = widget.enableSunkenPanelEffect;

  if (!isLifted && !isSunken) {
    return 'none';
  }

  if (isSunken) {
    const inset = widget.sunkenPanelInset ?? 3;
    const blur = widget.sunkenPanelBlur ?? 5;
    const shadowColor1 = widget.sunkenPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.15)';
    const shadowColor2 = widget.sunkenPanelShadowColor2 || 'hsla(0, 0%, 100%, 0.1)';
    const staticOffsetX = (inset * 0.7).toFixed(2);
    const staticOffsetY = (inset * 0.7).toFixed(2);

    const shadow1 = `inset ${staticOffsetX}px ${staticOffsetY}px ${blur}px ${shadowColor1}`;
    const shadow2 = `inset -${staticOffsetX}px -${staticOffsetY}px ${blur}px ${shadowColor2}`;

    return `${shadow1}, ${shadow2}`;
  }

  if (isLifted) {
    const offsetY = widget.liftedPanelOffsetY ?? 10;
    const offsetX = widget.liftedPanelOffsetX ?? 0;
    const blur = widget.liftedPanelBlur ?? 20;
    const spread = widget.liftedPanelSpread ?? -10;
    const shadowColor1 = widget.liftedPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.1)';
    const shadow1 = `${offsetX}px ${offsetY}px ${blur}px ${spread}px ${shadowColor1}`;

    return shadow1;
  }

  return 'none';
};


export const VectorDrawingWidget: React.FC<VectorDrawingWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const { dashboardConfig, updateWidget } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, { x: number; y: number; width: number; height: number; }>>({});
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const computedStyles = useMemo(() => {
    const defaults = {
      shouldHide: false,
      fillColor: widget.fillColor,
      strokeColor: widget.strokeColor,
      strokeWidth: widget.strokeWidth,
    };

    let computedResult = { ...defaults };

    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs?.length) {
      const connId = widget.haConnectionId || activeConnectionDetails?.id;
      const entities = connId ? entitiesByConnection.get(connId) || {} : {};

      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win for shared keys.
      for (const condition of widget.conditionalStylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = entities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath || 'state');
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
              computedResult = {
                shouldHide: computedResult.shouldHide || !!condition.hideWidget,
                fillColor: condition.backgroundColor || computedResult.fillColor, // Map backgroundColor to fill
                strokeColor: condition.borderColor || computedResult.strokeColor, // Map borderColor to stroke
                strokeWidth: condition.borderWidth ?? computedResult.strokeWidth, // Map borderWidth to strokeWidth
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, entitiesByConnection, activeConnectionDetails]);

  const handleClick = useCallback(async () => {
    if (isEditing || !widget.visualBoxActions || widget.visualBoxActions.length === 0) return;

    for (const action of widget.visualBoxActions) {
      switch (action.actionType) {
        case 'goToPage':
          goToDashboardPage(action.targetPage ?? 'next');
          break;
        case 'navigateToDashboard':
          if (action.targetDashboardId && onInitiateNavigation) {
            let targetUrl = `/dashboard/${action.targetDashboardId}`;
            if (action.navigateToFullScreen) targetUrl += '?fullscreen=true';
            onInitiateNavigation(targetUrl);
          }
          break;
        case 'serviceCall':
          if (action.serviceDomain && action.serviceName) {
            let parsedServiceData;
            if (action.serviceData) {
              try { parsedServiceData = JSON.parse(action.serviceData); }
              catch (e) { console.error("Invalid JSON in serviceData:", e); continue; }
            }
            const target: HACallServiceMessage['target'] = {};
            if (action.serviceTargetEntityId) target.entity_id = action.serviceTargetEntityId;
            try {
              await callService(action.haConnectionId || null, action.serviceDomain, action.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined);
            } catch (error) {
              console.error(`Error calling service ${action.serviceDomain}.${action.serviceName}:`, error);
            }
          }
          break;
        case 'toggleWidgetProperties':
          const { actionToggleTargets = [], actionToggleType } = action;
          const newOriginalStates = { ...toggledWidgetOriginalStates };
          const updatesToApply: Array<{ id: string; props: Partial<WidgetConfig> }> = [];

          actionToggleTargets.forEach((targetConfig: ActionToggleTarget) => {
            if (actionToggleType === 'swap') {
              const { widgetAId, widgetBId } = targetConfig;
              const widgetA = dashboardConfig?.widgets.find(w => w.id === widgetAId);
              const widgetB = dashboardConfig?.widgets.find(w => w.id === widgetBId);
              if (!widgetA || !widgetB) return;
              const posA = { x: widgetA.x, y: widgetA.y, width: widgetA.width, height: widgetA.height };
              const posB = { x: widgetB.x, y: widgetB.y, width: widgetB.width, height: widgetB.height };
              updatesToApply.push({ id: widgetA.id, props: posB });
              updatesToApply.push({ id: widgetB.id, props: posA });
            } else { // manual
              const { targetWidgetId } = targetConfig;
              const targetWidget = dashboardConfig?.widgets.find(w => w.id === targetWidgetId);
              if (!targetWidget) return;

              const originalState = newOriginalStates[targetWidget.id];
              if (originalState) { // Revert
                updatesToApply.push({ id: targetWidget.id, props: originalState });
                delete newOriginalStates[targetWidget.id];
              } else { // Apply new
                newOriginalStates[targetWidget.id] = { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height };
                const toggledProps: Partial<WidgetConfig> = {};
                if (targetConfig.toggledX !== undefined) toggledProps.x = targetConfig.toggledX;
                if (targetConfig.toggledY !== undefined) toggledProps.y = targetConfig.toggledY;
                if (targetConfig.toggledWidth !== undefined) toggledProps.width = targetConfig.toggledWidth;
                if (targetConfig.toggledHeight !== undefined) toggledProps.height = targetConfig.toggledHeight;
                if (Object.keys(toggledProps).length > 0) {
                  updatesToApply.push({ id: targetWidget.id, props: toggledProps });
                }
              }
            }
          });

          updatesToApply.forEach(({ id, props }) => {
            updateWidget(id, props);
          });
          setToggledWidgetOriginalStates(newOriginalStates);
          break;
      }
    }
  }, [isEditing, widget.visualBoxActions, callService, onInitiateNavigation, dashboardConfig, updateWidget, toggledWidgetOriginalStates]);

  const { rotation, x, y, width, height, opacity, perspective, rotateX, rotateY, rotateZ } = widget;
  const { fillColor, strokeColor, strokeWidth } = computedStyles;

  const transformParts = [];
  if (perspective) transformParts.push(`perspective(${perspective}px)`);
  if (rotateX) transformParts.push(`rotateX(${rotateX}deg)`);
  if (rotateY) transformParts.push(`rotateY(${rotateY}deg)`);
  if (rotateZ) transformParts.push(`rotateZ(${rotateZ}deg)`);
  if (rotation) transformParts.push(`rotate(${rotation}deg)`);
  if (widget.flipHorizontal) transformParts.push('scaleX(-1)');
  if (widget.flipVertical) transformParts.push('scaleY(-1)');
  const transform = transformParts.join(' ');

  const uniqueFilterId = `filter-${widget.id}`;
  const hasDropShadow = widget.enableLiftedPanelEffect && (widget.liftedPanelOffsetX || widget.liftedPanelOffsetY);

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
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform,
    transformStyle: 'preserve-3d',
    opacity,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={handleClick}
      className={cn(
        "absolute group/widget widget-transition",
        (isEditing && !isDimmed) && "outline-dashed outline-1 outline-primary",
        (!isEditing && widget.visualBoxActions && widget.visualBoxActions.length > 0) && "cursor-pointer",
        animationClasses
      )}
      style={widgetContainerStyles}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className={cn("absolute inset-0", isDimmed && "opacity-50")}
        style={{ pointerEvents: 'none' }}
      >
        {hasDropShadow && (
          <defs>
            <filter id={uniqueFilterId} x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow
                dx={widget.liftedPanelOffsetX || 0}
                dy={widget.liftedPanelOffsetY || 0}
                stdDeviation={widget.liftedPanelBlur || 0}
                floodColor={widget.liftedPanelShadowColor1 || 'rgba(0,0,0,0.1)'}
              />
            </filter>
          </defs>
        )}
        <path
          d={widget.svgPath || ''}
          fill={fillColor || 'none'}
          stroke={strokeColor || 'hsl(var(--foreground))'}
          strokeWidth={strokeWidth ?? 1}
          style={{
            filter: hasDropShadow ? `url(#${uniqueFilterId})` : 'none',
          }}
        />
      </svg>

      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default VectorDrawingWidget;
