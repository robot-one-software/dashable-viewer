'use client';

// Attaches the values an entity does not report as attributes (a track's live
// position, a weather entity's forecast) so a widget can read them by path like
// anything else. Costs nothing unless one of the widget's paths asks for them.

import { useMemo } from 'react';
import { useNow } from '@/hooks/useNow';
import { useHaForecast } from '@/stores/haForecastStore';
import { forecastTypeOfPath, isLivePath, isMediaAdvancing, labelForecast, mediaLive, type EntityExtras, type ExtrasEntity } from '@/lib/entityExtras';

export function useEntityExtras<E extends ExtrasEntity>(
  entity: E | null | undefined,
  entityId: string | undefined,
  ...paths: Array<string | undefined | null>
): (E & EntityExtras) | null {
  const wantsDaily = paths.some(p => forecastTypeOfPath(p) === 'daily');
  const wantsHourly = paths.some(p => forecastTypeOfPath(p) === 'hourly');
  const wantsLive = paths.some(isLivePath);
  const { forecast: daily } = useHaForecast(wantsDaily ? entityId : undefined, 'daily');
  const { forecast: hourly } = useHaForecast(wantsHourly ? entityId : undefined, 'hourly');
  const now = useNow(wantsLive && isMediaAdvancing(entity) ? 1000 : null);

  return useMemo(() => {
    if (!entity) return null;
    if (!wantsDaily && !wantsHourly && !wantsLive) return entity;
    return {
      ...entity,
      ...(wantsLive ? { live: mediaLive(entity, now) } : {}),
      ...(wantsDaily || wantsHourly ? { forecast: { daily: labelForecast(daily, now), hourly: labelForecast(hourly, now) } } : {}),
    };
  }, [entity, wantsDaily, wantsHourly, wantsLive, daily, hourly, now]);
}
