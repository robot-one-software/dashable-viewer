
'use client';

import React from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, Megaphone, AlertTriangle, PlayCircle } from 'lucide-react';
import { icons } from '@/components/icons';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useAudioStore } from '@/stores/audioStore';
import { useAudioScheduler } from '@/hooks/useAudioScheduler';
import { useAppConfigStore } from '@/stores/appConfigStore';
import { Button } from '@/components/ui/button';

interface NotificationWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULTS = {
  ICON_NAME: 'Megaphone',
  ICON_SIZE: 48,
  SHOW_TEST_BUTTON: true,
};

export const NotificationWidget: React.FC<NotificationWidgetProps> = ({ widget, isEditing, isDimmed, onMouseDown }) => {
  const { selectedWidgetIds } = useDashboardStore();
  const { speak, playSound } = useAudioStore();
  const { userLimits } = useAppConfigStore();
  const geminiTtsAllowed = !!userLimits?.geminiTtsEnabled;

  const {
    iconName = DEFAULTS.ICON_NAME,
    iconSize = DEFAULTS.ICON_SIZE,
    showTestButton = DEFAULTS.SHOW_TEST_BUTTON,
  } = widget;

  // Setup the audio scheduler
  useAudioScheduler(widget.audioConfig, "", geminiTtsAllowed);

  const handleTestClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent drag from starting
    if (isEditing) return;

    if (widget.audioConfig?.enabled) {
      if (widget.audioConfig.mode === 'tts' && widget.audioConfig.ttsText) {
        speak(widget.audioConfig.ttsText, geminiTtsAllowed);
      } else if (widget.audioConfig.mode === 'sound' && widget.audioConfig.soundUrl) {
        playSound(widget.audioConfig.soundUrl);
      }
    }
  };

  const IconComponent = icons[iconName as keyof typeof icons] || Megaphone;

  const renderContent = () => {
    return (
      <div className={cn("w-full h-full flex flex-col items-center justify-center p-2", isEditing && isDimmed && "opacity-50")}>
        <IconComponent size={iconSize} className="text-foreground" />
        {showTestButton && !isEditing && (
          <Button
            size="sm"
            variant="outline"
            className="absolute bottom-2 left-2 right-2 h-7 text-xs"
            onClick={handleTestClick}
          >
            <PlayCircle className="mr-1 h-4 w-4" />
            Test Audio
          </Button>
        )}
        {isEditing && (
          <p className="text-xs text-muted-foreground mt-1 text-center">Notification Widget</p>
        )}
      </div>
    );
  };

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
    backgroundColor: widget.transparentBackground ? 'transparent' : widget.backgroundColor,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden flex items-center justify-center",
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
        !widget.transparentBackground && !widget.noBorder && "bg-card",
        animationClasses
      )}
      style={widgetContainerStyles}
    >
      {renderContent()}
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
