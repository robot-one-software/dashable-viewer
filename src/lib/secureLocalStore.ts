'use client';

// Encrypted-at-rest storage for sensitive values (HA access tokens).
//
// Threat model: casual/at-rest disk access. Values are AES-GCM ciphertext in
// localStorage; the 256-bit key is generated once per device via WebCrypto as
// a NON-EXTRACTABLE CryptoKey persisted in IndexedDB — the raw key bytes are
// never exposed to JavaScript (ours or an attacker's), the browser only
// performs operations with it, and only for this origin. This defeats reading
// tokens out of the browser profile with a file scan or DevTools glance. It is
// deliberately NOT a defense against malware running in the user's session or
// theft of the entire browser profile — no unattended-boot design can be.

const DB_NAME = 'dashable-secure';
const DB_STORE = 'keys';
const DEVICE_KEY_ID = 'device-key-v1';
const ENC_PREFIX = 'enc1:'; // versioned so we can rotate the format later

const hasCrypto = () =>
  typeof window !== 'undefined' && !!window.crypto?.subtle && !!window.indexedDB;

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const idbGet = async (db: IDBDatabase, key: string): Promise<any> =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const req = tx.objectStore(DB_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const idbPut = async (db: IDBDatabase, key: string, value: any): Promise<void> =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

let keyPromise: Promise<CryptoKey> | null = null;

/** Get (or create on first use) this device's non-extractable AES key. */
const getDeviceKey = (): Promise<CryptoKey> => {
  if (!keyPromise) {
    keyPromise = (async () => {
      const db = await openDb();
      const existing = (await idbGet(db, DEVICE_KEY_ID)) as CryptoKey | undefined;
      if (existing) return existing;
      const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable: raw bytes are never readable from JS
        ['encrypt', 'decrypt'],
      );
      await idbPut(db, DEVICE_KEY_ID, key);
      return key;
    })().catch(err => { keyPromise = null; throw err; });
  }
  return keyPromise;
};

const bufToB64 = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};
const b64ToBuf = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

/** AES-GCM encrypt with the given key → "enc1:<b64 iv>.<b64 ciphertext>". Exported for tests. */
export const encryptWithKey = async (key: CryptoKey, plaintext: string): Promise<string> => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return `${ENC_PREFIX}${bufToB64(iv.buffer)}.${bufToB64(ct)}`;
};

/** Inverse of encryptWithKey. Exported for tests. */
export const decryptWithKey = async (key: CryptoKey, payload: string): Promise<string> => {
  const body = payload.slice(ENC_PREFIX.length);
  const dot = body.indexOf('.');
  const iv = b64ToBuf(body.slice(0, dot));
  const ct = b64ToBuf(body.slice(dot + 1));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource);
  return new TextDecoder().decode(pt);
};

export const isEncryptedPayload = (value: string | null): boolean =>
  !!value && value.startsWith(ENC_PREFIX);

/**
 * Store a sensitive string encrypted at rest. Falls back to plaintext ONLY if
 * WebCrypto/IndexedDB are unavailable (very old browsers) so nothing breaks.
 */
export const secureSetItem = async (storageKey: string, value: string): Promise<void> => {
  if (typeof window === 'undefined') return;
  try {
    if (hasCrypto()) {
      const key = await getDeviceKey();
      localStorage.setItem(storageKey, await encryptWithKey(key, value));
      return;
    }
  } catch (err) {
    console.warn('[secureLocalStore] Encryption unavailable, storing unencrypted:', err);
  }
  localStorage.setItem(storageKey, value);
};

/**
 * Read a value written by secureSetItem. Transparently accepts a legacy
 * PLAINTEXT value at the same key (pre-encryption data) and re-encrypts it in
 * place, so existing users migrate on first read.
 */
export const secureGetItem = async (storageKey: string): Promise<string | null> => {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(storageKey);
  if (raw === null) return null;
  if (!isEncryptedPayload(raw)) {
    // Legacy plaintext — migrate to ciphertext opportunistically.
    secureSetItem(storageKey, raw).catch(() => {});
    return raw;
  }
  try {
    const key = await getDeviceKey();
    return await decryptWithKey(key, raw);
  } catch (err) {
    console.error('[secureLocalStore] Decrypt failed (device key lost?):', err);
    return null;
  }
};

export const secureRemoveItem = (storageKey: string): void => {
  if (typeof window !== 'undefined') localStorage.removeItem(storageKey);
};

/** Remove every stored value whose key starts with the given prefix. */
export const secureRemoveByPrefix = (prefix: string): void => {
  if (typeof window === 'undefined') return;
  const doomed: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix)) doomed.push(k);
  }
  doomed.forEach(k => localStorage.removeItem(k));
};
