// Values an entity does not report as an attribute but a card needs: where a
// track has got to right now (Home Assistant reports the position only when it
// changes, with the time it was read), and a weather entity's forecast (which
// has to be asked for). A widget reads them like any other value, by path:
//
//   live.media_position     seconds into the track, moving while it plays
//   live.media_remaining    seconds left
//   live.media_progress     0-100
//   live.media_duration     seconds
//   forecast.daily.1.temperature     the second day's high
//   forecast.daily.1.weekday         "Tue"
//   forecast.hourly.3.temperature    three entries on
//
// Pure: the hook useEntityExtras attaches the forecast and ticks the clock.

export interface ExtrasEntity {
  state?: unknown;
  attributes?: Record<string, unknown> | null;
}

export const isLivePath = (path?: string | null): boolean => !!path && path.startsWith('live.');
export const isForecastPath = (path?: string | null): boolean => !!path && path.startsWith('forecast.');
export const isExtrasPath = (path?: string | null): boolean => isLivePath(path) || isForecastPath(path);
export const forecastTypeOfPath = (path?: string | null): 'daily' | 'hourly' | null =>
  !path ? null : path.startsWith('forecast.daily') ? 'daily' : path.startsWith('forecast.hourly') ? 'hourly' : null;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export interface MediaLive {
  media_position: number | null;
  media_duration: number | null;
  media_remaining: number | null;
  media_progress: number | null;
}

/** Is the position moving on its own (so a widget showing it should tick)? */
export const isMediaAdvancing = (entity: ExtrasEntity | null | undefined): boolean =>
  !!entity && entity.state === 'playing' && typeof entity.attributes?.media_position_updated_at === 'string';

/** Where the track is at `nowMs`. */
export function mediaLive(entity: ExtrasEntity | null | undefined, nowMs: number): MediaLive {
  const a = entity?.attributes ?? {};
  const duration = num(a.media_duration);
  let position = num(a.media_position);
  if (position !== null && isMediaAdvancing(entity)) {
    const readAt = Date.parse(String(a.media_position_updated_at));
    if (Number.isFinite(readAt)) position += Math.max(0, (nowMs - readAt) / 1000);
  }
  if (position !== null) position = Math.max(0, duration !== null && duration > 0 ? Math.min(duration, position) : position);
  const known = position !== null && duration !== null && duration > 0;
  return {
    media_position: position === null ? null : Math.floor(position),
    media_duration: duration,
    media_remaining: known ? Math.ceil(duration! - position!) : null,
    media_progress: known ? Number(((position! / duration!) * 100).toFixed(2)) : null,
  };
}

export interface ForecastEntryLike { datetime?: string; [key: string]: unknown }

const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * Forecast entries with the words a card needs beside the numbers: `weekday`
 * ("Tue"), `weekday_long`, `day` ("Today", "Tomorrow", then the weekday) and,
 * for hourly entries, `time` ("3 PM").
 */
export function labelForecast<E extends ForecastEntryLike>(entries: E[] | null | undefined, nowMs: number, locale?: string): Array<E & { weekday?: string; weekday_long?: string; day?: string; time?: string }> {
  const today = new Date(nowMs);
  const tomorrow = new Date(nowMs + 86_400_000);
  return (entries ?? []).map(entry => {
    const at = entry.datetime ? new Date(entry.datetime) : null;
    if (!at || Number.isNaN(at.getTime())) return entry;
    const weekday = at.toLocaleDateString(locale, { weekday: 'short' });
    return {
      ...entry,
      weekday,
      weekday_long: at.toLocaleDateString(locale, { weekday: 'long' }),
      day: sameDay(at, today) ? 'Today' : sameDay(at, tomorrow) ? 'Tomorrow' : weekday,
      time: at.toLocaleTimeString(locale, { hour: 'numeric' }),
    };
  });
}

export interface EntityExtras {
  live?: MediaLive;
  forecast?: { daily?: ForecastEntryLike[]; hourly?: ForecastEntryLike[] };
}

/** Read a `live.` or `forecast.` path. Extras a widget attached win; a live
 * path with none attached is worked out for this moment. */
export function readExtrasPath(entity: (ExtrasEntity & EntityExtras) | null | undefined, path: string): unknown {
  if (!entity) return undefined;
  const root: Record<string, unknown> = { live: entity.live ?? (isLivePath(path) ? mediaLive(entity, Date.now()) : undefined), forecast: entity.forecast };
  return path.split('.').reduce<unknown>((acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined), root);
}

export interface ExtrasOption { value: string; label: string; detail: string }

const DAILY_FIELDS: Array<[string, string]> = [
  ['day', 'Day (Today, Tomorrow, Wed)'], ['weekday', 'Weekday'], ['condition', 'Condition'], ['temperature', 'High'], ['templow', 'Low'],
  ['precipitation_probability', 'Chance of rain'], ['precipitation', 'Rain amount'], ['wind_speed', 'Wind speed'], ['humidity', 'Humidity'],
];
const HOURLY_FIELDS: Array<[string, string]> = [
  ['time', 'Time'], ['condition', 'Condition'], ['temperature', 'Temperature'], ['precipitation_probability', 'Chance of rain'],
];
export const FORECAST_DAYS = 7;
export const FORECAST_HOURS = 8;

/** The extra values an entity offers, for a value-source picker. */
export function extrasOptions(entity: (ExtrasEntity & EntityExtras & { domain?: string; entity_id?: string; id?: string }) | null | undefined): ExtrasOption[] {
  if (!entity) return [];
  const domain = entity.domain || (entity.entity_id ?? entity.id ?? '').split('.')[0];
  const shown = (path: string): string => {
    const v = readExtrasPath(entity, path);
    return v === null || v === undefined ? '' : String(v);
  };
  if (domain === 'media_player') {
    return [
      { value: 'live.media_progress', label: 'Track progress (%, live)', detail: shown('live.media_progress') },
      { value: 'live.media_position', label: 'Track position (seconds, live)', detail: shown('live.media_position') },
      { value: 'live.media_remaining', label: 'Track time left (seconds, live)', detail: shown('live.media_remaining') },
    ];
  }
  if (domain === 'weather') {
    const out: ExtrasOption[] = [];
    for (let i = 0; i < FORECAST_DAYS; i++) {
      for (const [key, label] of DAILY_FIELDS) out.push({ value: `forecast.daily.${i}.${key}`, label: `Forecast day ${i + 1} › ${label}`, detail: shown(`forecast.daily.${i}.${key}`) });
    }
    for (let i = 0; i < FORECAST_HOURS; i++) {
      for (const [key, label] of HOURLY_FIELDS) out.push({ value: `forecast.hourly.${i}.${key}`, label: `Forecast hour ${i + 1} › ${label}`, detail: shown(`forecast.hourly.${i}.${key}`) });
    }
    return out;
  }
  return [];
}

/** "3:07", "1:02:45": a length of time the way a player shows it. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const body = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  return ms < 0 ? `-${body}` : body;
}
