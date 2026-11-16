'use client';

// Encrypted local cache of cloud-mode HA access tokens, so dashboards can
// connect to Home Assistant even when Dashable's token API is unreachable
// (offline mode / backend outage). Online connects still fetch fresh from the
// API first — the cache is a fallback, so server-side revocation takes effect
// the next time the device is online.

import { secureGetItem, secureSetItem, secureRemoveByPrefix, secureRemoveItem } from './secureLocalStore';

const CACHE_PREFIX = 'haTokenCache:';

export const cacheHaToken = (connectionId: string, token: string): void => {
  if (!connectionId || !token) return;
  secureSetItem(`${CACHE_PREFIX}${connectionId}`, token).catch(() => {});
};

export const getCachedHaToken = (connectionId: string): Promise<string | null> =>
  secureGetItem(`${CACHE_PREFIX}${connectionId}`);

export const removeCachedHaToken = (connectionId: string): void =>
  secureRemoveItem(`${CACHE_PREFIX}${connectionId}`);

/** Wipe every cached token — called on sign-out. */
export const clearAllCachedHaTokens = (): void => secureRemoveByPrefix(CACHE_PREFIX);

/**
 * Cloud-mode token fetch with offline fallback: try Dashable's decrypt API
 * first (and refresh the cache), fall back to the encrypted local cache when
 * the API is unreachable. Returns null only if both fail.
 *
 * When the user has pressed "Disconnect from Dashable" (or the browser is
 * offline) the order flips: cache first, no API call — keeping the promise
 * that no Dashable traffic happens in that state.
 */
export const fetchCloudHaTokenWithCache = async (
  connectionId: string,
  idToken: string | null,
): Promise<string | null> => {
  try {
    const { isDashableOffline } = await import('@/stores/connectivityStore');
    if (isDashableOffline()) {
      const cached = await getCachedHaToken(connectionId).catch(() => null);
      if (cached) return cached;
      // No cache — fall through to the API attempt as a last resort.
    }
  } catch { /* connectivity store unavailable (SSR) — proceed online */ }
  try {
    if (!idToken) throw new Error('Not authenticated');
    const res = await fetch(`/api/connections/get-decrypted-token?id=${connectionId}&type=ha`, {
      headers: { 'Authorization': `Bearer ${idToken}` },
    });
    if (!res.ok) throw new Error(`Token API responded ${res.status}`);
    const data = await res.json();
    if (!data.token) throw new Error(data.error || 'No token in response');
    cacheHaToken(connectionId, data.token);
    return data.token;
  } catch (err) {
    const cached = await getCachedHaToken(connectionId).catch(() => null);
    if (cached) {
      console.warn(`[HA] Token API unreachable for ${connectionId}; using cached token.`, err);
      return cached;
    }
    return null;
  }
};
