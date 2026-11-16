// Offline image cache (panel side).
//
// After a dashboard is unsealed we collect the internet image URLs it
// references, ask the integration to mirror them locally
// (dashable/cache_images), and rewrite the config to the local same-origin
// paths (/dashable_files/images/<file>). Images then render offline and are
// same-origin — which also keeps canvas-based effects (chroma key) untainted.
//
// Fail-soft everywhere: if the command is missing (older integration), the
// network is down, or a download failed server-side, unmapped URLs keep their
// original value and render exactly as before.

import type { DashboardConfig, WidgetConfig } from '@/types/dashboard';
import type { HassLike } from './hass';

/** Absolute form we hand the integration; null = not an internet image. */
const normalizeUrl = (value: string): string | null => {
  const raw = value.trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  // The image widget treats bare "domain/path.png" as https:// — mirror that.
  if (!raw.startsWith('/') && !raw.startsWith('data:') && raw.includes('.')) return `https://${raw}`;
  return null; // HA-relative paths are already same-origin in the panel
};

/** The image-widget fields that can hold a static internet image URL. */
const eachImageUrlField = (
  widgets: WidgetConfig[],
  visit: (holder: Record<string, any>, field: string) => void,
): void => {
  for (const w of widgets) {
    if (w.type !== 'image-widget') continue;
    if (!w.entityId && w.imageAttribute) visit(w as any, 'imageAttribute');
    for (const c of w.conditionalStylingConfigs || []) {
      if (c.overrideImageUrlOrAttribute && (c.overrideImageSourceType || 'url') === 'url') {
        visit(c as any, 'overrideImageUrlOrAttribute');
      }
    }
  }
};

/**
 * Mirror the dashboard's internet images via the integration and return a
 * config whose image URLs point at the local cache. Returns the input
 * unchanged when there is nothing to do or anything fails.
 */
export const applyImageCache = async (
  config: DashboardConfig,
  hass: HassLike | undefined,
  refresh = false,
): Promise<DashboardConfig> => {
  if (!hass?.callWS || !Array.isArray(config.widgets)) return config;

  const wanted = new Set<string>();
  eachImageUrlField(config.widgets, (holder, field) => {
    const normalized = normalizeUrl(String(holder[field]));
    if (normalized) wanted.add(normalized);
  });
  if (wanted.size === 0) return config;

  let mapping: Record<string, string>;
  try {
    const res = await hass.callWS<{ images: Record<string, string> }>({
      type: 'dashable/cache_images',
      urls: Array.from(wanted),
      refresh,
    });
    mapping = res?.images || {};
  } catch {
    return config; // older integration or command failure — render as-is
  }
  if (Object.keys(mapping).length === 0) return config;

  const clone: DashboardConfig = JSON.parse(JSON.stringify(config));
  eachImageUrlField(clone.widgets, (holder, field) => {
    const normalized = normalizeUrl(String(holder[field]));
    if (normalized && mapping[normalized]) holder[field] = mapping[normalized];
  });
  return clone;
};
