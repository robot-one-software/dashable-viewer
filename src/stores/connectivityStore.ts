'use client';

import { create } from 'zustand';
import { db, rtdb } from '@/lib/firebase';
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { goOffline, goOnline } from 'firebase/database';

// Connectivity state for the "your dashboards don't need Dashable" story.
//
// manualOffline = the user pressed "Disconnect from Dashable": we genuinely
// sever Dashable traffic (Firestore network disabled → reads come from the
// IndexedDB cache; RTDB presence goes offline) while Home Assistant
// WebSockets stay untouched — so the user can SEE their dashboard still
// running while Dashable is disconnected. The flag persists across reloads.

const MANUAL_OFFLINE_KEY = 'dashableManualOffline';

interface ConnectivityState {
  /** navigator.onLine mirror (browser-level connectivity). */
  browserOnline: boolean;
  /** User chose "Disconnect from Dashable". */
  manualOffline: boolean;
  _initialized: boolean;
  init: () => void;
  setManualOffline: (offline: boolean) => Promise<void>;
}

const readPersistedFlag = (): boolean => {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(MANUAL_OFFLINE_KEY) === '1';
  } catch { return false; }
};

const applyFirebaseNetwork = async (offline: boolean): Promise<void> => {
  try {
    if (offline) await disableNetwork(db);
    else await enableNetwork(db);
  } catch (err) {
    console.warn('[connectivity] Firestore network toggle failed:', err);
  }
  try {
    if (rtdb) { if (offline) goOffline(rtdb); else goOnline(rtdb); }
  } catch (err) {
    console.warn('[connectivity] RTDB network toggle failed:', err);
  }
};

export const useConnectivityStore = create<ConnectivityState>((set, get) => ({
  browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  manualOffline: readPersistedFlag(),
  _initialized: false,

  init: () => {
    if (get()._initialized || typeof window === 'undefined') return;
    set({ _initialized: true });
    window.addEventListener('online', () => set({ browserOnline: true }));
    window.addEventListener('offline', () => set({ browserOnline: false }));
    // Re-apply a persisted manual-offline choice on cold start.
    if (get().manualOffline) void applyFirebaseNetwork(true);
  },

  setManualOffline: async (offline) => {
    set({ manualOffline: offline });
    try { localStorage.setItem(MANUAL_OFFLINE_KEY, offline ? '1' : '0'); } catch { /* ignore */ }
    await applyFirebaseNetwork(offline);
  },
}));

/** Non-react helper: is Dashable currently unreachable (by choice or network)? */
export const isDashableOffline = (): boolean => {
  const s = useConnectivityStore.getState();
  return s.manualOffline || (typeof navigator !== 'undefined' && !navigator.onLine);
};
