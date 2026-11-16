

'use client';

import type React from 'react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig, ConditionConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, VideoOff, AlertTriangle, Webcam, MicOff, Mic, Loader2, VideoOffIcon } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_IMAGE_SCALE, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { Button } from '@/components/ui/button';


interface LocalMediaWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onUpdateWidgetConfig: (widgetId: string, updates: Partial<WidgetConfig>) => void;
}

type OriginalWidgetStateType = { x: number; y: number; width: number; height: number; };

export const LocalMediaWidget: React.FC<LocalMediaWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  onUpdateWidgetConfig,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const currentStreamRef = useRef<MediaStream | null>(null);
  const widgetRootRef = useRef<HTMLDivElement>(null);

  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [hasAudioPermission, setHasAudioPermission] = useState<boolean | null>(null);
  const [isLoadingStream, setIsLoadingStream] = useState(false);
  const [deviceUnavailable, setDeviceUnavailable] = useState(false);
  // Set when camera access is impossible for a configuration reason (non-HTTPS
  // Home Assistant), as opposed to a transient device-unavailable state. Shown
  // as a message so the panel doesn't just silently hide the widget.
  const [unsupportedReason, setUnsupportedReason] = useState<string | null>(null);

  const [isMuted, setIsMuted] = useState(widget.defaultMuted ?? true);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const computedStyles = useMemo(() => {
    const defaults = {
      shouldHide: false,
      backgroundColor: widget.backgroundColor,
      borderRadiusTopLeft: widget.borderRadiusTopLeft ?? 0,
      borderRadiusTopRight: widget.borderRadiusTopRight ?? 0,
      borderRadiusBottomRight: widget.borderRadiusBottomRight ?? 0,
      borderRadiusBottomLeft: widget.borderRadiusBottomLeft ?? 0,
      rotation: widget.rotation ?? 0,
      borderColor: widget.borderColor,
      borderWidth: widget.borderWidth,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      flipHorizontal: widget.flipHorizontal,
      flipVertical: widget.flipVertical,
      opacity: widget.opacity ?? 1,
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
                borderRadiusTopLeft: condition.borderRadiusTopLeft ?? computedResult.borderRadiusTopLeft,
                borderRadiusTopRight: condition.borderRadiusTopRight ?? computedResult.borderRadiusTopRight,
                borderRadiusBottomRight: condition.borderRadiusBottomRight ?? computedResult.borderRadiusBottomRight,
                borderRadiusBottomLeft: condition.borderRadiusBottomLeft ?? computedResult.borderRadiusBottomLeft,
                rotation: condition.rotation ?? computedResult.rotation,
                borderColor: condition.borderColor || computedResult.borderColor,
                borderWidth: condition.borderWidth ?? computedResult.borderWidth,
                x: condition.x ?? computedResult.x,
                y: condition.y ?? computedResult.y,
                width: condition.width ?? computedResult.width,
                height: condition.height ?? computedResult.height,
                flipHorizontal: condition.flipHorizontal ?? computedResult.flipHorizontal,
                flipVertical: condition.flipVertical ?? computedResult.flipVertical,
                opacity: condition.opacity ?? computedResult.opacity,
              };
            }
          }
        }
      }
    }
    return computedResult;
  }, [widget, entitiesByConnection, activeConnectionDetails]);


  const stopCurrentStream = useCallback(() => {
    if (currentStreamRef.current) {
      currentStreamRef.current.getTracks().forEach(track => {
        track.stop();
      });
      currentStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
  }, []);

  const initializeStream = useCallback(async () => {
    // If no device is configured, don't attempt to stream
    if (!widget.selectedVideoDeviceId) {
      stopCurrentStream();
      setIsLoadingStream(false);
      return;
    }

    setIsLoadingStream(true);
    setDeviceUnavailable(false);
    setUnsupportedReason(null);
    setHasCameraPermission(null);
    setHasAudioPermission(null);
    stopCurrentStream();

    // getUserMedia only exists in a secure context (HTTPS or localhost). Many
    // Home Assistant installs are served over plain http://…:8123, where
    // navigator.mediaDevices is undefined. Surface that clearly instead of
    // silently hiding the widget (the common "not working in the panel" case).
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setUnsupportedReason('Camera devices need a secure (HTTPS) connection to Home Assistant — e.g. Nabu Casa remote access or an HTTPS reverse proxy.');
      setIsLoadingStream(false);
      return;
    }
    if (!videoRef.current || !navigator.mediaDevices?.getUserMedia) {
      setUnsupportedReason('This browser blocked camera access. Open Home Assistant over HTTPS to use local devices.');
      setIsLoadingStream(false);
      return;
    }

    const attach = (stream: MediaStream) => {
      currentStreamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setHasCameraPermission(stream.getVideoTracks().length > 0);
      setHasAudioPermission(stream.getAudioTracks().length > 0);
      setDeviceUnavailable(false);
    };

    try {
      // Fast path: the stored deviceId matches this origin (e.g. the Dashable
      // web app, where it was selected).
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: widget.selectedVideoDeviceId } },
        audio: true,
      });
      if (!videoRef.current) throw new Error('Video element became unavailable during setup.');
      attach(mediaStream);
    } catch (err) {
      // deviceId is salted per-origin, so an id chosen in the Dashable web app
      // won't resolve inside the Home Assistant panel. Grant-once, then match the
      // saved device LABEL against the devices visible on this origin.
      try {
        const probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        const devices = await navigator.mediaDevices.enumerateDevices();
        const wantLabel = (widget.selectedVideoDeviceLabel || '').trim().toLowerCase();
        const match = wantLabel
          ? (devices.find(d => d.kind === 'videoinput' && d.label.trim().toLowerCase() === wantLabel)
            || devices.find(d => d.kind === 'videoinput' && d.label.toLowerCase().includes(wantLabel)))
          : undefined;
        const currentId = probe.getVideoTracks()[0]?.getSettings().deviceId;

        if (match?.deviceId && match.deviceId !== currentId) {
          probe.getTracks().forEach(t => t.stop());
          const matched = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: match.deviceId } },
            audio: true,
          });
          if (!videoRef.current) throw new Error('Video element became unavailable during setup.');
          attach(matched);
        } else if (!wantLabel || match) {
          // No saved label to match on (fall back to the default device), or the
          // default device already is the match.
          if (!videoRef.current) throw new Error('Video element became unavailable during setup.');
          attach(probe);
        } else {
          probe.getTracks().forEach(t => t.stop());
          throw new Error('configured device not found on this origin');
        }
      } catch (err2) {
        console.warn(
          `[LocalMediaWidget] Device "${widget.selectedVideoDeviceLabel || widget.selectedVideoDeviceId}" unavailable.`,
          err2 instanceof Error ? err2.message : err2
        );
        setDeviceUnavailable(true);
        stopCurrentStream();
        setHasCameraPermission(false);
        setHasAudioPermission(false);
      }
    } finally {
      setIsLoadingStream(false);
    }
  }, [widget.selectedVideoDeviceId, widget.selectedVideoDeviceLabel, stopCurrentStream]);


  useEffect(() => {
    if (isEditing || computedStyles.shouldHide) {
      stopCurrentStream();
      return;
    }

    // Don't start stream if no device configured
    if (!widget.selectedVideoDeviceId) {
      stopCurrentStream();
      return;
    }

    initializeStream();

    return () => {
      stopCurrentStream();
    };
  }, [isEditing, computedStyles.shouldHide, widget.selectedVideoDeviceId, initializeStream, stopCurrentStream]);


  const toggleMute = () => {
    if (isEditing) return;
    const newMutedState = !isMuted;
    setIsMuted(newMutedState);
    if (videoRef.current) videoRef.current.muted = newMutedState;
    if (widget.id) onUpdateWidgetConfig(widget.id, { defaultMuted: newMutedState });
  };

  // --- HIDE LOGIC ---
  // In live mode: hide if conditional styling says so, no device configured, or device unavailable
  if (!isEditing) {
    if (computedStyles.shouldHide) return null;
    if (!widget.selectedVideoDeviceId) return null;
    if (deviceUnavailable && !isLoadingStream) return null;
  }

  // In edit mode: hide only if conditional styling says so (but still show dimmed)
  if (computedStyles.shouldHide && isEditing) {
    // Let it fall through to render with the dimmed styling
  }

  const { rotation, flipHorizontal, flipVertical, backgroundColor, borderRadiusTopLeft, borderRadiusTopRight, borderRadiusBottomLeft, borderRadiusBottomRight, borderColor, borderWidth, x, y, width, height, opacity } = computedStyles;

  const widgetContainerStyles: React.CSSProperties = {
    left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`,
    transform: `rotate(${rotation}deg) scaleX(${flipHorizontal ? -1 : 1}) scaleY(${flipVertical ? -1 : 1})`,
    backgroundColor: widget.transparentBackground ? 'transparent' : (backgroundColor || 'hsl(var(--card))'),
    borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
    opacity: opacity ?? 1,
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

  if (borderWidth && borderWidth > 0 && borderColor) {
    widgetContainerStyles.border = `${borderWidth}px solid ${borderColor}`;
  }

  const renderPreviewContent = () => {
    let videoContent;

    if (isEditing) {
      // In edit mode, show a placeholder with device info
      const hasDevice = !!widget.selectedVideoDeviceId;
      videoContent = (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-muted/20 p-2">
          <Webcam size={Math.min(widget.width, widget.height) * 0.3} className="opacity-40 mb-2" />
          <p className="text-xs text-center">Local Media Player</p>
          {hasDevice ? (
            <p className="text-xs text-center opacity-70 truncate max-w-full px-2" title={widget.selectedVideoDeviceLabel || widget.selectedVideoDeviceId}>
              {widget.selectedVideoDeviceLabel || `Device: ...${widget.selectedVideoDeviceId!.slice(-8)}`}
            </p>
          ) : (
            <p className="text-xs text-center text-amber-500/80 mt-1">No device configured</p>
          )}
        </div>
      );
    } else if (isLoadingStream) {
      videoContent = (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-black">
          <Loader2 size={Math.min(width, height) * 0.15} className="animate-spin mb-2" />
          <p className="text-sm">Starting camera...</p>
        </div>
      );
    } else if (unsupportedReason) {
      videoContent = (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-black p-3 text-center">
          <VideoOffIcon size={Math.min(width, height) * 0.2} className="opacity-40 mb-2" />
          <p className="text-xs leading-snug">{unsupportedReason}</p>
        </div>
      );
    } else if (hasCameraPermission === false && !deviceUnavailable) {
      videoContent = (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-black p-2 text-center">
          <VideoOffIcon size={Math.min(width, height) * 0.2} className="opacity-40 mb-2" />
          <p className="text-sm">No camera stream available.</p>
        </div>
      );
    } else {
      videoContent = null;
    }

    return (
      <div className="w-full h-full relative group/localmedia bg-black">
        <video
          ref={videoRef}
          className={cn(
            "w-full h-full object-contain",
            videoContent && "hidden"
          )}
          playsInline
          autoPlay
          muted={isMuted}
          onLoadedMetadata={(e) => e.currentTarget.play().catch(e => console.error("Error playing video on load:", e))}
        />
        {videoContent}

        {/* Mute toggle overlay — only in live mode when streaming */}
        {!isEditing && currentStreamRef.current && (
          <div className="absolute bottom-0 left-0 right-0 p-1.5 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover/localmedia:opacity-100 group-focus-within/localmedia:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex items-center">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleMute}
              className="h-7 w-7 text-white hover:bg-white/20 hover:text-white flex-shrink-0"
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? <MicOff size={16} /> : <Mic size={16} />}
            </Button>
          </div>
        )}
      </div>
    );
  };


  return (
    <div
      ref={widgetRootRef}
      onMouseDown={isEditing ? onMouseDown : undefined}
      tabIndex={isEditing ? -1 : 0}
      className={cn(
        "absolute group/widget overflow-hidden",
        "widget-transition",
        widget.transparentBackground ? 'bg-transparent' : 'bg-black',
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
        (computedStyles.shouldHide && isEditing) && "border-destructive opacity-70"
      )}
      style={widgetContainerStyles}
    >
      <div className={cn("w-full h-full", animationClasses)} style={animationStyles}>
        {renderPreviewContent()}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default LocalMediaWidget;
