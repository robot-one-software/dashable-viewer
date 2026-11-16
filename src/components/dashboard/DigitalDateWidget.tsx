
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import type React from 'react';
import { useState, useEffect, useMemo, useCallback } from 'react';
import type { WidgetConfig, TransformConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { formatInTimeZone } from 'date-fns-tz';
import { GripVertical, AlertTriangle } from 'lucide-react';

import {
  DEFAULT_TRANSPARENT_BACKGROUND,
  DEFAULT_NO_BORDER,
  applyTransforms,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';

interface DigitalDateWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_FONT_SIZE_PX = 24;
const DEFAULT_FONT_WEIGHT = '400';
const DEFAULT_TEXT_COLOR = 'hsl(var(--foreground))';
const DEFAULT_TIMEZONE = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
const DEFAULT_DATE_FORMAT_STRING = 'MMMM d, yyyy';
const DEFAULT_TEXT_ALIGN = 'center' as WidgetConfig['textAlign'];


export const DigitalDateWidget: React.FC<DigitalDateWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const [currentDateString, setCurrentDateString] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const {
    fontFamily = DEFAULT_FONT_FAMILY,
    fontSize = DEFAULT_FONT_SIZE_PX,
    fontWeight = DEFAULT_FONT_WEIGHT,
    textColor = DEFAULT_TEXT_COLOR,
    timezone = DEFAULT_TIMEZONE,
    textAlign = DEFAULT_TEXT_ALIGN,
    dateFormatString = DEFAULT_DATE_FORMAT_STRING,
    transparentBackground = DEFAULT_TRANSPARENT_BACKGROUND,
    noBorder = DEFAULT_NO_BORDER,
  } = widget;

  const currentEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails?.id, entitiesByConnection]);

  // Memoize transforms to prevent re-creation on every render, which was a source of the loop
  const transforms = useMemo(() => widget.transforms || [], [widget.transforms]);
  const transformsStringified = JSON.stringify(transforms);

  useEffect(() => {
    const updateDate = () => {
      try {
        const now = new Date();
        const formattedDate = formatInTimeZone(now, timezone, dateFormatString);
        const transformedDate = applyTransforms(formattedDate, transforms, currentEntities);
        setCurrentDateString(String(transformedDate));
        setErrorMsg(null);
      } catch (e) {
        console.error("Error formatting date for timezone:", timezone, "with format:", dateFormatString, e);
        const newErrorMsg = isEditing ? "Invalid Format/Timezone" : "";
        setErrorMsg(newErrorMsg);
        setCurrentDateString(isEditing ? "Error" : "");
      }
    };

    updateDate();
    const intervalId = setInterval(updateDate, 60 * 1000); // Every minute

    return () => clearInterval(intervalId);
  }, [timezone, dateFormatString, transformsStringified, currentEntities, isEditing]);


  const renderPreviewContent = () => {
    let displayContent = currentDateString;
    if (isEditing && errorMsg && !isDimmed) {
      displayContent = '';
    } else if (isEditing && !currentDateString && !errorMsg && !isDimmed) {
      displayContent = 'Set Format/Timezone';
    }

    const currentTextAlign = textAlign || DEFAULT_TEXT_ALIGN;
    const textAlignClasses = cn({
      'justify-start text-left': currentTextAlign === 'left',
      'justify-center text-center': currentTextAlign === 'center',
      'justify-end text-right': currentTextAlign === 'right',
    });

    return (
      <div
        className={cn(
          "h-full w-full flex items-center p-2 relative",
          textAlignClasses,
          isEditing && isDimmed && "opacity-50"
        )}
        style={{
          fontFamily: fontFamily,
          fontSize: `${fontSize}px`,
          fontWeight: fontWeight,
          color: textColor,
          lineHeight: 1.1,
        }}
        title={isEditing ? `Date: ${dateFormatString} (${timezone})` : currentDateString}
      >
        {isEditing && errorMsg && !isDimmed && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center text-destructive text-xs p-1 rounded-sm bg-destructive/10 w-full">
            <AlertTriangle className="w-4 h-4 mb-0.5" />
            <p className="truncate">{errorMsg}</p>
          </div>
        )}
        <span className="truncate">
          {displayContent}
        </span>
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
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
      onClick={!isEditing && widget.buttonActionType ? (e) => { e.preventDefault(); runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation }); } : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        // Editor Selection
        (isEditing && !isDimmed) ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow
          animationClasses,
          // Moved visual styles
          transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-muted/30' : 'bg-card shadow-sm'),
          noBorder ? 'border-transparent' : (transparentBackground ? "border-transparent" : "border border-border"),
          !transparentBackground && !noBorder && "rounded-lg"
        )}
        style={animationStyles}
      >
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
