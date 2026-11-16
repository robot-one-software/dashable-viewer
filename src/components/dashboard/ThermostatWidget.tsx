
'use client';

import type React from 'react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  GripVertical, AlertTriangle, Thermometer, ChevronUp, ChevronDown, Fan, Power, Flame, Snowflake, CircleOff, SunSnow, Settings2 as PresetIcon
} from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';


interface ThermostatWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULT_FONT_FAMILY = 'Inter';
const DEFAULT_MAIN_TEMP_FONT_SIZE_PX = 48;
const DEFAULT_TARGET_TEMP_FONT_SIZE_PX = 20;
const DEFAULT_STATUS_FONT_SIZE_PX = 12;
const DEFAULT_CONTROL_ICON_SIZE_PX = 20;
const DEFAULT_SHOW_FAN_MODE = true;
const DEFAULT_SHOW_PRESET_MODE = true;
const DEFAULT_OFF_COLOR = '#6B7280';
const DEFAULT_IDLE_COLOR = '#A1A1AA';
const DEFAULT_HEAT_COLOR = '#F97316';
const DEFAULT_COOL_COLOR = '#3B82F6';
const DEFAULT_FAN_ONLY_COLOR = '#10B981';
const DEFAULT_OTHER_MODE_COLOR = '#8B5CF6';

const HVAC_ACTION_ICONS: Record<string, React.ElementType> = {
  off: CircleOff,
  idle: CircleOff,
  heating: Flame,
  cooling: Fan,
  drying: Fan,
  fan: Fan,
};

const HVAC_MODE_FRIENDLY_NAMES: Record<string, string> = {
  off: 'Off',
  heat: 'Heat',
  cool: 'Cool',
  heat_cool: 'Heat/Cool',
  auto: 'Auto',
  dry: 'Dry',
  fan_only: 'Fan Only',
};


export const ThermostatWidget: React.FC<ThermostatWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities, // Renamed for clarity
  callService,
  onMouseDown,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  const targetedCallService = (domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id || null;
    return callService(connId, domain, service, serviceData, target);
  };


  const callClimateService = (service: string, serviceData?: Record<string, any>) => {
    if (isEditing || !entity || !widget.entityId) return;
    targetedCallService('climate', service, serviceData, { entity_id: widget.entityId })
      .catch(err => console.error(`Error calling climate.${service}:`, err));
  };

  const handleTemperatureChange = (amount: number) => {
    if (!entity || !entity.attributes) return;

    let newTargetTemp;
    const currentTarget = entity.attributes.temperature; // Target for single setpoint modes
    const currentTargetLow = entity.attributes.target_temp_low;
    const currentTargetHigh = entity.attributes.target_temp_high;
    const currentHvacMode = entity.state;

    let serviceData: Record<string, any> = {};

    if (currentHvacMode === 'heat' || currentHvacMode === 'cool') {
      newTargetTemp = (currentTarget ?? entity.attributes.current_temperature ?? 20) + amount;
      serviceData.temperature = newTargetTemp;
    } else if (currentHvacMode === 'heat_cool' || currentHvacMode === 'auto') {
      // For dual setpoint, adjust both slightly or decide based on 'amount'
      // This is a simplified logic, could be more refined.
      const newTargetLow = (currentTargetLow ?? entity.attributes.current_temperature ?? 18) + amount;
      const newTargetHigh = (currentTargetHigh ?? entity.attributes.current_temperature ?? 22) + amount;
      if (newTargetLow < newTargetHigh) { // Basic validation
        serviceData.target_temp_low = newTargetLow;
        serviceData.target_temp_high = newTargetHigh;
      } else {
        // If adjustment makes low > high, just adjust one based on direction
        if (amount > 0) serviceData.target_temp_high = (currentTargetHigh ?? 22) + amount;
        else serviceData.target_temp_low = (currentTargetLow ?? 18) + amount;
      }
    } else {
      // For modes like 'off' or 'fan_only', changing temp might not be supported directly
      // or might turn the device on to 'auto' or previous mode.
      // HA usually handles this. Let's try setting a generic temperature.
      newTargetTemp = (entity.attributes.current_temperature ?? 20) + amount;
      serviceData.temperature = newTargetTemp;
    }
    callClimateService('set_temperature', serviceData);
  };

  const handleHvacModeChange = (mode: string) => {
    callClimateService('set_hvac_mode', { hvac_mode: mode });
  };

  const handleFanModeChange = (mode: string) => {
    callClimateService('set_fan_mode', { fan_mode: mode });
  };

  const handlePresetModeChange = (mode: string) => {
    callClimateService('set_preset_mode', { preset_mode: mode });
  };


  if (!widget || typeof widget.id === 'undefined') return null;

  const renderPreviewContent = () => {
    let errorMsg: string | null = null;
    if (isEditing && !entity && widget.entityId && !isDimmed) {
      errorMsg = 'Entity not found';
    } else if (isEditing && !widget.entityId && !isDimmed) {
      errorMsg = 'Select Thermostat Entity';
    } else if (!entity && !isEditing) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2">Thermostat entity not available.</div>;
    }

    const {
      current_temperature,
      temperature,
      target_temp_high,
      target_temp_low,
      hvac_action,
      hvac_modes = [],
      fan_modes = [],
      preset_modes = [],
      fan_mode: current_fan_mode,
      preset_mode: current_preset_mode,
      min_temp,
      max_temp,
      unit_of_measurement,
    } = entity?.attributes || {};
    const currentHvacMode = entity?.state;

    const mainTempFontSize = widget.mainTempFontSize || DEFAULT_MAIN_TEMP_FONT_SIZE_PX;
    const targetTempFontSize = widget.targetTempFontSize || DEFAULT_TARGET_TEMP_FONT_SIZE_PX;
    const statusFontSize = widget.statusFontSize || DEFAULT_STATUS_FONT_SIZE_PX;
    const controlIconSize = widget.controlIconSize || DEFAULT_CONTROL_ICON_SIZE_PX;
    const fontFamily = widget.fontFamily || DEFAULT_FONT_FAMILY;
    const showFan = widget.showFanModeControl ?? DEFAULT_SHOW_FAN_MODE;
    const showPreset = widget.showPresetModeControl ?? DEFAULT_SHOW_PRESET_MODE;

    let bgColor = widget.idleColor || DEFAULT_IDLE_COLOR;
    if (currentHvacMode === 'off') bgColor = widget.offColor || DEFAULT_OFF_COLOR;
    else if (hvac_action === 'heating') bgColor = widget.heatColor || DEFAULT_HEAT_COLOR;
    else if (hvac_action === 'cooling') bgColor = widget.coolColor || DEFAULT_COOL_COLOR;
    else if (currentHvacMode === 'fan_only') bgColor = widget.fanOnlyColor || DEFAULT_FAN_ONLY_COLOR;
    else if (hvac_action === 'idle' && currentHvacMode !== 'off') bgColor = widget.idleColor || DEFAULT_IDLE_COLOR;
    else bgColor = widget.otherModeColor || DEFAULT_OTHER_MODE_COLOR;

    const ActionIcon = hvac_action ? (HVAC_ACTION_ICONS[hvac_action] || Thermometer) : Thermometer;
    const isSpinning = ['cooling', 'fan', 'drying'].includes(hvac_action || '');

    const canSetTemperature = currentHvacMode && currentHvacMode !== 'off' && currentHvacMode !== 'fan_only';


    return (
      <div
        className={cn(
          "w-full h-full flex flex-col p-4 rounded-lg shadow-md text-primary-foreground transition-colors duration-300",
          (isEditing && isDimmed) && "opacity-60 pointer-events-none",
          widget.noBorder ? 'border-none' : "border border-border" // Add border here to match background
        )}
        style={{
          backgroundColor: widget.transparentBackground ? 'transparent' : bgColor,
          fontFamily: fontFamily,
          color: widget.transparentBackground ? 'hsl(var(--foreground))' : 'hsl(var(--primary-foreground))',
          // Note: Border color might need adjustment if using specific colors, but default border usually follows theme
        }}
      >
        {isEditing && errorMsg && !isDimmed && (
          <div className="absolute top-1 left-1 right-1 p-1 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm z-10">
            <AlertTriangle className="inline w-3 h-3 mr-1" /> {errorMsg}
          </div>
        )}

        <div className="flex justify-between items-center mb-2">
          <h3 className="text-lg font-semibold truncate" title={widget.customDisplayName || entity?.attributes?.friendly_name || widget.entityId}>
            {widget.customDisplayName || entity?.attributes?.friendly_name || (isEditing ? "Thermostat" : "")}
          </h3>
          <div className="flex items-center" style={{ fontSize: `${statusFontSize}px` }}>
            <ActionIcon size={statusFontSize * 1.2} className={cn("mr-1 opacity-80", isSpinning && "animate-spin")} />
            <span className="capitalize">{hvac_action || currentHvacMode || "Status"}</span>
          </div>
        </div>

        <div className="flex-grow flex flex-col items-center justify-center text-center my-2">
          <div style={{ fontSize: `${mainTempFontSize}px`, lineHeight: 1.1 }} className="font-bold">
            {typeof current_temperature === 'number' ? `${current_temperature.toFixed(1)}${unit_of_measurement || ''}` : (isEditing ? `22.5${unit_of_measurement || '°'}` : '--')}
          </div>

          <div className="flex items-baseline gap-2 mt-1" style={{ fontSize: `${targetTempFontSize}px`, opacity: 0.9 }}>
            {typeof temperature === 'number' && (currentHvacMode === 'heat' || currentHvacMode === 'cool' || currentHvacMode === 'auto' && !target_temp_low) && (
              <><span>Set: {temperature.toFixed(1)}{unit_of_measurement || ''}</span></>
            )}
            {typeof target_temp_low === 'number' && typeof target_temp_high === 'number' && (currentHvacMode === 'heat_cool' || currentHvacMode === 'auto') && (
              <><span>{target_temp_low.toFixed(1)} - {target_temp_high.toFixed(1)}{unit_of_measurement || ''}</span></>
            )}
            {(isEditing && typeof temperature !== 'number' && typeof target_temp_low !== 'number') && <span>Set: 20.0{unit_of_measurement || '°'}</span>}
          </div>
        </div>

        {canSetTemperature && !isEditing && (
          <div className="flex justify-around items-center my-3">
            <Button variant="ghost" size="icon" onClick={() => handleTemperatureChange(-0.5)} className="rounded-full w-10 h-10 hover:bg-white/20 active:bg-white/30" disabled={isEditing}>
              <ChevronDown size={controlIconSize} />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => handleTemperatureChange(0.5)} className="rounded-full w-10 h-10 hover:bg-white/20 active:bg-white/30" disabled={isEditing}>
              <ChevronUp size={controlIconSize} />
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 text-xs mt-auto">
          {hvac_modes.length > 0 && (
            <div>
              <label className="block mb-1 opacity-80" style={{ fontSize: `${statusFontSize * 0.9}px` }}>Mode</label>
              <Select value={currentHvacMode || ''} onValueChange={handleHvacModeChange} disabled={isEditing || hvac_modes.length === 0}>
                <SelectTrigger className="h-8 text-xs bg-black/10 border-white/20 hover:bg-black/20 focus:ring-white/50">
                  <SelectValue placeholder="Select Mode" />
                </SelectTrigger>
                <SelectContent className="bg-background text-foreground z-[60]">
                  {hvac_modes.map((mode: string) => (
                    <SelectItem key={mode} value={mode} className="text-xs">{HVAC_MODE_FRIENDLY_NAMES[mode] || mode.charAt(0).toUpperCase() + mode.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {showFan && fan_modes && fan_modes.length > 0 && (
            <div>
              <label className="block mb-1 opacity-80" style={{ fontSize: `${statusFontSize * 0.9}px` }}>Fan</label>
              <Select value={current_fan_mode || ''} onValueChange={handleFanModeChange} disabled={isEditing || fan_modes.length === 0}>
                <SelectTrigger className="h-8 text-xs bg-black/10 border-white/20 hover:bg-black/20 focus:ring-white/50">
                  <SelectValue placeholder="Fan Mode" />
                </SelectTrigger>
                <SelectContent className="bg-background text-foreground z-[60]">
                  {fan_modes.map((mode: string) => (
                    <SelectItem key={mode} value={mode} className="text-xs">{mode.charAt(0).toUpperCase() + mode.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {showPreset && preset_modes && preset_modes.length > 0 && (
            <div className="mt-0">
              <label className="block mb-1 opacity-80" style={{ fontSize: `${statusFontSize * 0.9}px` }}>Preset</label>
              <Select value={current_preset_mode || ''} onValueChange={handlePresetModeChange} disabled={isEditing || preset_modes.length === 0}>
                <SelectTrigger className="h-8 text-xs bg-black/10 border-white/20 hover:bg-black/20 focus:ring-white/50">
                  <SelectValue placeholder="Preset Mode" />
                </SelectTrigger>
                <SelectContent className="bg-background text-foreground z-[60]">
                  {preset_modes.map((mode: string) => (
                    <SelectItem key={mode} value={mode} className="text-xs">{mode.charAt(0).toUpperCase() + mode.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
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
      className={cn(
        "absolute group/widget", // Removed overflow-hidden
        // Editor Selection only
        (isEditing && !isDimmed) ? "border-dashed border-primary" : "border-transparent"
      )}
      style={widgetContainerStyles}
    >
      <div className={cn("w-full h-full", animationClasses)} style={animationStyles}>
        {renderPreviewContent()}
      </div>
      {isEditing && !isDimmed && !widget.noBorder && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

