// Music Assistant, as Home Assistant exposes it: the requests the Music Browser
// and Speaker Group widgets send, and the answers they read back. Pure: no
// store, no React, so it can be tested on its own.
//
// The shapes follow the integration's response schemas:
//   search      -> { artists: [], albums: [], tracks: [], playlists: [], radio: [], audiobooks: [], podcasts: [] }
//   get_library -> { items: [], limit, offset, order_by, media_type }
//   get_queue   -> { "<entity id>": { queue_id, name, items, shuffle_enabled, repeat_mode,
//                                     current_index, current_item, next_item, queue_items? } }
// and one media item is { media_type, uri, name, version, image, favorite?, explicit?, artists?: [item], album?: item }.

export type MaMediaType = 'artist' | 'album' | 'track' | 'playlist' | 'radio' | 'audiobook' | 'podcast';
export type MaEnqueue = 'play' | 'replace' | 'next' | 'replace_next' | 'add';

/** Every kind of thing Music Assistant holds: its name, and the key its search results come under. */
export const MA_MEDIA_TYPES: Array<{ value: MaMediaType; label: string; plural: string; key: string }> = [
  { value: 'track', label: 'Track', plural: 'Tracks', key: 'tracks' },
  { value: 'album', label: 'Album', plural: 'Albums', key: 'albums' },
  { value: 'artist', label: 'Artist', plural: 'Artists', key: 'artists' },
  { value: 'playlist', label: 'Playlist', plural: 'Playlists', key: 'playlists' },
  { value: 'radio', label: 'Radio', plural: 'Radio', key: 'radio' },
  { value: 'podcast', label: 'Podcast', plural: 'Podcasts', key: 'podcasts' },
  { value: 'audiobook', label: 'Audiobook', plural: 'Audiobooks', key: 'audiobooks' },
];
const TYPE_VALUES = new Set<string>(MA_MEDIA_TYPES.map(t => t.value));
export const isMaMediaType = (v: unknown): v is MaMediaType => typeof v === 'string' && TYPE_VALUES.has(v);
export const mediaTypeMeta = (type: MaMediaType) => MA_MEDIA_TYPES.find(t => t.value === type) ?? MA_MEDIA_TYPES[0];

export const MA_ENQUEUE_OPTIONS: Array<{ value: MaEnqueue; label: string; title: string }> = [
  { value: 'play', label: 'Play now', title: 'Play it now and keep the rest of the queue after it' },
  { value: 'replace', label: 'Replace queue', title: 'Clear the queue and play it' },
  { value: 'next', label: 'Play next', title: 'Put it after the track that is playing' },
  { value: 'add', label: 'Add to queue', title: 'Put it at the end of the queue' },
];

export const MA_ORDER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'name', label: 'Name' },
  { value: 'timestamp_added_desc', label: 'Newest first' },
  { value: 'last_played_desc', label: 'Recently played' },
  { value: 'play_count_desc', label: 'Most played' },
  { value: 'random', label: 'Random' },
];

export const DEFAULT_SEARCH_TYPES: MaMediaType[] = ['track', 'album', 'artist', 'playlist', 'radio'];

export interface MaItem {
  mediaType: MaMediaType;
  uri: string;
  name: string;
  /** "Remastered", "Live": the version Music Assistant adds after the name. */
  version: string;
  image: string | null;
  /** Artist names, joined. */
  artists: string;
  album: string;
  favorite: boolean;
  explicit: boolean;
}

export interface MaSection { type: MaMediaType; label: string; items: MaItem[] }

export interface MaQueueItem { queueItemId: string; name: string; duration: number | null; item: MaItem | null }
export interface MaQueue {
  name: string;
  count: number;
  shuffle: boolean;
  repeat: string;
  currentIndex: number | null;
  current: MaQueueItem | null;
  next: MaQueueItem | null;
  items: MaQueueItem[];
}

export interface MaServiceRequest {
  domain: string;
  service: string;
  serviceData?: Record<string, unknown>;
  target?: { entity_id: string };
  /** True when the service answers with data. */
  returnResponse?: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A service result as Home Assistant sends it ({ context, response }) or the response alone. */
export function unwrapResponse(result: unknown): unknown {
  if (isRecord(result) && 'response' in result) return result.response;
  return result;
}

/** One media item, or null when it has nothing to play or show. */
export function normalizeItem(raw: unknown, fallbackType?: MaMediaType): MaItem | null {
  if (!isRecord(raw)) return null;
  const uri = text(raw.uri), name = text(raw.name);
  if (!uri || !name) return null;
  const mediaType = isMaMediaType(raw.media_type) ? raw.media_type : fallbackType;
  if (!mediaType) return null;
  const artists = Array.isArray(raw.artists) ? raw.artists.map(a => (isRecord(a) ? text(a.name) : '')).filter(Boolean).join(', ') : '';
  return {
    mediaType, uri, name,
    version: text(raw.version),
    image: text(raw.image) || null,
    artists,
    album: isRecord(raw.album) ? text(raw.album.name) : '',
    favorite: raw.favorite === true,
    explicit: raw.explicit === true,
  };
}

const itemList = (raw: unknown, fallbackType?: MaMediaType): MaItem[] =>
  (Array.isArray(raw) ? raw : []).map(r => normalizeItem(r, fallbackType)).filter((i): i is MaItem => !!i);

/** Search results as sections in the order asked for, empty kinds left out. */
export function parseSearchResponse(result: unknown, types: MaMediaType[] = DEFAULT_SEARCH_TYPES): MaSection[] {
  const body = unwrapResponse(result);
  if (!isRecord(body)) return [];
  const wanted = types.length ? types : DEFAULT_SEARCH_TYPES;
  return wanted
    .map(type => { const meta = mediaTypeMeta(type); return { type, label: meta.plural, items: itemList(body[meta.key], type) }; })
    .filter(section => section.items.length > 0);
}

export function parseLibraryResponse(result: unknown, type?: MaMediaType): MaItem[] {
  const body = unwrapResponse(result);
  if (!isRecord(body)) return [];
  return itemList(body.items, isMaMediaType(body.media_type) ? body.media_type : type);
}

const queueItem = (raw: unknown): MaQueueItem | null => {
  if (!isRecord(raw)) return null;
  const queueItemId = text(raw.queue_item_id), name = text(raw.name);
  if (!queueItemId || !name) return null;
  return { queueItemId, name, duration: typeof raw.duration === 'number' ? raw.duration : null, item: normalizeItem(raw.media_item) };
};

/** The queue of one player. The answer is keyed by entity id; a lone entry is taken when the id is not there. */
export function parseQueueResponse(result: unknown, entityId: string): MaQueue | null {
  const body = unwrapResponse(result);
  if (!isRecord(body)) return null;
  const values = Object.values(body);
  const queue = isRecord(body[entityId]) ? body[entityId] : (values.length === 1 && isRecord(values[0]) ? values[0] : (typeof body.queue_id === 'string' ? body : null));
  if (!isRecord(queue)) return null;
  return {
    name: text(queue.name),
    count: typeof queue.items === 'number' ? queue.items : 0,
    shuffle: queue.shuffle_enabled === true,
    repeat: text(queue.repeat_mode) || 'off',
    currentIndex: typeof queue.current_index === 'number' ? queue.current_index : null,
    current: queueItem(queue.current_item),
    next: queueItem(queue.next_item),
    items: (Array.isArray(queue.queue_items) ? queue.queue_items : []).map(queueItem).filter((i): i is MaQueueItem => !!i),
  };
}

/** What is still to come: the queue's items after the one playing. */
export function upNext(queue: MaQueue | null, limit: number): MaQueueItem[] {
  if (!queue) return [];
  const currentId = queue.current?.queueItemId;
  const at = currentId ? queue.items.findIndex(i => i.queueItemId === currentId) : -1;
  const rest = at >= 0 ? queue.items.slice(at + 1) : queue.items.filter(i => i.queueItemId !== currentId);
  if (rest.length === 0 && queue.next && queue.next.queueItemId !== currentId) return [queue.next].slice(0, limit);
  return rest.slice(0, Math.max(0, limit));
}

/** The line under an item's name: who it is by, else its album, else (when asked for) what kind of thing it is. */
export function itemSubtitle(item: MaItem, kindWhenBare = true): string {
  if (item.artists) return item.artists;
  if (item.album) return item.album;
  return kindWhenBare ? mediaTypeMeta(item.mediaType).label : '';
}

export const itemTitle = (item: MaItem): string => (item.version ? `${item.name} (${item.version})` : item.name);

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
  return Math.max(min, Math.min(max, n));
};

export function searchRequest(args: { configEntryId: string; name: string; mediaTypes?: MaMediaType[]; limit?: number; libraryOnly?: boolean }): MaServiceRequest {
  const serviceData: Record<string, unknown> = { config_entry_id: args.configEntryId, name: args.name.trim(), limit: clampInt(args.limit, 1, 50, 6) };
  if (args.mediaTypes?.length) serviceData.media_type = args.mediaTypes;
  if (args.libraryOnly) serviceData.library_only = true;
  return { domain: 'music_assistant', service: 'search', serviceData, returnResponse: true };
}

export function libraryRequest(args: { configEntryId: string; mediaType: MaMediaType; favorite?: boolean; orderBy?: string; limit?: number; offset?: number; search?: string }): MaServiceRequest {
  const serviceData: Record<string, unknown> = { config_entry_id: args.configEntryId, media_type: args.mediaType, limit: clampInt(args.limit, 1, 500, 24) };
  if (args.favorite) serviceData.favorite = true;
  if (args.orderBy) serviceData.order_by = args.orderBy;
  if (args.offset) serviceData.offset = clampInt(args.offset, 0, 100000, 0);
  if (args.search?.trim()) serviceData.search = args.search.trim();
  return { domain: 'music_assistant', service: 'get_library', serviceData, returnResponse: true };
}

export function queueRequest(entityId: string, limit: number): MaServiceRequest {
  return { domain: 'music_assistant', service: 'get_queue', serviceData: { limit: clampInt(limit, 0, 500, 0) }, target: { entity_id: entityId }, returnResponse: true };
}

export function playRequest(item: Pick<MaItem, 'uri' | 'mediaType'>, entityId: string, options: { enqueue?: MaEnqueue; radioMode?: boolean } = {}): MaServiceRequest {
  const serviceData: Record<string, unknown> = { media_id: item.uri, media_type: item.mediaType };
  if (options.enqueue) serviceData.enqueue = options.enqueue;
  // Radio mode only means something for music the server can find more like.
  if (options.radioMode && item.mediaType !== 'radio' && item.mediaType !== 'podcast' && item.mediaType !== 'audiobook') serviceData.radio_mode = true;
  return { domain: 'music_assistant', service: 'play_media', serviceData, target: { entity_id: entityId } };
}

export function playQueueItemRequest(queueItemId: string, entityId: string): MaServiceRequest {
  return { domain: 'music_assistant', service: 'play_queue_item', serviceData: { queue_item_id: queueItemId }, target: { entity_id: entityId } };
}

// ---------------------------------------------------------------- speakers

interface EntityLike { state?: string; attributes?: Record<string, unknown> }

/** media_player's GROUPING feature bit. */
const FEATURE_GROUPING = 524288;

export const supportsGrouping = (entity: EntityLike | null | undefined): boolean =>
  typeof entity?.attributes?.supported_features === 'number' && (entity.attributes.supported_features & FEATURE_GROUPING) !== 0;

export const isMusicAssistantPlayer = (entity: EntityLike | null | undefined): boolean =>
  typeof entity?.attributes?.mass_player_type === 'string';

/** The players that play along with this one, as it reports them. */
export function groupMembers(main: EntityLike | null | undefined): string[] {
  const members = main?.attributes?.group_members;
  return Array.isArray(members) ? members.filter((m): m is string => typeof m === 'string' && !!m) : [];
}

/** True when the speaker is playing the main player's music: it is the main player, or one of its group. */
export const isSpeakerIn = (mainId: string, main: EntityLike | null | undefined, speakerId: string): boolean =>
  speakerId === mainId || groupMembers(main).includes(speakerId);

export function joinRequest(mainId: string, speakerIds: string[]): MaServiceRequest {
  return { domain: 'media_player', service: 'join', serviceData: { group_members: speakerIds }, target: { entity_id: mainId } };
}

export function unjoinRequest(speakerId: string): MaServiceRequest {
  return { domain: 'media_player', service: 'unjoin', target: { entity_id: speakerId } };
}

export function volumeRequest(speakerId: string, level: number): MaServiceRequest {
  return { domain: 'media_player', service: 'volume_set', serviceData: { volume_level: Math.round(Math.max(0, Math.min(1, level)) * 100) / 100 }, target: { entity_id: speakerId } };
}

/** Move what the main player is playing to another speaker, and carry on playing there. */
export function transferRequest(mainId: string, speakerId: string): MaServiceRequest {
  return { domain: 'music_assistant', service: 'transfer_queue', serviceData: { source_player: mainId, auto_play: true }, target: { entity_id: speakerId } };
}

/** The speakers a widget offers: the main player first when asked for, no repeats, no blanks. */
export function speakerList(mainId: string | undefined, speakerIds: string[] | undefined, includeMain: boolean): string[] {
  const out: string[] = [];
  if (includeMain && mainId) out.push(mainId);
  for (const id of speakerIds ?? []) if (id && !out.includes(id) && (includeMain || id !== mainId)) out.push(id);
  return out;
}

export function volumeOf(entity: EntityLike | null | undefined): number | null {
  const level = entity?.attributes?.volume_level;
  return typeof level === 'number' && Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : null;
}
