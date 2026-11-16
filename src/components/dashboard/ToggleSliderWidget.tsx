'use client';

import { perspectivePrefix } from '@/lib/widgetTransform';
import type React from 'react';
import { useCallback, useRef, useEffect, useMemo, useState } from 'react';
import type { WidgetConfig, ConditionConfig } from '@/types/dashboard';
import { cn, rgbToHex, hexToRgb, hsToRgb, xyToRgb } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
// Style Template Support - see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
import { runActionSequence } from '@/lib/widgetActions';
import { useStyleTemplate } from '@/hooks/useStyleTemplate';
import {
  getFriendlyNameHelper,
  evaluateCondition,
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
  DEFAULT_COLOR_SELECTION_DURATION,
} from './widget-properties/properties-constants';

interface ToggleSliderWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onInitiateNavigation?: (href: string) => void;
}

const COLORS = [
  '#ef4444', '#dc2626', '#b91c1c', // Reds
  '#f97316', '#ea580c', '#c2410c', // Oranges
  '#f59e0b', '#d97706', '#b45309', // Ambers
  '#eab308', '#ca8a04', '#a16207', // Yellows
  '#84cc16', '#65a30d', '#4d7c0f', // Limes
  '#22c55e', '#16a34a', '#15803d', // Greens
  '#10b981', '#059669', '#047857', // Emeralds
  '#14b8a6', '#0d9488', '#0f766e', // Teals
  '#06b6d4', '#0891b2', '#0e7490', // Cyans
  '#3b82f6', '#2563eb', '#1d4ed8', // Blues
  '#6366f1', '#4f46e5', '#4338ca', // Indigos
  '#8b5cf6', '#7c3aed', '#6d28d9', // Violets
  '#a855f7', '#9333ea', '#7e22ce', // Purples
  '#d946ef', '#c026d3', '#a21caf', // Fuchsias
  '#f43f5e', '#e11d48', '#be123c', // Roses
  '#ffffff', '#f1f5f9', '#94a3b8', '#475569', '#0f172a', // Grays/Whites
  '#ffedd5', '#fef3c7', '#dbeafe', '#fae8ff', // Pastels
];

const TEMP_PRESETS = [
  { temp: 2000, color: '#ff8a12' }, // Candle
  { temp: 2700, color: '#ffa957' }, // Warm White
  { temp: 3000, color: '#ffb46b' }, // Neutral Warm
  { temp: 4000, color: '#e3e0d8' }, // Neutral (Updated)
  { temp: 5000, color: '#eaf0fa' }, // Cool White (Updated)
  { temp: 6500, color: '#dbeaff' }, // Daylight (Updated)
];

const ColorDot = ({ color, isActive, onClick }: { color: string, isActive: boolean, onClick: (c: string | number) => void }) => (
  <button
    onClick={(e) => { e.stopPropagation(); onClick(color); }}
    className={cn(
      "w-6 h-6 rounded-full border border-white/20 flex-shrink-0 transition-all",
      isActive && "ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110"
    )}
    style={{ backgroundColor: color }}
  />
);

const TempDot = ({ temp, color, isActive, onClick }: { temp: number, color: string, isActive: boolean, onClick: (t: number) => void }) => (
  <button
    onClick={(e) => { e.stopPropagation(); onClick(temp); }}
    className={cn(
      "w-6 h-6 rounded-full border border-white/20 flex-shrink-0 transition-all flex items-center justify-center text-[8px] font-bold text-black/60 select-none",
      isActive && "ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110"
    )}
    style={{ backgroundColor: color }}
  >
    {temp / 1000}k
  </button>
);

export const ToggleSliderWidget: React.FC<ToggleSliderWidgetProps> = ({
  widget: rawWidget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities,
  callService,
  onMouseDown,
  onInitiateNavigation,
}) => {
  // Apply style template if linked - merges template styles into widget config
  // See src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
  const widget = useStyleTemplate(rawWidget);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const colorPickerTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Optimistic State
  const [optimisticState, setOptimisticState] = useState<string | null>(null);
  const optimisticTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const mediaPairs = useMediaPairsStore(s => s.pairs);

  const rawEntityIds = useMemo(() => {
    const ids = new Set<string>();
    if (widget.entityId) ids.add(widget.entityId);
    if (widget.additionalEntityIds) widget.additionalEntityIds.forEach(id => ids.add(id));
    return Array.from(ids);
  }, [widget.entityId, widget.additionalEntityIds]);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  // Resolve any `pair:<id>` virtual devices to the entity that's actually active
  // so state reads and on/off actions target the live speaker.
  const allEntityIds = useMemo(
    () => rawEntityIds.map(id => resolveMediaRef(id, effectiveEntities, mediaPairs)?.entityId ?? id),
    [rawEntityIds, effectiveEntities, mediaPairs],
  );

  // Domain-aware "on": media players count as on unless truly off/standby,
  // covers count as on while open(ing). Everything else uses state === 'on'.
  const isEntityOn = (ent: { domain: string; state: string }): boolean => {
    switch (ent.domain) {
      case 'media_player': return !['off', 'unavailable', 'unknown', 'standby'].includes(ent.state);
      case 'cover': return ent.state === 'open' || ent.state === 'opening';
      default: return ent.state === 'on';
    }
  };

  const areAnyEntitiesOn = useMemo(() => {
    return allEntityIds.some(id => {
      const ent = effectiveEntities[id];
      return ent && isEntityOn(ent);
    });
  }, [allEntityIds, effectiveEntities]);

  const conditionalOverrides = useMemo((): Partial<ConditionConfig> => {
    if (!widget.conditionalStylingEnabled || !widget.conditionalStylingConfigs) return {};

    // Apply EVERY matching condition (not just the first) so different
    // conditions can stack; later matching conditions win per key.
    let overrides: Partial<ConditionConfig> = {};
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    for (const condition of widget.conditionalStylingConfigs) {
      if (condition.entityId && connId) {
        const entities = entitiesByConnection.get(connId) || {};
        const entity = entities[condition.entityId];
        if (entity) {
          const actualValue = getNestedValueFromPath(entity, condition.attributePath);
          if (evaluateCondition(actualValue, condition.operator, condition.value)) {
            overrides = {
              ...overrides,
              sliderTrackColorOn: condition.sliderTrackColorOn ?? overrides.sliderTrackColorOn,
              sliderTrackColorOff: condition.sliderTrackColorOff ?? overrides.sliderTrackColorOff,
              sliderTextColorOn: condition.sliderTextColorOn ?? overrides.sliderTextColorOn,
              sliderTextColorOff: condition.sliderTextColorOff ?? overrides.sliderTextColorOff,
              fontFamily: condition.fontFamily ?? overrides.fontFamily,
              fontSize: condition.fontSize ?? overrides.fontSize,
              fontWeight: condition.fontWeight ?? overrides.fontWeight,
            };
          }
        }
      }
    }
    return overrides;
  }, [widget.conditionalStylingEnabled, widget.conditionalStylingConfigs, widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const handleToggle = async () => {
    if (isEditing || allEntityIds.length === 0) return;
    if (isColorPickerOpen) return;

    // Logic: If ANY are ON, turn ALL OFF. If ALL are OFF, turn ALL ON.
    // (optimisticState and nextState are PHYSICAL — the invert option only
    // flips how the knob is displayed, not this state machine.)
    const currentState = optimisticState !== null ? optimisticState : (areAnyEntitiesOn ? 'on' : 'off');
    const nextState = currentState === 'on' ? 'off' : 'on';

    // Apply optimistic update
    setOptimisticState(nextState);

    // Clear previous timeout if any
    if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);

    // Safety timeout
    optimisticTimeoutRef.current = setTimeout(() => {
      setOptimisticState(null);
    }, 15000);

    const connectionIdToUse = widget.haConnectionId || null;

    // Direction-aware action sequences (full action menu incl. waits) run
    // alongside the entity toggle — fire-and-forget so navigation/waits never
    // block the switch.
    runActionSequence(
      widget.id,
      nextState === 'on' ? widget.toggleOnActions : widget.toggleOffActions,
      { callService, defaultConnectionId: connectionIdToUse, onInitiateNavigation },
    );

    try {
      const promises = allEntityIds.map(id => {
        const ent = effectiveEntities[id];
        if (!ent) return Promise.resolve();
        // Covers have their own service names; everything else (lights,
        // switches, fans, media players, …) supports turn_on/turn_off.
        const service = ent.domain === 'cover'
          ? (nextState === 'on' ? 'open_cover' : 'close_cover')
          : (nextState === 'on' ? 'turn_on' : 'turn_off');
        return callService(connectionIdToUse, ent.domain, service, undefined, { entity_id: id });
      });
      await Promise.all(promises);
    } catch (error) {
      console.error(`Failed to toggle entities: `, error);
      // Revert immediate on error
      if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
      setOptimisticState(null);
    }
  };

  const handleTrackClick = () => {
    if (isEditing || allEntityIds.length === 0) return;

    // Check if color picker should be shown (defaults to true if useLightColorForTrack is enabled)
    const showColorPicker = widget.toggleSliderShowColorPicker ?? widget.useLightColorForTrack;

    if (!showColorPicker) {
      // Just toggle the switch
      handleToggle();
      return;
    }

    // Check if ANY entity supports color
    const anySupportsColor = allEntityIds.some(id => {
      const ent = effectiveEntities[id];
      if (!ent) return false;

      // Fallback: If domain is light, assume it *might* support color or at least we should allow trying.
      if (ent.domain === 'light') return true;

      const supportsColor = ent.attributes?.supported_color_modes?.some((mode: string) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(mode))
        || ent.attributes?.rgb_color !== undefined
        || ent.attributes?.hs_color !== undefined
        || ent.attributes?.xy_color !== undefined;

      const supportsTemp = ent.attributes?.supported_color_modes?.some((mode: string) => ['color_temp'].includes(mode));

      return supportsColor || supportsTemp;
    });

    if (anySupportsColor) {
      setIsColorPickerOpen(true);
      const duration = widget.colorSelectionDuration || DEFAULT_COLOR_SELECTION_DURATION;
      if (colorPickerTimeoutRef.current) clearTimeout(colorPickerTimeoutRef.current);
      colorPickerTimeoutRef.current = setTimeout(() => {
        setIsColorPickerOpen(false);
      }, duration * 1000);
    } else {
      // Fallback to toggle if no color support
      handleToggle();
    }
  };


  const primaryResolved = resolveMediaRef(widget.entityId, effectiveEntities, mediaPairs);
  const entity = primaryResolved?.entity ?? null;
  // Use optimistic state if available, otherwise fall back to entity state
  const physicalOn = optimisticState !== null ? optimisticState === 'on' : areAnyEntitiesOn;
  // Reverse option (covers/blinds): show the knob ON when the entity is
  // physically off/closed. Purely visual — the toggle still flips state.
  const isChecked = (widget.toggleSliderInvert ?? false) ? !physicalOn : physicalOn;

  // Reconciliation: If real state catches up to optimistic state, clear optimistic
  useEffect(() => {
    const currentAggregate = areAnyEntitiesOn ? 'on' : 'off';
    if (optimisticState !== null && currentAggregate === optimisticState) {
      if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
      setOptimisticState(null);
    }
  }, [areAnyEntitiesOn, optimisticState]);
  const friendlyName = entity ? getFriendlyNameHelper(primaryResolved?.entityId || widget.entityId, effectiveEntities) : (widget.entityId || 'Switch');
  const displayText = widget.customText || friendlyName;

  const handleColorSelect = async (val: string | number) => {
    setIsColorPickerOpen(false);

    const connectionIdToUse = widget.haConnectionId || null;

    try {
      const promises = allEntityIds.map(id => {
        const ent = effectiveEntities[id];
        if (!ent) return Promise.resolve();

        // Check compatibility
        const supportsColor = ent.attributes?.supported_color_modes?.some((mode: string) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(mode)) || ent.domain === 'light';
        const supportsTemp = ent.attributes?.supported_color_modes?.includes('color_temp');

        let data: any = {};
        if (typeof val === 'number') {
          // It's a temperature
          if (supportsTemp || ent.domain === 'light') {
            data = { color_temp_kelvin: val };
          } else {
            return Promise.resolve(); // Skip if temp not supported
          }
        } else {
          // It's a color
          if (supportsColor) {
            const rgb = hexToRgb(val);
            if (rgb) data = { rgb_color: rgb };
          } else {
            return Promise.resolve();
          }
        }

        return callService(connectionIdToUse, 'light', 'turn_on', data, { entity_id: id });
      });

      await Promise.all(promises);
    } catch (error) {
      console.error("Failed to set color/temp:", error);
    }
  };


  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  let errorMsg: string | null = null;
  if (isEditing && !entity && widget.entityId && !isDimmed) {
    errorMsg = 'Entity not found';
  } else if (isEditing && !widget.entityId && !isDimmed) {
    errorMsg = 'Select an entity in Properties';
  }

  let effectiveTrackColorOn = conditionalOverrides.sliderTrackColorOn || widget.trackColorOn || DEFAULT_SLIDER_TRACK_COLOR_ON_HEX;
  if (widget.useLightColorForTrack && entity?.attributes?.rgb_color) {
    const [r, g, b] = entity.attributes.rgb_color;
    effectiveTrackColorOn = rgbToHex(r, g, b);
  }

  // Prepare Color/Temp capabilities for Back Face
  let showColors = false;
  let showTemps = false;

  allEntityIds.forEach(id => {
    const ent = effectiveEntities[id];
    if (!ent) return;
    if (ent.attributes?.supported_color_modes?.some((m: string) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m))) showColors = true;
    if (ent.attributes?.supported_color_modes?.includes('color_temp')) showTemps = true;
    // Fallback for generic lights
    if (ent.domain === 'light' && !ent.attributes?.supported_color_modes) showColors = true;
  });

  // Calculate individual corners or default to 6
  const tl = widget.borderRadiusTopLeft ?? 6;
  const tr = widget.borderRadiusTopRight ?? 6;
  const bl = widget.borderRadiusBottomLeft ?? 6;
  const br = widget.borderRadiusBottomRight ?? 6;

  // Use the max corner radius for the thumb to keep it looking proportional, or standard 6 if all 0
  const maxRadius = Math.max(tl, tr, bl, br) || 6;
  // Knob colors - default to background color
  const defaultKnobColor = 'hsl(var(--background))';
  const knobColorOn = widget.knobColorOn || defaultKnobColor;
  const knobColorOff = widget.knobColorOff || defaultKnobColor;

  const effectiveWidgetHeight = widget.height || 75;
  const effectiveWidgetWidth = widget.width || 100;

  const thumbDynamicStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    // translateZ(0) promotes the knob onto its own compositing layer:
    // without it, WebKit drops the knob's paint for a frame while an ancestor
    // animates (springboard page slide, flip-widget 3D rotation) — the
    // "knob disappears then snaps back" flicker on the HA panel.
    transform: 'translateY(-50%) translateZ(0)',
    backfaceVisibility: 'hidden',
    WebkitBackfaceVisibility: 'hidden',
    willChange: 'left',
    // Explicit px sizing (not aspect-ratio against a % height): WebKit resolves
    // aspect-ratio late inside scale-transformed ancestors (the HA panel's
    // fit-to-screen wrapper), leaving a 0-width invisible knob until layout
    // settles after a dashboard switch.
    height: `${effectiveWidgetHeight - 4}px`,
    width: `${effectiveWidgetHeight - 4}px`,
    backgroundColor: isChecked ? knobColorOn : knobColorOff,
    borderRadius: `calc(${maxRadius}px * 0.8)`,
    transitionProperty: 'left, background-color',
    transitionDuration: '300ms',
    transitionTimingFunction: 'ease-in-out',
    zIndex: 2, // Ensure knob is above track text
  };

  if (isChecked) {
    thumbDynamicStyle.left = `calc(${effectiveWidgetWidth}px - (${effectiveWidgetHeight}px - 4px) - 2px)`;
  } else {
    thumbDynamicStyle.left = '2px';
  }

  const textContainerDynamicStyle: React.CSSProperties = {
    position: 'relative',
    zIndex: 10,
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    transitionProperty: 'color',
    transitionDuration: '200ms',
    transitionTimingFunction: 'ease-in-out',
    paddingLeft: '0.5rem',
    paddingRight: '0.5rem',
    pointerEvents: 'none',
    fontFamily: conditionalOverrides.fontFamily || widget.fontFamily || DEFAULT_BUTTON_FONT_FAMILY,
    fontSize: `${conditionalOverrides.fontSize || widget.fontSize || DEFAULT_BUTTON_FONT_SIZE_PX}px`,
    fontWeight: conditionalOverrides.fontWeight || widget.fontWeight || DEFAULT_BUTTON_FONT_WEIGHT,
  };

  const thumbActualWidthCalc = `(${effectiveWidgetHeight}px - 4px)`;

  if (isChecked) {
    textContainerDynamicStyle.justifyContent = 'flex-start';
    textContainerDynamicStyle.paddingRight = `calc(${thumbActualWidthCalc} + 2px + 0.5rem)`;
    textContainerDynamicStyle.color = conditionalOverrides.sliderTextColorOn || widget.textColorOn || DEFAULT_SLIDER_TEXT_COLOR_ON_HEX;
  } else {
    textContainerDynamicStyle.justifyContent = 'flex-end';
    textContainerDynamicStyle.paddingLeft = `calc(${thumbActualWidthCalc} + 2px + 0.5rem)`;
    textContainerDynamicStyle.color = conditionalOverrides.sliderTextColorOff || widget.textColorOff || DEFAULT_SLIDER_TEXT_COLOR_OFF_HEX;
  }

  const trackColorOff = conditionalOverrides.sliderTrackColorOff || widget.trackColorOff || DEFAULT_SLIDER_TRACK_COLOR_OFF_HEX;

  let trackBackgroundColor = trackColorOff;
  if (isChecked) {
    if (widget.useLightColorForTrack) {
      // Gather colors from all ON entities
      const activeColors = new Set<string>();
      let foundValidColor = false;

      allEntityIds.forEach(id => {
        const ent = effectiveEntities[id];
        if (ent && ent.state === 'on') {
          let colorAdded = false;
          // Priority 1: RGB
          if (ent.attributes?.rgb_color) {
            const [r, g, b] = ent.attributes.rgb_color;
            activeColors.add(rgbToHex(r, g, b).toLowerCase());
            colorAdded = true;
          }
          // Priority 2: HS
          else if (ent.attributes?.hs_color) {
            const [h, s] = ent.attributes.hs_color;
            const [r, g, b] = hsToRgb(h, s);
            activeColors.add(rgbToHex(r, g, b).toLowerCase());
            colorAdded = true;
          }
          // Priority 3: XY
          else if (ent.attributes?.xy_color) {
            const [x, y] = ent.attributes.xy_color;
            const brightness = ent.attributes.brightness || 255;
            const [r, g, b] = xyToRgb(x, y, brightness);
            activeColors.add(rgbToHex(r, g, b).toLowerCase());
            colorAdded = true;
          } else if (ent.attributes?.color_temp && ent.attributes?.color_temp_kelvin) {
            // Fallback: If it has temp but no color, maybe try to map kelvin to color? 
          }

          if (colorAdded) foundValidColor = true;
        }
      });

      // Loop again for fallbacks ONLY if no valid colors found, OR if we strictly want to represent mixed states.
      if (!foundValidColor) {
        activeColors.add(effectiveTrackColorOn.toLowerCase());
      }

      const uniqueColors = Array.from(activeColors).sort();
      if (uniqueColors.length > 1) {
        // Create Gradient - 135deg for a nicer "mix"
        trackBackgroundColor = `linear-gradient(135deg, ${uniqueColors.join(', ')})`;
      } else if (uniqueColors.length === 1) {
        trackBackgroundColor = uniqueColors[0];
      } else {
        trackBackgroundColor = effectiveTrackColorOn;
      }

    } else {
      trackBackgroundColor = effectiveTrackColorOn;
    }
  }

  // FRONT FACE (Slider)
  const renderFrontFace = () => (
    <div className={cn(
      "w-full h-full flex flex-col items-center justify-center p-0 text-center relative rounded-[inherit] overflow-hidden backface-hidden",
      (isEditing && isDimmed) && "opacity-60"
    )}
      style={{ backfaceVisibility: 'hidden' }}
    >
      {/* Track */}
      <div
        onClick={(e) => {
          if (isEditing) return;
          handleTrackClick();
        }}
        className={cn(
          "w-full h-full absolute inset-0 transition-colors duration-200 ease-in-out select-none",
          (isEditing || !entity) ? 'cursor-default' : 'cursor-pointer',
        )}
        style={{
          background: trackBackgroundColor,
          // Use individual corners
          borderRadius: `${tl}px ${tr}px ${br}px ${bl}px`,
        }}
        title={isEditing ? "Click to select/drag widget" : "Click to Open Picker, Knob to Toggle"}
      />

      {/* Knob */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!isEditing) handleToggle();
        }}
        disabled={isEditing || (!entity && allEntityIds.length === 0)}
        className="shadow-lg absolute cursor-pointer active:scale-95 transition-transform"
        style={thumbDynamicStyle}
        title="Click to toggle, Drag to dim"
      />

      {/* Text Label */}
      {(widget.toggleSliderShowText ?? true) && (
        <div style={textContainerDynamicStyle} className="pointer-events-none absolute inset-0">
          <span className="select-none truncate">{displayText}</span>
        </div>
      )}

      {isEditing && errorMsg && !isDimmed && (
        <div className="absolute bottom-0 left-0 right-0 p-1 bg-destructive/20 text-destructive text-xs text-center pointer-events-none">
          <AlertTriangle className="inline w-3 h-3 mr-1" /> {errorMsg}
        </div>
      )}
    </div>
  );

  // BACK FACE (Picker)
  const renderBackFace = () => {
    // Logic to ensure current color is available
    let displayColors = [...COLORS];
    const currentColorHex = effectiveTrackColorOn ? effectiveTrackColorOn.toLowerCase() : '';

    // Check if current color is roughly in the list (exact match for now)
    // If not present, add it to the front
    if (currentColorHex && !displayColors.includes(currentColorHex) && showColors) {
      displayColors = [currentColorHex, ...displayColors];
    }

    // Reset timer on interaction
    const resetTimer = () => {
      const duration = widget.colorSelectionDuration || DEFAULT_COLOR_SELECTION_DURATION;
      if (colorPickerTimeoutRef.current) clearTimeout(colorPickerTimeoutRef.current);
      colorPickerTimeoutRef.current = setTimeout(() => {
        setIsColorPickerOpen(false);
      }, duration * 1000);
    };

    return (
      <div
        className="w-full h-full flex items-center justify-start overflow-x-auto no-scrollbar px-2 gap-2 bg-slate-900/95 backdrop-blur-md"
        style={{
          borderRadius: `${tl}px ${tr}px ${br}px ${bl}px`,
          position: 'absolute',
          inset: 0,
          backfaceVisibility: 'hidden',
          transform: 'rotateY(180deg)'
        }}
        onClick={(e) => { e.stopPropagation(); resetTimer(); }}
        onPointerMove={resetTimer}
        onScroll={resetTimer}
      >
        {showTemps && TEMP_PRESETS.map(t => (
          <TempDot
            key={t.temp}
            temp={t.temp}
            color={t.color}
            isActive={false}
            onClick={handleColorSelect}
          />
        ))}
        {showColors && displayColors.map(c => (
          <ColorDot
            key={c}
            color={c}
            isActive={c.toLowerCase() === currentColorHex}
            onClick={handleColorSelect}
          />
        ))}
      </div>
    )
  }

  const renderContent = () => {
    return (
      <div
        className="w-full h-full relative"
        style={{
          perspective: '1000px'
        }}
      >
        <div
          className="w-full h-full relative transition-transform duration-500"
          style={{
            transformStyle: 'preserve-3d',
            transform: isColorPickerOpen && !isEditing ? 'rotateY(180deg)' : 'rotateY(0deg)'
          }}
        >
          {renderFrontFace()}
          {renderBackFace()}
        </div>
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `${perspectivePrefix(widget)}rotate(${Number(widget.rotation) || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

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
        "absolute group/widget widget-transition",
        "flex items-center justify-center",
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden",
          animationClasses,
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-transparent'),
          widget.noBorder ? 'border-transparent' : "border-transparent"
        )}
        style={animationStyles}
        onContextMenu={(e) => e.preventDefault()}
      >
        {renderContent()}
      </div>
      {isEditing && !isDimmed && !widget.noBorder && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
