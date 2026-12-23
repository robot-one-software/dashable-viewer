'use client';

// Music Assistant on a dashboard: a search box, a shelf of the library
// (playlists, radio stations, albums…) or the queue, and a tap plays the thing
// on the chosen player. The data comes from the integration's own actions
// (search, get_library, get_queue); see src/lib/musicAssistant.ts.

import type React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Disc3, ListMusic, Mic, Music, Radio, Search, User, X, BookOpen, type LucideIcon } from 'lucide-react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useWidgetConnectionId } from '@/hooks/useChartSeries';
import { getHttpBaseUrl, getImageUrlFromAttribute } from '@/lib/haImageUrl';
import {
  DEFAULT_SEARCH_TYPES, itemSubtitle, itemTitle, mediaTypeMeta, playQueueItemRequest, playRequest, upNext,
  type MaItem, type MaMediaType, type MaQueue, type MaSection, type MaServiceRequest,
} from '@/lib/musicAssistant';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { NotMusicAssistantError, useMusicAssistantStore, useMusicLibrary } from '@/stores/musicAssistantStore';
import { VizFrame } from './VizFrame';

interface MusicBrowserWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  haBaseUrlProp?: string | null;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

const TYPE_ICON: Record<MaMediaType, LucideIcon> = {
  track: Music, album: Disc3, artist: User, playlist: ListMusic, radio: Radio, podcast: Mic, audiobook: BookOpen,
};

const SEARCH_DELAY_MS = 450;
const MIN_QUERY = 2;

/** A cover, or the kind's icon when there is none or it will not load. */
const Art: React.FC<{ url: string | null; type: MaMediaType; size: number | '100%'; round: boolean; tile: string; color: string }> = ({ url, type, size, round, tile, color }) => {
  const [failed, setFailed] = useState<string | null>(null);
  const Icon = TYPE_ICON[type] ?? Music;
  const show = url && failed !== url;
  return (
    <div
      className="relative flex shrink-0 items-center justify-center overflow-hidden"
      style={{ width: size, aspectRatio: '1 / 1', borderRadius: round ? '50%' : (size === '100%' ? 12 : 8), backgroundColor: tile }}
    >
      {show
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(url)} className="h-full w-full object-cover" />
        : <Icon size={size === '100%' ? 30 : Math.round(size * 0.46)} color={color} strokeWidth={1.6} />}
    </div>
  );
};

interface Entry { key: string; title: string; subtitle: string; image: string | null; type: MaMediaType; play: MaServiceRequest }

const MusicBrowserWidgetInner: React.FC<MusicBrowserWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, haBaseUrlProp, onMouseDown, callService }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails, definedHaConfigs } = useHomeAssistant();
  const connectionId = useWidgetConnectionId(widget.haConnectionId);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);
  const httpBaseUrl = useMemo(() => {
    if (widget.haConnectionId) return getHttpBaseUrl(definedHaConfigs.find(c => c.id === widget.haConnectionId)?.url);
    return getHttpBaseUrl(haBaseUrlProp || activeConnectionDetails?.url);
  }, [widget.haConnectionId, definedHaConfigs, haBaseUrlProp, activeConnectionDetails]);

  const entityId = widget.entityId;
  const entity = entityId ? effectiveEntities[entityId] : undefined;
  const mode = widget.musicMode || 'library';
  const layout = mode === 'queue' ? 'list' : (widget.musicLayout || 'grid');
  const mediaType: MaMediaType = widget.musicMediaType || 'playlist';
  const enqueue = widget.musicEnqueue || 'play';
  const radioMode = widget.musicRadioMode ?? false;
  const accent = widget.musicAccentColor || '#a78bfa';
  const tile = widget.musicTileColor || 'rgba(255,255,255,0.08)';
  const textColor = widget.textColor || '#ffffff';
  const secondary = widget.musicSecondaryColor || 'rgba(255,255,255,0.6)';
  const fontSize = widget.fontSize ?? 13;
  const tileSize = Math.max(56, Math.min(240, widget.musicTileSize ?? 104));
  const searchTypes = useMemo(() => (widget.musicSearchTypes?.length ? widget.musicSearchTypes : DEFAULT_SEARCH_TYPES), [widget.musicSearchTypes]);
  // Nothing is asked until Home Assistant is connected: a call made too early fails and would show as an error.
  const connected = useHaConnectionStore(state => (connectionId ? !!state.activeConnections.get(connectionId)?.isConnected : false));
  const ready = !!entityId && !!connectionId && connected;
  const source = useMusicAssistantStore(s => s.source);

  // ------------------------------------------------------------- library
  const libraryArgs = useMemo(
    () => (entityId ? { entityId, mediaType, favorite: widget.musicFavoritesOnly ?? false, orderBy: widget.musicOrderBy || 'name', limit: widget.musicLimit ?? 24 } : null),
    [entityId, mediaType, widget.musicFavoritesOnly, widget.musicOrderBy, widget.musicLimit],
  );
  const library = useMusicLibrary(libraryArgs, connectionId, mode === 'library' && ready);

  // -------------------------------------------------------------- search
  const [query, setQuery] = useState(widget.musicInitialQuery || '');
  const [search, setSearch] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error' | 'not-music-assistant'; sections: MaSection[]; for: string }>({ status: 'idle', sections: [], for: '' });
  const searchRun = useRef(0);
  useEffect(() => { setQuery(widget.musicInitialQuery || ''); }, [widget.musicInitialQuery]);

  // The last search sent, so the pause after typing does not repeat what Enter already asked.
  const searchSent = useRef('');
  useEffect(() => { searchSent.current = ''; }, [source]);
  const runSearch = useCallback((name: string, again = false) => {
    if (!entityId || !connectionId) return;
    const text = name.trim();
    const sent = JSON.stringify([entityId, connectionId, text, searchTypes, widget.musicSearchLimit, widget.musicLibraryOnly]);
    if (!again && sent === searchSent.current) return;
    searchSent.current = sent;
    const run = ++searchRun.current;
    if (text.length < MIN_QUERY) { setSearch({ status: 'idle', sections: [], for: '' }); return; }
    setSearch(prev => ({ status: 'loading', sections: prev.sections, for: text }));
    useMusicAssistantStore.getState().search({ entityId, name: text, mediaTypes: searchTypes, limit: widget.musicSearchLimit ?? 6, libraryOnly: widget.musicLibraryOnly ?? false }, connectionId)
      .then(sections => { if (run === searchRun.current) setSearch({ status: 'ready', sections, for: text }); })
      .catch((err: unknown) => {
        if (run !== searchRun.current) return;
        searchSent.current = ''; // a failed search may be asked again
        setSearch({ status: err instanceof NotMusicAssistantError ? 'not-music-assistant' : 'error', sections: [], for: text });
      });
  }, [entityId, connectionId, searchTypes, widget.musicSearchLimit, widget.musicLibraryOnly]);

  useEffect(() => {
    if (mode !== 'search' || !ready) return;
    const timer = setTimeout(() => runSearch(query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [mode, ready, query, runSearch, source]);

  // --------------------------------------------------------------- queue
  const [queue, setQueue] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; queue: MaQueue | null }>({ status: 'idle', queue: null });
  const queueLimit = Math.max(1, Math.min(100, widget.musicLimit ?? 10));
  const playingKey = `${entity?.state ?? ''}|${entity?.attributes?.media_content_id ?? ''}|${entity?.attributes?.media_title ?? ''}`;
  useEffect(() => {
    if (mode !== 'queue' || !entityId || !connectionId || !connected) return;
    let alive = true;
    const load = () => {
      // Twice the number shown: the queue comes back from its start, and what is wanted is what follows the track playing.
      useMusicAssistantStore.getState().getQueue(entityId, queueLimit * 2 + 1, connectionId)
        .then(q => { if (alive) setQueue({ status: 'ready', queue: q }); })
        .catch(() => { if (alive) setQueue(prev => ({ status: prev.queue ? 'ready' : 'error', queue: prev.queue })); });
    };
    setQueue(prev => (prev.queue ? prev : { status: 'loading', queue: null }));
    const first = setTimeout(load, 700); // a track change is followed by a burst of state updates; ask once they settle
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearTimeout(first); clearInterval(timer); };
  }, [mode, entityId, connectionId, connected, queueLimit, playingKey, source]);

  // ---------------------------------------------------------------- play
  const [played, setPlayed] = useState<string | null>(null);
  useEffect(() => {
    if (!played) return;
    const timer = setTimeout(() => setPlayed(null), 1400);
    return () => clearTimeout(timer);
  }, [played]);
  const play = (entry: Entry) => {
    if (isEditing || !entityId) return;
    setPlayed(entry.key);
    const r = entry.play;
    callService(widget.haConnectionId || null, r.domain, r.service, r.serviceData, r.target)
      .catch((err: unknown) => { console.error(`[MusicBrowser] ${r.domain}.${r.service} failed:`, err); });
  };

  const entryOf = useCallback((item: MaItem, prefix: string): Entry => ({
    // The shelf's title or the section's heading already says what kind of thing these are.
    key: `${prefix}|${item.uri}`, title: itemTitle(item), subtitle: itemSubtitle(item, false), type: item.mediaType,
    image: getImageUrlFromAttribute(item.image, httpBaseUrl),
    play: playRequest(item, entityId || '', { enqueue, radioMode }),
  }), [httpBaseUrl, entityId, enqueue, radioMode]);

  const sections: Array<{ label: string; entries: Entry[] }> = useMemo(() => {
    if (mode === 'library') return [{ label: '', entries: library.data.map(i => entryOf(i, 'lib')) }];
    if (mode === 'search') return search.sections.map(s => ({ label: s.label, entries: s.items.map(i => entryOf(i, s.type)) }));
    return [{
      label: '',
      entries: upNext(queue.queue, queueLimit).map(q => ({
        key: `queue|${q.queueItemId}`, title: q.item ? itemTitle(q.item) : q.name, subtitle: q.item ? itemSubtitle(q.item, false) : '', type: q.item?.mediaType ?? 'track',
        image: getImageUrlFromAttribute(q.item?.image, httpBaseUrl), play: playQueueItemRequest(q.queueItemId, entityId || ''),
      })),
    }];
  }, [mode, library.data, search.sections, queue.queue, queueLimit, entryOf, httpBaseUrl, entityId]);
  const count = sections.reduce((n, s) => n + s.entries.length, 0);

  const status = mode === 'library' ? library.status : mode === 'search' ? search.status : queue.status;
  const title = widget.musicTitle || (mode === 'queue' ? 'Up next' : mode === 'library' ? (widget.musicFavoritesOnly ? `Favorite ${mediaTypeMeta(mediaType).plural.toLowerCase()}` : mediaTypeMeta(mediaType).plural) : '');
  const showTitle = (widget.musicShowTitle ?? true) && mode !== 'search' && !!title;

  const font: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: `${fontSize}px`, fontWeight: widget.fontWeight || '600', color: textColor };
  const sub: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: `${Math.max(10, fontSize - 2)}px`, fontWeight: 500, color: secondary };

  let message: string | null = null;
  if (!entityId) message = isEditing ? 'Pick a Music Assistant player' : null;
  else if (status === 'not-music-assistant') message = isEditing ? 'This player is not from Music Assistant. Pick one of its players.' : null;
  else if (status === 'error') message = widget.musicErrorText || 'Music Assistant did not answer';
  else if (mode === 'search' && status === 'idle') message = query.trim().length >= MIN_QUERY ? null : (isEditing ? 'Search results show here' : '');
  else if (status === 'ready' && count === 0) message = widget.musicEmptyText || (mode === 'search' ? `Nothing found for “${search.for}”` : mode === 'queue' ? 'Nothing queued' : 'Nothing here yet');
  const loading = status === 'loading' && count === 0;

  const renderEntry = (entry: Entry) => {
    const hit = played === entry.key;
    const round = entry.type === 'artist';
    if (layout === 'list') {
      return (
        <button
          key={entry.key} type="button" onClick={() => play(entry)} disabled={isEditing} data-music-item={entry.key}
          className="flex w-full shrink-0 items-center gap-3 rounded-xl p-1.5 text-left transition-colors" style={{ backgroundColor: hit ? tile : 'transparent' }}
        >
          <Art url={entry.image} type={entry.type} size={44} round={round} tile={tile} color={secondary} />
          <span className="min-w-0 flex-1">
            <span className="block truncate" style={font}>{entry.title}</span>
            {entry.subtitle && <span className="block truncate" style={sub}>{entry.subtitle}</span>}
          </span>
          {hit && <Check size={18} color={accent} strokeWidth={3} className="mr-1 shrink-0" />}
        </button>
      );
    }
    return (
      <button key={entry.key} type="button" onClick={() => play(entry)} disabled={isEditing} data-music-item={entry.key} className="min-w-0 text-left">
        <span className="relative block">
          <Art url={entry.image} type={entry.type} size="100%" round={round} tile={tile} color={secondary} />
          {hit && (
            <span className="absolute inset-0 flex items-center justify-center" style={{ borderRadius: round ? '50%' : 12, backgroundColor: 'rgba(0,0,0,0.45)', boxShadow: `inset 0 0 0 2px ${accent}` }}>
              <Check size={28} color="#ffffff" strokeWidth={3} />
            </span>
          )}
        </span>
        <span className="mt-1.5 block truncate" style={{ ...font, textAlign: round ? 'center' : 'left' }}>{entry.title}</span>
        {entry.subtitle && <span className="block truncate" style={{ ...sub, textAlign: round ? 'center' : 'left' }}>{entry.subtitle}</span>}
      </button>
    );
  };

  const listStyle: React.CSSProperties = layout === 'list'
    ? { display: 'flex', flexDirection: 'column', gap: 2 }
    : { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${tileSize}px, 1fr))`, gap: 12 };

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown}>
      <div className="flex h-full w-full flex-col" style={{ padding: 14, gap: 10, pointerEvents: isEditing ? 'none' : undefined }}>
        {mode === 'search' && (
          <form
            className="flex shrink-0 items-center gap-2 rounded-xl px-3" style={{ backgroundColor: tile, height: 42 }}
            onSubmit={e => { e.preventDefault(); runSearch(query, true); (document.activeElement as HTMLElement | null)?.blur?.(); }}
          >
            <Search size={17} color={secondary} className="shrink-0" />
            <input
              type="search" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
              value={query} onChange={e => setQuery(e.target.value)} disabled={isEditing || !entityId} placeholder={widget.musicPlaceholder || 'Search music'} aria-label="Search music"
              className="h-full min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"
              // 16px keeps phones and tablets from zooming the page when the box is tapped.
              style={{ fontFamily: widget.fontFamily || 'Inter', fontSize: 16, fontWeight: 500, color: textColor }}
            />
            {query && !isEditing && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear the search" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
                <X size={16} color={secondary} />
              </button>
            )}
          </form>
        )}
        {showTitle && <div className="shrink-0 truncate" style={{ ...font, fontSize: `${fontSize + 2}px`, opacity: 0.72, fontWeight: 500 }}>{title}</div>}
        <div className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarWidth: 'none', overscrollBehavior: 'contain' }}>
          {message !== null ? (
            <div className="flex h-full items-center justify-center px-3 text-center" style={sub} data-music-message>{message}</div>
          ) : loading ? (
            <div style={listStyle} aria-busy="true">
              {Array.from({ length: layout === 'list' ? 4 : 6 }, (_, i) => (
                layout === 'list'
                  ? <div key={i} className="flex items-center gap-3 p-1.5"><div className="h-[44px] w-[44px] rounded-lg" style={{ backgroundColor: tile }} /><div className="h-3 flex-1 rounded" style={{ backgroundColor: tile }} /></div>
                  : <div key={i}><div className="w-full rounded-xl" style={{ aspectRatio: '1 / 1', backgroundColor: tile }} /><div className="mt-2 h-3 w-3/4 rounded" style={{ backgroundColor: tile }} /></div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col" style={{ gap: 14, opacity: status === 'loading' ? 0.55 : 1 }}>
              {sections.map(section => section.entries.length > 0 && (
                <div key={section.label || 'all'}>
                  {section.label && <div className="mb-2" style={{ ...sub, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>{section.label}</div>}
                  <div style={listStyle}>{section.entries.map(renderEntry)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </VizFrame>
  );
};

export const MusicBrowserWidget = memo(MusicBrowserWidgetInner);
