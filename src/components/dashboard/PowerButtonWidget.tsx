'use client';

import type React from 'react';
import { useCallback, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, Power as PowerIcon } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
// Style Template Support - see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
import { useStyleTemplate } from '@/hooks/useStyleTemplate';
import {
  getFriendlyNameHelper,
  DEFAULT_POWER_BUTTON_OFF_COLOR,
  DEFAULT_POWER_BUTTON_BORDER_OFF,
  DEFAULT_POWER_BUTTON_SHADOW_OFF,
  DEFAULT_POWER_BUTTON_ON_COLOR,
  DEFAULT_POWER_BUTTON_BORDER_ON,
  DEFAULT_POWER_BUTTON_GLOW_COLOR,
  DEFAULT_POWER_BUTTON_SCALE_FACTOR,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface PowerButtonWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

export const PowerButtonWidget: React.FC<PowerButtonWidgetProps> = ({
  widget: rawWidget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities,
  callService,
  onMouseDown,
}) => {
  // Apply style template if linked - merges template styles into widget config
  // See src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
  const widget = useStyleTemplate(rawWidget);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const handleToggle = async () => {
    if (isEditing || !widget.entityId) return;
    const entity = effectiveEntities[widget.entityId];
    if (!entity) return;

    const domain = entity.domain;
    const connectionIdToUse = widget.haConnectionId || null;

    try {
      await callService(connectionIdToUse, domain, 'toggle', undefined, { entity_id: widget.entityId });
    } catch (error) {
      console.error(`Failed to toggle ${widget.entityId}:`, error);
    }
  };

  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const isChecked = entity ? entity.state === 'on' : false;
  const friendlyName = entity ? getFriendlyNameHelper(widget.entityId, effectiveEntities) : (widget.entityId || 'Power Button');

  const renderContent = () => {
    let errorMsg: string | null = null;
    if (isEditing && !entity && widget.entityId && !isDimmed) {
      errorMsg = 'Entity not found';
    } else if (isEditing && !widget.entityId && !isDimmed) {
      errorMsg = 'Select an entity in Properties';
    }

    const scaleFactor = widget.powerButtonScaleFactor ?? DEFAULT_POWER_BUTTON_SCALE_FACTOR;
    const buttonDiameter = Math.max(20, Math.min(widget.width, widget.height) * scaleFactor);
    const dynamicFontSize = Math.max(10, buttonDiameter * 0.25);

    const powerButtonDynamicStyle: Record<string, any> = {
      '--power-bg-color-off': widget.powerButtonOffColor || DEFAULT_POWER_BUTTON_OFF_COLOR,
      '--power-icon-color-off': widget.powerButtonOffColor || DEFAULT_POWER_BUTTON_OFF_COLOR,
      '--power-border-color-off': widget.powerButtonBorderColorOff || DEFAULT_POWER_BUTTON_BORDER_OFF,
      '--power-shadow-color-off': widget.powerButtonShadowColorOff || DEFAULT_POWER_BUTTON_SHADOW_OFF,
      '--power-bg-color-on': widget.powerButtonOnColor || DEFAULT_POWER_BUTTON_ON_COLOR,
      '--power-icon-color-on': widget.powerButtonOnColor || DEFAULT_POWER_BUTTON_ON_COLOR,
      '--power-border-color-on': widget.powerButtonBorderColorOn || DEFAULT_POWER_BUTTON_BORDER_ON,
      '--power-glow-color': widget.powerButtonGlowColor || DEFAULT_POWER_BUTTON_GLOW_COLOR,
      width: `${buttonDiameter}px`,
      height: `${buttonDiameter}px`,
      fontSize: `${dynamicFontSize}px`,
    };

    return (
      <div className={cn(
        "w-full h-full flex flex-col items-center justify-center p-0 text-center",
        (isEditing && isDimmed) && "opacity-60"
      )}
      >
        <button
          type="button"
          onClick={handleToggle}
          disabled={isEditing || !entity}
          className={cn(
            "power-toggle-button",
            isChecked && "on",
            (isEditing || !entity) && 'cursor-default'
          )}
          style={powerButtonDynamicStyle}
          title={isEditing ? "Click to select/drag widget" : (friendlyName || 'Toggle Power')}
        >
          <PowerIcon />
        </button>
        {isEditing && errorMsg && !isDimmed && (
          <div className="absolute bottom-0 left-0 right-0 p-1 bg-destructive/20 text-destructive text-xs text-center">
            <AlertTriangle className="inline w-3 h-3 mr-1" /> {errorMsg}
          </div>
        )}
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
        "absolute group/widget overflow-hidden widget-transition",
        "flex items-center justify-center",
        // Editor Selection Border
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full flex items-center justify-center", // Added flex centering to match outer
          animationClasses,
          // Widget Visuals
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-transparent'),
          widget.noBorder ? 'border-transparent' : "border-transparent" // PowerButton seems to not support container border in view mode yet, keeping logic consistent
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