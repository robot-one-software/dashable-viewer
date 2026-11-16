
'use client';

import React, { useMemo, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { GripVertical, AlertTriangle, Thermometer, ChevronUp, ChevronDown, Leaf, Flame, Snowflake, CircleOff, Fan } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RoundThermostatWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

const DEFAULTS = {
  TICK_COLOR: 'rgba(255, 255, 255, 0.3)',
  ACTIVE_TICK_COLOR: 'rgba(255, 255, 255, 1)',
  MAIN_TEMP_COLOR: '#FFFFFF',
  SETPOINT_COLOR: 'rgba(255, 255, 255, 0.8)',
  NEEDLE_COLOR: '#FFFFFF',
  PRESET_ICON_COLOR: '#2E8B57', // SeaGreen
  MAIN_TEMP_FONT_SIZE: 40,
  SETPOINT_FONT_SIZE: 14,
  FONT_FAMILY: 'Inter',
  FONT_WEIGHT: '700',
};

const HVAC_ACTION_ICONS: Record<string, React.ElementType> = {
  off: CircleOff,
  idle: CircleOff,
  heating: Flame,
  cooling: Fan,
  drying: Fan,
  fan: Fan,
};


export const RoundThermostatWidget: React.FC<RoundThermostatWidgetProps> = ({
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

  const targetedCallService = useCallback((domain: string, service: string, serviceData?: Record<string, any>) => {
    if (isEditing || !entity) return Promise.resolve();
    const connId = widget.haConnectionId || activeConnectionDetails?.id || null;
    return callService(connId, domain, service, serviceData, { entity_id: entity.id });
  }, [isEditing, entity, widget.haConnectionId, activeConnectionDetails, callService]);

  const handleTemperatureChange = useCallback((amount: number) => {
    if (!entity || !entity.attributes) return;

    let newTargetTemp;
    const currentTarget = entity.attributes.temperature;
    const currentTargetLow = entity.attributes.target_temp_low;
    const currentTargetHigh = entity.attributes.target_temp_high;
    const currentHvacMode = entity.state;

    let serviceData: Record<string, any> = {};

    if (currentHvacMode === 'heat' || currentHvacMode === 'cool') {
      newTargetTemp = (currentTarget ?? entity.attributes.current_temperature ?? 20) + amount;
      serviceData.temperature = newTargetTemp;
    } else if (currentHvacMode === 'heat_cool' || currentHvacMode === 'auto') {
      const newTargetLow = (currentTargetLow ?? entity.attributes.current_temperature ?? 18) + amount;
      const newTargetHigh = (currentTargetHigh ?? entity.attributes.current_temperature ?? 22) + amount;
      if (newTargetLow < newTargetHigh) {
        serviceData.target_temp_low = newTargetLow;
        serviceData.target_temp_high = newTargetHigh;
      } else {
        if (amount > 0) serviceData.target_temp_high = (currentTargetHigh ?? 22) + amount;
        else serviceData.target_temp_low = (currentTargetLow ?? 18) + amount;
      }
    } else {
      newTargetTemp = (entity.attributes.current_temperature ?? 20) + amount;
      serviceData.temperature = newTargetTemp;
    }

    targetedCallService('climate', 'set_temperature', serviceData)
      .catch(err => console.error(`Error calling climate.set_temperature:`, err));
  }, [entity, targetedCallService]);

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

  const renderContent = () => {
    if (!entity && !isEditing) return <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">No Entity</div>;
    if (!entity && isEditing) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center text-center text-xs text-destructive bg-muted/30 p-2 rounded-full">
          <AlertTriangle size={24} />
          <p>Select a climate entity</p>
        </div>
      );
    }

    const {
      current_temperature,
      temperature: setpoint,
      min_temp = 10,
      max_temp = 30,
      unit_of_measurement,
      preset_mode,
      hvac_action,
    } = entity?.attributes || {};
    const currentHvacMode = entity?.state;

    let bgColor = widget.idleColor || '#A1A1AA';
    if (currentHvacMode === 'off') bgColor = widget.offColor || '#6B7280';
    else if (hvac_action === 'heating') bgColor = widget.heatColor || '#F97316';
    else if (hvac_action === 'cooling') bgColor = widget.coolColor || '#3B82F6';
    else if (currentHvacMode === 'fan_only') bgColor = widget.fanOnlyColor || '#10B981';
    else if (hvac_action === 'idle' && currentHvacMode !== 'off') bgColor = widget.idleColor || '#A1A1AA';
    else bgColor = widget.otherModeColor || '#8B5CF6';

    const size = Math.min(widget.width, widget.height);
    const center = size / 2;
    const dialRadius = size * 0.45;
    const tickOuterRadius = dialRadius * 0.98;
    const tickInnerRadius = dialRadius * 0.88;
    const activeTickInnerRadius = dialRadius * 0.85;

    const startAngle = -225; // 7 o'clock
    const endAngle = 45;   // 5 o'clock
    const totalAngle = endAngle - startAngle;

    const valueToAngle = (value: number) => {
      const tempRange = max_temp - min_temp;
      if (tempRange <= 0) return startAngle;
      const valueRatio = Math.max(0, Math.min(1, (value - min_temp) / tempRange));
      return startAngle + valueRatio * totalAngle;
    };

    const angleToCoords = (angle: number, r: number) => {
      const rad = angle * (Math.PI / 180);
      return {
        x: center + r * Math.cos(rad),
        y: center + r * Math.sin(rad),
      };
    };

    const setpointAngle = valueToAngle(setpoint || min_temp);
    const numTicks = 100;
    const ticks = [];
    for (let i = 0; i <= numTicks; i++) {
      const ratio = i / numTicks;
      const angle = startAngle + ratio * totalAngle;
      const isActive = angle <= setpointAngle;
      const start = angleToCoords(angle, isActive ? activeTickInnerRadius : tickInnerRadius);
      const end = angleToCoords(angle, tickOuterRadius);
      ticks.push(
        <line
          key={i}
          x1={start.x} y1={start.y}
          x2={end.x} y2={end.y}
          stroke={isActive ? (widget.activeTickColor || DEFAULTS.ACTIVE_TICK_COLOR) : (widget.tickColor || DEFAULTS.TICK_COLOR)}
          strokeWidth={isActive ? 1.5 : 1}
          strokeLinecap="round"
        />
      );
    }

    const needleTip = angleToCoords(setpointAngle, tickOuterRadius);
    const needleBase = angleToCoords(setpointAngle, tickOuterRadius - 10);

    const setpointLabelPos = angleToCoords(setpointAngle, dialRadius * 0.75);

    const mainTempSize = widget.mainTempFontSize || (size * 0.25);
    const setpointSize = widget.targetTempFontSize || (size * 0.1);
    const unitSize = mainTempSize * 0.3;
    const statusIconSize = setpointSize * 1.1;

    const canSetTemperature = entity?.state && entity.state !== 'off' && entity.state !== 'fan_only';

    const ActionIcon = hvac_action ? (HVAC_ACTION_ICONS[hvac_action] || Thermometer) : Thermometer;
    const isSpinning = ['cooling', 'fan', 'drying'].includes(hvac_action || '');

    return (
      <div className="w-full h-full relative flex items-center justify-center">
        <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`}>
          <circle cx={center} cy={center} r={dialRadius} fill={bgColor} />
          <g>{ticks}</g>
          <line x1={needleBase.x} y1={needleBase.y} x2={needleTip.x} y2={needleTip.y} stroke={widget.needleColor || DEFAULTS.NEEDLE_COLOR} strokeWidth="2" strokeLinecap="round" />
          <text x={setpointLabelPos.x} y={setpointLabelPos.y} textAnchor="middle" dominantBaseline="middle" fill={widget.setpointColor || DEFAULTS.SETPOINT_COLOR} fontSize={setpointSize} fontFamily={widget.fontFamily || DEFAULTS.FONT_FAMILY}>
            {setpoint?.toFixed(0) || '--'}
          </text>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="flex items-center opacity-80 mb-1" style={{ fontSize: `${setpointSize * 0.9}px`, color: widget.mainTempColor || DEFAULTS.MAIN_TEMP_COLOR }}>
            <ActionIcon size={statusIconSize} className={cn("mr-1", isSpinning && "animate-spin")} />
            <span className="capitalize">{hvac_action || 'Idle'}</span>
          </div>
          <span style={{ color: widget.mainTempColor || DEFAULTS.MAIN_TEMP_COLOR, fontSize: `${mainTempSize}px`, fontFamily: widget.fontFamily || DEFAULTS.FONT_FAMILY, fontWeight: widget.fontWeight || DEFAULTS.FONT_WEIGHT, lineHeight: 1 }}>
            {current_temperature?.toFixed(0) || '--'}
          </span>
          <span style={{ color: widget.mainTempColor || DEFAULTS.MAIN_TEMP_COLOR, fontSize: `${unitSize}px`, fontFamily: widget.fontFamily || DEFAULTS.FONT_FAMILY, opacity: 0.8 }}>
            {unit_of_measurement || '°C'}
          </span>
        </div>
        {preset_mode && (preset_mode === 'eco' || preset_mode === 'away') && (
          <div className="absolute bottom-[18%]">
            <Leaf size={size * 0.08} style={{ color: widget.presetIconColor || DEFAULTS.PRESET_ICON_COLOR }} />
          </div>
        )}
        <div
          className="absolute w-full flex justify-center gap-4"
          style={{ bottom: 'calc(13% - 10px)' }}
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleTemperatureChange(0.5)}
            className="rounded-full w-8 h-8 hover:bg-black/20 text-white/80 hover:text-white"
            disabled={isEditing || !canSetTemperature}
          >
            <ChevronUp size={20} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleTemperatureChange(-0.5)}
            className="rounded-full w-8 h-8 hover:bg-black/20 text-white/80 hover:text-white"
            disabled={isEditing || !canSetTemperature}
          >
            <ChevronDown size={20} />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget overflow-hidden rounded-full",
        (isEditing && isDimmed) && "opacity-50",
        widget.noBorder ? "border-transparent" : (
          isEditing ? "border-dashed border-primary" : "border border-transparent"
        ),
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
