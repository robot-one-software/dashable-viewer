import { create } from 'zustand';
import type { MediaDevicePair } from '@/types/dashboard';

// Virtual media devices.
//
// RUNTIME (`pairs`): the active dashboard's pairs, mirrored here so widgets can
// resolve a "pair:<id>" target in BOTH the web app and the HA panel viewer
// (the viewer doesn't populate the full dashboard store). Each canvas pushes
// the effective set in via configurePairs().
//
// HOME-WIDE (`globalPairs`): pairs are defined once per user (Firestore
// users/{uid}/mediaDevices/global) and embedded into each dashboard's
// mediaDevicePairs on open/save, so copying widgets between dashboards keeps
// working and the HA panel still receives them bundled with the dashboard.
interface MediaPairsState {
  pairs: MediaDevicePair[];
  configurePairs: (pairs: MediaDevicePair[] | undefined) => void;

  globalPairs: MediaDevicePair[];
  globalLoaded: boolean;
  setGlobalPairs: (pairs: MediaDevicePair[]) => void;
  loadGlobalPairs: (userId: string) => Promise<void>;
  saveGlobalPairs: (userId: string, pairs: MediaDevicePair[]) => Promise<void>;
}

/** Union of two pair lists by id (later lists win on conflicts). */
export const mergePairs = (...lists: (MediaDevicePair[] | undefined)[]): MediaDevicePair[] => {
  const out = new Map<string, MediaDevicePair>();
  for (const list of lists) for (const p of list || []) out.set(p.id, p);
  return Array.from(out.values());
};

/** Content equality on id + entity refs + name, order-insensitive. */
export const pairsEqual = (a: MediaDevicePair[] | undefined, b: MediaDevicePair[] | undefined): boolean => {
  const la = a || [], lb = b || [];
  if (la.length !== lb.length) return false;
  const key = (p: MediaDevicePair) => `${p.id}|${p.name}|${p.nativeEntityId || ''}|${p.maEntityId || ''}`;
  const sa = new Set(la.map(key));
  return lb.every(p => sa.has(key(p)));
};

export const useMediaPairsStore = create<MediaPairsState>((set, get) => ({
  pairs: [],
  configurePairs: (pairs) => set({ pairs: pairs || [] }),

  globalPairs: [],
  globalLoaded: false,
  setGlobalPairs: (globalPairs) => set({ globalPairs }),
  loadGlobalPairs: async (userId) => {
    if (get().globalLoaded) return;
    try {
      const { db } = await import('@/lib/firebase');
      const { doc, getDoc } = await import('firebase/firestore');
      const snap = await getDoc(doc(db, 'users', userId, 'mediaDevices', 'global'));
      const stored = (snap.exists() ? (snap.data()?.pairs as MediaDevicePair[] | undefined) : undefined) || [];
      set({ globalPairs: stored, globalLoaded: true });
    } catch (e) {
      console.warn('[mediaPairs] Failed to load global virtual devices:', e);
      set({ globalLoaded: true }); // don't retry-loop; dashboard-local pairs still work
    }
  },
  saveGlobalPairs: async (userId, pairs) => {
    set({ globalPairs: pairs });
    try {
      const { db } = await import('@/lib/firebase');
      const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
      await setDoc(doc(db, 'users', userId, 'mediaDevices', 'global'), { pairs, updatedAt: serverTimestamp() }, { merge: true });
    } catch (e) {
      console.warn('[mediaPairs] Failed to save global virtual devices:', e);
    }
  },
}));

/** Look up a pair by "pair:<id>" or bare id from the current dashboard. */
export const getMediaPair = (ref: string | undefined): MediaDevicePair | undefined => {
  if (!ref) return undefined;
  const id = ref.startsWith('pair:') ? ref.slice(5) : ref;
  return useMediaPairsStore.getState().pairs.find(p => p.id === id);
};

export const isPairRef = (ref: string | undefined): boolean => !!ref && ref.startsWith('pair:');
