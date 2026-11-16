
'use client';

import type React from 'react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig, ConditionConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, VideoOff, AlertTriangle, Image as ImageIcon } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_IMAGE_OPACITY, DEFAULT_IMAGE_SCALE, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';


interface CameraStreamWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>; // Fallback from DashboardCanvas
  haBaseUrlProp: string | null; // Fallback from DashboardCanvas
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onInitiateNavigation: (href: string) => void;
}

type OriginalWidgetStateType = { x: number; y: number; width: number; height: number };

const MIN_PREVIEW_HEIGHT_EDIT_MODE = 75;

function getHttpBaseUrl(wsOrHttpUrl: string | null | undefined): string | null {
  if (!wsOrHttpUrl) return null;
  if (wsOrHttpUrl.startsWith('http://') || wsOrHttpUrl.startsWith('https://')) {
    if (wsOrHttpUrl.endsWith('/api/websocket')) {
      return wsOrHttpUrl.substring(0, wsOrHttpUrl.length - '/api/websocket'.length);
    }
    return wsOrHttpUrl;
  }
  let httpUrl = wsOrHttpUrl.replace(/^ws(s?):\/\//, 'http$1://');
  if (httpUrl.endsWith('/api/websocket')) {
    httpUrl = httpUrl.substring(0, httpUrl.length - '/api/websocket'.length);
  }
  return httpUrl;
}


export const CameraStreamWidget: React.FC<CameraStreamWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities,
  haBaseUrlProp: primaryHaBaseUrlProp,
  callService,
  onMouseDown,
  onInitiateNavigation,
}) => {
  const [imageError, setImageError] = useState(false);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [isWebRtcDetected, setIsWebRtcDetected] = useState(false);
  const [effectiveStreamType, setEffectiveStreamType] = useState<'mjpeg_live' | 'static_image' | 'unsupported' | null>(null);
  const { dashboardConfig, updateWidget: updateTargetWidget } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, OriginalWidgetStateType>>({});

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails, definedHaConfigs } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const httpHaBaseUrl = useMemo(() => {
    if (widget.haConnectionId) {
      const specificConfig = definedHaConfigs.find(c => c.id === widget.haConnectionId);
      return getHttpBaseUrl(specificConfig?.url);
    }
    return getHttpBaseUrl(primaryHaBaseUrlProp || activeConnectionDetails?.url);
  }, [widget.haConnectionId, definedHaConfigs, primaryHaBaseUrlProp, activeConnectionDetails]);

  const computedStyles = useMemo(() => {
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

    let computedResult = { ...defaults };

    if (widget.conditionalStylingEnabled && widget.conditionalStylingConfigs?.length) {
      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win for shared keys.
      for (const condition of widget.conditionalStylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = effectiveEntities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath || 'state');
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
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
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, effectiveEntities]);


  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  useEffect(() => {
    setImageError(false);
    setStreamUrl(null);
    setIsWebRtcDetected(false);
    setEffectiveStreamType(null);

    if (entity && httpHaBaseUrl) {
      const haReportedStreamType = entity.attributes.frontend_stream_type;
      const entityPicturePath = entity.attributes.entity_picture;

      if (haReportedStreamType === 'web_rtc') {
        setIsWebRtcDetected(true);
        if (entityPicturePath && (entityPicturePath.startsWith('/') || entityPicturePath.startsWith('http'))) {
          if (entityPicturePath.includes('mjpeg')) {
            setStreamUrl(entityPicturePath.startsWith('http') ? entityPicturePath : `${httpHaBaseUrl}${entityPicturePath}`);
            setEffectiveStreamType('mjpeg_live');
          } else {
            setStreamUrl(entityPicturePath.startsWith('http') ? entityPicturePath : `${httpHaBaseUrl}${entityPicturePath}`);
            setEffectiveStreamType('static_image');
          }
        } else {
          setStreamUrl(null);
          setEffectiveStreamType('unsupported');
        }
      } else if (haReportedStreamType === 'mjpeg') {
        setIsWebRtcDetected(false);
        if (entityPicturePath && (entityPicturePath.startsWith('/') || entityPicturePath.startsWith('http'))) {
          setStreamUrl(entityPicturePath.startsWith('http') ? entityPicturePath : `${httpHaBaseUrl}${entityPicturePath}`);
          setEffectiveStreamType('mjpeg_live');
        } else {
          console.warn(`Camera ${widget.entityId}: MJPEG stream type, but entity_picture is not a usable path: ${entityPicturePath}`);
          setStreamUrl(null);
          setEffectiveStreamType('unsupported');
        }
      } else {
        setIsWebRtcDetected(false);
        if (entityPicturePath && (entityPicturePath.startsWith('/') || entityPicturePath.startsWith('http'))) {
          setStreamUrl(entityPicturePath.startsWith('http') ? entityPicturePath : `${httpHaBaseUrl}${entityPicturePath}`);
          setEffectiveStreamType('static_image');
        } else {
          setStreamUrl(null);
          setEffectiveStreamType('unsupported');
        }
        if (haReportedStreamType && haReportedStreamType !== 'mjpeg' && haReportedStreamType !== 'web_rtc') {
          console.warn(`Camera ${widget.entityId}: Stream type '${haReportedStreamType}' not directly supported for live video. Attempting static image from entity_picture.`);
        }
      }
    }
  }, [entity, httpHaBaseUrl, widget.entityId]);

  const handleClick = useCallback(async () => {
    if (isEditing) return;

    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) {
        targetUrl += '?fullscreen=true';
      }
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      if (!widget.actionTargetWidgetId || dashboardConfig?.widgets === undefined) return;

      const targetWidget = dashboardConfig.widgets.find(w => w.id === widget.actionTargetWidgetId);
      if (!targetWidget) return;

      const originalState = toggledWidgetOriginalStates[targetWidget.id];

      if (originalState) { // Currently toggled, revert to original
        updateTargetWidget(targetWidget.id, originalState);
        setToggledWidgetOriginalStates(prev => {
          const newState = { ...prev };
          delete newState[targetWidget.id];
          return newState;
        });
      } else { // Not toggled, apply alternate properties
        const currentProps = { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height };
        setToggledWidgetOriginalStates(prev => ({ ...prev, [targetWidget.id!]: currentProps }));

        const toggledProps: Partial<WidgetConfig> = {};
        if (widget.actionToggledX !== undefined) toggledProps.x = widget.actionToggledX;
        if (widget.actionToggledY !== undefined) toggledProps.y = widget.actionToggledY;
        if (widget.actionToggledWidth !== undefined) toggledProps.width = widget.actionToggledWidth;
        if (widget.actionToggledHeight !== undefined) toggledProps.height = widget.actionToggledHeight;

        if (Object.keys(toggledProps).length > 0) {
          updateTargetWidget(targetWidget.id, toggledProps);
        }
      }
    } else if (widget.buttonActionType === 'serviceCall') {
      if (!callService) {
        console.error("CameraStreamWidget: callService function is not provided.");
        return;
      }
      const connectionIdToUse = widget.haConnectionId || null;
      if (!widget.serviceDomain || !widget.serviceName) {
        console.warn("CameraStreamWidget: Service domain or name not configured for action.");
        return;
      }

      let parsedServiceData: Record<string, any> | undefined;
      if (widget.serviceData) {
        try {
          parsedServiceData = JSON.parse(widget.serviceData);
        } catch (e) {
          console.error("CameraStreamWidget: Invalid JSON in serviceData:", widget.serviceData, e);
          return;
        }
      }

      const target: HACallServiceMessage['target'] = {};
      const targetEntityForAction = widget.serviceTargetEntityId || widget.entityId;

      if (!parsedServiceData?.entity_id && targetEntityForAction) {
        target.entity_id = targetEntityForAction;
      }

      try {
        await callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined);
      } catch (error) {
        console.error(`CameraStreamWidget: Error calling service ${widget.serviceDomain}.${widget.serviceName}:`, error);
      }
    }
  }, [isEditing, widget, callService, onInitiateNavigation, dashboardConfig, updateTargetWidget, toggledWidgetOriginalStates]);


  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  if (computedStyles.shouldHide && !isEditing) {
    return null;
  }

  const renderPreviewContent = () => {
    let content;
    let errorMsg: string | null = null;

    if (isEditing && !entity && widget.entityId && !isDimmed) {
      errorMsg = 'Entity not found';
    } else if (isEditing && !widget.entityId && !isDimmed) {
      errorMsg = 'Select camera entity';
    } else if (isWebRtcDetected) {
      if (streamUrl && !imageError) {
        let overlayText = "WebRTC Detected";
        if (effectiveStreamType === 'mjpeg_live') {
          overlayText = "WebRTC (MJPEG Stream)";
        } else if (effectiveStreamType === 'static_image') {
          overlayText = "WebRTC (Static Snapshot)";
        }
      } else {
        errorMsg = "WebRTC: No MJPEG/static fallback.";
      }
    } else if (!streamUrl && entity && !isDimmed && !isEditing) {
      errorMsg = 'No stream or image source found.';
    } else if (imageError && !isEditing) {
      errorMsg = 'Error loading stream/image.';
    } else if (entity && effectiveStreamType === 'unsupported' && !isEditing) {
      errorMsg = 'Unsupported stream configuration.';
    }


    if (errorMsg && (isEditing && !isDimmed || !isEditing)) {
      content = (
        <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center">
          <AlertTriangle className="w-1/4 h-1/4 mb-1" />
          <p className="text-xs">{errorMsg}</p>
        </div>
      );
    } else if (isEditing && !isDimmed && !errorMsg) {
      content = (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground p-2 text-center">
          <ImageIcon className="w-1/4 h-1/4 mb-1 opacity-50" />
          <p className="text-xs">Camera Stream Area</p>
          {isWebRtcDetected && <p className="text-xs opacity-70">(WebRTC detected, fallback in live)</p>}
        </div>
      );
    } else if (streamUrl && !imageError) {
      const imageStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        objectFit: widget.imageFit || 'cover',
        opacity: computedStyles.imageOpacity,
        transform: `scale(${computedStyles.imageScale / 100})`,
        transition: 'transform 0.3s ease',
        borderRadius: `${widget.imageBorderRadiusTopLeft ?? 0}px ${widget.imageBorderRadiusTopRight ?? 0}px ${widget.imageBorderRadiusBottomRight ?? 0}px ${widget.imageBorderRadiusBottomLeft ?? 0}px`,
      };
      content = (
        <>
          {isWebRtcDetected && (
            <div className="absolute top-1 left-1 bg-black/50 text-white text-xs px-1.5 py-0.5 rounded-sm z-10">
              WebRTC ({effectiveStreamType === 'mjpeg_live' ? "MJPEG" : "Static"})
            </div>
          )}
          <img
            src={streamUrl}
            alt={widget.entityId ? `Stream from ${widget.entityId}` : 'Camera stream'}
            data-ai-hint="camera security"
            style={imageStyle}
            onError={() => {
              console.warn(`Error loading camera stream/image for ${widget.entityId}: ${streamUrl}`);
              setImageError(true);
            }}
            className="transition-opacity duration-300 bg-black"
          />
        </>
      );
    } else {
      content = (
        <div className="flex flex-col items-center justify-center h-full text-muted-foreground bg-muted/30 p-2 text-center">
          <VideoOff className="w-1/4 h-1/4 mb-1 opacity-50" />
          <p className="text-xs">Camera stream unavailable</p>
        </div>
      );
    }

    const imageContainerClasses = cn(
      "w-full h-full overflow-hidden flex items-center justify-center",
      computedStyles.animationType === 'fade' && 'animate-fade-in-out',
      computedStyles.animationType === 'rotate' && 'animate-spin-continuous',
      computedStyles.animationType === 'shimmer' && 'animate-shimmer',
      computedStyles.animationType === 'glitch' && 'animate-glitch',
      computedStyles.animationType === 'bass' && 'animate-bass',
      (isEditing && isDimmed) && "opacity-50"
    );

    const imageContainerStyles: React.CSSProperties & Record<string, any> = {
      '--animation-duration': `${computedStyles.animationDuration}s`,
      '--animation-rotation-speed': `${computedStyles.animationRotationSpeed}s`,
    };

    return (
      <div
        className={cn("w-full h-full overflow-hidden relative", !isEditing && (widget.buttonActionType) && "cursor-pointer", imageContainerClasses)}
        onClick={handleClick}
        style={imageContainerStyles}
      >
        {content}
      </div>
    );
  };

  const { rotation, flipHorizontal, flipVertical, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomRight, borderRadiusBottomLeft } = computedStyles;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    minHeight: isEditing ? `${MIN_PREVIEW_HEIGHT_EDIT_MODE}px` : undefined,
    transform: `rotate(${computedStyles.animationType === 'rotate' ? 0 : rotation}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
    backgroundColor: backgroundColor || 'transparent',
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        "flex items-center justify-center",
        // Editor Selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        (computedStyles.shouldHide && isEditing) && "border-destructive border-dashed opacity-70"
      )}
      style={{
        left: widgetContainerStyles.left,
        top: widgetContainerStyles.top,
        width: widgetContainerStyles.width,
        height: widgetContainerStyles.height,
        minHeight: widgetContainerStyles.minHeight,
        transform: widgetContainerStyles.transform,
        // Removed bg and radius from here
      }}
    >
      <div className={cn("w-full h-full overflow-hidden", // Added overflow wrapper for styles
        widget.noBorder ? 'border-transparent' : (isEditing ? "border-transparent" : "border-transparent") // Re-apply if needed, but Camera seemingly had transparent border logic?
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
