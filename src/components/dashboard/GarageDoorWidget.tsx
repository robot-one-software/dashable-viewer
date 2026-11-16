
'use client';

import React, { useMemo, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import './GarageDoorWidget.css'; // Import the new CSS file

interface GarageDoorWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id: string }) => Promise<any>;
}

export const GarageDoorWidget: React.FC<GarageDoorWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  const handleToggle = useCallback(() => {
    if (isEditing || !entity) return;
    const service = entity.state === 'open' ? 'close_cover' : 'open_cover';
    const connectionIdToUse = widget.haConnectionId || null;
    callService(connectionIdToUse, 'cover', service, {}, { entity_id: entity.id })
      .catch(err => console.error(`Error calling ${service}:`, err));
  }, [isEditing, entity, widget.haConnectionId, callService]);

  const isOpen = entity?.state === 'open' || entity?.state === 'opening';

  const animationDuration = widget.animationDuration ?? 2; // Default 2 seconds

  const renderContent = () => {
    if (isEditing && !entity) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center">
          <AlertTriangle className="w-1/3 h-1/3 mb-1" />
          <p className="text-xs">Select a cover entity</p>
        </div>
      );
    }

    return (
      <div
        className={cn("w-full h-full flex items-center justify-center", (isEditing && isDimmed) && "opacity-50")}
        onClick={handleToggle}
        style={{ cursor: isEditing ? 'default' : 'pointer' }}
      >
        <svg
          viewBox="0 0 300 200"
          xmlns="http://www.w3.org/2000/svg"
          className={cn('garage-door-svg', isOpen ? 'open' : 'closed')}
          style={{ '--door-animation-duration': `${animationDuration}s` } as React.CSSProperties}
        >
          <defs>
            <linearGradient id="glassGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4c6a84" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#1e2a36" stopOpacity="0.5" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="300" height="200" fill="none" stroke="#333" strokeWidth="4" />
          <g className="door">
            <rect className="panel" x="0" y="0" width="300" height="50" />
            <rect className="glass" x="20" y="10" width="55" height="30" />
            <rect className="glass" x="90" y="10" width="55" height="30" />
            <rect className="glass" x="160" y="10" width="55" height="30" />
            <rect className="glass" x="230" y="10" width="55" height="30" />
            <rect className="panel" x="0" y="50" width="300" height="50" />
            <rect className="panel" x="0" y="100" width="300" height="50" />
            <rect className="panel" x="0" y="150" width="300" height="50" />
          </g>
        </svg>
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
    '--animation-duration': `${configAnimationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden bg-transparent",
        isEditing && !isDimmed && "border-dashed border-primary",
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
