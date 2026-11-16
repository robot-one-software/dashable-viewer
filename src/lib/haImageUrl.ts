// Image URLs that come from Home Assistant entities.
//
// Shared by the Image widget and the Button widget's image face. Two concerns
// live here:
//
//  1. Turning an attribute value (absolute URL or HA-relative "/api/..." path)
//     into something an <img> can load, given the connection's HTTP origin.
//  2. Keeping `image.*` entities live. HA serves them at
//     `/api/image_proxy/<entity_id>?token=…` and only rotates the token every
//     few minutes, so the URL alone does not change when the picture does. The
//     entity's *state* is the timestamp of the last redraw, so appending it
//     gives every frame a distinct URL — the same trick HA's own picture cards
//     use. Companion button faces redraw several times a second this way.

import type { DisplayEntity } from '@/types/home-assistant';

export const LIVE_FRAME_PARAM = 'state';

/** `ws(s)://host/api/websocket` (or an http(s) origin) → `http(s)://host`. */
export function getHttpBaseUrl(wsUrl: string | null | undefined): string | null {
  if (!wsUrl) return null;
  if (wsUrl.startsWith('http://') || wsUrl.startsWith('https://')) {
    if (wsUrl.endsWith('/api/websocket')) return wsUrl.substring(0, wsUrl.length - '/api/websocket'.length);
    return wsUrl;
  }
  let httpUrl = wsUrl.replace(/^ws(s?):\/\//, 'http$1://');
  if (httpUrl.endsWith('/api/websocket')) httpUrl = httpUrl.substring(0, httpUrl.length - '/api/websocket'.length);
  return httpUrl;
}

/** An attribute value as a loadable URL, or null when it is not one. */
export function getImageUrlFromAttribute(attributeValue: unknown, httpBaseUrl: string | null): string | null {
  if (typeof attributeValue !== 'string' || !attributeValue) return null;
  if (attributeValue.startsWith('http://') || attributeValue.startsWith('https://')) return attributeValue;
  if (httpBaseUrl && attributeValue.startsWith('/')) return `${httpBaseUrl}${attributeValue}`;
  return null;
}

/** Entities whose picture changes without their picture URL changing. */
export function isLiveFrameEntity(entity: Pick<DisplayEntity, 'domain'> | null | undefined): boolean {
  return entity?.domain === 'image';
}

/**
 * For a live-frame entity, tag the URL with the entity's state so a redraw is
 * a new URL. Any other entity's URL is returned untouched.
 */
export function withLiveFrame(
  url: string | null,
  entity: Pick<DisplayEntity, 'domain' | 'state'> | null | undefined,
): string | null {
  if (!url || !isLiveFrameEntity(entity)) return url;
  const state = entity?.state;
  if (!state || state === 'unknown' || state === 'unavailable') return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${LIVE_FRAME_PARAM}=${encodeURIComponent(state)}`;
}

/**
 * The URL without its live-frame tag. Two URLs with the same base are frames
 * of the same picture: swap the pixels in place rather than cross-fading.
 */
export function liveFrameBase(url: string | null): string | null {
  if (!url) return url;
  return url.replace(new RegExp(`([?&])${LIVE_FRAME_PARAM}=[^&]*(&|$)`), (_match, lead: string, trail: string) =>
    trail ? lead : '',
  );
}

/** True when both URLs are frames of the same live picture. */
export function isSameLivePicture(a: string | null, b: string | null): boolean {
  if (!a || !b || a === b) return false;
  const baseA = liveFrameBase(a);
  return baseA !== a && baseA === liveFrameBase(b);
}

/** The picture URL of a Home Assistant entity, live-tagged when it needs to be. */
export function entityPictureUrl(entity: DisplayEntity | null | undefined, httpBaseUrl: string | null): string | null {
  if (!entity) return null;
  return withLiveFrame(getImageUrlFromAttribute(entity.attributes?.entity_picture, httpBaseUrl), entity);
}
