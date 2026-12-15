// Image widget: where its picture comes from, what to do when there is none,
// and the opacity-gradient mask. Pure (no React, no `@/` imports) so the
// widget, the properties panel and the unit tests share one set of rules.

import type { WidgetConfig } from '../types/dashboard';
import { readEntityPath, type ConditionEntity } from './conditions.ts';
import { getImageUrlFromAttribute, withLiveFrame } from './haImageUrl.ts';

type ImageEntity = ConditionEntity & { domain?: string; attributes?: Record<string, unknown> };

/** What the widget shows while it has no picture to show. */
export type MissingImageBehavior = 'nothing' | 'keep-last' | 'placeholder';
export const DEFAULT_MISSING_IMAGE_BEHAVIOR: MissingImageBehavior = 'nothing';

export const MISSING_IMAGE_OPTIONS: Array<{ value: MissingImageBehavior; label: string; hint: string }> = [
  { value: 'nothing', label: 'Show nothing', hint: 'The widget is transparent until a picture loads.' },
  { value: 'keep-last', label: 'Keep the last image', hint: 'The previous picture stays until a new one loads.' },
  { value: 'placeholder', label: 'Show a placeholder', hint: 'A muted panel with an image icon.' },
];

export function missingImageBehavior(widget: Pick<WidgetConfig, 'imageMissingBehavior'>): MissingImageBehavior {
  const v = widget.imageMissingBehavior;
  return v === 'keep-last' || v === 'placeholder' ? v : DEFAULT_MISSING_IMAGE_BEHAVIOR;
}

/**
 * A typed-in URL as something an <img> can load: full http(s) URLs as they
 * are, "/local/…" paths against the Home Assistant origin, and a bare
 * "host/path.png" as https. Anything else is not a URL.
 */
export function resolveStaticImageUrl(raw: string | undefined | null, httpBaseUrl: string | null): string | null {
  const url = (raw ?? '').trim();
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (url.startsWith('/')) return httpBaseUrl ? `${httpBaseUrl}${url}` : null;
  if (url.includes('.') && !/\s/.test(url)) return `https://${url}`;
  return null;
}

/**
 * The picture an entity holds at `path` ('state' or 'attributes.…'). Prefers
 * HA's proxied `entity_picture_local` over `entity_picture` so Music Assistant
 * artwork still loads, and live-tags `image.*` entities so each redraw is a
 * new URL.
 */
export function resolveEntityImageUrl(entity: ImageEntity | null | undefined, path: string | undefined, httpBaseUrl: string | null): string | null {
  if (!entity) return null;
  const p = path || 'state';
  let value = readEntityPath(entity, p);
  if (/entity_picture$/.test(p) && entity.attributes?.entity_picture_local) value = entity.attributes.entity_picture_local;
  return withLiveFrame(getImageUrlFromAttribute(value, httpBaseUrl), entity as { domain: string; state: string });
}

/**
 * The widget's fallback picture: another entity's attribute when a fallback
 * entity is set, else a static URL. Shown when the main source has no URL or
 * its picture fails to load.
 */
export function resolveFallbackImageUrl(
  widget: Pick<WidgetConfig, 'imageFallbackEntityId' | 'imageFallbackAttribute'>,
  entities: Record<string, ImageEntity>,
  httpBaseUrl: string | null,
): string | null {
  if (widget.imageFallbackEntityId) {
    return resolveEntityImageUrl(entities[widget.imageFallbackEntityId], widget.imageFallbackAttribute, httpBaseUrl);
  }
  return resolveStaticImageUrl(widget.imageFallbackAttribute, httpBaseUrl);
}

/**
 * Which picture to load: the main one unless it is missing or known to be
 * broken, then the fallback unless that is broken too.
 */
export function pickImageSource(
  primary: string | null,
  fallback: string | null,
  failed: ReadonlySet<string>,
): { url: string | null; usingFallback: boolean } {
  if (primary && !failed.has(primary)) return { url: primary, usingFallback: false };
  if (fallback && !failed.has(fallback)) return { url: fallback, usingFallback: true };
  return { url: null, usingFallback: false };
}

// ----- Opacity gradient -----

export type ImageGradientShape = 'linear' | 'radial';
export const DEFAULT_GRADIENT_DIRECTION = 'to right';
export const DEFAULT_GRADIENT_START = 50;      // % along the direction where the fade begins
export const DEFAULT_GRADIENT_END = 100;       // % where the fade reaches its end opacity
export const DEFAULT_GRADIENT_END_OPACITY = 0; // % opacity at the faded end

export const GRADIENT_DIRECTION_OPTIONS = [
  { value: 'to right', label: 'Left to Right' },
  { value: 'to left', label: 'Right to Left' },
  { value: 'to bottom', label: 'Top to Bottom' },
  { value: 'to top', label: 'Bottom to Top' },
  { value: 'to bottom right', label: 'Top-Left to Bottom-Right' },
  { value: 'to bottom left', label: 'Top-Right to Bottom-Left' },
];

const clampPct = (v: unknown, fallback: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(100, Math.max(0, n));
};

/**
 * The CSS mask for the image's opacity gradient, or null when it is off.
 * Opaque up to `imageGradientStart`, fading to `imageGradientEndOpacity` at
 * `imageGradientEnd`; linear along a direction or radial from the centre
 * (a vignette).
 */
export function imageGradientMask(widget: Pick<WidgetConfig,
  'imageGradientEnabled' | 'imageGradientDirection' | 'imageGradientShape' | 'imageGradientStart' | 'imageGradientEnd' | 'imageGradientEndOpacity'
>): string | null {
  if (!widget.imageGradientEnabled) return null;
  const start = clampPct(widget.imageGradientStart, DEFAULT_GRADIENT_START);
  const end = Math.max(start, clampPct(widget.imageGradientEnd, DEFAULT_GRADIENT_END));
  const endAlpha = clampPct(widget.imageGradientEndOpacity, DEFAULT_GRADIENT_END_OPACITY) / 100;
  const stops = `rgba(0,0,0,1) ${start}%, rgba(0,0,0,${endAlpha}) ${end}%`;
  if (widget.imageGradientShape === 'radial') return `radial-gradient(ellipse at center, ${stops})`;
  return `linear-gradient(${widget.imageGradientDirection || DEFAULT_GRADIENT_DIRECTION}, ${stops})`;
}

// ----- Position (focal point for cover / none / scale-down fits) -----

export const IMAGE_POSITION_OPTIONS = [
  { value: 'center', label: 'Centre' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'top left', label: 'Top left' },
  { value: 'top right', label: 'Top right' },
  { value: 'bottom left', label: 'Bottom left' },
  { value: 'bottom right', label: 'Bottom right' },
];
