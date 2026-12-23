
'use client';

import type React from 'react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig, ConditionConfig, DashboardConfig as AppDashboardConfig, ActionToggleTarget } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { runWidgetTargetAction, runActionSequence, runStepValueAction } from '@/lib/widgetActions';
import { GripVertical, Image as ImageIcon } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { useEntityStore } from '@/stores/entityStore';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, DEFAULT_IMAGE_OPACITY, DEFAULT_IMAGE_SCALE, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useProcessedImage, type ImageProcessSettings } from '@/lib/chromaKey';
import { getHttpBaseUrl, getImageUrlFromAttribute, isSameLivePicture } from '@/lib/haImageUrl';
import {
  resolveStaticImageUrl, resolveEntityImageUrl, resolveFallbackImageUrl, pickImageSource,
  imageGradientMask, missingImageBehavior,
} from '@/lib/imageSource';
import { useSceneLook } from './effects/SceneLightingLayer';
import { useTweenedLook, sceneFilterId, SceneLightingFilterDefs } from './effects/SceneLightingFilter';
import { sceneTransitionMs, type SceneLightingOverride } from '@/lib/sceneLighting';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';


interface ImageWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>; // Fallback from DashboardCanvas
  haBaseUrlProp: string | null; // Fallback from DashboardCanvas
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onInitiateNavigation?: (href: string) => void;
}

type OriginalWidgetStateType = { x: number; y: number; width: number; height: number; };

const MIN_PREVIEW_HEIGHT_EDIT_MODE = 30;
/** How long an entity-bound source may have no URL before the fallback shows. */
const FALLBACK_GRACE_MS = 400;

const getInAnimationClass = (type: string | undefined): string => {
  switch (type) {
    case 'slide-left': return 'animate-image-slide-in-left';
    case 'slide-right': return 'animate-image-slide-in-right';
    case 'slide-up': return 'animate-image-slide-in-up';
    case 'slide-down': return 'animate-image-slide-in-down';
    case 'fade':
    default:
      return 'animate-image-fade-in';
  }
};

const getOutAnimationClass = (type: string | undefined): string => {
  switch (type) {
    case 'slide-left': return 'animate-image-slide-out-left';
    case 'slide-right': return 'animate-image-slide-out-right';
    case 'slide-up': return 'animate-image-slide-out-up';
    case 'slide-down': return 'animate-image-slide-out-down';
    case 'fade':
    default:
      return 'animate-image-fade-out';
  }
};


export const ImageWidget: React.FC<ImageWidgetProps> = ({
  widget, isEditing, isDimmed, entities: primaryConnectionEntities, haBaseUrlProp: primaryHaBaseUrlProp,
  onMouseDown, callService, onInitiateNavigation,
}) => {
  // `origin` is the source URL an entry was loaded from (the processed object
  // URL may differ), so a load error can mark the right source as broken.
  const [displayImages, setDisplayImages] = useState<{ src: string, key: number, animation: string, origin: string }[]>([]);
  const lastImageUrlRef = useRef<string | null>(null);
  // Source URLs whose picture failed to load. Cleared when the sources change.
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set());
  const markFailed = useCallback((url: string | undefined) => {
    if (!url) return;
    setFailedSources(prev => prev.has(url) ? prev : new Set(prev).add(url));
  }, []);
  useEffect(() => {
    setFailedSources(prev => prev.size ? new Set() : prev);
  }, [widget.entityId, widget.imageAttribute, widget.imageFallbackEntityId, widget.imageFallbackAttribute]);

  const { dashboardConfig, updateWidget: updateTargetWidget } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, OriginalWidgetStateType>>({});

  const { entitiesByConnection } = useEntityStore();
  const { definedHaConfigs, activeConnectionDetails } = useHomeAssistant();
  const mediaPairs = useMediaPairsStore(s => s.pairs);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const effectiveHttpHaBaseUrl = useMemo(() => {
    if (widget.haConnectionId) {
      const specificConfig = definedHaConfigs.find(c => c.id === widget.haConnectionId);
      return getHttpBaseUrl(specificConfig?.url);
    }
    return getHttpBaseUrl(primaryHaBaseUrlProp || activeConnectionDetails?.url);
  }, [widget.haConnectionId, definedHaConfigs, primaryHaBaseUrlProp, activeConnectionDetails]);

  const conditionOverrides = useConditionOverrides(widget, effectiveEntities);
  const { finalImageUrl, fallbackImageUrl, computedStyles, transitionDuration, transitionType } = useMemo(() => {
    const defaults = {
      shouldHide: false,
      rotation: widget.rotation ?? 0,
      imageOpacity: widget.imageOpacity ?? DEFAULT_IMAGE_OPACITY,
      imageScale: widget.imageScale ?? DEFAULT_IMAGE_SCALE,
      backgroundColor: widget.backgroundColor,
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

    let imageUrl: string | null = null;
    const urlSource = widget.imageAttribute;

    if (widget.entityId) {
      // Resolve a `pair:<id>` virtual device to its active entity so artwork
      // follows the live source. The helper prefers entity_picture_local and
      // live-tags `image.` entities (see src/lib/imageSource.ts).
      const entity = resolveMediaRef(widget.entityId, effectiveEntities, mediaPairs)?.entity ?? null;
      imageUrl = resolveEntityImageUrl(entity, urlSource || 'state', effectiveHttpHaBaseUrl);
    } else if (urlSource) {
      // Source is a static URL if no entity is selected
      imageUrl = resolveStaticImageUrl(urlSource, effectiveHttpHaBaseUrl);
    }
    // Second source: shown when the main one has no URL or fails to load.
    const fallbackUrl = resolveFallbackImageUrl(widget, effectiveEntities, effectiveHttpHaBaseUrl);

    let appliedImageUrl = imageUrl;
    let appliedTransitionType = 'fade';
    let appliedTransitionDuration = 500;

    let computedResult = { ...defaults, sceneLightingOverride: undefined as SceneLightingOverride | undefined };

    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      if (condition.overrideImageUrlOrAttribute) {
        if (condition.overrideImageSourceType === 'entity') {
          const sourceEntity = condition.entityId ? effectiveEntities[condition.entityId] : undefined;
          const sourceAttrValue = sourceEntity ? getNestedValueFromPath(sourceEntity, condition.overrideImageUrlOrAttribute) : null;
          appliedImageUrl = getImageUrlFromAttribute(sourceAttrValue, effectiveHttpHaBaseUrl);
        } else {
          // Normalize like the primary static-URL source: accept full
          // http(s) URLs, HA-relative "/…" paths, and bare "domain/path".
          const raw = condition.overrideImageUrlOrAttribute.trim();
          appliedImageUrl = getImageUrlFromAttribute(raw, effectiveHttpHaBaseUrl)
            ?? (!raw.startsWith('/') && raw.includes('.') ? `https://${raw}` : raw);
        }
        appliedTransitionType = condition.overrideImageTransitionType || 'fade';
        appliedTransitionDuration = condition.overrideImageTransitionDuration ?? 500;
      }

      computedResult = {
        shouldHide: computedResult.shouldHide || !!condition.hideWidget,
        backgroundColor: condition.backgroundColor || computedResult.backgroundColor,
        rotation: condition.rotation ?? computedResult.rotation,
        imageOpacity: condition.imageOpacity ?? computedResult.imageOpacity,
        imageScale: condition.imageScale ?? computedResult.imageScale,
        animationType: condition.animationType || computedResult.animationType,
        animationDuration: condition.animationDuration ?? computedResult.animationDuration,
        animationRotationSpeed: condition.animationRotationSpeed ?? computedResult.animationRotationSpeed,
        borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
        borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
        borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
        borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
        flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
        flipVertical: condition.flipVertical ?? computedResult.flipVertical,
        sceneLightingOverride: condition.overrideSceneLighting ?? computedResult.sceneLightingOverride,
      };

    }
    return {
      finalImageUrl: appliedImageUrl,
      fallbackImageUrl: fallbackUrl,
      transitionType: appliedTransitionType,
      transitionDuration: appliedTransitionDuration,
      computedStyles: computedResult,
    };
  }, [conditionOverrides, widget, effectiveEntities, effectiveHttpHaBaseUrl, mediaPairs]);

  // One-time canvas processing (edge crop, then chroma-key background
  // removal); undefined while processing so we hold the previous frame instead
  // of flashing the unprocessed original.
  const processSettings = useMemo<ImageProcessSettings | null>(() => {
    const key = widget.imageChromaKeyEnabled && widget.imageChromaKeyColor
      ? {
          color: widget.imageChromaKeyColor,
          tolerance: widget.imageChromaKeyTolerance ?? 30,
          softness: widget.imageChromaKeySoftness ?? 20,
        }
      : null;
    const top = widget.imageCropTop ?? 0;
    const right = widget.imageCropRight ?? 0;
    const bottom = widget.imageCropBottom ?? 0;
    const left = widget.imageCropLeft ?? 0;
    const crop = top || right || bottom || left ? { top, right, bottom, left } : null;
    return key || crop ? { key, crop } : null;
  }, [
    widget.imageChromaKeyEnabled, widget.imageChromaKeyColor, widget.imageChromaKeyTolerance, widget.imageChromaKeySoftness,
    widget.imageCropTop, widget.imageCropRight, widget.imageCropBottom, widget.imageCropLeft,
  ]);
  // Main picture unless it is missing or broken, then the fallback. An
  // entity-bound source with no URL waits a moment before falling back: on
  // load (and when a collection face mounts) the entity arrives a tick after
  // the widget, and showing the fallback for that tick would flash it and
  // cross-fade to the real picture every time. A broken picture falls back
  // at once.
  const primaryMissing = !!widget.entityId && finalImageUrl === null;
  const [fallbackArmed, setFallbackArmed] = useState(false);
  useEffect(() => {
    if (!primaryMissing) { setFallbackArmed(false); return; }
    const t = setTimeout(() => setFallbackArmed(true), FALLBACK_GRACE_MS);
    return () => clearTimeout(t);
  }, [primaryMissing]);
  const chosen = pickImageSource(finalImageUrl, primaryMissing && !fallbackArmed ? null : fallbackImageUrl, failedSources);
  const chosenUrlRef = useRef<string | null>(null);
  chosenUrlRef.current = chosen.url;
  const missingBehavior = missingImageBehavior(widget);
  const displayUrl = useProcessedImage(chosen.url, processSettings);

  // Pending transition timers. Two rapid URL changes used to race: each
  // removal timer kept only ITS OWN image, so the first deleted the second's
  // and the second deleted everything — a permanently blank widget (hit on
  // every reload with chroma/crop, where raw → processed swaps within ~100ms).
  const transitionTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const latestImageKeyRef = useRef<number>(0);
  useEffect(() => () => { transitionTimersRef.current.forEach(clearTimeout); }, []);

  // A picture that failed never showed, so drop it and forget it as the
  // "last" URL: the fallback (or the next picture) then appears at once
  // instead of cross-fading from a blank frame.
  useEffect(() => {
    if (failedSources.size === 0) return;
    setDisplayImages(prev => prev.some(img => failedSources.has(img.origin)) ? prev.filter(img => !failedSources.has(img.origin)) : prev);
    if (lastImageUrlRef.current && failedSources.has(lastImageUrlRef.current)) lastImageUrlRef.current = null;
  }, [failedSources]);

  useEffect(() => {
    if (displayUrl === undefined) return; // keying in flight — hold the current frame
    const finalImageUrl = displayUrl; // keyed (or passthrough) frame drives transitions
    if (finalImageUrl && isSameLivePicture(finalImageUrl, lastImageUrlRef.current)) {
      // Same live picture, next frame: update the src in place. The browser
      // keeps showing the old frame until the new one has loaded, so this is
      // flicker-free, and a fade per frame would smear fast-moving meters.
      const origin = chosenUrlRef.current ?? finalImageUrl;
      lastImageUrlRef.current = finalImageUrl;
      setDisplayImages(prev => prev.length === 0
        ? [{ src: finalImageUrl, key: Date.now(), animation: '', origin }]
        : prev.map(img => ({ ...img, src: finalImageUrl, origin })));
      return;
    }
    if (finalImageUrl && finalImageUrl !== lastImageUrlRef.current) {
      const origin = chosenUrlRef.current ?? finalImageUrl;
      // Cancel any in-flight transition before starting a new one.
      transitionTimersRef.current.forEach(clearTimeout);
      transitionTimersRef.current = [];
      const newKey = Date.now() + Math.random();
      latestImageKeyRef.current = newKey;
      const duration = transitionDuration || 500;

      if (lastImageUrlRef.current === null) {
        // First picture: show it at once. There is nothing to cross-fade
        // from, and a fade here only delays the picture (and left a hole
        // when a collection face carrying an image was mounted mid-scroll).
        setDisplayImages([{ src: finalImageUrl, key: newKey, animation: '', origin }]);
        lastImageUrlRef.current = finalImageUrl;
        return;
      }

      // Set animation for outgoing image
      setDisplayImages(prevImages => prevImages.map(img => ({ ...img, animation: getOutAnimationClass(transitionType) })));

      // Add new image with "in" animation after a very short delay
      transitionTimersRef.current.push(setTimeout(() => {
        setDisplayImages(prevImages => [
          ...prevImages,
          { src: finalImageUrl, key: newKey, animation: getInAnimationClass(transitionType), origin }
        ]);
      }, 20)); // Small delay to ensure CSS transition triggers

      // Remove old images after the animation — keep whatever is NEWEST at
      // fire time (not this run's key), so overlapping transitions can't
      // delete each other's image.
      transitionTimersRef.current.push(setTimeout(() => {
        setDisplayImages(prev => prev.filter(img => img.key === latestImageKeyRef.current));
      }, duration + 50));

      lastImageUrlRef.current = finalImageUrl;
    } else if (!finalImageUrl && lastImageUrlRef.current) {
      // No picture any more. "Keep the last image" holds what is on screen
      // (and the URL, so the same picture coming back does not re-fade).
      if (missingBehavior === 'keep-last') return;
      transitionTimersRef.current.forEach(clearTimeout);
      transitionTimersRef.current = [];
      setDisplayImages([]);
      lastImageUrlRef.current = null;
    } else if (finalImageUrl && finalImageUrl === lastImageUrlRef.current) {
      // Self-heal: if a cancelled/raced transition settled with nothing on
      // screen, restore the current image without a transition.
      setDisplayImages(prev => prev.length === 0
        ? [{ src: finalImageUrl, key: Date.now(), animation: '', origin: chosenUrlRef.current ?? finalImageUrl }]
        : prev);
    }
  }, [displayUrl, transitionType, transitionDuration, missingBehavior]);


  const handleClick = useCallback(async (e: React.MouseEvent<HTMLDivElement>) => {
    if (isEditing || !widget.buttonActionType) return;

    // This prevents the browser's default drag behavior on the container if an action is set
    e.preventDefault();

    // Multi-action sequences (with waits) run through the shared async runner.
    if (widget.buttonActionType === 'multiAction') {
      runActionSequence(widget.id, widget.widgetActions, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
      return;
    }

    // Widget-targeting actions (show/hide/toggle, flip) are handled by a shared helper.
    if (runWidgetTargetAction({ ...widget, actionType: widget.buttonActionType })) return;
    if (widget.buttonActionType === 'stepValue') {
      runStepValueAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null });
      return;
    }

    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) targetUrl += '?fullscreen=true';
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      if (!widget.actionTargetWidgetId || !dashboardConfig?.widgets) return;
      const targetWidget = dashboardConfig.widgets.find(w => w.id === widget.actionTargetWidgetId);
      if (!targetWidget) return;
      const originalState = toggledWidgetOriginalStates[targetWidget.id];
      if (originalState) {
        updateTargetWidget(targetWidget.id, originalState);
        setToggledWidgetOriginalStates(prev => { const ns = { ...prev }; delete ns[targetWidget.id]; return ns; });
      } else {
        setToggledWidgetOriginalStates(prev => ({ ...prev, [targetWidget.id!]: { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height } }));
        const toggledProps: Partial<WidgetConfig> = {};
        if (widget.actionToggledX !== undefined) toggledProps.x = widget.actionToggledX;
        if (widget.actionToggledY !== undefined) toggledProps.y = widget.actionToggledY;
        if (widget.actionToggledWidth !== undefined) toggledProps.width = widget.actionToggledWidth;
        if (widget.actionToggledHeight !== undefined) toggledProps.height = widget.actionToggledHeight;
        if (Object.keys(toggledProps).length > 0) updateTargetWidget(targetWidget.id, toggledProps);
      }
    } else if (widget.buttonActionType === 'serviceCall') {
      if (!callService || !widget.serviceDomain || !widget.serviceName) return;
      const connectionIdToUse = widget.haConnectionId || null;
      let parsedServiceData; if (widget.serviceData) { try { parsedServiceData = JSON.parse(widget.serviceData); } catch (e) { console.error("Invalid JSON in serviceData:", e); return; } }
      const target: HACallServiceMessage['target'] = {};
      const targetEntityForAction = widget.serviceTargetEntityId || widget.entityId;
      if (!parsedServiceData?.entity_id && targetEntityForAction) target.entity_id = targetEntityForAction;
      callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined).catch(err => console.error("Error calling service:", err));
    }
  }, [isEditing, widget, callService, onInitiateNavigation, dashboardConfig, updateTargetWidget, toggledWidgetOriginalStates]);

  // Scene lighting on the picture's own pixels, through an SVG filter (see
  // SceneLightingFilter for why not a masked overlay).
  const sceneLook = useTweenedLook(
    useSceneLook(widget.sceneLighting, effectiveEntities, isEditing, computedStyles.sceneLightingOverride),
    sceneTransitionMs(widget.sceneLighting, computedStyles.sceneLightingOverride),
  );
  const sceneFilter = sceneLook ? sceneFilterId(widget.id) : null;

  if (computedStyles.shouldHide && !isEditing) return null;
  if (!widget || typeof widget.id === 'undefined') return null;

  const renderPreviewContent = () => {
    let message = 'Configure image source';
    if (widget.entityId && !widget.imageAttribute && !isDimmed) message = 'Select image attribute or use state';
    else if (!widget.entityId && !widget.imageAttribute && !isDimmed) message = 'Select entity or provide static URL';
    else if (!finalImageUrl && (widget.entityId || widget.imageAttribute) && !isDimmed) message = 'No image URL found/configured';
    else if (!chosen.url && failedSources.size > 0 && !isDimmed) message = 'Image failed to load';

    const { imageOpacity, imageScale } = widget;
    const gradientMask = imageGradientMask(widget);

    const imageContainerStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      opacity: imageOpacity ?? DEFAULT_IMAGE_OPACITY,
      transform: `scale(${(imageScale ?? DEFAULT_IMAGE_SCALE) / 100})`,
      transition: 'transform 0.2s ease-out, opacity 0.2s ease-out',
      borderRadius: `${widget.imageBorderRadiusTopLeft ?? 0}px ${widget.imageBorderRadiusTopRight ?? 0}px ${widget.imageBorderRadiusBottomRight ?? 0}px ${widget.imageBorderRadiusBottomLeft ?? 0}px`,
      maskImage: gradientMask ?? 'none',
      WebkitMaskImage: gradientMask ?? 'none',
      filter: sceneFilter ? `url(#${sceneFilter})` : undefined,
    };

    const imageStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      objectFit: widget.imageFit || 'cover',
      objectPosition: widget.imagePosition || 'center',
    };

    // With nothing to show: the editor always says why; live mode shows a
    // placeholder only when asked to, otherwise the widget is transparent.
    const emptyState = isEditing ? (
      <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-muted/30 p-2">
        <ImageIcon className="w-1/4 h-1/4 mb-1 opacity-50" />
        <p className="text-xs text-center">{message}</p>
      </div>
    ) : missingBehavior === 'placeholder' ? (
      <div className="w-full h-full flex items-center justify-center text-muted-foreground bg-muted/30">
        <ImageIcon className="w-1/4 h-1/4 opacity-50" />
      </div>
    ) : null;

    const imageContainerClasses = cn(
      "w-full h-full overflow-hidden relative flex items-center justify-center",
      computedStyles.animationType === 'fade' && 'animate-fade-in-out',
      computedStyles.animationType === 'rotate' && 'animate-spin-continuous',
      computedStyles.animationType === 'shimmer' && 'animate-shimmer',
      computedStyles.animationType === 'glitch' && 'animate-glitch',
      computedStyles.animationType === 'bass' && 'animate-bass',
      (isEditing && isDimmed) && "opacity-50"
    );

    const imageContainerStylesWithVars: Record<string, any> = {
      '--animation-duration': `${computedStyles.animationDuration}s`,
      '--animation-rotation-speed': `${computedStyles.animationRotationSpeed}s`,
    };

    return (
      <div
        className={cn("w-full h-full overflow-hidden relative", imageContainerClasses)}
        style={imageContainerStylesWithVars as React.CSSProperties}
      >
        <div style={imageContainerStyle}>
          {displayImages.length > 0 ? (
            displayImages.map(image => (
              // Video URLs (.mp4/.webm) render as a muted looping <video> —
              // makes AI-generated (or any) looping clips usable as ambient
              // backgrounds. Chroma/crop processing is image-only.
              /\.(mp4|webm|mov)(\?|$)/i.test(image.src) ? (
                <video
                  key={image.key}
                  src={image.src}
                  className={cn("absolute inset-0", image.animation)}
                  style={{ ...imageStyle, '--image-transition-duration': `${transitionDuration || 500}ms` } as React.CSSProperties}
                  muted autoPlay loop playsInline preload="auto"
                  onError={() => markFailed(image.origin)}
                  onDragStart={(e) => e.preventDefault()}
                />
              ) : (
                <img
                  key={image.key}
                  src={image.src}
                  data-ai-hint="photo"
                  className={cn("absolute inset-0", image.animation)}
                  style={{ ...imageStyle, '--image-transition-duration': `${transitionDuration || 500}ms` } as React.CSSProperties}
                  onError={() => markFailed(image.origin)}
                  onDragStart={(e) => e.preventDefault()} // Fix for native browser drag
                />
              )
            ))
          ) : emptyState}
        </div>
        {sceneLook && sceneFilter && <SceneLightingFilterDefs id={sceneFilter} look={sceneLook} />}
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomLeft, borderRadiusBottomRight } = computedStyles;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
    minHeight: isEditing ? `${MIN_PREVIEW_HEIGHT_EDIT_MODE}px` : undefined,
    transform: `rotate(${computedStyles.animationType === 'rotate' ? 0 : rotation}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
    backgroundColor: widget.transparentBackground ? 'transparent' : (backgroundColor || 'transparent'),
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing ? handleClick : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        "flex items-center justify-center", "widget-transition",
        // Editor Selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        (computedStyles.shouldHide && isEditing) && "border-destructive border-dashed opacity-70",
        (!isEditing && widget.buttonActionType) && "cursor-pointer"
      )}
      style={{
        left: widgetContainerStyles.left,
        top: widgetContainerStyles.top,
        width: widgetContainerStyles.width,
        height: widgetContainerStyles.height,
        minHeight: widgetContainerStyles.minHeight,
        transform: widgetContainerStyles.transform,
        // Whole-widget opacity (conditional "Appearance" override; images
        // otherwise fade via imageOpacity).
        opacity: widget.opacity,
        // Removed bg and radius
      }}
    >
      <div className={cn("w-full h-full overflow-hidden", // Added overflow wrapper
        widget.noBorder ? 'border-transparent' : "border-transparent"
      )}
        style={{
          backgroundColor: widgetContainerStyles.backgroundColor,
          borderRadius: widgetContainerStyles.borderRadius
        }}>
        {renderPreviewContent()}
      </div>
      {isEditing && computedStyles.shouldHide && (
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

