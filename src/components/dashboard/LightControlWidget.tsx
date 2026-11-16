
'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { Slider as ShadcnSlider } from '@/components/ui/slider';
import { GripVertical, AlertTriangle, Lightbulb, ChevronDown, ChevronUp } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
// Style Template Support - see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
import { useStyleTemplate } from '@/hooks/useStyleTemplate';
import {
  getFriendlyNameHelper,
  DEFAULT_LIGHT_MATCH_COLOR,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface LightControlWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULT_ON_COLOR = '#FACC15';
const DEFAULT_OFF_COLOR = '#4B5563';
const DEFAULT_ON_TEXT_COLOR = '#FFFFFF';
const DEFAULT_OFF_TEXT_COLOR = '#E5E7EB';
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_WEIGHT = '500';
const DEFAULT_EXPANDED_HEIGHT = 180;
const MIN_LIGHT_COLLAPSED_HEIGHT_PX = 60;
const EXPANDED_CONTROLS_MIN_HEIGHT = 110;
const DEFAULT_AUTO_CLOSE_DELAY = 0; // 0 means never auto-close
const DEFAULT_SHOW_ICON = true;

const hexToRgb = (hex: string): [number, number, number] | null => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
    : null;
};

const rgbToHex = (r: number, g: number, b: number): string => {
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
};


export const LightControlWidget: React.FC<LightControlWidgetProps> = ({
  widget: rawWidget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities, // This is fallback
  callService,
  onMouseDown,
}) => {
  // Apply style template if linked - merges template styles into widget config
  // See src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
  const widget = useStyleTemplate(rawWidget);

  const [currentBrightnessPct, setCurrentBrightnessPct] = useState<number>(0);
  const [isBrightnessDragging, setIsBrightnessDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedColorHex, setSelectedColorHex] = useState<string>('#FFFFFF');
  const [selectedColorTempMireds, setSelectedColorTempMireds] = useState<number>(0);
  const [isColorTempDragging, setIsColorTempDragging] = useState(false);

  const autoCloseTimerRef = useRef<NodeJS.Timeout | null>(null);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;


  const isLightOn = entity?.state === 'on';

  const supportedColorModes = entity?.attributes?.supported_color_modes || [];
  const supportsColor = supportedColorModes.some((mode: string) => ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].includes(mode));
  const supportsColorTemp = supportedColorModes.includes('color_temp');
  const minMireds = entity?.attributes?.min_mireds || 153;
  const maxMireds = entity?.attributes?.max_mireds || 500;

  useEffect(() => {
    if (entity && !isBrightnessDragging) {
      if (entity.state === 'on' && typeof entity.attributes.brightness === 'number') {
        setCurrentBrightnessPct(Math.round((entity.attributes.brightness / 255) * 100));
      } else if (entity.state === 'off') {
        setCurrentBrightnessPct(0);
      }
    }
    if (entity && entity.state === 'on') {
      if (supportsColor && entity.attributes.rgb_color) {
        const [r, g, b] = entity.attributes.rgb_color;
        setSelectedColorHex(rgbToHex(r, g, b));
      }
      if (supportsColorTemp && typeof entity.attributes.color_temp === 'number' && !isColorTempDragging) {
        setSelectedColorTempMireds(entity.attributes.color_temp);
      }
    } else if (!entity && !isBrightnessDragging) {
      setCurrentBrightnessPct(0);
    }

  }, [entity, isBrightnessDragging, supportsColor, supportsColorTemp, isColorTempDragging]);


  useEffect(() => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }

    if (isExpanded && !isEditing && widget.autoCloseDelay && widget.autoCloseDelay > 0) {
      autoCloseTimerRef.current = setTimeout(() => {
        setIsExpanded(false);
      }, widget.autoCloseDelay * 1000);
    }

    return () => {
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
      }
    };
  }, [isExpanded, widget.autoCloseDelay, isEditing]);

  const handleToggleExpansion = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    setIsExpanded(!isExpanded);
  };


  const handleToggleLight = useCallback(() => {
    if (isEditing || !entity || !widget.entityId) return;
    const connectionIdToUse = widget.haConnectionId || null;
    callService(connectionIdToUse, 'light', 'toggle', undefined, { entity_id: widget.entityId })
      .catch(err => console.error("Error toggling light:", err));
  }, [isEditing, entity, widget.entityId, widget.haConnectionId, callService]);

  const handleBrightnessChange = useCallback((value: number[]) => {
    setCurrentBrightnessPct(value[0]);
  }, []);

  const handleBrightnessCommit = useCallback((value: number[]) => {
    setIsBrightnessDragging(false);
    if (!entity || !widget.entityId) return;

    const brightnessPct = value[0];
    const serviceData: Record<string, any> = { brightness_pct: brightnessPct };
    const connectionIdToUse = widget.haConnectionId || null;

    if (brightnessPct === 0 && isLightOn) {
      callService(connectionIdToUse, 'light', 'turn_off', undefined, { entity_id: widget.entityId })
        .catch(err => console.error("Error turning off light:", err));
    } else if (brightnessPct > 0) {
      if (supportsColor && entity.attributes.rgb_color) {
        serviceData.rgb_color = entity.attributes.rgb_color;
      }
      if (supportsColorTemp && entity.attributes.color_temp) {
        serviceData.color_temp = entity.attributes.color_temp;
      }
      callService(connectionIdToUse, 'light', 'turn_on', serviceData, { entity_id: widget.entityId })
        .catch(err => console.error("Error setting light brightness:", err));
    }
  }, [entity, widget.entityId, widget.haConnectionId, callService, isLightOn, supportsColor, supportsColorTemp]);

  const handleColorChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const newColorHex = event.target.value;
    setSelectedColorHex(newColorHex);
    if (!entity || !widget.entityId) return;

    const rgb = hexToRgb(newColorHex);
    const connectionIdToUse = widget.haConnectionId || null;
    if (rgb) {
      const serviceData: Record<string, any> = { rgb_color: rgb };
      if (currentBrightnessPct > 0) {
        serviceData.brightness_pct = currentBrightnessPct;
      } else if (!isLightOn) {
        serviceData.brightness_pct = 50;
      }
      callService(connectionIdToUse, 'light', 'turn_on', serviceData, { entity_id: widget.entityId })
        .catch(err => console.error("Error setting light color:", err));
    }
  };

  const handleColorTempChange = (value: number[]) => {
    setSelectedColorTempMireds(value[0]);
  };

  const handleColorTempCommit = useCallback((value: number[]) => {
    setIsColorTempDragging(false);
    if (!entity || !widget.entityId) return;

    const mireds = value[0];
    const serviceData: Record<string, any> = { color_temp: mireds };
    if (currentBrightnessPct > 0) {
      serviceData.brightness_pct = currentBrightnessPct;
    } else if (!isLightOn) {
      serviceData.brightness_pct = 50;
    }
    const connectionIdToUse = widget.haConnectionId || null;
    callService(connectionIdToUse, 'light', 'turn_on', serviceData, { entity_id: widget.entityId })
      .catch(err => console.error("Error setting color temperature:", err));
  }, [entity, widget.entityId, widget.haConnectionId, callService, currentBrightnessPct, isLightOn]);


  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const showNameEffective = widget.showName ?? true;
  const showIconEffective = widget.showIcon ?? DEFAULT_SHOW_ICON;
  const displayName = widget.customDisplayName || getFriendlyNameHelper(widget.entityId, effectiveEntities);
  const onBgColor = widget.onStateColor || DEFAULT_ON_COLOR;
  const offBgColor = widget.offStateColor || DEFAULT_OFF_COLOR;
  const onTextColor = widget.onStateTextColor || DEFAULT_ON_TEXT_COLOR;
  const offTextColor = widget.offStateTextColor || DEFAULT_OFF_TEXT_COLOR;

  const lightMatchColor = widget.lightMatchColor ?? DEFAULT_LIGHT_MATCH_COLOR;
  const { rgb_color } = entity?.attributes || {};

  let currentBgColor = isLightOn ? onBgColor : offBgColor;
  if (isLightOn && lightMatchColor && Array.isArray(rgb_color) && rgb_color.length === 3) {
    currentBgColor = `rgb(${rgb_color.join(', ')})`;
  }

  let currentTextColor = isLightOn ? onTextColor : offTextColor;
  if (widget.transparentBackground) {
    currentTextColor = 'hsl(var(--foreground))';
  }

  const actualDisplayHeight = isExpanded ? (widget.expandedHeight || DEFAULT_EXPANDED_HEIGHT) : (widget.height || MIN_LIGHT_COLLAPSED_HEIGHT_PX);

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

  const renderPreviewContent = () => {
    let errorMsg: string | null = null;
    if (isEditing && !entity && widget.entityId && !isDimmed) {
      errorMsg = 'Entity not found';
    } else if (isEditing && !widget.entityId && !isDimmed) {
      errorMsg = 'Select a light entity';
    }

    const showExpandedControls = isExpanded && (supportsColor || supportsColorTemp);

    const isContentOverflowing = showExpandedControls && actualDisplayHeight < (MIN_LIGHT_COLLAPSED_HEIGHT_PX + EXPANDED_CONTROLS_MIN_HEIGHT * 0.4);

    return (
      <div
        className={cn(
          "w-full h-full flex flex-col items-stretch justify-between p-3 shadow-md transition-all duration-300 ease-in-out",
          (isEditing && isDimmed) && "opacity-60 pointer-events-none",
          animationClasses // Added animation classes here, since this div has the background
        )}
        style={{
          backgroundColor: widget.transparentBackground ? 'transparent' : currentBgColor,
          color: currentTextColor,
          height: `${actualDisplayHeight}px`,
          borderRadius: `${widget.borderRadiusTopLeft ?? 8}px ${widget.borderRadiusTopRight ?? 8}px ${widget.borderRadiusBottomRight ?? 8}px ${widget.borderRadiusBottomLeft ?? 8}px`,
          ...animationStyles // Added animation styles here
        }}
      >
        <div className="w-full h-full flex flex-col"> {/* Removed animationClasses from here */}
          {/* Main Controls Area */}
          <div className="flex flex-col flex-shrink-0" onClick={handleToggleLight} style={{ cursor: isEditing ? 'default' : 'pointer' }}>
            <div className="flex justify-between items-start">
              {showNameEffective && (
                <div
                  className="font-medium truncate flex-grow"
                  style={{
                    fontFamily: widget.fontFamily || DEFAULT_FONT_FAMILY,
                    fontWeight: widget.fontWeight || DEFAULT_FONT_WEIGHT,
                    fontSize: '0.875rem',
                  }}
                  title={displayName}
                >
                  {displayName}
                </div>
              )}
              {showIconEffective && <Lightbulb size={18} className={cn("ml-2 flex-shrink-0", isLightOn ? 'text-yellow-300' : 'opacity-50')} />}
            </div>

            <div
              className="mt-2"
              onClick={(e) => e.stopPropagation()}
            >
              <ShadcnSlider
                value={[currentBrightnessPct]}
                onValueChange={handleBrightnessChange}
                onPointerDown={() => !isEditing && setIsBrightnessDragging(true)}
                onValueCommit={handleBrightnessCommit}
                max={100}
                step={1}
                className={cn("w-full", (isEditing || !entity) && "opacity-50 cursor-not-allowed")}
                disabled={isEditing || !entity || isDimmed}
                aria-label={`${displayName} brightness`}
              />
            </div>
          </div>

          {/* Expand Toggle & Expanded Controls */}
          {(supportsColor || supportsColorTemp) && (
            <div className="flex flex-col mt-1 overflow-hidden flex-grow min-h-0">
              {isContentOverflowing && isExpanded && (
                <p className="text-xs text-center text-destructive-foreground/70 bg-destructive/50 rounded-sm py-0.5 mb-1 flex-shrink-0">
                  Widget too small for all controls.
                </p>
              )}
              {showExpandedControls && (
                <div className="space-y-2 py-2 border-t border-current/20 flex-grow overflow-y-auto min-h-0" onClick={(e) => e.stopPropagation()}>
                  {supportsColor && (
                    <div className="flex items-center justify-between">
                      <label htmlFor={`color-picker-${widget.id}`} className="text-xs mr-2">Color:</label>
                      <Input
                        type="color"
                        id={`color-picker-${widget.id}`}
                        value={selectedColorHex}
                        onChange={handleColorChange}
                        className="h-7 w-16 p-0.5 rounded-sm bg-transparent border-current/30 focus:ring-offset-0 focus:ring-1 focus:ring-current/50"
                        disabled={isEditing || !entity || isDimmed}
                        title="Light Color"
                      />
                    </div>
                  )}
                  {supportsColorTemp && (
                    <div className="space-y-1">
                      <label htmlFor={`temp-slider-${widget.id}`} className="text-xs block">Temperature:</label>
                      <ShadcnSlider
                        id={`temp-slider-${widget.id}`}
                        value={[selectedColorTempMireds]}
                        onValueChange={handleColorTempChange}
                        onPointerDown={() => !isEditing && setIsColorTempDragging(true)}
                        onValueCommit={handleColorTempCommit}
                        min={minMireds}
                        max={maxMireds}
                        step={1}
                        className={cn("w-full", (isEditing || !entity) && "opacity-50 cursor-not-allowed")}
                        disabled={isEditing || !entity || isDimmed}
                        aria-label={`${displayName} color temperature`}
                      />
                      <p className="text-xs text-right opacity-70">{selectedColorTempMireds} Mireds</p>
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-end items-center mt-auto pt-1 -mb-1 -mr-1 flex-shrink-0" onClick={handleToggleExpansion} title={isExpanded ? "Collapse Controls" : "Expand Controls"}>
                {isExpanded ?
                  <ChevronUp size={16} className="opacity-70 cursor-pointer" /> :
                  <ChevronDown size={16} className="opacity-70 cursor-pointer" />
                }
              </div>
            </div>
          )}

          {isEditing && errorMsg && !isDimmed && (
            <div className="absolute bottom-1 left-1 right-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight">
              <AlertTriangle className="inline w-2.5 h-2.5 mr-0.5" /> {errorMsg}
            </div>
          )}
        </div>
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${actualDisplayHeight}px`,
    minHeight: isEditing ? `${widget.height || MIN_LIGHT_COLLAPSED_HEIGHT_PX}px` : undefined,
    transition: 'height 0.3s ease-in-out',
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        widget.noBorder || widget.transparentBackground ? "border-transparent" : "rounded-lg", // Keep shape? Actually overflow-hidden on outer might clip the animation if it rotates?
        // If we rotate the inner card, we don't want the outer box to clip it if it goes out of bounds?
        // Actually for rotation we usually want the container to be the bounds.
        // But for "visuals" layering, the border should act as the frame.
        // Let's remove visual border from here and let the inner card handle it?
        // Light Control has a complex expandable height.
        widget.noBorder ? 'border-transparent' : (
          isEditing
            ? (isDimmed ? "border-transparent" : "border-dashed border-primary") // Editor selection
            : "border-transparent" // Visual border is likely on the inner card
        ),
      )}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {isEditing && !isDimmed && !widget.noBorder && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
