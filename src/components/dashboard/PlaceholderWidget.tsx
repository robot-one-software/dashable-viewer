

'use client';

import React, { useEffect, useRef } from 'react';
import type { WidgetConfig, PlaceholderAction } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, Scan } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';

interface PlaceholderWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

export const PlaceholderWidget: React.FC<PlaceholderWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { selectedWidgetIds } = useDashboardStore();

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  const animationType = widget.animationType ?? 'none';
  const animationDuration = widget.animationDuration ?? 1;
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
    zIndex: widget.zIndex,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  // This widget is only visible in edit mode. Its logic is now handled centrally.
  if (!isEditing) {
    return null;
  }

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        "flex flex-col items-center justify-center",
        "border-2 border-dashed border-primary/50 bg-primary/5 text-primary/70",
        isDimmed && "opacity-50",
        animationClasses
      )}
      style={widgetContainerStyles}
      title={`Placeholder: ${widget.customDisplayName || widget.id}`}
    >
      <Scan className="w-1/3 h-1/3 opacity-40" />
      <p className="text-xs font-semibold mt-1 truncate max-w-full px-1">{widget.customDisplayName || `Placeholder`}</p>
      <p className="text-[10px] opacity-60 font-mono truncate max-w-full px-1">{widget.id}</p>
      {showDragHandle && (
        <div
          className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150"
          title="Drag widget"
        >
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
