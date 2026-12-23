
'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import type { WidgetConfig, ConditionConfig, TransformConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, History, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition, DEFAULT_HISTORICAL_TICKER_SPEED, DEFAULT_VERTICAL_ALIGN } from './widget-properties/properties-constants';
import { format } from 'date-fns';
import { pickTextStyle, textStyleCss } from '@/lib/textStyle';

interface HistoricalTickerItem {
  name: string; // The user-defined name for this feed
  value: string;
  timestamp: number;
  // Added feed name styling properties
  feedNameColor?: string;
  feedNameFontFamily?: string;
  feedNameFontSize?: number;
  feedNameFontWeight?: string;
  feedNameBackgroundColor?: string;
}

interface DisplayItem extends HistoricalTickerItem {
  id: string; // A unique key for animation
  animation: 'in' | 'out' | 'none';
  style?: React.CSSProperties;
  animationClass?: string;
  backgroundColor?: string;
}

interface HistoricalTickerWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const getAnimationClass = (mode: 'in' | 'out', displayMode: string) => {
  if (mode === 'in') {
    switch (displayMode) {
      case 'fade': return 'animate-image-fade-in';
      case 'slide-up': return 'animate-image-slide-in-up';
      case 'slide-down': return 'animate-image-slide-in-down';
      case 'slide-left': return 'animate-image-slide-in-left';
      case 'slide-right': return 'animate-image-slide-in-right';
      default: return '';
    }
  } else { // out
    switch (displayMode) {
      case 'fade': return 'animate-image-fade-out';
      case 'slide-up': return 'animate-image-slide-out-up';
      case 'slide-down': return 'animate-image-slide-out-down';
      case 'slide-left': return 'animate-image-slide-out-left';
      case 'slide-right': return 'animate-image-slide-out-right';
      default: return '';
    }
  }
};

const stripHtml = (html: string) => {
  if (typeof DOMParser === 'undefined' || !html) return html || '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.body.textContent || "";
};

const applyTransforms = (value: string, transforms: TransformConfig[]): string => {
  let transformedValue = value;
  for (const transform of transforms) {
    if (transform.type === 'caseTransform') {
      switch (transform.caseType) {
        case 'uppercase': transformedValue = transformedValue.toUpperCase(); break;
        case 'lowercase': transformedValue = transformedValue.toLowerCase(); break;
        case 'titlecase': transformedValue = transformedValue.toLowerCase().replace(/\b\w/g, char => char.toUpperCase()); break;
        case 'sentencecase': transformedValue = transformedValue.toLowerCase().replace(/(^\w{1})|(\.\s*\w{1})/g, char => char.toUpperCase()); break;
      }
    }
  }
  return transformedValue;
};

const getConditionalStyles = (value: string, configs: ConditionConfig[], defaultStyles: React.CSSProperties): { style: React.CSSProperties, animationClass?: string, backgroundColor?: string } => {
  let finalStyle = { ...defaultStyles };
  let finalAnimationClass = '';
  let finalBackgroundColor: string | undefined = undefined;

  // Apply EVERY matching condition (not just the first) so different
  // conditions can stack; later matching conditions win per key.
  for (const condition of configs) {
    if (condition.disabled) continue;
    if (condition.entityId === 'self') { // 'self' indicates the condition applies to the ticker item's value
      if (evaluateCondition(value, condition.operator, condition.value)) {
        if (condition.textColor) finalStyle.color = condition.textColor;
        if (condition.fontFamily) finalStyle.fontFamily = condition.fontFamily;
        if (condition.fontSize) finalStyle.fontSize = `${condition.fontSize}px`;
        if (condition.fontWeight) finalStyle.fontWeight = condition.fontWeight;
        Object.assign(finalStyle, textStyleCss(pickTextStyle(condition)));
        if (condition.backgroundColor) finalBackgroundColor = condition.backgroundColor;
        if (condition.animationType === 'fade') {
          finalAnimationClass = 'animate-fade-in-out';
          if (condition.animationDuration) {
            (finalStyle as any)['--animation-duration'] = `${condition.animationDuration}s`;
          }
        }
      }
    }
  }
  return { style: finalStyle, animationClass: finalAnimationClass, backgroundColor: finalBackgroundColor };
};


export const HistoricalTickerWidget: React.FC<HistoricalTickerWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const [history, setHistory] = useState<HistoricalTickerItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [displayItems, setDisplayItems] = useState<DisplayItem[]>([]);
  const [animationDuration, setAnimationDuration] = useState(20);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const previousEntityValues = useRef<Record<string, any>>({});

  const timeoutRef = useRef<NodeJS.Timeout>();
  const tickerContentRef = useRef<HTMLDivElement>(null);

  const {
    historyEntityConfigs = [],
    historyShowName = true,
    historyShowTimestamp = true,
    historyMaxItems = 10,
    historyMaxAgeMinutes = 720,
    historyDisplayMode = 'ticker-left',
    historyItemDisplayDuration = 3000,
    historyItemTransitionDuration = 500,
    historyItemGap = 20,
    historyItemBackgroundColor,
    historyItemRadius,
    historyItemPaddingX,
    historyItemPaddingY,
    historyFeedItemSpacing,
    historyItemSeparator = '•',
    historyTimestampFormat = 'p',
    historyTickerSpeed = DEFAULT_HISTORICAL_TICKER_SPEED,
    verticalAlign = DEFAULT_VERTICAL_ALIGN,
    fontSize = 14,
    fontFamily = 'Inter',
    fontWeight = '400',
    textColor = 'hsl(var(--foreground))',
    textAlign = 'left',
    transforms = [],
    conditionalStylingConfigs = [],
  } = widget;

  const storageKey = useMemo(() => `history-ticker-${widget.id}`, [widget.id]);

  useLayoutEffect(() => {
    if (historyDisplayMode.startsWith('ticker-')) {
      const contentEl = tickerContentRef.current;
      if (contentEl && contentEl.scrollWidth > 0) {
        const contentWidth = contentEl.scrollWidth / 2;
        const pixelsPerSecond = historyTickerSpeed || 50;
        const duration = contentWidth / pixelsPerSecond;
        if (duration > 0 && Math.abs(duration - animationDuration) > 0.1) {
          setAnimationDuration(duration);
        }
      }
    }
  }, [history, historyTickerSpeed, historyDisplayMode, animationDuration]);

  // Load initial state from localStorage
  useEffect(() => {
    try {
      const storedHistory = localStorage.getItem(storageKey);
      if (storedHistory) {
        setHistory(JSON.parse(storedHistory));
      }
    } catch (e) {
      console.error("Failed to parse history from localStorage", e);
    }
  }, [storageKey]);

  const effectiveEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  // Listen for entity changes and update history
  useEffect(() => {
    if (isEditing || !historyEntityConfigs || historyEntityConfigs.length === 0) return;

    let hasUpdate = false;
    const newItems: HistoricalTickerItem[] = [];

    historyEntityConfigs.forEach(config => {
      if (!config.entityId) return;

      const entity = effectiveEntities[config.entityId];
      if (!entity) return;

      const rawValue = getNestedValueFromPath(entity, config.attributePath || 'state');
      const currentValue = (rawValue !== null && rawValue !== undefined) ? String(rawValue) : null;
      const previousValue = previousEntityValues.current[config.entityId];

      if (currentValue !== null && currentValue !== previousValue) {
        const isInitialObservation = previousValue === undefined;
        previousEntityValues.current[config.entityId] = currentValue;

        // Value filter: e.g. onlyValues "on" logs motion triggers but not the
        // noisy return-to-off. When a filter is set, the initial state sync on
        // mount is also skipped (a motion feed shouldn't seed itself with
        // whatever the sensors happened to read at page load).
        const only = (config.onlyValues || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        if (only.length) {
          if (isInitialObservation) return;
          if (!only.includes(currentValue.toLowerCase())) return;
        }

        // Template combines several fields captured at this moment, e.g.
        // "{media_title} — {media_artist}". {state} or bare attribute names.
        let logged: string;
        if (config.displayTemplate && config.displayTemplate.trim()) {
          logged = config.displayTemplate.replace(/\{([^}]+)\}/g, (_m, key: string) => {
            const k = key.trim();
            const path = k === 'state' ? 'state' : (k.startsWith('attributes.') ? k : `attributes.${k}`);
            const v = getNestedValueFromPath(entity, path);
            return (v === null || v === undefined) ? '' : String(v);
          });
          if (config.stripHtml) logged = stripHtml(logged);
        } else {
          logged = config.displayText || (config.stripHtml ? stripHtml(currentValue) : currentValue);
        }

        newItems.push({
          name: config.name || config.entityId,
          value: logged,
          timestamp: Date.now(),
          feedNameColor: config.feedNameColor,
          feedNameFontFamily: config.feedNameFontFamily,
          feedNameFontSize: config.feedNameFontSize,
          feedNameFontWeight: config.feedNameFontWeight,
          feedNameBackgroundColor: config.feedNameBackgroundColor,
        });
        hasUpdate = true;
      }
    });

    if (hasUpdate) {
      setHistory(prevHistory => {
        const now = Date.now();
        const filteredHistory = prevHistory.filter(item => now - item.timestamp < historyMaxAgeMinutes * 60 * 1000);
        const newHistory = [...newItems, ...filteredHistory].slice(0, historyMaxItems);

        try {
          localStorage.setItem(storageKey, JSON.stringify(newHistory));
        } catch (e) {
          console.error("Failed to save history to localStorage", e);
        }
        return newHistory;
      });
    }
  }, [effectiveEntities, historyEntityConfigs, isEditing, historyMaxItems, historyMaxAgeMinutes, storageKey]);

  // Feed mode: live-updating relative timestamps ("5m ago").
  const [, setRelTick] = useState(0);
  useEffect(() => {
    if (historyDisplayMode !== 'feed') return;
    const id = setInterval(() => setRelTick(t => t + 1), 30000);
    return () => clearInterval(id);
  }, [historyDisplayMode]);

  // Handle single-item display modes (fade, slide)
  useEffect(() => {
    if (isEditing || historyDisplayMode.startsWith('ticker-') || historyDisplayMode === 'feed') {
      setDisplayItems([]);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      return;
    }

    if (history.length === 0) {
      setDisplayItems([]);
      return;
    }

    if (displayItems.length === 0 && history.length > 0) {
      setDisplayItems([{ ...history[currentIndex], id: `${history[currentIndex].timestamp}`, animation: 'none' }]);
    }

    const intervalCallback = () => {
      const nextIndex = (currentIndex + 1) % history.length;

      setDisplayItems(prev => prev.map(item => ({ ...item, animation: 'out' })));

      timeoutRef.current = setTimeout(() => {
        setCurrentIndex(nextIndex);
        setDisplayItems([{ ...history[nextIndex], id: `${history[nextIndex].timestamp}-${nextIndex}`, animation: 'in' }]);
      }, historyItemTransitionDuration);
    };

    const intervalId = setInterval(intervalCallback, historyItemDisplayDuration + historyItemTransitionDuration);

    return () => {
      clearInterval(intervalId);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };

  }, [
    history, currentIndex, historyDisplayMode, historyItemDisplayDuration,
    historyItemTransitionDuration, isEditing
  ]);


  const renderContent = () => {
    if (isEditing && historyEntityConfigs.length === 0) {
      return <div className="flex items-center justify-center h-full text-xs text-destructive p-1"><AlertTriangle size={14} className="mr-1" />Configure entity feeds</div>;
    }
    if (history.length === 0) {
      return <div className="flex items-center justify-center h-full text-xs text-muted-foreground">{isEditing ? 'N/A' : 'Waiting for data...'}</div>;
    }

    const defaultTextStyle: React.CSSProperties = {
      fontSize: `${fontSize}px`,
      fontFamily,
      fontWeight,
      color: textColor,
      ...textStyleCss(pickTextStyle(widget)),
    };

    const renderTickerItems = (keyPrefix: string) => (
      history.map((item, index) => {
        const transformedValue = applyTransforms(item.value, transforms);
        const { style, animationClass, backgroundColor } = getConditionalStyles(transformedValue, conditionalStylingConfigs, defaultTextStyle);

        const feedNameStyle: React.CSSProperties = {
          color: item.feedNameColor || undefined,
          backgroundColor: item.feedNameBackgroundColor || undefined,
          fontFamily: item.feedNameFontFamily || undefined,
          fontSize: item.feedNameFontSize ? `${item.feedNameFontSize}px` : undefined,
          fontWeight: item.feedNameFontWeight || undefined,
          padding: item.feedNameBackgroundColor ? '0.1em 0.3em' : undefined,
          borderRadius: item.feedNameBackgroundColor ? '0.25rem' : undefined,
          display: 'inline-block',
        };

        return (
          <span key={`${keyPrefix}-${index}`} style={{ marginRight: `${historyItemGap}px`, display: 'inline-flex', alignItems: 'baseline' }} >
            <span className={cn("px-1 rounded-sm", animationClass)} style={{ ...style, backgroundColor: backgroundColor || 'transparent' }}>
              {historyShowName && <strong className="font-semibold mr-1.5 opacity-90" style={feedNameStyle}>{item.name}:</strong>}
              <span className="opacity-80">{transformedValue}</span>
              {historyShowTimestamp && <span className="text-muted-foreground text-xs opacity-60 ml-2">({format(new Date(item.timestamp), historyTimestampFormat)})</span>}
            </span>
            {index < history.length - 1 && <span className="text-muted-foreground opacity-50 mx-2">{historyItemSeparator}</span>}
          </span>
        )
      })
    );

    const vAlignClass = {
      top: 'items-start',
      middle: 'items-center',
      bottom: 'items-end',
    }[verticalAlign];

    const hAlignClass = {
      left: 'justify-start',
      center: 'justify-center',
      right: 'justify-end',
    }[textAlign];

    if (historyDisplayMode === 'feed') {
      // Event-log stack: newest at the top slides in, older rows push down,
      // overflow clips at the container edge.
      const relTime = (ts: number) => {
        const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (s < 60) return 'now';
        if (s < 3600) return `${Math.floor(s / 60)}m ago`;
        if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
        return `${Math.floor(s / 86400)}d ago`;
      };
      return (
        <div className="w-full h-full overflow-hidden flex flex-col" style={{ gap: `${historyFeedItemSpacing ?? Math.max(2, historyItemGap / 2)}px` }}>
          {history.map((item, index) => {
            const transformedValue = applyTransforms(item.value, transforms);
            const { style, backgroundColor } = getConditionalStyles(transformedValue, conditionalStylingConfigs, defaultTextStyle);
            return (
              <div
                key={`${item.timestamp}-${index}`}
                className={cn(
                  "flex items-center shrink-0",
                  index === 0 && "animate-in slide-in-from-top-2 fade-in",
                )}
                style={{
                  ...style,
                  // Conditional bg wins, then the widget's item style ('transparent'
                  // turns the pill off entirely), then the legacy default.
                  backgroundColor: backgroundColor || historyItemBackgroundColor || item.feedNameBackgroundColor || 'rgba(255,255,255,0.05)',
                  borderRadius: `${historyItemRadius ?? 6}px`,
                  padding: `${historyItemPaddingY ?? 4}px ${historyItemPaddingX ?? 8}px`,
                  animationDuration: `${historyItemTransitionDuration}ms`,
                }}
              >
                {historyShowName && (
                  <span className="font-semibold mr-2 opacity-90 truncate" style={{ color: item.feedNameColor || undefined, fontSize: item.feedNameFontSize ? `${item.feedNameFontSize}px` : undefined, fontFamily: item.feedNameFontFamily, fontWeight: item.feedNameFontWeight }}>
                    {item.name}
                  </span>
                )}
                <span className="opacity-80 truncate flex-1 min-w-0">{transformedValue}</span>
                {historyShowTimestamp && (
                  <span className="text-muted-foreground opacity-60 ml-2 shrink-0" style={{ fontSize: `${Math.max(9, fontSize - 3)}px` }}>{relTime(item.timestamp)}</span>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (historyDisplayMode.startsWith('ticker-')) {
      const animationName = historyDisplayMode === 'ticker-left' ? 'scroll-left' : 'scroll-right';
      return (
        <div className={cn("w-full h-full overflow-hidden whitespace-nowrap relative flex", vAlignClass)}>
          <div
            ref={tickerContentRef}
            className="flex items-center"
            style={{
              animation: `${animationName} ${animationDuration}s linear infinite`,
            }}
          >
            {renderTickerItems('primary')}
            {renderTickerItems('secondary')}
          </div>
        </div>
      );
    }

    return (
      <div className={cn("w-full h-full flex overflow-hidden relative", vAlignClass, hAlignClass)}>
        {displayItems.map(item => {
          const transformedValue = applyTransforms(item.value, transforms);
          const { style: conditionalStyle, animationClass: conditionalAnimationClass, backgroundColor } = getConditionalStyles(transformedValue, conditionalStylingConfigs, defaultTextStyle);

          const feedNameStyle: React.CSSProperties = {
            color: item.feedNameColor || undefined,
            backgroundColor: item.feedNameBackgroundColor || undefined,
            fontFamily: item.feedNameFontFamily || undefined,
            fontSize: item.feedNameFontSize ? `${item.feedNameFontSize}px` : undefined,
            fontWeight: item.feedNameFontWeight || undefined,
            padding: item.feedNameBackgroundColor ? '0.1em 0.3em' : undefined,
            borderRadius: item.feedNameBackgroundColor ? '0.25rem' : undefined,
          };

          const itemAlignmentClass = {
            left: 'items-start text-left',
            center: 'items-center text-center',
            right: 'items-end text-right',
          }[textAlign];


          return (
            <div
              key={item.id}
              className={cn(
                "absolute p-2 rounded-md flex flex-col",
                item.animation !== 'none' && getAnimationClass(item.animation, historyDisplayMode),
                conditionalAnimationClass,
                itemAlignmentClass,
              )}
              style={{
                ...conditionalStyle,
                backgroundColor: backgroundColor || 'transparent',
                '--image-transition-duration': `${historyItemTransitionDuration}ms`,
                '--history-item-display-duration': `${historyItemDisplayDuration}ms`,
                '--animation-duration': `${(conditionalStyle as any)['--animation-duration'] || '4s'}`,
              } as React.CSSProperties}
            >
              {historyShowName && <strong className="font-semibold text-sm opacity-90 mb-1" style={feedNameStyle}>{item.name}</strong>}
              <span className="opacity-80 text-lg">{transformedValue}</span>
              {historyShowTimestamp && <span className="text-muted-foreground text-xs opacity-60 mt-1">({format(new Date(item.timestamp), historyTimestampFormat)})</span>}
            </div>
          )
        })}
      </div>
    );
  };

  const animationType = widget.animationType ?? 'none';
  const configAnimationDuration = widget.animationDuration ?? 1;
  const animationRotationSpeed = widget.animationRotationSpeed ?? 2;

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

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    backgroundColor: widget.transparentBackground ? 'transparent' : widget.backgroundColor || undefined,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    '--animation-duration': `${configAnimationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
        animationClasses
      )}
      style={widgetContainerStyles}
    >
      {renderContent()}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default HistoricalTickerWidget;
