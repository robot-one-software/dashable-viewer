
'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, Globe, Loader2 } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

// Dashable app origin that hosts the /api/proxy + /api/image-proxy routes.
// Used when the widget runs off-origin (e.g. inside the Home Assistant panel).
const DASHABLE_PROXY_ORIGIN = 'https://my.dashable.app';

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

  const constructProxyUrl = (targetUrl: string, type: 'web' | 'media' | 'none'): string => {
    if (type === 'none' || !targetUrl) return targetUrl;
    const proxyPath = type === 'web' ? '/api/proxy' : '/api/image-proxy';
    const query = `${proxyPath}?url=${encodeURIComponent(targetUrl)}`;
    // The proxy routes only exist on the Dashable app server. In the cloud app
    // we're already on that origin, so a relative path works. Inside the Home
    // Assistant panel the page is served from the HA origin, where /api/proxy
    // 404s — point at the Dashable proxy origin instead (it's public and strips
    // X-Frame-Options so the framed content renders cross-origin).
    const onDashableOrigin = typeof window !== 'undefined' && /(^|\.)dashable\.app$/.test(window.location.hostname);
    return onDashableOrigin ? query : `${DASHABLE_PROXY_ORIGIN}${query}`;
  };

  const loadIframeContent = React.useCallback(() => {
    if (isEditing || !iframeRef.current) return;

    const iframe = iframeRef.current;

    setIsLoading(true);
    setError(null);
    iframe.src = 'about:blank';

    const mainSrc = constructProxyUrl(url || '', proxyType);
    const preloadSrc = constructProxyUrl(preloadUrl || '', proxyType);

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
          iframeRef.current.src = mainSrc;
        }
      }, delay);
    };

    try {
      if (preloadSrc && mainSrc) {
        console.log(`[WebSnippet] Starting preload for: ${preloadSrc}`);
        iframe.addEventListener('load', handlePreload);
        iframe.src = preloadSrc;
      } else if (mainSrc) {
        console.log(`[WebSnippet] Loading main URL directly: ${mainSrc}`);
        iframe.addEventListener('load', handleMainLoad);
        iframe.src = mainSrc;
      } else {
        setIsLoading(false);
      }
    } catch (e) {
      console.error(`[WebSnippet] Error during load setup:`, e);
      setError(`Failed to initiate loading.`);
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
