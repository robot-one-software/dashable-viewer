'use client';

// Light Source widget: a glow drawn with CSS gradients that can sit over a
// picture of a lamp, follow a Home Assistant light's on/off state, brightness
// and colour, and (with Spill on) fall onto neighbouring widgets.
//
// The widget box is the lamp; the glow is a child that may extend past it.
// mix-blend-mode sits on the ROOT: an element's blend only reaches content in
// the same stacking context, and the root's transform/z-index make it one, so
// a blend on the glow itself would only ever see the (transparent) root.
//
// Geometry and CSS strings come from src/lib/lightSource.ts (unit-tested).

import React, { useMemo, useCallback, useRef } from 'react';
import type { WidgetConfig, HACallServiceMessage } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { resolveDynamicColor } from '@/lib/dynamicColor';
import { runWidgetConfigAction } from '@/lib/widgetActions';
import { entityIsOn, entityBrightnessPct, entityLightColor } from '@/lib/lightColor';
import {
  buildLightSourceStyle, defaultClipBehind, defaultLightColor, flickerClass, flickerDurationSeconds, flickerAmountVar,
  sceneDurationSeconds, screenIsOn, LIGHT_SOURCE_DEFAULTS,
} from '@/lib/lightSource';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';

interface LightSourceWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

export const LightSourceWidget: React.FC<LightSourceWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const { selectedWidgetIds } = useDashboardStore();
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const entities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);
  const conditionOverrides = useConditionOverrides(widget, entities);

  const boundEntity = widget.entityId ? entities[widget.entityId] : undefined;

  // Same shape as every other widget's conditional merge (see VisualBoxWidget):
  // every matching condition applies, later matches win for shared keys.
  const computed = useMemo(() => {
    let c = {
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
      opacity: widget.opacity ?? 1,
      animationType: widget.animationType ?? 'none',
      animationDuration: widget.animationDuration ?? 4,
      animationRotationSpeed: widget.animationRotationSpeed ?? 10,
      lightColor: widget.lightColor || defaultLightColor(widget.lightType ?? LIGHT_SOURCE_DEFAULTS.type),
      lightBrightness: widget.lightBrightness ?? LIGHT_SOURCE_DEFAULTS.brightness,
      lightOn: undefined as 'on' | 'off' | undefined,
    };

    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      c = {
        ...c,
        shouldHide: c.shouldHide || !!condition.hideWidget,
        opacity: condition.opacity ?? c.opacity,
        x: condition.x ?? c.x,
        y: condition.y ?? c.y,
        width: condition.width ?? c.width,
        height: condition.height ?? c.height,
        rotation: condition.rotation ?? c.rotation,
        flipHorizontal: condition.flipHorizontal ?? c.flipHorizontal,
        flipVertical: condition.flipVertical ?? c.flipVertical,
        animationType: condition.animationType ?? c.animationType,
        animationDuration: condition.animationDuration ?? c.animationDuration,
        animationRotationSpeed: condition.animationRotationSpeed ?? c.animationRotationSpeed,
        lightColor: condition.lightColor || c.lightColor,
        lightBrightness: condition.lightBrightness ?? c.lightBrightness,
        lightOn: condition.lightOn ?? c.lightOn,
      };
    }
    return c;
  }, [widget, conditionOverrides]);

  const lightType = widget.lightType ?? LIGHT_SOURCE_DEFAULTS.type;
  // Live state from the bound entity (a condition's lightOn wins). A screen's
  // media player is lit while paused or idle; a lamp in those states is off.
  const entityOn = boundEntity ? (lightType === 'screen' ? screenIsOn(boundEntity) : entityIsOn(boundEntity)) : true;
  const isOn = computed.lightOn ? computed.lightOn === 'on' : entityOn;

  const baseColor = resolveDynamicColor(computed.lightColor, entities) || defaultLightColor(lightType);
  // An entity that turns off loses its colour attributes at the same moment,
  // but the glow is still fading out: keep the last live colour so a blue
  // light fades out blue instead of flashing the fallback colour.
  const lastEntityColor = useRef<string | undefined>(undefined);
  const liveColor = boundEntity ? entityLightColor(boundEntity) : undefined;
  if (liveColor) lastEntityColor.current = liveColor;
  const color = widget.lightFollowEntityColor && boundEntity
    ? (liveColor || lastEntityColor.current || baseColor)
    : baseColor;

  let brightness = computed.lightBrightness;
  // An off entity reports 0% brightness. In the editor an off light still
  // shows lit (see below), so its 0% is not applied there.
  if (widget.lightFollowEntityBrightness && boundEntity && (isOn || !isEditing)) {
    brightness = (brightness * (entityBrightnessPct(boundEntity) ?? 100)) / 100;
  }
  if (!isOn && !isEditing) {
    // In the editor the lamp always shows lit so it can be placed and sized.
    const offMode = widget.lightOffMode ?? LIGHT_SOURCE_DEFAULTS.offMode;
    brightness = offMode === 'dim'
      ? (computed.lightBrightness * (widget.lightOffDim ?? LIGHT_SOURCE_DEFAULTS.offDim)) / 100
      : 0;
  }

  const spill = widget.lightSpill ?? LIGHT_SOURCE_DEFAULTS.spill;
  const clipBehind = widget.lightClipBehind ?? defaultClipBehind(lightType);
  // Scene changes: a second glow in the other colour crossfades over the first.
  const sceneChange = !!widget.lightSceneChange;
  const sceneColor = sceneChange ? (resolveDynamicColor(widget.lightSceneColor, entities) || LIGHT_SOURCE_DEFAULTS.sceneColor) : undefined;
  const baseParams = useMemo(() => ({
    type: lightType,
    brightness,
    beamAngle: widget.lightBeamAngle ?? LIGHT_SOURCE_DEFAULTS.beamAngle,
    focus: widget.lightFocus ?? LIGHT_SOURCE_DEFAULTS.focus,
    throw: widget.lightThrow ?? LIGHT_SOURCE_DEFAULTS.throw,
    origin: widget.lightOrigin ?? LIGHT_SOURCE_DEFAULTS.origin,
    spill,
    clipBehind,
    cropTop: widget.lightCropTop ?? 0,
    blend: widget.lightBlend ?? LIGHT_SOURCE_DEFAULTS.blend,
    reflection: widget.lightReflection ?? LIGHT_SOURCE_DEFAULTS.reflection,
    reflectionFloor: widget.lightReflectionFloor ?? LIGHT_SOURCE_DEFAULTS.reflectionFloor,
    reflectionStrength: widget.lightReflectionStrength ?? LIGHT_SOURCE_DEFAULTS.reflectionStrength,
    reflectionLength: widget.lightReflectionLength ?? LIGHT_SOURCE_DEFAULTS.reflectionLength,
    screenFace: widget.lightScreenFace ?? LIGHT_SOURCE_DEFAULTS.screenFace,
    width: computed.width,
    height: computed.height,
  }), [
    lightType, brightness, widget.lightBeamAngle, widget.lightFocus, widget.lightThrow,
    widget.lightOrigin, spill, clipBehind, widget.lightCropTop, widget.lightBlend, widget.lightReflection, widget.lightReflectionFloor,
    widget.lightReflectionStrength, widget.lightReflectionLength, widget.lightScreenFace, computed.width, computed.height,
  ]);
  const style = useMemo(() => buildLightSourceStyle({ ...baseParams, color }), [baseParams, color]);
  const sceneStyle = useMemo(() => (sceneColor ? buildLightSourceStyle({ ...baseParams, color: sceneColor }) : null), [baseParams, sceneColor]);

  const hasAction = !isEditing && !!widget.buttonActionType;
  const handleClick = useCallback((e: React.MouseEvent) => {
    if (isEditing || !widget.buttonActionType) return;
    e.preventDefault();
    runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
  }, [isEditing, widget, callService, onInitiateNavigation]);

  if (computed.shouldHide && !isEditing) return null;

  const { x, y, width, height, rotation, flipHorizontal, flipVertical, perspective, rotateX, rotateY, rotateZ, opacity } = computed;
  const transformParts: string[] = [];
  if (perspective) transformParts.push(`perspective(${perspective}px)`);
  if (rotateX) transformParts.push(`rotateX(${rotateX}deg)`);
  if (rotateY) transformParts.push(`rotateY(${rotateY}deg)`);
  if (rotateZ) transformParts.push(`rotateZ(${rotateZ}deg)`);
  if (rotation) transformParts.push(`rotate(${rotation}deg)`);
  if (flipHorizontal) transformParts.push('scaleX(-1)');
  if (flipVertical) transformParts.push('scaleY(-1)');
  const transform = transformParts.join(' ');

  const blend = widget.lightBlend ?? LIGHT_SOURCE_DEFAULTS.blend;
  const fadeMs = widget.lightFadeMs ?? LIGHT_SOURCE_DEFAULTS.fadeMs;
  const flicker = flickerClass(widget.lightFlicker);
  const sceneVars = { '--ls-scene-duration': `${sceneDurationSeconds(widget.lightSceneSpeed)}s` } as React.CSSProperties;
  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  const glowStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${style.glowRect.left}px`,
    top: `${style.glowRect.top}px`,
    width: `${style.glowRect.width}px`,
    height: `${style.glowRect.height}px`,
    backgroundImage: style.glowBackground,
    opacity: style.glowOpacity,
    transition: `opacity ${fadeMs}ms ease`,
    pointerEvents: 'none',
    willChange: 'opacity',
  };
  const mask = style.glowMask ?? style.barMask;
  if (mask) {
    glowStyle.maskImage = mask;
    glowStyle.WebkitMaskImage = mask;
  }
  if (style.glowBackgroundSize) {
    glowStyle.backgroundSize = style.glowBackgroundSize;
    glowStyle.backgroundPosition = style.glowBackgroundPosition;
    glowStyle.backgroundRepeat = 'no-repeat';
  }
  // The same glow in the scene colour: identical geometry, only the gradients differ.
  const sceneGlowStyle: React.CSSProperties | null = sceneStyle
    ? { ...glowStyle, backgroundImage: sceneStyle.glowBackground, backgroundSize: sceneStyle.glowBackgroundSize, backgroundPosition: sceneStyle.glowBackgroundPosition }
    : null;
  // One element per glow: the base and the scene colour crossfade in antiphase,
  // and the reflection mirrors whichever is showing.
  const glows = (base: React.CSSProperties, scene: React.CSSProperties | null, extra?: React.CSSProperties) => (
    <>
      <div aria-hidden className={scene ? 'ls-scene-a' : undefined} style={{ ...base, ...extra }} />
      {scene && <div aria-hidden className="ls-scene-b" style={{ ...scene, ...extra }} />}
    </>
  );

  const rect = (r: { left: number; top: number; width: number; height: number }): React.CSSProperties => ({
    position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
  });

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={hasAction ? handleClick : undefined}
      className={cn(
        'absolute group/widget widget-transition',
        hasAction && 'cursor-pointer',
        isEditing && !isDimmed && !computed.shouldHide && 'outline-dashed outline-1 outline-primary/60',
        isEditing && isDimmed && 'opacity-50',
      )}
      style={{
        left: `${x}px`,
        top: `${y}px`,
        width: `${width}px`,
        height: `${height}px`,
        zIndex: widget.zIndex,
        transform: transform || undefined,
        transformStyle: transform ? 'flat' : undefined,
        opacity: opacity ?? 1,
        overflow: spill ? 'visible' : 'hidden',
        // The tap target is the lamp's box only, and only when it has an action:
        // otherwise taps fall through the glow to whatever it is lighting.
        pointerEvents: isEditing || hasAction ? 'auto' : 'none',
        mixBlendMode: blend === 'normal' ? undefined : (blend as React.CSSProperties['mixBlendMode']),
      }}
    >
      {/* Standard widget animation, then the flicker preset, then the glow —
          two animated layers because each can only carry one `animation`. */}
      <div
        className={cn(
          'absolute inset-0',
          computed.animationType === 'fade' && 'animate-fade-in-out',
          computed.animationType === 'rotate' && 'animate-spin-continuous',
          computed.animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
          computed.animationType === 'shimmer' && 'animate-shimmer',
          computed.animationType === 'glitch' && 'animate-glitch',
          computed.animationType === 'bass' && 'animate-bass',
        )}
        style={{
          '--animation-duration': `${computed.animationDuration}s`,
          '--animation-rotation-speed': `${computed.animationRotationSpeed}s`,
          pointerEvents: 'none',
        } as React.CSSProperties}
      >
        <div
          className={cn('absolute inset-0', flicker)}
          style={{
            '--ls-flicker-duration': `${flickerDurationSeconds(widget.lightFlickerSpeed)}s`,
            '--ls-flicker-amount': flickerAmountVar(widget.lightFlickerAmount),
            ...sceneVars,
            pointerEvents: 'none',
          } as React.CSSProperties}
        >
          {glows(glowStyle, sceneGlowStyle)}
          {style.reflection && (
            <div
              aria-hidden
              style={{
                ...rect(style.reflection.containerRect),
                overflow: 'hidden',
                opacity: style.reflection.opacity,
                maskImage: style.reflection.mask,
                WebkitMaskImage: style.reflection.mask,
                pointerEvents: 'none',
              }}
            >
              {glows(glowStyle, sceneGlowStyle, {
                left: 0,
                top: `${style.reflection.innerTop}px`,
                transform: 'scaleY(-1)',
                transformOrigin: '0 0',
              })}
            </div>
          )}
        </div>
      </div>

      {showDragHandle && (
        <div
          className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150"
          title="Drag widget"
        >
          <GripVertical size={14} />
        </div>
      )}
      {isEditing && computed.shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
      {isEditing && !computed.shouldHide && boundEntity && !isOn && (
        <div className="absolute bottom-1 left-1 px-1 py-0.5 bg-muted/80 text-muted-foreground rounded-sm text-[10px] leading-tight z-10 max-w-full truncate" title={`${widget.entityId} is off; shown lit while editing`}>
          Off: {widget.entityId}
        </div>
      )}
    </div>
  );
};
