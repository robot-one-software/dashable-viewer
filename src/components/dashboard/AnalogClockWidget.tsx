
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import React, { useState, useEffect, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useAudioScheduler } from '@/hooks/useAudioScheduler';
import { useAppConfigStore } from '@/stores/appConfigStore';
import { useAudioStore } from '@/stores/audioStore';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface AnalogClockWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULTS = {
  centerDialBackgroundColor: '#202020',
  dialBorderColor: 'hsl(var(--border))',
  hourHandColor: '#FFFFFF',
  minuteHandColor: '#CCCCCC',
  secondHandColor: '#AAAAAA',
};

export const AnalogClockWidget: React.FC<AnalogClockWidgetProps> = ({ widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation }) => {
  const [time, setTime] = useState(new Date());
  const { selectedWidgetIds } = useDashboardStore();

  const { userLimits } = useAppConfigStore();
  const geminiTtsAllowed = !!userLimits?.geminiTtsEnabled;
  const { speak } = useAudioStore();

  useAudioScheduler(widget.audioConfig, time.toLocaleTimeString(), geminiTtsAllowed);

  useEffect(() => {
    const timerId = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timerId);
  }, []);

  const handleClick = useCallback(() => {
    if (isEditing || !widget.audioConfig?.enabled) return;

    if (widget.audioConfig.mode === 'tts' && widget.audioConfig.ttsText) {
      const placeholderValues = {
        '{{currentHour}}': time.getHours().toString(),
        '{{currentHour12}}': (time.getHours() % 12 || 12).toString(),
        '{{currentMinute}}': time.getMinutes().toString().padStart(2, '0'),
        '{{amPm}}': time.getHours() >= 12 ? 'PM' : 'AM',
      };

      const ttsString = widget.audioConfig.ttsText.replace(
        /\{\{(currentHour|currentHour12|currentMinute|amPm)\}\}/g,
        (match) => placeholderValues[match as keyof typeof placeholderValues] || match
      );

      speak(ttsString, geminiTtsAllowed, widget.audioConfig);
    } else if (widget.audioConfig.mode === 'sound' && widget.audioConfig.soundUrl) {
      // Assuming playSound is available from a store if needed here
    }
  }, [isEditing, widget.audioConfig, time, speak, geminiTtsAllowed]);


  const {
    centerDialBackgroundColor = DEFAULTS.centerDialBackgroundColor,
    dialBorderColor = DEFAULTS.dialBorderColor,
    hourHandColor = DEFAULTS.hourHandColor,
    minuteHandColor = DEFAULTS.minuteHandColor,
    secondHandColor = DEFAULTS.secondHandColor,
  } = widget;

  const seconds = time.getSeconds();
  const minutes = time.getMinutes();
  const hours = time.getHours();
  const secondsRotation = seconds * 6;
  const minutesRotation = minutes * 6 + seconds * 0.1;
  const hoursRotation = (hours % 12) * 30 + minutes * 0.5;

  const renderContent = () => {
    const baseSize = Math.min(widget.width, widget.height);
    const centerDialSize = baseSize * 0.9;

    const hourHandHeight = centerDialSize * 0.25;
    const hourHandWidth = centerDialSize * 0.05;
    const minuteHandHeight = centerDialSize * 0.35;
    const minuteHandWidth = centerDialSize * 0.05;
    const secondHandHeight = centerDialSize * 0.35;
    const secondHandWidth = centerDialSize * 0.01;

    const clockFaceContainerStyles: React.CSSProperties = {
      width: `${centerDialSize}px`,
      height: `${centerDialSize}px`,
      backgroundColor: centerDialBackgroundColor,
      boxShadow: 'inset 0 0 10px rgba(0,0,0,0.5), 0px 2px 2px #000',
      border: `2px solid ${dialBorderColor}`,
    };

    return (
      <div
        className={cn("w-full h-full relative flex items-center justify-center")}
      >
        <div
          className="relative rounded-full"
          style={clockFaceContainerStyles}
        >
          {/* Hour Hand */}
          <div
            className="absolute rounded-full origin-bottom z-10"
            style={{
              width: `${hourHandWidth}px`,
              height: `${hourHandHeight}px`,
              top: `calc(50% - ${hourHandHeight}px)`,
              left: `calc(50% - ${hourHandWidth / 2}px)`,
              backgroundColor: hourHandColor,
              transform: `rotate(${hoursRotation}deg)`,
              transition: isEditing ? 'none' : 'transform 0.5s',
            }}
          />
          {/* Minute Hand */}
          <div
            className="absolute rounded-full origin-bottom z-10"
            style={{
              width: `${minuteHandWidth}px`,
              height: `${minuteHandHeight}px`,
              top: `calc(50% - ${minuteHandHeight}px)`,
              left: `calc(50% - ${minuteHandWidth / 2}px)`,
              backgroundColor: minuteHandColor,
              transform: `rotate(${minutesRotation}deg)`,
              transition: isEditing ? 'none' : 'transform 0.5s',
            }}
          />
          {/* Second Hand */}
          <div
            className="absolute rounded-full origin-bottom z-10"
            style={{
              width: `${secondHandWidth}px`,
              height: `${secondHandHeight}px`,
              top: `calc(50% - ${secondHandHeight}px)`,
              left: `calc(50% - ${secondHandWidth / 2}px)`,
              backgroundColor: secondHandColor,
              transition: isEditing ? 'none' : 'transform 0.2s linear',
              transform: `rotate(${secondsRotation}deg)`,
            }}
          />
          {/* Center Pin */}
          <div
            className="absolute rounded-full z-20"
            style={{
              width: `${centerDialSize * 0.08}px`,
              height: `${centerDialSize * 0.08}px`,
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              backgroundColor: secondHandColor,
              border: '1px solid black',
            }}
          />
        </div>
        {!isEditing && widget.audioConfig?.enabled && (
          <div
            className="absolute inset-0 z-30 cursor-pointer"
            onClick={handleClick}
            title="Say the time"
          />
        )}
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

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing && widget.buttonActionType ? (e) => { e.preventDefault(); runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation }); } : undefined}
      className={cn(
        'absolute group/widget flex items-center justify-center', // Removed overflow-hidden
        // Editor Selection
        isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent',
        isDimmed && 'opacity-50'
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow-hidden
          animationClasses,
          // Widget Visuals
          widget.transparentBackground ? 'bg-transparent' : 'bg-card',
          widget.noBorder ? 'border-transparent' : 'border border-transparent' // AnalogClock usually doesn't have border?
        )}
        style={animationStyles}
      >
        {renderContent()}
      </div>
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
