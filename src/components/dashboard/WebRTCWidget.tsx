
'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig, ConditionConfig, DashboardConfig as AppDashboardConfig, ActionToggleTarget } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, VideoOff, AlertTriangle, Loader2 } from 'lucide-react';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { DEFAULT_IMAGE_SCALE, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { acquireWebRTCSession, type WebRTCSessionHandle, type WebRTCSessionState } from '@/lib/webrtcSession';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';

interface WebRTCWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target'], returnResponse?: boolean) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

type OriginalWidgetStateType = { x: number; y: number; width: number; height: number };

export const WebRTCWidget: React.FC<WebRTCWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  // The peer connection and MediaStream live OUTSIDE this component in the
  // shared session manager (src/lib/webrtcSession.ts), so a remount — stage
  // <-> canvas swaps, slot re-parenting — re-attaches the already-flowing
  // stream instead of renegotiating from scratch.
  const sessionRef = useRef<WebRTCSessionHandle | null>(null);
  const lastReportedDimsRef = useRef<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number | null>(null);
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, OriginalWidgetStateType>>({});

  const { definedHaConfigs, activeConnectionDetails, actions: haActions } = useHomeAssistant();
  const { signPathForInstance } = haActions;
  const { entitiesByConnection } = useEntityStore();
  const { dashboardConfig, updateWidget } = useDashboardStore();

  const effectiveEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const conditionOverrides = useConditionOverrides(widget, effectiveEntities);
  const computedStyles = useMemo(() => {
    const defaults = {
      shouldHide: false,
      backgroundColor: widget.backgroundColor,
      rotation: widget.rotation ?? 0,
      imageScale: widget.imageScale ?? DEFAULT_IMAGE_SCALE,
      videoFit: widget.videoFit || 'contain',
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      imageBorderRadiusTopLeft: widget.imageBorderRadiusTopLeft ?? 0,
      imageBorderRadiusTopRight: widget.imageBorderRadiusTopRight ?? 0,
      imageBorderRadiusBottomRight: widget.imageBorderRadiusBottomRight ?? 0,
      imageBorderRadiusBottomLeft: widget.imageBorderRadiusBottomLeft ?? 0,
      animationType: widget.animationType ?? DEFAULT_ANIMATION_TYPE,
      animationDuration: widget.animationDuration ?? DEFAULT_ANIMATION_DURATION,
      animationRotationSpeed: widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
    };

    let computedResult = { ...defaults };

    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      computedResult = {
        shouldHide: computedResult.shouldHide || !!condition.hideWidget,
        backgroundColor: condition.backgroundColor || computedResult.backgroundColor,
        rotation: condition.rotation ?? computedResult.rotation,
        imageScale: condition.imageScale ?? computedResult.imageScale,
        videoFit: computedResult.videoFit,
        borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
        borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
        borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
        borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
        imageBorderRadiusTopLeft: computedResult.imageBorderRadiusTopLeft,
        imageBorderRadiusTopRight: computedResult.imageBorderRadiusTopRight,
        imageBorderRadiusBottomRight: computedResult.imageBorderRadiusBottomRight,
        imageBorderRadiusBottomLeft: computedResult.imageBorderRadiusBottomLeft,
        animationType: condition.animationType || computedResult.animationType,
        animationDuration: condition.animationDuration ?? computedResult.animationDuration,
        animationRotationSpeed: condition.animationRotationSpeed ?? computedResult.animationRotationSpeed,
        x: condition.x ?? computedResult.x,
        y: condition.y ?? computedResult.y,
        width: condition.width ?? computedResult.width,
        height: condition.height ?? computedResult.height,
        flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
        flipVertical: condition.flipVertical ?? computedResult.flipVertical,
      };

    }
    return computedResult;
  }, [conditionOverrides, widget]);


  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const haConfig = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? definedHaConfigs.find(c => c.id === connId) : null;
  }, [widget.haConnectionId, activeConnectionDetails, definedHaConfigs]);

  const entityId = entity?.id;
  const haConfigId = haConfig?.id;

  // iOS pauses <video> elements when the app backgrounds and doesn't always
  // resume them — kick playback on foreground (the session manager separately
  // health-checks the peer connection itself).
  useEffect(() => {
    const onResume = () => {
      if (document.visibilityState !== 'visible') return;
      const v = videoRef.current;
      if (v && v.paused) v.play().catch(() => { /* retried on next interaction */ });
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, []);

  // Remembers the picture's size on the widget, for the settings panel. The
  // session rarely knows it (a stream has no size until its first frame is
  // decoded), so the video element reports it too: see onLoadedMetadata and
  // onResize below.
  const noteStreamSize = useCallback((streamWidth: number, streamHeight: number) => {
    if (!(streamWidth > 0) || !(streamHeight > 0)) return;
    setAspectRatio(streamWidth / streamHeight);
    const dims = `${streamWidth}x${streamHeight}`;
    if (lastReportedDimsRef.current === dims) return;
    lastReportedDimsRef.current = dims;
    const current = useDashboardStore.getState().dashboardConfig?.widgets.find(w => w.id === widget.id);
    if (current && (current.lastKnownStreamWidth !== streamWidth || current.lastKnownStreamHeight !== streamHeight)) {
      updateWidget(widget.id, { lastKnownStreamWidth: streamWidth, lastKnownStreamHeight: streamHeight });
    }
  }, [widget.id, updateWidget]);

  // Acquire the shared stream session and mirror its state locally. Release
  // on unmount/hide — the manager parks the live stream for a grace window so
  // an immediate remount resumes without a spinner.
  useEffect(() => {
    if (isEditing || computedStyles.shouldHide || !entityId || !haConfig?.id) {
      // Nothing to play here: let go of a stream left on the element by live
      // view, or it stays on screen (playing through the session's grace
      // period, then stopped on its last frame) behind the editor's placeholder.
      if (videoRef.current?.srcObject) videoRef.current.srcObject = null;
      setIsLoading(false);
      setError(null);
      return;
    }
    const handle = acquireWebRTCSession(haConfig, entityId, signPathForInstance);
    sessionRef.current = handle;
    if (videoRef.current && videoRef.current.srcObject !== handle.stream) {
      videoRef.current.srcObject = handle.stream;
      videoRef.current.play().catch(() => { /* autoplay retries on loadedmetadata */ });
    }
    const sync = (s: WebRTCSessionState) => {
      setIsLoading(s.status === 'connecting' || s.status === 'idle');
      setError(s.status === 'error' ? s.error : null);
      if (s.aspectRatio) setAspectRatio(s.aspectRatio);
      if (s.streamWidth && s.streamHeight) noteStreamSize(s.streamWidth, s.streamHeight);
    };
    sync(handle.getState());
    const unsubscribe = handle.subscribe(sync);
    return () => {
      unsubscribe();
      handle.release();
      if (sessionRef.current === handle) sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, haConfig?.id, isEditing, widget.id, signPathForInstance, updateWidget, computedStyles.shouldHide]);

  const handleClick = useCallback(async () => {
    if (isEditing || !widget.buttonActionType) return;
    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) targetUrl += '?fullscreen=true';
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      const { actionToggleTargets = [], actionToggleType } = widget;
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

    } else if (widget.buttonActionType === 'serviceCall') {
      if (!callService || !widget.serviceDomain || !widget.serviceName) return;
      const connectionIdToUse = widget.haConnectionId || null;
      let parsedServiceData; if (widget.serviceData) { try { parsedServiceData = JSON.parse(widget.serviceData); } catch (e) { console.error("Invalid JSON in serviceData:", e); return; } }
      const target: HACallServiceMessage['target'] = {};
      const targetEntityForAction = widget.serviceTargetEntityId || widget.entityId;
      if (!parsedServiceData?.entity_id && targetEntityForAction) target.entity_id = targetEntityForAction;
      callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined).catch(err => console.error("Error calling service:", err));
    }
  }, [isEditing, widget, callService, onInitiateNavigation, dashboardConfig, updateWidget, toggledWidgetOriginalStates]);


  if (computedStyles.shouldHide && !isEditing) {
    return null;
  }
  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const { rotation, flipHorizontal, flipVertical, backgroundColor, videoFit, imageScale, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomLeft, borderRadiusBottomRight, imageBorderRadiusTopLeft, imageBorderRadiusTopRight, imageBorderRadiusBottomLeft, imageBorderRadiusBottomRight, animationType, animationDuration, animationRotationSpeed, x, y, width, height } = computedStyles;

  const renderPreviewContent = () => {
    const videoContainerStyle: React.CSSProperties = {
      width: '100%', height: '100%',
      borderRadius: `${imageBorderRadiusTopLeft}px ${imageBorderRadiusTopRight}px ${imageBorderRadiusBottomRight}px ${imageBorderRadiusBottomLeft}px`,
      overflow: 'hidden',
      transform: `scale(${imageScale / 100})`,
      transition: 'transform 0.2s ease-out',
      backgroundColor: 'transparent',
    };

    const videoStyle: React.CSSProperties = {
      width: '100%', height: '100%',
      objectFit: videoFit,
      aspectRatio: videoFit === 'contain' && aspectRatio ? `${aspectRatio}` : 'auto',
    };

    let overlayContent;
    if (isLoading) {
      overlayContent = <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground bg-black/80"><Loader2 className="h-6 w-6 animate-spin mb-2" /><p className="text-sm">Connecting...</p></div>;
    } else if (error && !isLoading) {
      overlayContent = (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-destructive bg-black/80 p-2 text-center">
          <AlertTriangle size={Math.min(width, height) * 0.3} className="mb-2" />
          <p className="text-xs font-semibold">Error</p>
          <p className="text-xs">{error}</p>
          <p className="text-[10px] opacity-70 mt-1">Reconnecting automatically…</p>
          <button
            type="button"
            className="mt-2 px-3 py-1 text-xs rounded-md border border-destructive/50 text-destructive hover:bg-destructive/10 transition-colors"
            onClick={(e) => { e.stopPropagation(); setError(null); sessionRef.current?.retry(); }}
          >
            Retry now
          </button>
        </div>
      );
    } else if (isEditing) {
      overlayContent = <div className="absolute inset-0 w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-muted/20 p-2"><VideoOff size={Math.min(width, height) * 0.3} className="opacity-40 mb-2" /><p className="text-xs text-center">WebRTC Player</p></div>;
    }

    const imageContainerClasses = cn(
      "w-full h-full relative group/webrtc flex items-center justify-center bg-black",
      animationType === 'fade' && 'animate-fade-in-out',
      animationType === 'rotate' && 'animate-spin-continuous',
      animationType === 'shimmer' && 'animate-shimmer',
      animationType === 'glitch' && 'animate-glitch',
      animationType === 'bass' && 'animate-bass',
      isDimmed && "opacity-50"
    );

    const imageContainerStyles: React.CSSProperties = {
      '--animation-duration': `${animationDuration}s`,
      '--animation-rotation-speed': `${animationRotationSpeed}s`,
    } as React.CSSProperties & Record<string, string>;

    return (
      <div className={cn(imageContainerClasses, "widget-transition")} onClick={handleClick} style={imageContainerStyles}>
        <div style={videoContainerStyle}>
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="bg-black"
            style={videoStyle}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              noteStreamSize(v.videoWidth, v.videoHeight);
              v.play().catch(err => console.error("Error playing video on load:", err));
            }}
            onResize={(e) => noteStreamSize(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          />
        </div>
        {overlayContent}
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`,
    transform: `rotate(${animationType === 'rotate' ? 0 : rotation}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
    backgroundColor: widget.transparentBackground ? 'transparent' : (backgroundColor || undefined),
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={handleClick}
      className={cn(
        "absolute group/widget overflow-hidden widget-transition",
        "flex items-center justify-center",
        widget.noBorder ? 'border-transparent' : (isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent"),
        (computedStyles.shouldHide && isEditing) && "border-destructive border-dashed opacity-70",
        (!isEditing && widget.buttonActionType) && 'cursor-pointer'
      )}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {isEditing && computedStyles.shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden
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
