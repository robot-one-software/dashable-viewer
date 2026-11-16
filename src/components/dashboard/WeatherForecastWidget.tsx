
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import type React from 'react';
import { useMemo, useEffect, useState, useCallback } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { toDate } from 'date-fns-tz';
import { AlertTriangle, HelpCircle, Loader2, GripVertical } from 'lucide-react';
import { useWeatherStore } from '@/stores/weatherStore';
import { useHaForecast } from '@/stores/haForecastStore';
import { processHaDailyForecast, toCelsius } from '@/lib/haWeather';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import type { ForecastApiResponseData } from '@/types/weather';
import { BybasWeatherIcon, getWeatherDescriptionForWmoCode } from './BybasWeatherIcon';
import Image from 'next/image';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface ProcessedForecastDay {
  datetime: string;
  weathercode?: number;
  conditionText?: string;
  lowTemp: number;
  highTemp: number;
  avgTemp: number;
  precipitation_probability?: number;
  isDay?: number;
}

interface WeatherForecastWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULTS = {
  FONT_FAMILY: 'Inter',
  DAY_NAME_FONT_SIZE_PX: 14,
  TEMP_FONT_SIZE_PX: 12,
  FONT_WEIGHT: '400',
  ICON_SIZE_PX: 24,
  BAR_HEIGHT_PX: 12,
  TEMPERATURE_UNIT: 'celsius' as WidgetConfig['temperatureUnit'],
  NUM_DAYS: 5,
  WEATHER_BAR_COLOR_COLD_SET1: '#007bff',
  WEATHER_BAR_COLOR_HOT_SET1: '#87cefa',
  WEATHER_BAR_COLOR_COLD_SET2: '#ffa500',
  WEATHER_BAR_COLOR_HOT_SET2: '#ff4500',
  WEATHER_COLOR_THRESHOLD_TEMP: 10,
  WEATHER_SHOW_CURRENT_TEMP_INDICATOR: true,
  WEATHER_CURRENT_TEMP_INDICATOR_SIZE_PX: 6,
};

const getTemperatureColor = (temp: number, overallMin: number, overallMax: number, coldColorHex: string, hotColorHex: string): string => {
  if (overallMin === overallMax) return coldColorHex;
  const ratio = Math.max(0, Math.min(1, (temp - overallMin) / (overallMax - overallMin)));
  try {
    const cold = parseInt(coldColorHex.slice(1), 16);
    const hot = parseInt(hotColorHex.slice(1), 16);
    const rC = (cold >> 16) & 0xff; const gC = (cold >> 8) & 0xff; const bC = cold & 0xff;
    const rH = (hot >> 16) & 0xff; const gH = (hot >> 8) & 0xff; const bH = hot & 0xff;
    const r = Math.round(rC + (rH - rC) * ratio);
    const g = Math.round(gC + (gH - gC) * ratio);
    const b = Math.round(bC + (bH - bC) * ratio);
    return `#${(1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1).padStart(6, '0')}`;
  } catch (e) {
    return coldColorHex;
  }
};

const processOpenMeteoForecast = (data: ForecastApiResponseData | null, numDays: number): ProcessedForecastDay[] => {
  if (!data || !data.daily || !data.daily.time || !data.daily.weathercode || !data.daily.temperature_2m_max || !data.daily.temperature_2m_min || !data.timezone) {
    return [];
  }
  const forecastDays: ProcessedForecastDay[] = [];
  const daysToProcess = Math.min(data.daily.time.length, numDays);
  for (let i = 0; i < daysToProcess; i++) {
    const dateString = data.daily.time[i];
    const forecastDate = toDate(dateString + "T12:00:00", { timeZone: data.timezone });

    const lowTemp = data.daily.temperature_2m_min[i];
    const highTemp = data.daily.temperature_2m_max[i];

    forecastDays.push({
      datetime: forecastDate.toISOString(),
      weathercode: data.daily.weathercode[i],
      conditionText: 'N/A', // Description not directly used in this widget, but good to have
      highTemp: highTemp,
      lowTemp: lowTemp,
      avgTemp: (lowTemp + highTemp) / 2,
      precipitation_probability: data.daily.precipitation_probability_max?.[i],
      isDay: 1,
    });
  }
  return forecastDays;
};


export const WeatherForecastWidget: React.FC<WeatherForecastWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
  onInitiateNavigation,
}) => {
  const [forecastData, setForecastData] = useState<ProcessedForecastDay[]>([]);
  const [currentActualTemperature, setCurrentActualTemperature] = useState<number | null>(null);
  const [isLoadingWidget, setIsLoadingWidget] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { userWeatherSettings, fetchedWeatherData, isLoadingData: isLoadingLocationData, isLoadingSettings, fetchWeatherDataForLocation } = useWeatherStore();

  const { latitude: manualLatitude, longitude: manualLongitude, numberOfDays, weatherLocationId } = widget;
  const currentNumDays = numberOfDays || DEFAULTS.NUM_DAYS;
  const currentTempUnit = widget.temperatureUnit || DEFAULTS.TEMPERATURE_UNIT;

  // --- Home Assistant weather source (weather.get_forecasts) ---
  // Renders identically in the app and the HA panel; the Dashable lookup below
  // is app-only.
  const isHaSource = widget.weatherSource === 'ha';
  const haEntityId = isHaSource ? widget.weatherEntityId : undefined;
  const { forecast: haForecast, loading: haLoading } = useHaForecast(haEntityId, 'daily');
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const haWeatherEntity = useMemo(() => {
    if (!haEntityId) return null;
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    const fromConn = connId ? entitiesByConnection.get(connId)?.[haEntityId] : undefined;
    if (fromConn) return fromConn;
    // Panel/kiosk fallback: single unnamed connection.
    for (const rec of entitiesByConnection.values()) { if (rec[haEntityId]) return rec[haEntityId]; }
    return null;
  }, [haEntityId, widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const iconSet = useMemo(() => {
    // Fall back to the copy embedded in the widget config — the HA panel has
    // no Dashable user settings, so custom icon sets render from the embed.
    return userWeatherSettings?.weatherIconSets?.find(s => s.id === widget.weatherIconSetId)
      ?? (widget.weatherIconSetData?.id === widget.weatherIconSetId ? widget.weatherIconSetData : undefined);
  }, [userWeatherSettings, widget.weatherIconSetId, widget.weatherIconSetData]);


  useEffect(() => {
    if (isHaSource) {
      if (!haEntityId) {
        setErrorMsg(isEditing && !isDimmed ? 'Select a weather entity in Properties.' : null);
        setForecastData([]);
        setCurrentActualTemperature(null);
        setIsLoadingWidget(false);
        return;
      }
      setIsLoadingWidget(haLoading && !haForecast);
      const unit = haWeatherEntity?.attributes?.temperature_unit as string | undefined;
      const processed = processHaDailyForecast(haForecast, currentNumDays, unit);
      setForecastData(processed);
      const curTemp = haWeatherEntity?.attributes?.temperature;
      setCurrentActualTemperature(typeof curTemp === 'number' ? toCelsius(curTemp, unit) : null);
      setErrorMsg(!haLoading && !processed.length ? 'No forecast from this weather entity.' : null);
      return;
    }
    if (weatherLocationId) {
      if (isLoadingSettings) {
        setIsLoadingWidget(true);
        setErrorMsg("Loading weather configuration...");
        setForecastData([]);
        setCurrentActualTemperature(null);
        return;
      }

      const locationSetting = userWeatherSettings?.locations.find(l => l.id === weatherLocationId);
      if (locationSetting) {
        const locDataState = fetchedWeatherData[locationSetting.id];
        const locIsLoading = isLoadingLocationData[locationSetting.id] ?? false;

        setIsLoadingWidget(locIsLoading);
        setErrorMsg(null);

        if (locDataState?.data) {
          const processed = processOpenMeteoForecast(locDataState.data, currentNumDays);
          setForecastData(processed);
          setCurrentActualTemperature(locDataState.data.current?.temperature_2m ?? null);
          setErrorMsg(null);
        } else if (locDataState?.error) {
          setErrorMsg(`Error for ${locationSetting.customName}: ${locDataState.error}`);
          setForecastData([]);
          setCurrentActualTemperature(null);
        } else if (!locIsLoading && !locDataState?.data) {
          fetchWeatherDataForLocation(locationSetting, 'celsius');
          setIsLoadingWidget(true);
        }
      } else {
        setErrorMsg(`Selected location (ID: ${weatherLocationId}) not found in settings.`);
        setForecastData([]);
        setCurrentActualTemperature(null);
        setIsLoadingWidget(false);
      }
    } else if (typeof manualLatitude === 'number' && typeof manualLongitude === 'number') {
      setIsLoadingWidget(true);
      setErrorMsg(null);
      setForecastData([]);
      setCurrentActualTemperature(null);
      const apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${manualLatitude}&longitude=${manualLongitude}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&current=temperature_2m&temperature_unit=celsius&timezone=auto&forecast_days=${currentNumDays}`;
      fetch(apiUrl)
        .then(response => {
          if (!response.ok) throw new Error(`Manual API request failed: ${response.status}`);
          return response.json();
        })
        .then(data => {
          const processed = processOpenMeteoForecast(data, currentNumDays);
          if (processed.length > 0) setForecastData(processed);
          else setErrorMsg('No manual forecast data or invalid format.');
          if (data.current) setCurrentActualTemperature(data.current.temperature_2m);
        })
        .catch(err => setErrorMsg(`Manual API Error: ${err.message || 'Unknown'}`))
        .finally(() => setIsLoadingWidget(false));
    } else {
      setErrorMsg(isEditing && !isDimmed ? "Set Location in Properties." : null);
      setForecastData([]);
      setCurrentActualTemperature(null);
      setIsLoadingWidget(false);
    }
  }, [
    isHaSource, haEntityId, haForecast, haLoading, haWeatherEntity,
    weatherLocationId,
    manualLatitude,
    manualLongitude,
    currentNumDays,
    userWeatherSettings,
    fetchedWeatherData,
    isLoadingLocationData,
    isLoadingSettings,
    fetchWeatherDataForLocation,
    isEditing, isDimmed
  ]);

  const convertTemp = useCallback((celsius: number) => {
    if (currentTempUnit === 'fahrenheit') {
      return (celsius * 9 / 5) + 32;
    }
    return celsius;
  }, [currentTempUnit]);


  const { overallMinTemp, overallMaxTemp } = useMemo(() => {
    if (forecastData.length === 0) return { overallMinTemp: 0, overallMaxTemp: 30 };
    let minT = Infinity; let maxT = -Infinity;
    forecastData.forEach(day => {
      if (typeof day.lowTemp === 'number' && !isNaN(day.lowTemp)) minT = Math.min(minT, day.lowTemp);
      if (typeof day.highTemp === 'number' && !isNaN(day.highTemp)) maxT = Math.max(maxT, day.highTemp);
    });
    if (minT === Infinity || maxT === -Infinity) return { overallMinTemp: 0, overallMaxTemp: 30 };
    return { overallMinTemp: minT, overallMaxTemp: maxT };
  }, [forecastData]);

  // Animation Logic (Moved up)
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
    fontFamily: widget.fontFamily || DEFAULTS.FONT_FAMILY
  } as React.CSSProperties & Record<string, string>;

  const renderPreviewContent = () => {
    if (isLoadingWidget) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2"><Loader2 className="w-5 h-5 mr-2 animate-spin" />{errorMsg || "Loading forecast..."}</div>;
    }
    if (errorMsg && (!isLoadingWidget || (isEditing && !isDimmed))) {
      return <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center"><AlertTriangle className="w-5 h-5 mb-1" />{errorMsg}</div>;
    }
    if (forecastData.length === 0 && !isLoadingWidget) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2">{isEditing ? 'No forecast data. Check settings or API.' : 'No forecast data.'}</div>;
    }

    const dayNameFontSize = widget.dayNameFontSize || DEFAULTS.DAY_NAME_FONT_SIZE_PX;
    const dayNameFontWeight = widget.dayNameFontWeight || DEFAULTS.FONT_WEIGHT;
    const tempFontSize = widget.tempFontSize || DEFAULTS.TEMP_FONT_SIZE_PX;
    const tempFontWeight = widget.tempFontWeight || DEFAULTS.FONT_WEIGHT;
    const iconSizePx = widget.iconSize || DEFAULTS.ICON_SIZE_PX;
    const barHeight = widget.barHeight || DEFAULTS.BAR_HEIGHT_PX;
    const fontFamily = widget.fontFamily || DEFAULTS.FONT_FAMILY;
    const tempUnitSymbol = currentTempUnit === 'fahrenheit' ? '°F' : '°C';
    const colorThreshold = widget.colorThresholdTemp ?? DEFAULTS.WEATHER_COLOR_THRESHOLD_TEMP;
    const showIndicatorSetting = widget.showCurrentTempIndicator ?? DEFAULTS.WEATHER_SHOW_CURRENT_TEMP_INDICATOR;

    const currentIndicatorSize = widget.currentTempIndicatorSize ?? DEFAULTS.WEATHER_CURRENT_TEMP_INDICATOR_SIZE_PX;



    return (
      <div
        className={cn("h-full w-full p-3 space-y-2 overflow-y-auto flex flex-col", isEditing && isDimmed && "opacity-50")}
        style={{ fontFamily: widget.fontFamily || DEFAULTS.FONT_FAMILY }}
      >
        {forecastData.map((day, index) => {
          const dayLabel = day.datetime ? format(new Date(day.datetime), 'E') : 'N/A';
          const code = day.weathercode ?? -1;
          const mapping = iconSet?.mappings?.[code];
          const iconUrl = mapping?.day || mapping?.night;

          const hasTemps = typeof day.lowTemp === 'number' && !isNaN(day.lowTemp) && typeof day.highTemp === 'number' && !isNaN(day.highTemp);
          const tempRange = overallMaxTemp - overallMinTemp;

          let barLeft = '0%'; let barWidth = '0%'; let gradient = '';

          const useSet2Colors = day.avgTemp >= colorThreshold;
          const barColorCold = useSet2Colors ? (widget.barColorColdSet2 || DEFAULTS.WEATHER_BAR_COLOR_COLD_SET2) : (widget.barColorColdSet1 || DEFAULTS.WEATHER_BAR_COLOR_COLD_SET1);
          const barColorHot = useSet2Colors ? (widget.barColorHotSet2 || DEFAULTS.WEATHER_BAR_COLOR_HOT_SET2) : (widget.barColorHotSet1 || DEFAULTS.WEATHER_BAR_COLOR_HOT_SET1);

          if (hasTemps && tempRange > 0) {
            barLeft = `${((day.lowTemp - overallMinTemp) / tempRange) * 100}%`;
            barWidth = `${Math.max(0.5, (day.highTemp - day.lowTemp) / tempRange) * 100}%`;
            const lowColor = getTemperatureColor(day.lowTemp, overallMinTemp, overallMaxTemp, barColorCold, barColorHot);
            const highColor = getTemperatureColor(day.highTemp, overallMinTemp, overallMaxTemp, barColorCold, barColorHot);
            gradient = `linear-gradient(to right, ${lowColor}, ${highColor})`;
          } else if (hasTemps && tempRange === 0) {
            barLeft = '0%'; barWidth = '100%';
            gradient = getTemperatureColor(day.lowTemp, overallMinTemp - 1, overallMaxTemp + 1, barColorCold, barColorHot);
          }

          let actualTempIndicatorPosition = '50%';
          let showActualTempIndicatorToday = false;
          if (index === 0 && showIndicatorSetting && currentActualTemperature !== null && tempRange >= 0) {
            showActualTempIndicatorToday = true;
            if (tempRange > 0) {
              const clampedActualTemp = Math.max(overallMinTemp, Math.min(overallMaxTemp, currentActualTemperature));
              actualTempIndicatorPosition = `${((clampedActualTemp - overallMinTemp) / tempRange) * 100}%`;
            } else {
              actualTempIndicatorPosition = '50%';
            }
          }

          return (
            <div key={index} className="flex items-center space-x-2 text-foreground flex-shrink-0">
              <span className="w-10 text-left truncate" style={{ fontSize: `${dayNameFontSize}px`, fontWeight: dayNameFontWeight }} title={dayLabel}>{dayLabel}</span>
              {iconUrl ? (
                <Image src={iconUrl} alt={getWeatherDescriptionForWmoCode(code)} width={iconSizePx} height={iconSizePx} className="flex-shrink-0" onDragStart={(e) => e.preventDefault()} />
              ) : (
                <BybasWeatherIcon
                  wmoCode={day.weathercode ?? -1}
                  isDay={1}
                  className="flex-shrink-0"
                  style={{ width: `${iconSizePx}px`, height: `${iconSizePx}px` }}
                />
              )}
              <span className="w-12 text-right" style={{ fontSize: `${tempFontSize}px`, fontWeight: tempFontWeight }}>{hasTemps ? `${Math.round(convertTemp(day.lowTemp))}${tempUnitSymbol}` : 'N/A'}</span>
              <div className="flex-grow h-full bg-muted/50 rounded-sm relative" style={{ height: `${barHeight}px` }}>
                {hasTemps && <div className="absolute h-full rounded-sm" style={{ left: barLeft, width: barWidth, background: gradient }} />}
                {showActualTempIndicatorToday && (
                  <div
                    className="absolute rounded-full bg-foreground/70 ring-1 ring-background/50 -translate-y-1/2 -translate-x-1/2 pointer-events-none"
                    style={{
                      top: '50%',
                      left: actualTempIndicatorPosition,
                      width: `${currentIndicatorSize}px`,
                      height: `${currentIndicatorSize}px`,
                    }}
                    title={`Current: ${currentActualTemperature ? convertTemp(currentActualTemperature).toFixed(0) : '--'}${tempUnitSymbol}`}
                  />
                )}
              </div>
              <span className="w-12 text-left" style={{ fontSize: `${tempFontSize}px`, fontWeight: tempFontWeight }}>{hasTemps ? `${Math.round(convertTemp(day.highTemp))}${tempUnitSymbol}` : 'N/A'}</span>
            </div>
          );
        })}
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

  // Weather data isn't reachable inside the Home Assistant panel, so this would
  // spin forever there. In live mode, render nothing when there's no forecast to
  // show (loading, errored, or empty) rather than a stuck spinner; the editor
  // still shows it so it stays visible and selectable.
  if (!isEditing && (isLoadingWidget || !!errorMsg || forecastData.length === 0)) return null;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing && widget.buttonActionType ? (e) => { e.preventDefault(); runWidgetConfigAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation }); } : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden and rounded-lg from outer
        // Editor Selection
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        isDimmed && "opacity-50"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden rounded-lg", // Added overflow-hidden and rounded-lg
          animationClasses,
          // Widget Visuals
          widget.transparentBackground ? "bg-transparent" : "bg-card",
          widget.noBorder ? 'border-transparent' : (isEditing ? "border-transparent" : "border border-border")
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
