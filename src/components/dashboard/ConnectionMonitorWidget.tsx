
'use client';

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { GripVertical, WifiOff } from 'lucide-react';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useDashboardStore } from '@/stores/dashboardStore';

interface ConnectionMonitorWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULTS = {
  CONNECTED_COLOR: '#22C55E', // green-500
  CONNECTING_COLOR: '#FBBF24', // amber-400
  DISCONNECTED_COLOR: '#EF4444', // red-500
  SHOW_NAME: true,
  FONT_FAMILY: 'Inter',
  FONT_SIZE: 12,
  FONT_WEIGHT: '500',
  TEXT_COLOR: 'hsl(var(--foreground))',
};

export const ConnectionMonitorWidget: React.FC<ConnectionMonitorWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
}) => {
  const { definedHaConfigs, activeConnections: activeHaConnections, actions: haActions } = useHomeAssistant();
  const { connectToInstance: connectToHaInstance } = haActions;
  const { selectedWidgetIds } = useDashboardStore();

  const { connectionType = 'ha', showName } = widget;

  const { status, config } = useMemo(() => {
    let connectionStatus: 'connected' | 'connecting' | 'disconnected' | 'error' = 'disconnected';
    let connectionConfig: any = null;

    if (connectionType === 'ha') {
      const configIdToMonitor = widget.connectionId || definedHaConfigs.find(c => c.isPrimary)?.id;
      if (configIdToMonitor) {
        connectionConfig = definedHaConfigs.find(c => c.id === configIdToMonitor);
        const state = activeHaConnections.get(configIdToMonitor);
        if (state?.isConnecting) connectionStatus = 'connecting';
        else if (state?.isConnected) connectionStatus = 'connected';
        else if (state?.error) connectionStatus = 'error';
      }
    }
    return { status: connectionStatus, config: connectionConfig };
  }, [widget.connectionId, connectionType, definedHaConfigs, activeHaConnections]);


  const handleClick = () => {
    if (isEditing || !config || status === 'connected' || status === 'connecting') return;
    if (connectionType === 'ha') {
      connectToHaInstance(config);
    }
  };

  const { connectedColor, connectingColor, disconnectedColor } = {
    connectedColor: widget.connectedColor || DEFAULTS.CONNECTED_COLOR,
    connectingColor: widget.connectingColor || DEFAULTS.CONNECTING_COLOR,
    disconnectedColor: widget.disconnectedColor || DEFAULTS.DISCONNECTED_COLOR,
  };

  let dotColor = disconnectedColor;
  if (status === 'connected') dotColor = connectedColor;
  if (status === 'connecting') dotColor = connectingColor;

  const dotSize = Math.min(widget.width, widget.height) * 0.7;

  const renderContent = () => {
    if (!config) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-center text-xs p-2 text-amber-700">
          <WifiOff className="w-6 h-6 mb-1" />
          Select a connection to monitor in Properties.
        </div>
      );
    }

    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-2">
        <div
          onClick={handleClick}
          className={cn(
            "relative rounded-full transition-all duration-300",
            !isEditing && status !== 'connected' && "cursor-pointer hover:scale-105 active:scale-95",
            status === 'connecting' && 'animate-pulse'
          )}
          style={{
            width: `${dotSize}px`,
            height: `${dotSize}px`,
            backgroundColor: dotColor,
            boxShadow: `0 0 ${dotSize * 0.2}px ${dotColor}, inset 0 0 ${dotSize * 0.1}px rgba(255,255,255,0.5)`
          }}
        />
        {(showName ?? DEFAULTS.SHOW_NAME) && config?.name && (
          <p
            className="text-center truncate w-full"
            style={{
              fontFamily: widget.fontFamily || DEFAULTS.FONT_FAMILY,
              fontSize: `${widget.fontSize || DEFAULTS.FONT_SIZE}px`,
              fontWeight: widget.fontWeight || DEFAULTS.FONT_WEIGHT,
              color: widget.textColor || DEFAULTS.TEXT_COLOR,
            }}
          >
            {config.name}
          </p>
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
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden",
        "flex items-center justify-center",
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.transparentBackground ? 'bg-transparent' : 'bg-card',
        widget.noBorder ? 'border-transparent' : 'border border-border rounded-lg',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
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
