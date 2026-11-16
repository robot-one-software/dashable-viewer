import { create } from 'zustand';
import { useEffect, useState } from 'react';

// Home Assistant weather forecasts (the `forecast` entity attribute was removed
// in HA 2024.3; forecasts now come from the weather.get_forecasts service).
// Each environment configures a transport once — the app canvases use
// callServiceOnInstance with return_response, the HA panel uses its hass
// connection — and widgets consume the useHaForecast hook, so weather widgets
// render identically in the editor, kiosk and panel.

export type HaForecastType = 'daily' | 'hourly';

export interface HaForecastEntry {
  datetime: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  humidity?: number;
  precipitation?: number;
  precipitation_probability?: number;
  uv_index?: number;
  wind_speed?: number;
  wind_bearing?: number;
  cloud_coverage?: number;
  is_daytime?: boolean;
  [key: string]: unknown;
}

type Fetcher = (entityId: string, type: HaForecastType) => Promise<HaForecastEntry[] | null>;

interface CacheEntry {
  at: number;
  forecast: HaForecastEntry[] | null; // null = fetch failed (retry after TTL)
}

interface HaForecastState {
  fetcher: Fetcher | null;
  cache: Map<string, CacheEntry>;
  configureFetcher: (fn: Fetcher | null) => void;
  /** Fetch (with TTL cache + in-flight dedupe); returns null when unavailable. */
  getForecast: (entityId: string, type: HaForecastType, force?: boolean) => Promise<HaForecastEntry[] | null>;
}

const TTL_MS = 30 * 60 * 1000; // forecasts change slowly; HA integrations update ~hourly
const FAIL_RETRY_MS = 20 * 1000; // a null result (no connection yet / fetch failed) retries quickly
const inFlight = new Map<string, Promise<HaForecastEntry[] | null>>();

export const useHaForecastStore = create<HaForecastState>((set, get) => ({
  fetcher: null,
  cache: new Map(),
  configureFetcher: (fn) => set({ fetcher: fn }),
  getForecast: async (entityId, type, force = false) => {
    const key = `${entityId}|${type}`;
    const cached = get().cache.get(key);
    // Successful results live for the full TTL; failures (null) go stale fast
    // so an early no-connection page load doesn't blank weather for 30 min.
    const ttl = cached?.forecast === null ? FAIL_RETRY_MS : TTL_MS;
    if (!force && cached && Date.now() - cached.at < ttl) return cached.forecast;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const fetcher = get().fetcher;
    if (!fetcher) return cached?.forecast ?? null;
    const p = fetcher(entityId, type)
      .catch(() => null)
      .then((forecast) => {
        inFlight.delete(key);
        const cache = new Map(get().cache);
        cache.set(key, { at: Date.now(), forecast });
        set({ cache });
        return forecast;
      });
    inFlight.set(key, p);
    return p;
  },
}));

/** Widget hook: the entity's forecast (cached, refreshed every 30 min). */
export const useHaForecast = (
  entityId: string | undefined,
  type: HaForecastType,
): { forecast: HaForecastEntry[] | null; loading: boolean } => {
  const fetcherReady = useHaForecastStore(s => !!s.fetcher);
  const cached = useHaForecastStore(s => (entityId ? s.cache.get(`${entityId}|${type}`) : undefined));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!entityId || !fetcherReady) return;
    let alive = true;
    const run = async () => {
      setLoading(true);
      await useHaForecastStore.getState().getForecast(entityId, type);
      if (alive) setLoading(false);
    };
    run();
    const t = setInterval(() => { useHaForecastStore.getState().getForecast(entityId, type, true); }, TTL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [entityId, type, fetcherReady]);

  // While the last fetch failed (e.g. page loaded before the HA connection was
  // up), poll on the short retry interval until data arrives.
  useEffect(() => {
    if (!entityId || !fetcherReady) return;
    if (!cached || cached.forecast !== null) return;
    const t = setTimeout(() => { useHaForecastStore.getState().getForecast(entityId, type); }, FAIL_RETRY_MS + 500);
    return () => clearTimeout(t);
  }, [entityId, type, fetcherReady, cached]);

  return { forecast: cached?.forecast ?? null, loading: loading && !cached };
};
