
'use client';

import { perspectivePrefix } from '@/lib/widgetTransform';
import type React from 'react';
import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import type { WidgetConfig, ConditionConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
// Style Template Support - see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
import { useStyleTemplate } from '@/hooks/useStyleTemplate';
import { useEntityExtras } from '@/hooks/useEntityExtras';
import { entityControl } from '@/lib/entityControl';
import {
  getFriendlyNameHelper,
  getNestedValueFromPath,
  DEFAULT_SLIDER_TRACK_COLOR_ON_HEX,
  DEFAULT_SLIDER_TRACK_COLOR_OFF_HEX,
  DEFAULT_SLIDER_TEXT_COLOR_ON_HEX,
  DEFAULT_SLIDER_TEXT_COLOR_OFF_HEX,
  DEFAULT_BUTTON_FONT_FAMILY,
  DEFAULT_BUTTON_FONT_SIZE_PX,
  DEFAULT_BUTTON_FONT_WEIGHT,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
  applyTransforms,
} from './widget-properties/properties-constants';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';

interface SliderWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const MIN_PREVIEW_HEIGHT_EDIT_MODE = 1;

const DEFAULT_MIN_VALUE = 0;
const DEFAULT_MAX_VALUE = 100;
const DEFAULT_STEP = 1;
const DEFAULT_TRACK_COLOR_HEX = '#4A5568';
const DEFAULT_BAR_COLOR_HEX = '#3B82F6';
const DEFAULT_THUMB_COLOR_HEX = '#FFFFFF';
const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_SIZE_PX = 12;
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_TEXT_ALIGN = 'center' as WidgetConfig['textAlign'];
const DEFAULT_SHOW_NAME = true;
const DEFAULT_SHOW_VALUE = true;
const SLIDER_STATE_PATH_VALUE = "state";

const getServiceCallDetails = (entityDomain: string, attributePath?: string, entityId?: string): { service: string, attributeName: string, overrideDomain?: string } | null => {
  switch (entityDomain) {
    case 'light':
      if (attributePath?.endsWith('brightness')) return { service: 'turn_on', attributeName: 'brightness' };
      return { service: 'turn_on', attributeName: 'brightness_pct' };
    case 'media_player':
      return { service: 'volume_set', attributeName: 'volume_level' };
    case 'fan':
      return { service: 'set_percentage', attributeName: 'percentage' };
    case 'cover':
      if (attributePath === 'attributes.position') return { service: 'set_cover_position', attributeName: 'position' };
      if (attributePath === 'attributes.tilt_position') return { service: 'set_cover_tilt_position', attributeName: 'tilt_position' };
      return null;
    case 'input_number':
    case 'number':
      return { service: 'set_value', attributeName: 'value' };
    case 'sensor':
      // Global Device sensor entities - determine action from entity ID
      if (entityId?.includes('_volume')) {
        // Volume control - map to media_player.volume_set
        return { service: 'volume_set', attributeName: 'volume_level', overrideDomain: 'media_player' };
      }
      if (entityId?.includes('_brightness')) {
        // Brightness control - map to light.turn_on with brightness_pct
        return { service: 'turn_on', attributeName: 'brightness_pct', overrideDomain: 'light' };
      }
      return null;
    default:
      return null;
  }
};

export const SliderWidget: React.FC<SliderWidgetProps> = ({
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

  const trackRef = useRef<HTMLDivElement>(null);
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  // Target may be a `pair:<id>` virtual device — resolve to the entity that's
  // actually active so the slider reads/controls the live speaker.
  const mediaPairs = useMediaPairsStore(s => s.pairs);
  const resolvedRef = useMemo(() => resolveMediaRef(widget.entityId, effectiveEntities, mediaPairs), [widget.entityId, effectiveEntities, mediaPairs]);
  const targetEntityId = resolvedRef?.entityId;
  // A track's live position is read (and dragged) like any other value.
  const entity = useEntityExtras(resolvedRef?.entity ?? null, targetEntityId, widget.valueAttributePath);

  // The entity's own number, limits and "set it" call, for the kinds of entity
  // this slider has no older rule for (thermostats, water heaters, humidifiers,
  // counters, valves, a light's colour temperature, a track's position).
  const control = useMemo(() => entityControl(entity, widget.valueAttributePath), [entity, widget.valueAttributePath]);
  const range = useMemo(() => {
    const own = widget.rangeFromEntity && control && Number.isFinite(control.min) && Number.isFinite(control.max) && control.max > control.min;
    return {
      min: own ? control.min : widget.minValue ?? DEFAULT_MIN_VALUE,
      max: own ? control.max : widget.maxValue ?? DEFAULT_MAX_VALUE,
      step: own ? control.step : widget.step ?? DEFAULT_STEP,
    };
  }, [widget.rangeFromEntity, widget.minValue, widget.maxValue, widget.step, control]);

  // Helper to resolve value with smart fallbacks (e.g. media_player volume_level)
  const resolveAutoFallbackValue = useCallback((ent: any, path?: string): number | null => {
    if (!ent) return null;
    const p = path || SLIDER_STATE_PATH_VALUE;

    // 1. Try exact path
    const raw = getNestedValueFromPath(ent, p);
    const num = typeof raw === 'number' ? raw : parseFloat(String(raw));

    // Only log if we have an entity to avoid spam
    // console.log(`[SliderDebug] Resolve ${ent.entity_id} path=${p} raw=${raw} num=${num}`);

    if (!isNaN(num)) {
      // media_player volume_level is 0-1; scale to the slider's 0-100 range when
      // the attribute was picked explicitly (the "smart fallback" below only
      // fires when the exact path misses).
      if (ent.domain === 'media_player' && /volume_level$/.test(p) && num >= 0 && num <= 1) {
        const max = widget.maxValue ?? DEFAULT_MAX_VALUE;
        if (max > 1) return Math.round(num * 100);
      }
      return num;
    }

    // 2. Domain-specific fallbacks (Smart Autocorrect)

    // Media Player
    if (ent.domain === 'media_player') {
      // Using 'volume' but need 'volume_level'?
      const vol = ent.attributes?.volume_level;
      const volNum = typeof vol === 'number' ? vol : parseFloat(String(vol));
      if (!isNaN(volNum)) {
        const max = widget.maxValue ?? DEFAULT_MAX_VALUE;
        if (max > 1) {
          // volume_level is 0-1, but slider is usually 0-100
          const pct = Math.round(volNum * 100);
          console.log(`[SliderDebug] Auto-corrected media_player volume (0-100) for ${ent.entity_id}: ${pct}`);
          return pct;
        } else {
          // Slider is configured for 0-1 (e.g. max=1), so return raw 0-1 value
          console.log(`[SliderDebug] Using raw media_player volume (0-1) for ${ent.entity_id}: ${volNum}`);
          return volNum;
        }
      }
    }

    // Light
    if (ent.domain === 'light') {
      const brightness = ent.attributes?.brightness;
      const brightNum = typeof brightness === 'number' ? brightness : parseFloat(String(brightness));

      if (!isNaN(brightNum)) {
        // Heuristic: If max value is > 100, assume raw brightness (0-255).
        // If max value is <= 100, assume percentage (0-100).
        const max = widget.maxValue ?? DEFAULT_MAX_VALUE;

        if (max > 100) {
          console.log(`[SliderDebug] Auto-corrected light brightness (raw) for ${ent.entity_id}: ${brightNum}`);
          return brightNum;
        } else {
          const pct = Math.round((brightNum / 255) * 100);
          console.log(`[SliderDebug] Auto-corrected light brightness (pct) for ${ent.entity_id}: ${pct}`);
          return pct;
        }
      }
    }

    // Fan
    if (ent.domain === 'fan') {
      const pct = ent.attributes?.percentage;
      const pctNum = typeof pct === 'number' ? pct : parseFloat(String(pct));
      if (!isNaN(pctNum)) {
        console.log(`[SliderDebug] Auto-corrected fan percentage for ${ent.entity_id}: ${pctNum}`);
        return pctNum;
      }
    }

    // Cover
    if (ent.domain === 'cover') {
      const pos = ent.attributes?.current_position;
      const posNum = typeof pos === 'number' ? pos : parseFloat(String(pos));
      if (!isNaN(posNum)) {
        console.log(`[SliderDebug] Auto-corrected cover position for ${ent.entity_id}: ${posNum}`);
        return posNum;
      }
    }

    // 3. The entity's own settable number (a thermostat's target, and so on).
    const own = entityControl(ent, p);
    if (own && own.value !== null) return own.value;

    // 4. Fallback to State (if numeric)
    const stateVal = parseFloat(ent.state);
    if (!isNaN(stateVal)) {
      console.log(`[SliderDebug] Fallback to state for ${ent.entity_id}: ${stateVal}`);
      return stateVal;
    }

    return null;
  }, [widget.maxValue]);

  // State can be null initially to represent "loading" or "unknown", preventing visual reset to 0
  const [currentValue, setCurrentValue] = useState<number | null>(() => {
    return resolveAutoFallbackValue(entity, widget.valueAttributePath);
  });

  const [isDragging, setIsDragging] = useState(false);
  const valueOnDragRef = useRef(currentValue ?? range.min);

  useEffect(() => {
    if (entity && !isDragging) {
      const value = resolveAutoFallbackValue(entity, widget.valueAttributePath);

      if (value !== null) {
        const clamped = Math.min(range.max, Math.max(range.min, value));
        setCurrentValue(clamped);
        if (!isDragging) {
          valueOnDragRef.current = clamped;
        }
      }
    }
  }, [entity, widget.valueAttributePath, range.min, range.max, isDragging, resolveAutoFallbackValue]);

  const conditionOverrides = useConditionOverrides(widget, effectiveEntities);
  const computedStylesAndState = useMemo(() => {
    const defaults = {
      shouldHide: false,
      x: widget.x, y: widget.y, width: widget.width, height: widget.height,
      trackColor: widget.trackColor || DEFAULT_TRACK_COLOR_HEX,
      barColor: widget.barColor || DEFAULT_BAR_COLOR_HEX,
      thumbColor: widget.thumbColor || DEFAULT_THUMB_COLOR_HEX,
      hideThumb: widget.hideThumb ?? false,
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      rotation: widget.rotation ?? 0,
      displayText: widget.customText || (entity ? getFriendlyNameHelper(targetEntityId, effectiveEntities) : 'Slider'),
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
      fontFamily: widget.fontFamily || DEFAULT_FONT_FAMILY,
      fontSize: widget.fontSize || DEFAULT_FONT_SIZE_PX,
      fontWeight: widget.fontWeight || DEFAULT_FONT_WEIGHT,
      textAlign: widget.textAlign || DEFAULT_TEXT_ALIGN,
    };
    let computedResult = { ...defaults };
    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      computedResult = {
        ...computedResult,
        shouldHide: computedResult.shouldHide || (condition.hideWidget ?? false),
        x: condition.x ?? computedResult.x,
        y: condition.y ?? computedResult.y,
        width: condition.width ?? computedResult.width,
        height: condition.height ?? computedResult.height,
        trackColor: condition.trackColor || computedResult.trackColor,
        barColor: condition.barColor || computedResult.barColor,
        thumbColor: condition.thumbColor || computedResult.thumbColor,
        hideThumb: condition.hideThumb ?? computedResult.hideThumb,
        // borderRadius* and rotation intentionally not overridden by conditions (preserves original behavior)
        displayText: condition.customText !== undefined ? condition.customText : computedResult.displayText,
        flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
        flipVertical: condition.flipVertical ?? computedResult.flipVertical,
        fontFamily: condition.fontFamily ?? computedResult.fontFamily,
        fontSize: condition.fontSize ?? computedResult.fontSize,
        fontWeight: condition.fontWeight ?? computedResult.fontWeight,
        textAlign: condition.textAlign ?? computedResult.textAlign,
      };

    }
    return computedResult;
  }, [conditionOverrides, widget, effectiveEntities, entity]);

  const calculateValueFromPosition = useCallback((event: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement> | MouseEvent | TouchEvent): number => {
    const el = trackRef.current;
    if (!el) return valueOnDragRef.current;
    const rect = el.getBoundingClientRect();
    const clientX = 'touches' in event ? event.touches[0].clientX : event.clientX;
    const clientY = 'touches' in event ? event.touches[0].clientY : event.clientY;

    // Map the click into the TRACK's own local frame by undoing every rotation
    // applied above it — the slider's own rotation AND any rotated ancestor
    // groups (nested included). This fixes touch tracking when the slider is
    // rotated indirectly by a group rotation, which the previous per-90° logic
    // couldn't see. The track's value axis is always its local +x (0→100%).
    let totalDeg = 0;
    for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
      const tr = getComputedStyle(node).transform;
      if (tr && tr !== 'none') {
        try {
          const m = new DOMMatrix(tr);
          totalDeg += Math.atan2(m.b, m.a) * 180 / Math.PI; // rotation component
        } catch { /* unparseable transform — ignore */ }
      }
    }
    const rad = totalDeg * Math.PI / 180;
    // AABB centre equals the true centre under rotation/uniform scale.
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const dx = clientX - cx, dy = clientY - cy;
    // Rotate the click vector back into local space.
    const cosN = Math.cos(-rad), sinN = Math.sin(-rad);
    const lx = dx * cosN - dy * sinN;
    // Local track width in screen px (derive the ancestor scale from the AABB).
    const W = el.offsetWidth, H = el.offsetHeight;
    const denom = Math.abs(W * Math.cos(rad)) + Math.abs(H * Math.sin(rad));
    const scale = denom > 0 ? rect.width / denom : 1;
    const localWidthScreen = (W * scale) || rect.width;
    let percentage = 0.5 + lx / localWidthScreen;

    percentage = Math.max(0, Math.min(1, percentage));
    const { min, max, step } = range;
    let rawValue = min + percentage * (max - min);
    let steppedValue = Math.round(rawValue / step) * step;
    if (step < 1) {
      const precision = String(step).split('.')[1]?.length || 2;
      steppedValue = parseFloat(steppedValue.toFixed(precision));
    }
    return Math.max(min, Math.min(max, steppedValue));
  }, [range]);

  const handleInteractionStart = useCallback((event: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>) => {
    if (isEditing) return;
    if (event.type === 'touchstart' && 'preventDefault' in event) event.preventDefault();
    const newValue = calculateValueFromPosition(event);
    setCurrentValue(newValue);
    valueOnDragRef.current = newValue;
    setIsDragging(true);
  }, [isEditing, calculateValueFromPosition]);

  const handleMove = useCallback((event: MouseEvent | TouchEvent) => {
    if (event.type === 'touchmove' && 'preventDefault' in event) event.preventDefault();
    const newValue = calculateValueFromPosition(event);
    setCurrentValue(newValue);
    valueOnDragRef.current = newValue;
  }, [calculateValueFromPosition]);

  const handleInteractionEnd = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    if (!targetEntityId || !entity) return;
    const domain = entity.domain;
    const serviceDetails = getServiceCallDetails(domain, widget.valueAttributePath, targetEntityId);
    const path = widget.valueAttributePath || '';
    // The shared control table answers for everything the older rules below do
    // not, and for the two paths they would get wrong.
    if (!serviceDetails || path.startsWith('live.') || path.endsWith('color_temp_kelvin')) {
      const call = control?.set(valueOnDragRef.current);
      if (call) {
        callService(widget.haConnectionId || null, call.domain, call.service, call.data, { entity_id: targetEntityId })
          .catch(err => console.error("Error calling service from slider:", err));
      }
      return;
    }
    if (serviceDetails) {
      const { service, attributeName, overrideDomain } = serviceDetails;

      // Normalize value for service call (some expect 0-1, others 0-100)
      let normalizedValue = valueOnDragRef.current;
      if (attributeName === 'volume_level') {
        const max = widget.maxValue ?? DEFAULT_MAX_VALUE;
        // Only divide by 100 if we are operating on a 0-100 scale (max > 1)
        if (max > 1) {
          normalizedValue = normalizedValue / 100;
        }
      }

      const serviceData = { [attributeName]: normalizedValue };
      const connectionIdToUse = widget.haConnectionId || null;
      const domainToUse = overrideDomain || domain;

      callService(connectionIdToUse, domainToUse, service, serviceData, { entity_id: targetEntityId })
        .catch(err => console.error("Error calling service from slider:", err));
    }
  }, [isDragging, targetEntityId, entity, control, widget.valueAttributePath, widget.haConnectionId, widget.maxValue, callService]);

  useEffect(() => {
    if (!isDragging) return;
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleInteractionEnd);
    document.addEventListener('touchmove', handleMove, { passive: false });
    document.addEventListener('touchend', handleInteractionEnd);
    return () => {
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleInteractionEnd);
      document.removeEventListener('touchmove', handleMove);
      document.removeEventListener('touchend', handleInteractionEnd);
    };
  }, [isDragging, handleMove, handleInteractionEnd]);

  if (computedStylesAndState.shouldHide && !isEditing) {
    return null;
  }
  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const { min, max } = range;

  // Calculate percentage, handling null state (treat as 0% or maintain layout but hide)
  const percentage = (currentValue !== null && max !== min)
    ? ((currentValue - min) / (max - min)) * 100
    : 0;

  const { showName = DEFAULT_SHOW_NAME, showValue = DEFAULT_SHOW_VALUE, textColor = DEFAULT_TEXT_COLOR } = widget;
  const { trackColor, barColor, thumbColor, hideThumb, textAlign, fontFamily, fontSize, fontWeight } = computedStylesAndState;

  const renderPreviewContent = () => {
    let errorMsg: string | null = null;
    if (isEditing && !entity && widget.entityId && !isDimmed) errorMsg = 'Entity not found';
    else if (isEditing && !widget.entityId && !isDimmed) errorMsg = 'Configure entity';
    else if (isEditing && !(widget.valueAttributePath || 'state') && !isDimmed) errorMsg = 'Set Value Attribute Path';

    // Touch-only overlay: fully transparent in live mode (no track/bar/thumb/
    // text) but still interactive; in the editor keep a faint hint so it stays
    // selectable and visible over whatever it's laid on top of.
    const touchOnly = widget.sliderTouchOnly ?? false;
    const invisible = touchOnly && !isEditing;

    const trackStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      backgroundColor: invisible ? 'transparent' : trackColor,
      borderRadius: 'inherit',
      position: 'relative',
      cursor: isEditing ? 'default' : (isDragging ? 'grabbing' : 'grab'),
      overflow: 'hidden',
      // In the editor, render the touch-only overlay faintly so you can see the
      // widget beneath it and still position/select it. The outer container's
      // dashed border keeps it crisply selectable.
      opacity: (touchOnly && isEditing) ? 0.3 : undefined,
    };
    const barStyle: React.CSSProperties = {
      width: `${percentage}%`,
      height: '100%',
      backgroundColor: barColor,
      borderRadius: 'inherit',
      transition: isDragging ? 'none' : 'width 0.1s ease-out',
    };
    const thumbSize = Math.min(computedStylesAndState.height * 0.8, computedStylesAndState.width * 0.1, 20);
    const thumbStyle: React.CSSProperties = {
      position: 'absolute',
      top: '50%',
      left: `calc(${percentage}% - ${thumbSize / 2}px)`,
      width: `${thumbSize}px`,
      height: `${thumbSize}px`,
      backgroundColor: thumbColor,
      borderRadius: '9999px',
      transform: 'translateY(-50%)',
      boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
      pointerEvents: 'none',
      transition: isDragging ? 'none' : 'left 0.1s ease-out',
      opacity: currentValue === null ? 0 : 1, // Hide thumb when loading/null
    };
    const textAlignClasses = cn({
      'justify-start text-left': textAlign === 'left',
      'justify-center text-center': textAlign === 'center',
      'justify-end text-right': textAlign === 'right',
    });

    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-0 text-center relative">
        <div ref={trackRef} style={{ ...trackStyle, width: `${computedStylesAndState.width}px`, height: `${computedStylesAndState.height}px`, minHeight: `${MIN_PREVIEW_HEIGHT_EDIT_MODE}px` }} className={cn((isEditing && isDimmed) && "opacity-60 pointer-events-none")} onMouseDown={handleInteractionStart} onTouchStart={handleInteractionStart}>
          {!invisible && <div style={barStyle} />}
          {!invisible && !hideThumb && <div style={thumbStyle} />}
          {!invisible && <div className={cn("absolute inset-0 flex flex-col px-2 pointer-events-none", textAlignClasses)} style={{ fontFamily: fontFamily, fontSize: `${fontSize}px`, fontWeight: fontWeight, color: textColor }}>
            {showName && (<span className="truncate max-w-full">{computedStylesAndState.displayText}</span>)}
            {showValue && (
              <span className="text-xs opacity-80 truncate max-w-full">
                {currentValue !== null
                  ? (() => {
                    const rawDisplay = currentValue.toFixed(range.step < 1 ? String(range.step).split('.')[1]?.length || 2 : 0);
                    if (widget.transforms && widget.transforms.length > 0) {
                      const transformedResult = applyTransforms(rawDisplay, widget.transforms, effectiveEntities);
                      if (typeof transformedResult === 'object' && transformedResult !== null && 'value' in transformedResult) {
                        return String(transformedResult.value) + (transformedResult.unit ? ` ${transformedResult.unit}` : '');
                      }
                      return String(transformedResult);
                    }
                    return rawDisplay;
                  })()
                  : '...'}
              </span>
            )}
          </div>}
        </div>
        {isEditing && errorMsg && !isDimmed && (<div className="absolute bottom-0 left-0 right-0 p-1 bg-destructive/20 text-destructive text-xs text-center"><AlertTriangle className="inline w-3 h-3 mr-1" /> {errorMsg}</div>)}
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomLeft, borderRadiusBottomRight, x, y, width, height } = computedStylesAndState;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `${perspectivePrefix(widget)}rotate(${rotation || 0}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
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
        "absolute group/widget widget-transition", // Removed overflow-hidden
        "flex items-center justify-center",
        // Editor Selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        (computedStylesAndState.shouldHide && isEditing) && 'border-destructive opacity-70'
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full",
          animationClasses,
          // Widget Visuals
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-transparent'),
          widget.noBorder ? 'border-transparent' : "border-transparent"
        )}
        style={{ ...animationStyles, borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`, overflow: 'hidden' }}
      >
        {renderPreviewContent()}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget"><GripVertical size={14} /></div>
      )}
      {isEditing && computedStylesAndState.shouldHide && (<div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">Hidden if met</div>)}
    </div>
  );
};
