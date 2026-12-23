import { create } from 'zustand';
import { useEffect, useState } from 'react';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import {
  libraryRequest, parseLibraryResponse, parseQueueResponse, parseSearchResponse, queueRequest, searchRequest,
  type MaItem, type MaMediaType, type MaQueue, type MaSection, type MaServiceRequest,
} from '@/lib/musicAssistant';

// Where the Music Browser gets its answers. The default source talks to Home
// Assistant over the connection the app or the panel already has; a test page
// or a picture script swaps in its own with configureSource().

export interface MaEntry { configEntryId: string; platform: string }

export interface MusicAssistantSource {
  /** The integration entry that owns this player, or null when it has none. */
  entry: (entityId: string, connectionId: string) => Promise<MaEntry | null>;
  /** A service call that answers with data. */
  call: (request: MaServiceRequest, connectionId: string) => Promise<unknown>;
}

const send = async (connectionId: string, message: Record<string, unknown>): Promise<unknown> => {
  const reply: any = await useHaConnectionStore.getState().actions.sendMessageToInstance(connectionId, message as any);
  if (!reply?.success) throw new Error(reply?.error?.message || 'Home Assistant did not answer');
  return reply.result;
};

export const homeAssistantSource: MusicAssistantSource = {
  entry: async (entityId, connectionId) => {
    const entry: any = await send(connectionId, { type: 'config/entity_registry/get', entity_id: entityId });
    if (!entry || typeof entry.config_entry_id !== 'string') return null;
    return { configEntryId: entry.config_entry_id, platform: typeof entry.platform === 'string' ? entry.platform : '' };
  },
  call: (request, connectionId) => send(connectionId, {
    type: 'call_service', domain: request.domain, service: request.service,
    ...(request.serviceData ? { service_data: request.serviceData } : {}),
    ...(request.target ? { target: request.target } : {}),
    ...(request.returnResponse ? { return_response: true } : {}),
  }),
};

interface Cached<T> { at: number; value: T }

interface MusicAssistantState {
  source: MusicAssistantSource;
  entries: Map<string, Cached<MaEntry | null>>;
  libraries: Map<string, Cached<MaItem[]>>;
  /** Swap where answers come from; null puts Home Assistant back. Forgets what was cached. */
  configureSource: (source: MusicAssistantSource | null) => void;
  getEntry: (entityId: string, connectionId: string) => Promise<MaEntry | null>;
  getLibrary: (args: LibraryArgs, connectionId: string, force?: boolean) => Promise<MaItem[]>;
  search: (args: SearchArgs, connectionId: string) => Promise<MaSection[]>;
  getQueue: (entityId: string, limit: number, connectionId: string) => Promise<MaQueue | null>;
}

export interface LibraryArgs { entityId: string; mediaType: MaMediaType; favorite?: boolean; orderBy?: string; limit?: number }
export interface SearchArgs { entityId: string; name: string; mediaTypes?: MaMediaType[]; limit?: number; libraryOnly?: boolean }

const LIBRARY_TTL_MS = 5 * 60 * 1000;
const FAIL_RETRY_MS = 20 * 1000;
const ENTRY_RETRY_MS = 30 * 1000; // a player that had no entry is asked about again after this
const inFlight = new Map<string, Promise<unknown>>();

const once = <T,>(key: string, run: () => Promise<T>): Promise<T> => {
  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const p = run().finally(() => { inFlight.delete(key); });
  inFlight.set(key, p);
  return p;
};

export const libraryKey = (args: LibraryArgs, connectionId: string) =>
  [connectionId, args.entityId, args.mediaType, args.favorite ? 'fav' : 'all', args.orderBy || '', args.limit ?? ''].join('|');

/** Thrown when the player is not one of Music Assistant's. */
export class NotMusicAssistantError extends Error {
  constructor() { super('This player is not from Music Assistant'); this.name = 'NotMusicAssistantError'; }
}

const entryFor = async (state: MusicAssistantState, entityId: string, connectionId: string): Promise<MaEntry> => {
  const entry = await state.getEntry(entityId, connectionId);
  if (!entry || (entry.platform && entry.platform !== 'music_assistant')) throw new NotMusicAssistantError();
  return entry;
};

export const useMusicAssistantStore = create<MusicAssistantState>((set, get) => ({
  source: homeAssistantSource,
  entries: new Map(),
  libraries: new Map(),
  configureSource: (source) => { inFlight.clear(); set({ source: source ?? homeAssistantSource, entries: new Map(), libraries: new Map() }); },
  getEntry: (entityId, connectionId) => {
    const key = `${connectionId}|${entityId}`;
    const cached = get().entries.get(key);
    if (cached && (cached.value || Date.now() - cached.at < ENTRY_RETRY_MS)) return Promise.resolve(cached.value);
    return once(`entry|${key}`, async () => {
      const value = await get().source.entry(entityId, connectionId);
      const entries = new Map(get().entries);
      entries.set(key, { at: Date.now(), value });
      set({ entries });
      return value;
    });
  },
  getLibrary: (args, connectionId, force = false) => {
    const key = libraryKey(args, connectionId);
    const cached = get().libraries.get(key);
    if (!force && cached && Date.now() - cached.at < LIBRARY_TTL_MS) return Promise.resolve(cached.value);
    return once(`library|${key}`, async () => {
      const entry = await entryFor(get(), args.entityId, connectionId);
      const result = await get().source.call(libraryRequest({ configEntryId: entry.configEntryId, mediaType: args.mediaType, favorite: args.favorite, orderBy: args.orderBy, limit: args.limit }), connectionId);
      const value = parseLibraryResponse(result, args.mediaType);
      const libraries = new Map(get().libraries);
      libraries.set(key, { at: Date.now(), value });
      set({ libraries });
      return value;
    });
  },
  search: async (args, connectionId) => {
    const entry = await entryFor(get(), args.entityId, connectionId);
    const result = await get().source.call(searchRequest({ configEntryId: entry.configEntryId, name: args.name, mediaTypes: args.mediaTypes, limit: args.limit, libraryOnly: args.libraryOnly }), connectionId);
    return parseSearchResponse(result, args.mediaTypes);
  },
  getQueue: async (entityId, limit, connectionId) => {
    const result = await get().source.call(queueRequest(entityId, limit), connectionId);
    return parseQueueResponse(result, entityId);
  },
}));

export type MaLoad<T> = { status: 'idle' | 'loading' | 'ready' | 'error' | 'not-music-assistant'; data: T; error?: string };

/** One shelf of the library, loaded when asked for and again every five minutes while shown. */
export function useMusicLibrary(args: LibraryArgs | null, connectionId: string | null, enabled: boolean): MaLoad<MaItem[]> {
  const key = args && connectionId ? libraryKey(args, connectionId) : '';
  const cached = useMusicAssistantStore(s => (key ? s.libraries.get(key) : undefined));
  const source = useMusicAssistantStore(s => s.source);
  const [state, setState] = useState<{ key: string; status: MaLoad<MaItem[]>['status']; error?: string }>({ key: '', status: 'idle' });

  useEffect(() => {
    if (!enabled || !args || !connectionId) return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const load = (force: boolean) => {
      setState(prev => (prev.key === key && (prev.status === 'ready' || prev.status === 'error') ? prev : { key, status: 'loading' }));
      useMusicAssistantStore.getState().getLibrary(args, connectionId, force)
        .then(() => { if (alive) setState({ key, status: 'ready' }); })
        .catch((err: unknown) => {
          if (!alive) return;
          const notOurs = err instanceof NotMusicAssistantError;
          setState({ key, status: notOurs ? 'not-music-assistant' : 'error', error: err instanceof Error ? err.message : String(err) });
          // A failure is usually Music Assistant still starting: ask again shortly, quietly.
          if (!notOurs && !retry) retry = setTimeout(() => { retry = null; if (alive) load(true); }, FAIL_RETRY_MS);
        });
    };
    load(false);
    const timer = setInterval(() => load(true), LIBRARY_TTL_MS);
    return () => { alive = false; clearInterval(timer); if (retry) clearTimeout(retry); };
    // The key stands for every field of args.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, connectionId, source]);

  if (!enabled || !key) return { status: 'idle', data: [] };
  // What was loaded last stays on show while a refresh is under way or has failed.
  if (cached) return { status: 'ready', data: cached.value };
  if (state.key !== key) return { status: 'loading', data: [] };
  return { status: state.status === 'ready' ? 'loading' : state.status, data: [], error: state.error };
}
