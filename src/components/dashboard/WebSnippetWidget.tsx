
'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, Globe, Loader2 } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import {
  resolveWebSnippetSrc,
  setFrameSrc,
  UnsafeWebSnippetUrlError,
  WEB_SNIPPET_SANDBOX,
} from '@/lib/webSnippetUrl';

interface WebSnippetWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

export const WebSnippetWidget: React.FC<WebSnippetWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { selectedWidgetIds } = useDashboardStore();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    url,
    preloadUrl,
    refreshIntervalMinutes = 0,
    preloadDelaySeconds = 0,
    proxyType = 'none',
    backgroundColor,
    opacity,
    borderRadiusTopLeft = 0,
    borderRadiusTopRight = 0,
    borderRadiusBottomLeft = 0,
    borderRadiusBottomRight = 0,
  } = widget;

  const loadIframeContent = React.useCallback(() => {
    if (isEditing || !iframeRef.current) return;

    const iframe = iframeRef.current;

    setIsLoading(true);
    setError(null);
    iframe.src = 'about:blank';

    // Scheme-checked before anything is built from them, so an unframeable URL
    // lands in the catch below and shows in the widget rather than reaching
    // iframe.src. See src/lib/webSnippetUrl.ts.
    let mainSrc: string;
    let preloadSrc: string;
    try {
      mainSrc = resolveWebSnippetSrc(url, proxyType);
      preloadSrc = resolveWebSnippetSrc(preloadUrl, proxyType);
    } catch (e) {
      console.error('[WebSnippet] Refused to load the configured URL:', e);
      setError(e instanceof UnsafeWebSnippetUrlError ? e.message : 'Failed to initiate loading.');
      setIsLoading(false);
      return;
    }

    const handleMainLoad = () => {
      console.log(`[WebSnippet] Main URL finished loading: ${mainSrc}`);
      setIsLoading(false);
      iframe.removeEventListener('load', handleMainLoad);
    };

    const handlePreload = () => {
      console.log('[WebSnippet] Preload URL finished loading.');
      setIsLoading(false); // Make content visible after preload
      iframe.removeEventListener('load', handlePreload);

      const delay = preloadDelaySeconds * 1000;
      if (delay > 0) {
        console.log(`[WebSnippet] Waiting for delay: ${delay}ms`);
      }

      setTimeout(() => {
        if (iframeRef.current && mainSrc) {
          console.log(`[WebSnippet] Delay finished. Loading main URL: ${mainSrc}`);
          setIsLoading(true); // Show spinner for the main content load
          iframeRef.current.addEventListener('load', handleMainLoad);
          if (!setFrameSrc(iframeRef.current, mainSrc)) {
            iframeRef.current.removeEventListener('load', handleMainLoad);
            setError('Blocked: a web snippet must be a full http:// or https:// address.');
            setIsLoading(false);
          }
        }
      }, delay);
    };

    try {
      if (preloadSrc && mainSrc) {
        console.log(`[WebSnippet] Starting preload for: ${preloadSrc}`);
        iframe.addEventListener('load', handlePreload);
        if (!setFrameSrc(iframe, preloadSrc)) throw new UnsafeWebSnippetUrlError(preloadSrc, 'Blocked an unsafe preload URL.');
      } else if (mainSrc) {
        console.log(`[WebSnippet] Loading main URL directly: ${mainSrc}`);
        iframe.addEventListener('load', handleMainLoad);
        if (!setFrameSrc(iframe, mainSrc)) throw new UnsafeWebSnippetUrlError(mainSrc, 'Blocked an unsafe URL.');
      } else {
        setIsLoading(false);
      }
    } catch (e) {
      console.error(`[WebSnippet] Error during load setup:`, e);
      setError(e instanceof UnsafeWebSnippetUrlError ? e.message : `Failed to initiate loading.`);
      setIsLoading(false);
    }
  }, [url, preloadUrl, preloadDelaySeconds, isEditing, proxyType]);

  useEffect(() => {
    if (isEditing) {
      if (iframeRef.current) {
        iframeRef.current.src = 'about:blank';
      }
      return;
    }

    loadIframeContent();

    if (refreshIntervalMinutes > 0) {
      const intervalId = setInterval(loadIframeContent, refreshIntervalMinutes * 60 * 1000);
      return () => clearInterval(intervalId);
    }
  }, [url, preloadUrl, refreshIntervalMinutes, isEditing, loadIframeContent, proxyType]);


  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    backgroundColor: backgroundColor || 'hsl(var(--card))',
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

  const renderContent = () => {
    if (isEditing) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-muted/20 p-2 text-center">
          <Globe className="w-1/4 h-1/4 mb-1 opacity-50" />
          <p className="text-xs font-semibold">Web Snippet</p>
          <p className="text-xs max-w-full truncate">{url || 'No URL configured'}</p>
        </div>
      );
    }

    if (!url) {
      return (
        <div className="w-full h-full flex items-center justify-center text-muted-foreground p-2">
          No URL configured
        </div>
      );
    }

    return (
      <div className="w-full h-full relative">
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-destructive/10 text-destructive text-xs p-2">{error}</div>
        )}
        <iframe
          ref={iframeRef}
          // A snippet is an arbitrary third-party page framed inside the Home
          // Assistant frontend. The token set, and why allow-same-origin is
          // not in it, is documented at WEB_SNIPPET_SANDBOX.
          sandbox={WEB_SNIPPET_SANDBOX}
          width="100%"
          height="100%"
          frameBorder="0"
          className="overflow-hidden"
          style={{
            borderRadius: 'inherit',
            opacity: (isLoading && (!preloadUrl || url === iframeRef.current?.src)) ? 0 : 1,
            transition: 'opacity 0.3s ease-in-out',
          }}
          onError={() => {
            setIsLoading(false);
            setError('Failed to load the URL in the iframe.');
          }}
        />
      </div>
    );
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        "flex items-center justify-center",
        // Editor selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        isDimmed && "opacity-50"
      )}
      style={{
        left: widgetContainerStyles.left,
        top: widgetContainerStyles.top,
        width: widgetContainerStyles.width,
        height: widgetContainerStyles.height,
        transform: widgetContainerStyles.transform,
        // Moved bg/opacity/radius to inner
      }}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow-hidden
          animationClasses,
          widget.noBorder ? 'border-transparent' : (isEditing ? "border-transparent" : "border border-border shadow-sm")
        )}
        style={{
          ...animationStyles,
          backgroundColor: widgetContainerStyles.backgroundColor,
          borderRadius: widgetContainerStyles.borderRadius,
          opacity: widgetContainerStyles.opacity
        }}
      >
        {renderContent()}
      </div>
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default WebSnippetWidget;
