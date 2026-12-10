

'use client';

import React, { useMemo, useCallback, useState } from 'react';
import type { WidgetConfig, VisualBoxAction, ActionToggleTarget, HACallServiceMessage, DashboardConfig as AppDashboardConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { runActionSequence } from '@/lib/widgetActions';
import { GripVertical } from 'lucide-react';
import { hexToRgba } from '@/lib/utils';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_PANEL_PADDING, DEFAULT_LIFTED_PANEL_OFFSET_Y, DEFAULT_LIFTED_PANEL_OFFSET_X, DEFAULT_LIFTED_PANEL_BLUR, DEFAULT_LIFTED_PANEL_SPREAD, DEFAULT_SUNKEN_PANEL_INSET, DEFAULT_SUNKEN_PANEL_BLUR, DEFAULT_PERSPECTIVE, DEFAULT_ROTATE_X, DEFAULT_ROTATE_Y, DEFAULT_ROTATE_Z } from './widget-properties/properties-constants';
import type { HACallServiceMessage as HAMessage } from '@/types/home-assistant';
import { resolveDynamicColor } from '@/lib/dynamicColor';

interface VisualBoxWidgetPropertiesProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

import { VisualBoxItem, calculateDynamicShadow, getShapePathData, VisualBoxItemProps } from './shared/VisualBoxItem';
import { BackgroundEffectLayer } from './effects/BackgroundEffectLayer';
import { SceneLightingLayer } from './effects/SceneLightingLayer';
import { edgeFadeStyle, edgeFadeSpill } from '@/lib/edgeFade';
import type { SceneLightingOverride } from '@/lib/sceneLighting';


export const VisualBoxWidget: React.FC<VisualBoxWidgetPropertiesProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const { dashboardConfig, updateWidget, selectedWidgetIds } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, { x: number; y: number; width: number; height: number; }>>({});
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  // For dynamic colour bindings ("entity:light.x" resolves to the light's
  // live colour) — see src/lib/dynamicColor.ts.
  const bindingEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const computedStyles = useMemo(() => {
    const defaults = {
      shouldHide: false,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      rotation: widget.rotation ?? 0,
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
      perspective: widget.perspective,
      rotateX: widget.rotateX,
      rotateY: widget.rotateY,
      rotateZ: widget.rotateZ,
      backgroundColor: widget.backgroundColor,
      opacity: widget.opacity ?? 1,
      borderColor: widget.borderColor,
      borderWidth: widget.borderWidth,
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      disableSpecialEffects: false, // Default to not disabling
      boxBackgroundEffect: widget.boxBackgroundEffect,
      sceneLightingOverride: undefined as SceneLightingOverride | undefined,
      animationType: widget.animationType ?? 'none',
      animationDuration: widget.animationDuration ?? 4,
      animationRotationSpeed: widget.animationRotationSpeed ?? 10,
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
                backgroundColor: condition.backgroundColor || computedResult.backgroundColor,
                opacity: condition.opacity ?? computedResult.opacity,
                borderColor: condition.borderColor || computedResult.borderColor,
                borderWidth: condition.borderWidth ?? computedResult.borderWidth,
                borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
                borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
                borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
                borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
                x: condition.x ?? computedResult.x,
                y: condition.y ?? computedResult.y,
                width: condition.width ?? computedResult.width,
                height: condition.height ?? computedResult.height,
                rotation: condition.rotation ?? computedResult.rotation,
                flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
                flipVertical: condition.flipVertical ?? computedResult.flipVertical,
                perspective: computedResult.perspective,
                rotateX: computedResult.rotateX,
                rotateY: computedResult.rotateY,
                rotateZ: computedResult.rotateZ,
                disableSpecialEffects: computedResult.disableSpecialEffects || !!condition.disableSpecialEffects,
                // Condition can set an effect, or force it off ({type:'none'}).
                boxBackgroundEffect: condition.overrideBoxBackgroundEffect ?? computedResult.boxBackgroundEffect,
                sceneLightingOverride: condition.overrideSceneLighting ?? computedResult.sceneLightingOverride,
                animationType: condition.animationType ?? computedResult.animationType,
                animationDuration: condition.animationDuration ?? computedResult.animationDuration,
                animationRotationSpeed: condition.animationRotationSpeed ?? computedResult.animationRotationSpeed,
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, entitiesByConnection, activeConnectionDetails]);

  const handleClick = useCallback(() => {
    if (isEditing || !widget.visualBoxActions || widget.visualBoxActions.length === 0) return;
    // Shared async sequence runner: supports every action kind plus `wait`
    // pauses, without blocking the UI. Re-entrant taps are ignored while a
    // sequence from this box is still running.
    runActionSequence(widget.id, widget.visualBoxActions, {
      callService,
      defaultConnectionId: widget.haConnectionId || null,
      onInitiateNavigation,
    });
  }, [isEditing, widget.id, widget.visualBoxActions, widget.haConnectionId, callService, onInitiateNavigation]);

  if (computedStyles.shouldHide && !isEditing) {
    return null;
  }

  const { x, y, width, height, rotation, flipHorizontal, flipVertical, perspective, rotateX, rotateY, rotateZ, opacity } = computedStyles;

  const transformParts = [];
  if (perspective) transformParts.push(`perspective(${perspective}px)`);
  if (rotateX) transformParts.push(`rotateX(${rotateX}deg)`);
  if (rotateY) transformParts.push(`rotateY(${rotateY}deg)`);
  if (rotateZ) transformParts.push(`rotateZ(${rotateZ}deg)`);
  if (rotation) transformParts.push(`rotate(${rotation}deg)`); // 2D rotation
  if (flipHorizontal) transformParts.push(`scaleX(-1)`);
  if (flipVertical) transformParts.push(`scaleY(-1)`);
  const transform = transformParts.join(' ');

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  // Glass effect: backdrop-filter MUST be on the outermost positioned div.
  // Nested elements can't use backdrop-filter because parent transforms/opacity
  // create isolated compositing groups that block the filter from seeing through.
  // Glass and Liquid Glass are mutually exclusive — if both are somehow true, glass wins.
  const isGlassActive = widget.enableGlassEffect && !computedStyles.disableSpecialEffects;
  const isLiquidGlassActive = widget.enableLiquidGlassEffect && !isGlassActive && !computedStyles.disableSpecialEffects;
  const needsBackdropFilter = isGlassActive || isLiquidGlassActive;
  const glassBlur = isLiquidGlassActive
    ? (widget.liquidGlassBlur ?? 16)
    : (widget.glassEffectBlur ?? 16);

  // Compute border-radius for the outermost container (needed for glass clipping)
  const { borderRadiusTopLeft: brTL, borderRadiusTopRight: brTR, borderRadiusBottomRight: brBR, borderRadiusBottomLeft: brBL } = computedStyles;
  const borderRadiusStr = (brTL || brTR || brBR || brBL)
    ? `${brTL}px ${brTR}px ${brBR}px ${brBL}px`
    : undefined;

  // Edge fade: a mask over the box's visual content (background, effects,
  // lighting) so it dissolves into the canvas. The glass blur lives on the
  // outer element, so with glass on the mask goes there too, outline and all.
  const fadeStyle = edgeFadeStyle(widget.edgeFade);
  const fadeOnOuter = !!fadeStyle && needsBackdropFilter;
  // Spill: paint the box larger than its bounds so the fade runs out past them
  // and nothing square is left. The glass blur clips to the bounds, so no
  // spill with glass. The spill area takes no pointer events: it looks empty.
  const spill = fadeStyle && !fadeOnOuter ? edgeFadeSpill(widget.edgeFade) : 0;
  const paintWidth = width + 2 * spill;
  const paintHeight = height + 2 * spill;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget widget-transition",
        "flex items-center justify-center",
        isEditing && (isDimmed || computedStyles.shouldHide ? "border-transparent" : "outline-dashed outline-1 outline-primary"),
      )}
      style={{
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
        zIndex: widget.zIndex,
        transform: transform || undefined,
        // flat (see GroupWidgetContainer): coplanar children render the same,
        // but preserve-3d breaks hit-testing on tilted regions behind z=0.
        transformStyle: transform ? 'flat' as const : undefined,
        opacity: opacity ?? 1,
        // Scene lighting blends with multiply/screen: isolate so the tint
        // affects only this box, not whatever lies beneath it on the canvas.
        isolation: widget.sceneLighting?.enabled ? 'isolate' as const : undefined,
        // Glass effect: apply backdrop-filter at this level so it can see
        // through to sibling widgets on the canvas
        ...(needsBackdropFilter ? {
          backdropFilter: `blur(${glassBlur}px)${isLiquidGlassActive ? ` saturate(${widget.liquidGlassSaturation ?? 1.2})` : ''}`,
          WebkitBackdropFilter: `blur(${glassBlur}px)${isLiquidGlassActive ? ` saturate(${widget.liquidGlassSaturation ?? 1.2})` : ''}`,
          borderRadius: borderRadiusStr,
          overflow: 'hidden' as const,
        } : {}),
        ...(fadeOnOuter ? fadeStyle : {}),
      }}
    >
      <div
        className="absolute flex items-center justify-center"
        style={{
          top: -spill, left: -spill, width: paintWidth, height: paintHeight,
          pointerEvents: spill > 0 ? 'none' : undefined,
          ...(fadeStyle && !fadeOnOuter ? fadeStyle : {}),
        }}
      >
      {computedStyles.boxBackgroundEffect && computedStyles.boxBackgroundEffect.type !== 'none' && !computedStyles.disableSpecialEffects && (
        <div
          style={{
            position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none',
            // Clip the effect to the box's SHAPE (heart/star/circle…); rectangles
            // keep the corner-radius clip.
            ...(widget.visualBoxShape && widget.visualBoxShape !== 'rectangle'
              ? { clipPath: `path('${getShapePathData(widget.visualBoxShape, paintWidth, paintHeight)}')` }
              : { borderRadius: borderRadiusStr }),
          }}
        >
          <BackgroundEffectLayer config={computedStyles.boxBackgroundEffect} uid={widget.id} />
        </div>
      )}
      <VisualBoxItem
        width={paintWidth}
        height={paintHeight}
        shape={widget.visualBoxShape}
        backgroundColor={resolveDynamicColor(computedStyles.backgroundColor, bindingEntities)}
        borderColor={resolveDynamicColor(computedStyles.borderColor, bindingEntities)}
        borderWidth={computedStyles.borderWidth}
        borderRadiusTopLeft={computedStyles.borderRadiusTopLeft}
        borderRadiusTopRight={computedStyles.borderRadiusTopRight}
        borderRadiusBottomRight={computedStyles.borderRadiusBottomRight}
        borderRadiusBottomLeft={computedStyles.borderRadiusBottomLeft}
        glassEffectOutlineWidth={widget.glassEffectOutlineWidth}
        glassEffectOutlineColor={widget.glassEffectOutlineColor}

        enableFloatingDotsEffect={widget.enableFloatingDotsEffect}
        enableModernGradientEffect={widget.enableModernGradientEffect}
        enableAnimatedGradientEffect={widget.enableAnimatedGradientEffect}
        enableGlassEffect={widget.enableGlassEffect}
        enableLiquidGlassEffect={widget.enableLiquidGlassEffect}
        enableLiftedPanelEffect={widget.enableLiftedPanelEffect}
        enableSunkenPanelEffect={widget.enableSunkenPanelEffect}
        enableInnerShadowEffect={widget.enableInnerShadowEffect}
        disableSpecialEffects={computedStyles.disableSpecialEffects}

        effectConfig={widget} // Pass the whole widget config as it matches effect props

        animationType={computedStyles.animationType}
        animationDuration={computedStyles.animationDuration}
        animationRotationSpeed={computedStyles.animationRotationSpeed}


        cropTop={widget.cropTop}
        cropRight={widget.cropRight}
        cropBottom={widget.cropBottom}
        cropLeft={widget.cropLeft}

        onClick={handleClick}
        className={(!isEditing && widget.visualBoxActions && widget.visualBoxActions.length > 0) ? "cursor-pointer" : ""}
      />

      {widget.sceneLighting?.enabled && !computedStyles.disableSpecialEffects && (
        <SceneLightingLayer
          config={widget.sceneLighting}
          entities={bindingEntities}
          isEditing={isEditing}
          override={computedStyles.sceneLightingOverride}
          style={widget.visualBoxShape && widget.visualBoxShape !== 'rectangle'
            ? { clipPath: `path('${getShapePathData(widget.visualBoxShape, paintWidth, paintHeight)}')` }
            : { borderRadius: borderRadiusStr }}
        />
      )}
      </div>
      {spill > 0 && !isEditing && widget.visualBoxActions && widget.visualBoxActions.length > 0 && (
        // The painted box ignores pointers while spilling; the box's own bounds still take the tap.
        <div className="absolute inset-0 cursor-pointer" onClick={handleClick} />
      )}
      {showDragHandle && (
        <div
          className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150"
          title="Drag widget"
        >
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
