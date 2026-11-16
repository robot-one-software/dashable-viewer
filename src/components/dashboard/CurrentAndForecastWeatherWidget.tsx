
'use client';

import { runWidgetConfigAction } from '@/lib/widgetActions';
import type React from 'react';
import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { toDate } from 'date-fns-tz';
import { AlertTriangle, HelpCircle, Loader2, GripVertical, Thermometer, Droplets, ThermometerSun, ChevronUp, ChevronDown, Wind } from 'lucide-react';
import { useWeatherStore } from '@/stores/weatherStore';
import { useHaForecast } from '@/stores/haForecastStore';
import { processHaDailyForecast, haCurrentConditions, haConditionToWmo, isNightCondition, toCelsius } from '@/lib/haWeather';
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
interface ProcessedForecastHour {
  datetime: string;
  weathercode?: number;
  temperature: number;
  isDay?: number;
}
interface ProcessedCurrentWeather {
  temperature?: number;
  weathercode?: number;
  conditionText?: string;
  isDay?: number;
}

interface CurrentAndForecastWeatherWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULTS = {
  SHOW_DAY_VIEW: true,
  SHOW_FORECAST_VIEW: true,
  FORECAST_VIEW_MODE: 'daily' as 'daily' | 'hourly',
  NUMBER_OF_FORECAST_DAYS: 5,
  NUMBER_OF_FORECAST_HOURS: 12,
  HOURLY_TIME_FORMAT: 'ha',
  TEMPERATURE_UNIT: 'celsius' as WidgetConfig['temperatureUnit'],
  DAY_VIEW_ICON_SIZE: 64,
  DAY_VIEW_OFFSET_X: 0,
  DAY_VIEW_OFFSET_Y: 0,
  FORECAST_ICON_SIZE: 32,
  FORECAST_ITEM_GAP: 8,
  FONT_FAMILY: 'Inter',
  DayViewDescriptionFontSize: 14,
  DayViewDescriptionFontWeight: '400',
  DayViewDescriptionColor: 'hsl(var(--muted-foreground))',
  DayViewCurrentTempFontSize: 28,
  DayViewCurrentTempFontWeight: '700',
  DayViewCurrentTempColor: 'hsl(var(--foreground))',
  DayViewHighLowFontSize: 14,
  DayViewHighLowFontWeight: '400',
  DayViewHighLowColor: 'hsl(var(--muted-foreground))',
  ForecastDayAbbrFontSize: 12,
  ForecastDayAbbrFontWeight: '500',
  ForecastDayAbbrColor: 'hsl(var(--foreground))',
  ForecastHighTempFontSize: 14,
  ForecastHighTempFontWeight: '600',
  ForecastHighTempColor: 'hsl(var(--foreground))',
  ForecastLowTempFontSize: 12,
  ForecastLowTempFontWeight: '400',
  ForecastLowTempColor: 'hsl(var(--muted-foreground))',
  forecastLabelOffsetY: 0,
  forecastTempOffsetY: 0,
};

const processFullForecastData = (
  data: ForecastApiResponseData | null,
  numDays: number,
  numHours: number
): { current: ProcessedCurrentWeather | null, forecast: ProcessedForecastDay[], hourly: ProcessedForecastHour[] } => {
  if (!data) return { current: null, forecast: [], hourly: [] };

  const current: ProcessedCurrentWeather | null = data.current
    ? {
      temperature: data.current.temperature_2m,
      weathercode: data.current.weathercode,
      isDay: data.current.is_day ?? 1,
      conditionText: getWeatherDescriptionForWmoCode(data.current.weathercode)
    }
    : null;

  const forecast: ProcessedForecastDay[] = [];
  if (data.daily && data.daily.time && data.daily.weathercode && data.daily.temperature_2m_max && data.daily.temperature_2m_min && data.timezone) {
    const daysToProcess = Math.min(data.daily.time.length, numDays);
    for (let i = 0; i < daysToProcess; i++) {
      const dateString = data.daily.time[i];
      const forecastDate = toDate(dateString + "T12:00:00", { timeZone: data.timezone });

      forecast.push({
        datetime: forecastDate.toISOString(),
        weathercode: data.daily.weathercode[i],
        conditionText: getWeatherDescriptionForWmoCode(data.daily.weathercode[i]),
        highTemp: data.daily.temperature_2m_max[i],
        lowTemp: data.daily.temperature_2m_min[i],
        avgTemp: (data.daily.temperature_2m_min[i] + data.daily.temperature_2m_max[i]) / 2,
      });
    }
  }

  const hourly: ProcessedForecastHour[] = [];
  if (data.hourly && data.hourly.time && data.hourly.weathercode && data.hourly.temperature_2m && data.hourly.is_day && data.timezone) {
    const now = new Date().getTime();
    let hoursAdded = 0;
    for (let i = 0; i < data.hourly.time.length && hoursAdded < numHours; i++) {
      const forecastDate = toDate(data.hourly.time[i], { timeZone: data.timezone });
      if (forecastDate.getTime() > now) {
        hourly.push({
          datetime: forecastDate.toISOString(),
          weathercode: data.hourly.weathercode[i],
          temperature: data.hourly.temperature_2m[i],
          isDay: data.hourly.is_day[i],
        });
        hoursAdded++;
      }
    }
  }

  return { current, forecast, hourly };
};

export const CurrentAndForecastWeatherWidget: React.FC<CurrentAndForecastWeatherWidgetProps> = ({ widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation }) => {
  const [currentWeather, setCurrentWeather] = useState<ProcessedCurrentWeather | null>(null);
  const [forecastData, setForecastData] = useState<ProcessedForecastDay[]>([]);
  const [hourlyData, setHourlyData] = useState<ProcessedForecastHour[]>([]);
  const [isLoadingWidget, setIsLoadingWidget] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { userWeatherSettings, fetchedWeatherData, isLoadingData: isLoadingLocationData, isLoadingSettings, fetchWeatherDataForLocation } = useWeatherStore();

  const { numberOfForecastDays, numberOfForecastHours, weatherLocationId, weatherIconSetId } = widget;
  const currentNumDays = numberOfForecastDays || DEFAULTS.NUMBER_OF_FORECAST_DAYS;
  const currentNumHours = numberOfForecastHours || DEFAULTS.NUMBER_OF_FORECAST_HOURS;
  const currentTempUnit = widget.temperatureUnit || DEFAULTS.TEMPERATURE_UNIT;

  const iconSet = useMemo(() => {
    // Fall back to the copy embedded in the widget config — the HA panel has
    // no Dashable user settings, so custom icon sets render from the embed.
    return userWeatherSettings?.weatherIconSets?.find(s => s.id === weatherIconSetId)
      ?? (widget.weatherIconSetData?.id === weatherIconSetId ? widget.weatherIconSetData : undefined);
  }, [userWeatherSettings, weatherIconSetId, widget.weatherIconSetData]);

  // --- Home Assistant weather source (works in the app AND the HA panel) ---
  const isHaSource = widget.weatherSource === 'ha';
  const haEntityId = isHaSource ? widget.weatherEntityId : undefined;
  const { forecast: haDaily, loading: haDailyLoading } = useHaForecast(haEntityId, 'daily');
  const { forecast: haHourly } = useHaForecast(haEntityId, 'hourly');
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const haWeatherEntity = useMemo(() => {
    if (!haEntityId) return null;
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    const fromConn = connId ? entitiesByConnection.get(connId)?.[haEntityId] : undefined;
    if (fromConn) return fromConn;
    for (const rec of entitiesByConnection.values()) { if (rec[haEntityId]) return rec[haEntityId]; }
    return null;
  }, [haEntityId, widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  useEffect(() => {
    if (isHaSource) {
      if (!haEntityId) {
        setErrorMsg(isEditing && !isDimmed ? 'Select a weather entity in Properties.' : null);
        setCurrentWeather(null); setForecastData([]); setHourlyData([]);
        setIsLoadingWidget(false);
        return;
      }
      const unit = haWeatherEntity?.attributes?.temperature_unit as string | undefined;
      const cur = haCurrentConditions(haWeatherEntity);
      setCurrentWeather(cur ? {
        temperature: cur.temperature ?? undefined,
        weathercode: cur.weathercode,
        isDay: cur.isDay,
        conditionText: getWeatherDescriptionForWmoCode(cur.weathercode),
      } : null);
      setForecastData(processHaDailyForecast(haDaily, currentNumDays, unit).map(d => ({
        ...d, conditionText: getWeatherDescriptionForWmoCode(d.weathercode),
      })));
      const now = Date.now();
      const hours: ProcessedForecastHour[] = [];
      for (const h of haHourly || []) {
        if (hours.length >= currentNumHours) break;
        const t = Date.parse(h.datetime);
        if (!Number.isFinite(t) || t <= now) continue;
        hours.push({
          datetime: new Date(t).toISOString(),
          weathercode: haConditionToWmo(h.condition),
          temperature: toCelsius(Number(h.temperature ?? 0), unit),
          isDay: isNightCondition(h.condition) ? 0 : 1,
        });
      }
      setHourlyData(hours);
      setIsLoadingWidget(haDailyLoading && !haDaily);
      setErrorMsg(null);
      return;
    }
    if (weatherLocationId) {
      if (isLoadingSettings) {
        setIsLoadingWidget(true);
        setErrorMsg("Loading weather configuration...");
        setCurrentWeather(null);
        setForecastData([]);
        setHourlyData([]);
        return;
      }
      const locationSetting = userWeatherSettings?.locations.find(l => l.id === weatherLocationId);
      if (locationSetting) {
        const locDataState = fetchedWeatherData[locationSetting.id];
        const locIsLoading = isLoadingLocationData[locationSetting.id] ?? false;

        setIsLoadingWidget(locIsLoading);
        setErrorMsg(null);

        if (locDataState?.data) {
          const { current, forecast, hourly } = processFullForecastData(locDataState.data, currentNumDays, currentNumHours);
          setCurrentWeather(current);
          setForecastData(forecast);
          setHourlyData(hourly);
          setErrorMsg(null);
        } else if (locDataState?.error) {
          setErrorMsg(`Error for ${locationSetting.customName}: ${locDataState.error}`);
          setCurrentWeather(null);
          setForecastData([]);
          setHourlyData([]);
        } else if (!locIsLoading && !locDataState?.data) {
          fetchWeatherDataForLocation(locationSetting);
          setIsLoadingWidget(true);
        }
      } else {
        setErrorMsg(`Selected location (ID: ${weatherLocationId}) not found in settings.`);
        setCurrentWeather(null);
        setForecastData([]);
        setHourlyData([]);
        setIsLoadingWidget(false);
      }
    } else {
      setErrorMsg(isEditing && !isDimmed ? "Set Location in Properties." : null);
      setCurrentWeather(null);
      setForecastData([]);
      setHourlyData([]);
      setIsLoadingWidget(false);
    }
  }, [
    isHaSource, haEntityId, haDaily, haHourly, haDailyLoading, haWeatherEntity,
    weatherLocationId, currentNumDays, currentNumHours, userWeatherSettings,
    fetchedWeatherData, isLoadingLocationData, isLoadingSettings,
    fetchWeatherDataForLocation, isEditing, isDimmed
  ]);

  const convertTemp = useCallback((celsius: number) => {
    return (celsius * 9 / 5) + 32;
  }, []);

  const formatTemp = (celsiusTemp: number | null | undefined): string => {
    if (celsiusTemp === null || celsiusTemp === undefined) return '--';

    const c = celsiusTemp.toFixed(0);

    if (currentTempUnit === 'both') {
      const f = convertTemp(celsiusTemp).toFixed(0);
      return `${c}°C / ${f}°F`;
    }

    const temp = currentTempUnit === 'fahrenheit' ? convertTemp(celsiusTemp) : celsiusTemp;
    const unitSymbol = currentTempUnit === 'fahrenheit' ? '°F' : '°C';

    return `${temp.toFixed(0)}${unitSymbol}`;
  };


  const renderPreviewContent = () => {
    if (isLoadingWidget) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2"><Loader2 className="w-5 h-5 mr-2 animate-spin" />{errorMsg || "Loading forecast..."}</div>;
    }
    if (errorMsg && (!isLoadingWidget || (isEditing && !isDimmed))) {
      return <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center"><AlertTriangle className="w-5 h-5 mb-1" />{errorMsg}</div>;
    }
    if (!currentWeather && forecastData.length === 0 && hourlyData.length === 0) {
      return <div className="flex items-center justify-center h-full text-muted-foreground p-2">{isEditing ? 'No weather data. Check settings.' : 'No weather data.'}</div>;
    }

    const {
      showDayView = DEFAULTS.SHOW_DAY_VIEW,
      showForecastView = DEFAULTS.SHOW_FORECAST_VIEW,
      forecastViewMode = DEFAULTS.FORECAST_VIEW_MODE,
      hourlyTimeFormat = DEFAULTS.HOURLY_TIME_FORMAT,
      dayViewIconSize = DEFAULTS.DAY_VIEW_ICON_SIZE,
      dayViewOffsetX = DEFAULTS.DAY_VIEW_OFFSET_X,
      dayViewOffsetY = DEFAULTS.DAY_VIEW_OFFSET_Y,
      forecastIconSize = DEFAULTS.FORECAST_ICON_SIZE,
      forecastLabelOffsetY = DEFAULTS.forecastLabelOffsetY,
      forecastTempOffsetY = DEFAULTS.forecastTempOffsetY,
      forecastItemGap = DEFAULTS.FORECAST_ITEM_GAP,
    } = widget;

    const todayForecast = forecastData[0];

    return (
      <div className={cn("h-full w-full p-3 flex flex-col justify-start overflow-hidden", isEditing && isDimmed && "opacity-50")}>
        {showDayView && (
          <div
            className="flex items-center space-x-4 flex-shrink-0 relative"
            style={{
              transform: `translate(${dayViewOffsetX}px, ${dayViewOffsetY}px)`
            }}
          >
            {currentWeather && (() => {
              const code = currentWeather.weathercode ?? -1;
              const isDay = currentWeather.isDay ?? 1;
              const mapping = iconSet?.mappings?.[code];
              const iconUrl = isDay === 1 ? mapping?.day : mapping?.night;

              if (iconUrl) {
                return <Image src={iconUrl} alt={currentWeather.conditionText || 'Weather icon'} width={dayViewIconSize} height={dayViewIconSize} className="flex-shrink-0" onDragStart={(e) => e.preventDefault()} />
              }
              return (
                <BybasWeatherIcon
                  wmoCode={code}
                  isDay={isDay}
                  className="flex-shrink-0"
                  style={{ width: `${dayViewIconSize}px`, height: `${dayViewIconSize}px` }}
                />
              )
            })()}
            <div className="flex-grow">
              <p
                className="truncate"
                style={{
                  color: widget.dayViewDescriptionColor || DEFAULTS.DayViewDescriptionColor,
                  fontSize: `${widget.dayViewDescriptionFontSize || DEFAULTS.DayViewDescriptionFontSize}px`,
                  fontWeight: widget.dayViewDescriptionFontWeight || DEFAULTS.DayViewDescriptionFontWeight,
                  fontFamily: widget.dayViewDescriptionFontFamily || DEFAULTS.FONT_FAMILY,
                }}
              >
                {currentWeather?.conditionText || '...'}
              </p>
              <p
                style={{
                  color: widget.dayViewCurrentTempColor || DEFAULTS.DayViewCurrentTempColor,
                  fontSize: `${widget.dayViewCurrentTempFontSize || DEFAULTS.DayViewCurrentTempFontSize}px`,
                  fontWeight: widget.dayViewCurrentTempFontWeight || DEFAULTS.DayViewCurrentTempFontWeight,
                  fontFamily: widget.dayViewCurrentTempFontFamily || DEFAULTS.FONT_FAMILY,
                  lineHeight: 1.1,
                }}
              >
                {formatTemp(currentWeather?.temperature)}
              </p>
              {todayForecast && (
                <p
                  className="flex items-center gap-2"
                  style={{
                    color: widget.dayViewHighLowColor || DEFAULTS.DayViewHighLowColor,
                    fontSize: `${widget.dayViewHighLowFontSize || DEFAULTS.DayViewHighLowFontSize}px`,
                    fontWeight: widget.dayViewHighLowFontWeight || DEFAULTS.DayViewHighLowFontWeight,
                    fontFamily: widget.dayViewHighLowFontFamily || DEFAULTS.FONT_FAMILY,
                  }}
                >
                  <span>H: {formatTemp(todayForecast.highTemp)}</span>
                  <span>L: {formatTemp(todayForecast.lowTemp)}</span>
                </p>
              )}
            </div>
          </div>
        )}

        {showForecastView && forecastViewMode === 'daily' && (
          <div className="flex justify-around items-start text-center overflow-x-auto pt-2">
            {forecastData.map((day, index) => {
              const dayLabel = day.datetime ? format(new Date(day.datetime), 'E') : 'N/A';
              const code = day.weathercode ?? -1;
              const mapping = iconSet?.mappings?.[code];
              const iconUrl = mapping?.day || mapping?.night;

              return (
                <div key={index} className="flex flex-col items-center space-y-1 p-1 flex-shrink-0" style={{ marginLeft: index > 0 ? `${forecastItemGap}px` : '0px' }}>
                  <span
                    className="w-10 text-center truncate"
                    style={{
                      color: widget.forecastDayAbbrColor || DEFAULTS.ForecastDayAbbrColor,
                      fontSize: `${widget.forecastDayAbbrFontSize || DEFAULTS.ForecastDayAbbrFontSize}px`,
                      fontWeight: widget.forecastDayAbbrFontWeight || DEFAULTS.ForecastDayAbbrFontWeight,
                      fontFamily: widget.forecastDayAbbrFontFamily || DEFAULTS.FONT_FAMILY,
                      transform: `translateY(${forecastLabelOffsetY}px)`,
                    }}
                  >{dayLabel}</span>
                  {iconUrl ? (
                    <Image src={iconUrl} alt={day.conditionText || 'Weather icon'} width={forecastIconSize} height={forecastIconSize} className="flex-shrink-0" onDragStart={(e) => e.preventDefault()} />
                  ) : (
                    <BybasWeatherIcon
                      wmoCode={day.weathercode ?? -1}
                      isDay={1}
                      className="flex-shrink-0"
                      style={{ width: `${forecastIconSize}px`, height: `${forecastIconSize}px` }}
                    />
                  )}
                  <div
                    className="flex flex-col items-center"
                    style={{ transform: `translateY(${forecastTempOffsetY}px)` }}
                  >
                    <span
                      style={{
                        color: widget.forecastHighTempColor || DEFAULTS.ForecastHighTempColor,
                        fontSize: `${widget.forecastHighTempFontSize || DEFAULTS.ForecastHighTempFontSize}px`,
                        fontWeight: widget.forecastHighTempFontWeight || DEFAULTS.ForecastHighTempFontWeight,
                        fontFamily: widget.forecastHighTempFontFamily || DEFAULTS.FONT_FAMILY,
                      }}
                    >{formatTemp(day.highTemp)}</span>
                    <span
                      style={{
                        color: widget.forecastLowTempColor || DEFAULTS.ForecastLowTempColor,
                        fontSize: `${widget.forecastLowTempFontSize || DEFAULTS.ForecastLowTempFontSize}px`,
                        fontWeight: widget.forecastLowTempFontWeight || DEFAULTS.ForecastLowTempFontWeight,
                        fontFamily: widget.forecastLowTempFontFamily || DEFAULTS.FONT_FAMILY,
                        opacity: 0.8,
                      }}
                    >{formatTemp(day.lowTemp)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showForecastView && forecastViewMode === 'hourly' && (
          <div className="flex justify-around items-start text-center overflow-x-auto pt-2">
            {hourlyData.map((hour, index) => {
              const hourLabel = hour.datetime ? format(new Date(hour.datetime), hourlyTimeFormat) : 'N/A';
              const code = hour.weathercode ?? -1;
              const mapping = iconSet?.mappings?.[code];
              const iconUrl = (hour.isDay === 1 ? mapping?.day : mapping?.night) || mapping?.day || mapping?.night;

              return (
                <div key={index} className="flex flex-col items-center space-y-1 p-1 flex-shrink-0" style={{ marginLeft: index > 0 ? `${forecastItemGap}px` : '0px' }}>
                  <span
                    className="w-12 text-center truncate"
                    style={{
                      color: widget.forecastDayAbbrColor || DEFAULTS.ForecastDayAbbrColor,
                      fontSize: `${widget.forecastDayAbbrFontSize || DEFAULTS.ForecastDayAbbrFontSize}px`,
                      fontWeight: widget.forecastDayAbbrFontWeight || DEFAULTS.ForecastDayAbbrFontWeight,
                      fontFamily: widget.forecastDayAbbrFontFamily || DEFAULTS.FONT_FAMILY,
                      transform: `translateY(${forecastLabelOffsetY}px)`,
                    }}
                  >{hourLabel}</span>
                  {iconUrl ? (
                    <Image src={iconUrl} alt={getWeatherDescriptionForWmoCode(code)} width={forecastIconSize} height={forecastIconSize} className="flex-shrink-0" onDragStart={(e) => e.preventDefault()} />
                  ) : (
                    <BybasWeatherIcon
                      wmoCode={code}
                      isDay={hour.isDay ?? 1}
                      className="flex-shrink-0"
                      style={{ width: `${forecastIconSize}px`, height: `${forecastIconSize}px` }}
                    />
                  )}
                  <span
                    style={{
                      color: widget.forecastHighTempColor || DEFAULTS.ForecastHighTempColor,
                      fontSize: `${widget.forecastHighTempFontSize || DEFAULTS.ForecastHighTempFontSize}px`,
                      fontWeight: widget.forecastHighTempFontWeight || DEFAULTS.ForecastHighTempFontWeight,
                      fontFamily: widget.forecastHighTempFontFamily || DEFAULTS.FONT_FAMILY,
                      transform: `translateY(${forecastTempOffsetY}px)`,
                    }}
                  >{formatTemp(hour.temperature)}</span>
                </div>
              );
            })}
          </div>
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

  // Weather data isn't reachable inside the Home Assistant panel, so this would
  // spin forever there. In live mode, render nothing when there's no weather to
  // show (loading, errored, or empty) rather than a stuck spinner; the editor
  // still shows it so it stays visible and selectable.
  const hasWeather = !!currentWeather || forecastData.length > 0 || hourlyData.length > 0;
  if (!isEditing && (isLoadingWidget || !!errorMsg || !hasWeather)) return null;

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
          !widget.transparentBackground && !widget.noBorder && (isEditing ? "" : "shadow-sm"),
          widget.noBorder
            ? 'border-transparent'
            : (isEditing ? "border-transparent" : "border-border") // Removed dashed from inner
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
