import type { DisplayEntity } from '@/types/home-assistant';
import type { HaForecastEntry } from '@/stores/haForecastStore';

// Bridges Home Assistant weather data into the shapes the weather widgets
// already render: HA condition strings → WMO weathercodes (the icon system's
// native keys, same codes open-meteo uses), and °F entities normalized to °C
// (widgets convert to the display unit themselves).

/** HA weather condition → WMO weathercode (open-meteo compatible). */
const HA_CONDITION_TO_WMO: Record<string, number> = {
  'sunny': 0,
  'clear-night': 0,
  'partlycloudy': 2,
  'cloudy': 3,
  'fog': 45,
  'rainy': 61,
  'pouring': 65,
  'lightning': 95,
  'lightning-rainy': 95,
  'hail': 96,
  'snowy': 71,
  'snowy-rainy': 66,
  'windy': 2,
  'windy-variant': 3,
  'exceptional': 0,
};

export const haConditionToWmo = (condition?: string): number =>
  HA_CONDITION_TO_WMO[condition || ''] ?? 3;

export const isNightCondition = (condition?: string): boolean => condition === 'clear-night';

/** Convert a temperature in the entity's unit to celsius. */
export const toCelsius = (value: number, unit?: string): number =>
  unit === '°F' ? (value - 32) * 5 / 9 : value;

/** The shape the forecast widgets consume (see ProcessedForecastDay). */
export interface HaProcessedDay {
  datetime: string;
  weathercode: number;
  conditionText: string;
  highTemp: number;
  lowTemp: number;
  avgTemp: number;
  precipitation_probability?: number;
  isDay: number;
}

/** Map an HA daily forecast into the widgets' processed-day shape (°C). */
export const processHaDailyForecast = (
  forecast: HaForecastEntry[] | null,
  numDays: number,
  tempUnit?: string,
): HaProcessedDay[] => {
  if (!forecast?.length) return [];
  return forecast.slice(0, numDays).map((f) => {
    const high = toCelsius(Number(f.temperature ?? 0), tempUnit);
    const low = f.templow !== undefined ? toCelsius(Number(f.templow), tempUnit) : high;
    return {
      datetime: f.datetime,
      weathercode: haConditionToWmo(f.condition),
      conditionText: f.condition || 'N/A',
      highTemp: high,
      lowTemp: low,
      avgTemp: (high + low) / 2,
      precipitation_probability: typeof f.precipitation_probability === 'number' ? f.precipitation_probability : undefined,
      isDay: isNightCondition(f.condition) ? 0 : 1,
    };
  });
};

/** Current conditions straight off the weather entity's state + attributes (°C). */
export const haCurrentConditions = (entity?: DisplayEntity | null) => {
  if (!entity) return null;
  const a = entity.attributes || {};
  const unit = a.temperature_unit as string | undefined;
  return {
    condition: entity.state,
    weathercode: haConditionToWmo(entity.state),
    isDay: isNightCondition(entity.state) ? 0 : 1,
    temperature: typeof a.temperature === 'number' ? toCelsius(a.temperature, unit) : null,
    humidity: typeof a.humidity === 'number' ? a.humidity : null,
    windSpeed: typeof a.wind_speed === 'number' ? a.wind_speed : null,
    uvIndex: typeof a.uv_index === 'number' ? a.uv_index : null,
    pressure: typeof a.pressure === 'number' ? a.pressure : null,
  };
};
