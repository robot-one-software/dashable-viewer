
'use client';

import { FC, useMemo } from 'react';
import {
  Sun, Moon, CloudSun, CloudMoon, Cloud, CloudFog, CloudLightning,
  CloudRain, CloudRainWind, CloudSnow, CloudDrizzle, Wind, AlertTriangle, HelpCircle, ThermometerSnowflake
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface BybasWeatherIconProps {
  wmoCode: number;
  isDay: number; // 1 for day, 0 for night
  className?: string;
  size?: number;
  color?: string;
  title?: string;
  style?: React.CSSProperties;
}

export const wmoToLucideIconMap: Record<number, { day: LucideIcon; night: LucideIcon, description: string }> = {
  0: { day: Sun, night: Moon, description: 'Clear sky' },
  1: { day: CloudSun, night: CloudMoon, description: 'Mainly clear' },
  2: { day: CloudSun, night: CloudMoon, description: 'Partly cloudy' },
  3: { day: Cloud, night: Cloud, description: 'Overcast' },
  45: { day: CloudFog, night: CloudFog, description: 'Fog' },
  48: { day: CloudFog, night: CloudFog, description: 'Depositing rime fog' },
  51: { day: CloudDrizzle, night: CloudDrizzle, description: 'Light drizzle' },
  53: { day: CloudDrizzle, night: CloudDrizzle, description: 'Moderate drizzle' },
  55: { day: CloudDrizzle, night: CloudDrizzle, description: 'Dense drizzle' },
  56: { day: ThermometerSnowflake, night: ThermometerSnowflake, description: 'Light freezing drizzle' },
  57: { day: ThermometerSnowflake, night: ThermometerSnowflake, description: 'Dense freezing drizzle' },
  61: { day: CloudRain, night: CloudRain, description: 'Slight rain' },
  63: { day: CloudRain, night: CloudRain, description: 'Moderate rain' },
  65: { day: CloudRainWind, night: CloudRainWind, description: 'Heavy rain' },
  66: { day: ThermometerSnowflake, night: ThermometerSnowflake, description: 'Light freezing rain' },
  67: { day: ThermometerSnowflake, night: ThermometerSnowflake, description: 'Heavy freezing rain' },
  71: { day: CloudSnow, night: CloudSnow, description: 'Slight snow fall' },
  73: { day: CloudSnow, night: CloudSnow, description: 'Moderate snow fall' },
  75: { day: CloudSnow, night: CloudSnow, description: 'Heavy snow fall' },
  77: { day: CloudSnow, night: CloudSnow, description: 'Snow grains' },
  80: { day: CloudRain, night: CloudRain, description: 'Slight rain showers' },
  81: { day: CloudRain, night: CloudRain, description: 'Moderate rain showers' },
  82: { day: CloudRainWind, night: CloudRainWind, description: 'Violent rain showers' },
  85: { day: CloudSnow, night: CloudSnow, description: 'Slight snow showers' },
  86: { day: CloudSnow, night: CloudSnow, description: 'Heavy snow showers' },
  95: { day: CloudLightning, night: CloudLightning, description: 'Thunderstorm' },
  96: { day: CloudLightning, night: CloudLightning, description: 'Thunderstorm with slight hail' },
  99: { day: CloudLightning, night: CloudLightning, description: 'Thunderstorm with heavy hail' },
};

export const BybasWeatherIcon: FC<BybasWeatherIconProps> = ({
  wmoCode,
  isDay,
  ...props
}) => {
  const IconComponent = useMemo(() => {
    const icons = wmoToLucideIconMap[wmoCode];
    if (!icons) return HelpCircle; // Fallback icon

    return isDay === 1 ? icons.day : icons.night;
  }, [wmoCode, isDay]);

  return <IconComponent {...props} />;
};

export const getWeatherDescriptionForWmoCode = (wmoCode: number): string => {
  const details = wmoToLucideIconMap[wmoCode];
  return details ? details.description : 'Unknown';
};
