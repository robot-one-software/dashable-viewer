

'use client';

import type React from 'react';
import { useState, useEffect, useCallback, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { runWidgetTargetAction, runActionSequence, runStepValueAction } from '@/lib/widgetActions';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { format } from 'date-fns';
import { toDate } from 'date-fns-tz';
import { AlertTriangle, HelpCircle, Loader2, GripVertical, Thermometer, Droplets, ThermometerSun, ChevronUp, ChevronDown, Wind } from 'lucide-react';
import { useWeatherStore } from '@/stores/weatherStore';
import { useHaForecast } from '@/stores/haForecastStore';
import { processHaDailyForecast, haCurrentConditions } from '@/lib/haWeather';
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
interface ProcessedCurrentWeather {
  temperature?: number;
  weathercode?: number;
  conditionText?: string;
  isDay?: number;
}

interface CurrentWeatherIconWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onInitiateNavigation?: (href: string) => void;
}

const DEFAULTS = {
  SHOW_ICON: true,
  SHOW_DESCRIPTION: false,
  DESC_FONT_FAMILY: 'Inter',
  DESC_FONT_WEIGHT: '400',
  DESC_FONT_SIZE_PX: 10,
  DESC_TEXT_COLOR: 'hsl(var(--muted-foreground))',
  FORECAST_DAY_OFFSET: 0,
  SHOW_DATA_POINT_ICONS: true,
  SHOW_CURRENT_TEMP: true,
  ICON_SIZE: 64,
  ICON_OFFSET_X: 0,
  ICON_OFFSET_Y: 0,
  TEXT_OFFSET_X: 0,
  TEXT_OFFSET_Y: 0,
};

const processFullForecastData = (
  data: ForecastApiResponseData | null,
  numDays: number,
): { current: ProcessedCurrentWeather | null, forecast: ProcessedForecastDay[] } => {
  if (!data) return { current: null, forecast: [] };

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

  return { current, forecast };
};

export const CurrentWeatherIconWidget: React.FC<CurrentWeatherIconWidgetProps> = ({ widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation }) => {
  const [weathercode, setWeathercode] = useState<number | null>(null);
  const [weatherDescription, setWeatherDescription] = useState<string>('');
  const [isDay, setIsDay] = useState<number | null>(null);
  const [highTemp, setHighTemp] = useState<number | null>(null);
  const [lowTemp, setLowTemp] = useState<number | null>(null);
  const [apparentHigh, setApparentHigh] = useState<number | null>(null);
  const [apparentLow, setApparentLow] = useState<number | null>(null);
  const [precipitation, setPrecipitation] = useState<number | null>(null);
  const [windSpeed, setWindSpeed] = useState<number | null>(null);
  const [currentTemp, setCurrentTemp] = useState<number | null>(null);


  const [isLoadingWidget, setIsLoadingWidget] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    userWeatherSettings,
    fetchedWeatherData,
    isLoadingData: isLoadingLocationData,
    isLoadingSettings,
    fetchWeatherDataForLocation
  } = useWeatherStore();

  const {
    weatherLocationId,
    weatherIconSetId,
    forecastDayOffset = DEFAULTS.FORECAST_DAY_OFFSET,
    showIcon = DEFAULTS.SHOW_ICON,
    showDescription = DEFAULTS.SHOW_DESCRIPTION,
    descriptionFontFamily = DEFAULTS.DESC_FONT_FAMILY,
    descriptionFontSize = DEFAULTS.DESC_FONT_SIZE_PX,
    descriptionFontWeight = DEFAULTS.DESC_FONT_WEIGHT,
    descriptionTextColor = DEFAULTS.DESC_TEXT_COLOR,
    temperatureUnit = 'celsius',
    showCurrentTemp = DEFAULTS.SHOW_CURRENT_TEMP,
    showHighTemp = false,
    showLowTemp = false,
    showApparentTemp = false,
    showPrecipitation = false,
    showWind = false,
    showDataPointIcons = DEFAULTS.SHOW_DATA_POINT_ICONS,
    iconSize = DEFAULTS.ICON_SIZE,
    iconOffsetX = DEFAULTS.ICON_OFFSET_X,
    iconOffsetY = DEFAULTS.ICON_OFFSET_Y,
    textOffsetX = DEFAULTS.TEXT_OFFSET_X,
    textOffsetY = DEFAULTS.TEXT_OFFSET_Y,
  } = widget;

  const iconSet = useMemo(() => {
    // Fall back to the copy embedded in the widget config — the HA panel has
    // no Dashable user settings, so custom icon sets render from the embed.
    return userWeatherSettings?.weatherIconSets?.find(s => s.id === weatherIconSetId)
      ?? (widget.weatherIconSetData?.id === weatherIconSetId ? widget.weatherIconSetData : undefined);
  }, [userWeatherSettings, weatherIconSetId, widget.weatherIconSetData]);

  // --- Home Assistant weather source (works in the app AND the HA panel) ---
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
    for (const rec of entitiesByConnection.values()) { if (rec[haEntityId]) return rec[haEntityId]; }
    return null;
  }, [haEntityId, widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  useEffect(() => {
    if (isHaSource) {
      if (!haEntityId) {
        setErrorMsg(isEditing && !isDimmed ? 'Select a weather entity.' : null);
        setIsLoadingWidget(false);
        return;
      }
      const unit = haWeatherEntity?.attributes?.temperature_unit as string | undefined;
      const days = processHaDailyForecast(haForecast, 16, unit);
      const rawDays = haForecast || [];
      setIsLoadingWidget(haLoading && !haForecast);
      if (forecastDayOffset === 0) {
        const cur = haCurrentConditions(haWeatherEntity);
        if (!cur) { setErrorMsg('Weather entity not found.'); return; }
        setWeathercode(cur.weathercode);
        setIsDay(cur.isDay);
        setWeatherDescription(getWeatherDescriptionForWmoCode(cur.weathercode));
        setCurrentTemp(cur.temperature);
        setWindSpeed(cur.windSpeed);
        setHighTemp(days[0]?.highTemp ?? null);
        setLowTemp(days[0]?.lowTemp ?? null);
        setPrecipitation(days[0]?.precipitation_probability ?? null);
        setApparentHigh(null); setApparentLow(null); // HA has no apparent temps
        setErrorMsg(null);
      } else if (days[forecastDayOffset - 1]) {
        const d = days[forecastDayOffset - 1];
        setWeathercode(d.weathercode);
        setIsDay(1);
        setWeatherDescription(getWeatherDescriptionForWmoCode(d.weathercode));
        setHighTemp(d.highTemp); setLowTemp(d.lowTemp);
        setPrecipitation(d.precipitation_probability ?? null);
        setWindSpeed(typeof rawDays[forecastDayOffset - 1]?.wind_speed === 'number' ? Number(rawDays[forecastDayOffset - 1].wind_speed) : null);
        setCurrentTemp(null); setApparentHigh(null); setApparentLow(null);
        setErrorMsg(null);
      } else if (!haLoading) {
        setErrorMsg(`Forecast for day +${forecastDayOffset} is not available from this entity.`);
      }
      return;
    }
    if (weatherLocationId) {
      if (isLoadingSettings) {
        setIsLoadingWidget(true);
        setErrorMsg("Loading weather configuration...");
        return;
      }

      const locationSetting = userWeatherSettings?.locations.find(l => l.id === weatherLocationId);
      if (locationSetting) {
        const locDataState = fetchedWeatherData[locationSetting.id];
        const locIsLoading = isLoadingLocationData[locationSetting.id] ?? false;

        setIsLoadingWidget(locIsLoading);
        setErrorMsg(null);

        if (locDataState?.data) {
          const data = locDataState.data;
          // Offset 0 is now "Current Weather"
          if (forecastDayOffset === 0 && data.current) {
            const { weathercode, is_day, temperature_2m, apparent_temperature, windspeed_10m } = data.current;
            setWeathercode(weathercode);
            setIsDay(is_day ?? 1);
            setWeatherDescription(getWeatherDescriptionForWmoCode(weathercode));
            setCurrentTemp(temperature_2m); // Set current temp
            setApparentHigh(apparent_temperature ?? data.daily?.apparent_temperature_max?.[0] ?? null);
            setWindSpeed(windspeed_10m ?? data.daily?.windspeed_10m_max?.[0] ?? null);
            setPrecipitation(data.daily?.precipitation_probability_max?.[0] ?? null);
            // High and Low are daily properties, so we set them from day 0 of daily forecast
            setHighTemp(data.daily?.temperature_2m_max?.[0] ?? null);
            setLowTemp(data.daily?.temperature_2m_min?.[0] ?? null);
            setApparentLow(data.daily?.apparent_temperature_min?.[0] ?? null);

          } else if (data.daily && forecastDayOffset > 0 && forecastDayOffset - 1 < data.daily.time.length) {
            const dayIndex = forecastDayOffset - 1; // Adjust index because 0 is now current
            const dayData = data.daily;
            setWeathercode(dayData.weathercode[dayIndex]);
            setIsDay(1); // Forecast is always "day"
            setWeatherDescription(getWeatherDescriptionForWmoCode(dayData.weathercode[dayIndex]));
            setHighTemp(dayData.temperature_2m_max[dayIndex]);
            setLowTemp(dayData.temperature_2m_min[dayIndex]);
            setApparentHigh(dayData.apparent_temperature_max?.[dayIndex] ?? null);
            setApparentLow(dayData.apparent_temperature_min?.[dayIndex] ?? null);
            setPrecipitation(dayData.precipitation_probability_max?.[dayIndex] ?? null);
            setWindSpeed(dayData.windspeed_10m_max?.[dayIndex] ?? null);
            setCurrentTemp(null); // Not applicable for forecast days
          } else {
            setErrorMsg(`Forecast for day +${forecastDayOffset - 1} is not available.`);
          }

          setErrorMsg(null);
        } else if (locDataState?.error) {
          setErrorMsg(`Error for ${locationSetting.customName}: ${locDataState.error}`);
        } else if (!locIsLoading && !locDataState?.data) {
          fetchWeatherDataForLocation(locationSetting);
          setIsLoadingWidget(true);
        }
      } else {
        setErrorMsg(`Location not found.`);
        setIsLoadingWidget(false);
      }
    } else {
      setErrorMsg(isEditing && !isDimmed ? "Set Location." : null);
      setIsLoadingWidget(false);
    }
  }, [
    isHaSource, haEntityId, haForecast, haLoading, haWeatherEntity,
    weatherLocationId, forecastDayOffset, userWeatherSettings,
    fetchedWeatherData, isLoadingLocationData, isLoadingSettings,
    fetchWeatherDataForLocation, isEditing, isDimmed
  ]);

  // Tap actions — same set as Image/Button (navigate, page, service call,
  // widget toggles, show/hide, flip).
  const { dashboardConfig, updateWidget: updateTargetWidget } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, { x: number; y: number; width: number; height: number }>>({});
  const handleActionClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (isEditing || !widget.buttonActionType) return;
    e.preventDefault();

    // Multi-action sequences (with waits) run through the shared async runner.
    if (widget.buttonActionType === 'multiAction') {
      runActionSequence(widget.id, widget.widgetActions, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
      return;
    }

    // Widget-targeting actions (show/hide/toggle, flip) share one helper.
    if (runWidgetTargetAction({ ...widget, actionType: widget.buttonActionType })) return;
    if (widget.buttonActionType === 'stepValue') {
      runStepValueAction(widget, { callService, defaultConnectionId: widget.haConnectionId || null });
      return;
    }

    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) targetUrl += '?fullscreen=true';
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      if (!widget.actionTargetWidgetId || !dashboardConfig?.widgets) return;
      const targetWidget = dashboardConfig.widgets.find(w => w.id === widget.actionTargetWidgetId);
      if (!targetWidget) return;
      const originalState = toggledWidgetOriginalStates[targetWidget.id];
      if (originalState) {
        updateTargetWidget(targetWidget.id, originalState);
        setToggledWidgetOriginalStates(prev => { const ns = { ...prev }; delete ns[targetWidget.id]; return ns; });
      } else {
        setToggledWidgetOriginalStates(prev => ({ ...prev, [targetWidget.id]: { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height } }));
        const toggledProps: Partial<WidgetConfig> = {};
        if (widget.actionToggledX !== undefined) toggledProps.x = widget.actionToggledX;
        if (widget.actionToggledY !== undefined) toggledProps.y = widget.actionToggledY;
        if (widget.actionToggledWidth !== undefined) toggledProps.width = widget.actionToggledWidth;
        if (widget.actionToggledHeight !== undefined) toggledProps.height = widget.actionToggledHeight;
        if (Object.keys(toggledProps).length > 0) updateTargetWidget(targetWidget.id, toggledProps);
      }
    } else if (widget.buttonActionType === 'serviceCall') {
      if (!callService || !widget.serviceDomain || !widget.serviceName) return;
      const connectionIdToUse = widget.haConnectionId || null;
      let parsedServiceData; if (widget.serviceData) { try { parsedServiceData = JSON.parse(widget.serviceData); } catch (err) { console.error('Invalid JSON in serviceData:', err); return; } }
      const target: HACallServiceMessage['target'] = {};
      const targetEntityForAction = widget.serviceTargetEntityId || widget.entityId;
      if (!parsedServiceData?.entity_id && targetEntityForAction) target.entity_id = targetEntityForAction;
      callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined).catch(err => console.error('Error calling service:', err));
    }
  }, [isEditing, widget, callService, onInitiateNavigation, dashboardConfig, updateTargetWidget, toggledWidgetOriginalStates]);

  const convertTemp = useCallback((celsius: number) => {
    return (celsius * 9 / 5) + 32;
  }, []);

  const renderTemp = (celsiusTemp: number | null) => {
    if (celsiusTemp === null) return '--';

    const c = celsiusTemp.toFixed(0);
    const f = convertTemp(celsiusTemp).toFixed(0);

    if (temperatureUnit === 'celsius') return `${c}°`;
    if (temperatureUnit === 'fahrenheit') return `${f}°`;
    if (temperatureUnit === 'both') return `${c}°C / ${f}°F`;

    return `${c}°`;
  };

  const renderPreviewContent = () => {
    if (isLoadingWidget) {
      return <div className="flex items-center justify-center h-full text-muted-foreground"><Loader2 className="w-1/3 h-1/3 animate-spin" /></div>;
    }
    if (errorMsg && (!isLoadingWidget || (isEditing && !isDimmed))) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive text-center p-1">
          <AlertTriangle className="w-1/3 h-1/3 mb-1" />
          <p className="text-xs leading-tight">{errorMsg}</p>
        </div>
      );
    }
    if (weathercode === null || isDay === null) {
      return <div className="flex items-center justify-center h-full text-muted-foreground"><HelpCircle className="w-1/3 h-1/3 opacity-50" /></div>;
    }

    const textStyle: React.CSSProperties = {
      fontFamily: descriptionFontFamily,
      fontSize: `${descriptionFontSize}px`,
      fontWeight: descriptionFontWeight,
      color: descriptionTextColor,
      lineHeight: 1.2,
    };

    const apparentTemp = forecastDayOffset === 0 && apparentHigh !== null ? apparentHigh :
      (apparentHigh !== null && apparentLow !== null ? (apparentHigh + apparentLow) / 2 : null);

    let iconUrl: string | null = null;
    if (iconSet?.mappings?.[weathercode]) {
      const mapping = iconSet.mappings[weathercode];
      iconUrl = (isDay === 1 ? mapping?.day : mapping?.night) || mapping?.day || mapping?.night || null;
    }

    return (
      <div className={cn("h-full w-full relative overflow-hidden", isEditing && isDimmed && "opacity-50")}>
        {showIcon && (
          <div
            className="absolute top-1/2 left-1/2"
            style={{
              width: `${iconSize}px`,
              height: `${iconSize}px`,
              transform: `translate(calc(-50% + ${iconOffsetX}px), calc(-50% + ${iconOffsetY}px))`
            }}
          >
            {iconUrl ? (
              <Image src={iconUrl} alt={weatherDescription || "Weather Icon"} width={iconSize} height={iconSize} onDragStart={(e) => e.preventDefault()} />
            ) : (
              <BybasWeatherIcon
                wmoCode={weathercode}
                isDay={isDay}
                className="w-full h-full"
              />
            )}
          </div>
        )}
        <div
          className="absolute top-1/2 left-1/2 flex-shrink-0 text-center w-full"
          style={{
            ...textStyle,
            transform: `translate(calc(-50% + ${textOffsetX}px), calc(-50% + ${textOffsetY}px))`
          }}
        >
          {showDescription && weatherDescription && <p className="truncate" title={weatherDescription}>{weatherDescription}</p>}
          <div className="flex justify-center items-center gap-x-2 gap-y-0.5 flex-wrap">
            {showCurrentTemp && currentTemp !== null && <span className="flex items-center" title="Current Temperature">{showDataPointIcons && <Thermometer size={descriptionFontSize * 1.1} />}{renderTemp(currentTemp)}</span>}
            {showHighTemp && highTemp !== null && <span className="flex items-center" title="High Temperature">{showDataPointIcons && <ChevronUp size={descriptionFontSize * 1.1} />}{renderTemp(highTemp)}</span>}
            {showLowTemp && lowTemp !== null && <span className="flex items-center" title="Low Temperature">{showDataPointIcons && <ChevronDown size={descriptionFontSize * 1.1} />}{renderTemp(lowTemp)}</span>}
            {showApparentTemp && <span className="flex items-center" title="Feels Like">{showDataPointIcons && <ThermometerSun size={descriptionFontSize * 0.9} className="mr-0.5" />}{renderTemp(apparentTemp)}</span>}
            {showPrecipitation && precipitation !== null && <span className="flex items-center" title="Precipitation Chance">{showDataPointIcons && <Droplets size={descriptionFontSize * 0.9} className="mr-0.5" />}{precipitation}%</span>}
            {showWind && windSpeed !== null && <span className="flex items-center" title="Wind Speed">{showDataPointIcons && <Wind size={descriptionFontSize * 0.9} className="mr-0.5" />}{windSpeed.toFixed(1)}m/s</span>}
          </div>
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

  // Weather data comes from the user's Dashable weather settings + provider,
  // which aren't reachable inside the Home Assistant panel — so it would spin
  // forever there. In live mode, if there's no real weather to show (still
  // loading, errored, or no data), render nothing instead of a stuck spinner.
  // The editor still shows it so it stays visible and selectable.
  const hasWeather = weathercode !== null && isDay !== null && !errorMsg && !isLoadingWidget;
  if (!isEditing && !hasWeather) return null;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing && widget.buttonActionType ? handleActionClick : undefined}
      className={cn(
        "absolute group/widget", // Removed overflow-hidden and rounded-lg from outer
        !isEditing && widget.buttonActionType && "cursor-pointer",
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
