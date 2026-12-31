// The Status Grid: which entities it covers, how healthy each one is, what to
// call it, and how to lay the tiles out. Pure functions, no React and no
// Home Assistant connection, so they can be tested on their own.

export type StatusLevel = 'ok' | 'warn' | 'bad' | 'info' | 'off';
export const STATUS_LEVELS: StatusLevel[] = ['bad', 'warn', 'info', 'ok', 'off'];
export const STATUS_COLORS: Record<StatusLevel, string> = { ok: '#22c55e', warn: '#f59e0b', bad: '#ef4444', info: '#3b82f6', off: '#4b5563' };
/** Worst first. */
const SEVERITY: Record<StatusLevel, number> = { bad: 0, warn: 1, info: 2, off: 3, ok: 4 };

/** The little the module needs to know about an entity. */
export interface StatusEntity { state: string; attributes?: Record<string, any>; last_changed?: string; last_updated?: string }
/** What Home Assistant's registries say about entities. Every part is optional. */
export interface StatusRegistry {
  entityAreas?: Record<string, string>;
  entityLabels?: Record<string, string[]>;
  entityPlatforms?: Record<string, string>;
  entityDevices?: Record<string, string>;
  entityKinds?: Record<string, string>;
  hiddenEntities?: Record<string, true>;
  deviceNames?: Record<string, string>;
  deviceVia?: Record<string, string>;
  deviceMacs?: Record<string, string>;
}

/** Which entities to show. Every rule that is set must hold. */
export interface StatusFilter {
  integration?: string;
  /** One domain, or several separated by commas. */
  domain?: string;
  deviceClass?: string;
  /** Part of a name or entity id; `*` stands for anything; commas separate alternatives. */
  match?: string;
  areaId?: string;
  labelId?: string;
  /** States the entity must be able to take (its `options` attribute lists them all). */
  canBe?: string[];
  /** Always shown, whatever the rules say. */
  entities?: string[];
  /** Never shown. */
  exclude?: string[];
}

export const MAX_STATUS_TILES = 400;

type Settings = Record<string, any>;
const clean = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()) : []);

/** The filter held in a widget's settings. */
export function statusFilterOf(widget: Settings): StatusFilter {
  return {
    integration: clean(widget.statusIntegration), domain: clean(widget.statusDomain), deviceClass: clean(widget.statusDeviceClass), match: clean(widget.statusMatch),
    areaId: clean(widget.statusAreaId), labelId: clean(widget.statusLabelId), canBe: list(widget.statusCanBe), entities: list(widget.statusEntities), exclude: list(widget.statusExcludeEntities),
  };
}

/** True when at least one rule is set (hand-picked entities aside). */
export const hasStatusRules = (f: StatusFilter): boolean =>
  !!(f.integration || f.domain || f.deviceClass || f.match || f.areaId || f.labelId || (f.canBe && f.canBe.length));
/** True when the rules cannot be judged without the registry. */
export const statusNeedsRegistry = (f: StatusFilter): boolean => !!(f.integration || f.areaId || f.labelId);

const escapeRe = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
/** `web*` → a test; a pattern with no `*` matches anywhere in the text. */
export function matcher(pattern: string | undefined): ((text: string) => boolean) | null {
  const parts = (pattern || '').split(',').map(p => p.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return null;
  const tests = parts.map(p => (p.includes('*') ? new RegExp(`^${p.split('*').map(escapeRe).join('.*')}$`) : new RegExp(escapeRe(p))));
  return text => { const t = text.toLowerCase(); return tests.some(re => re.test(t)); };
}

const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf('.'));

/** The entity ids a filter covers, in id order: the hand-picked ones first, then everything the rules find. */
export function selectStatusEntities(filter: StatusFilter, entities: Record<string, StatusEntity>, registry: StatusRegistry | null): string[] {
  const exclude = new Set(filter.exclude || []);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of filter.entities || []) {
    if (!entities[id] || exclude.has(id) || seen.has(id)) continue;
    seen.add(id); out.push(id);
  }
  if (!hasStatusRules(filter)) return out.slice(0, MAX_STATUS_TILES);
  if (statusNeedsRegistry(filter) && !registry) return out.slice(0, MAX_STATUS_TILES);

  const domains = (filter.domain || '').split(',').map(d => d.trim()).filter(Boolean);
  const nameTest = matcher(filter.match);
  const canBe = filter.canBe || [];
  const found: string[] = [];
  for (const id of Object.keys(entities)) {
    if (seen.has(id) || exclude.has(id)) continue;
    if (registry?.hiddenEntities?.[id]) continue;
    if (domains.length && !domains.includes(domainOf(id))) continue;
    const entity = entities[id];
    const attrs = entity?.attributes || {};
    if (filter.deviceClass && attrs.device_class !== filter.deviceClass) continue;
    if (filter.integration && registry?.entityPlatforms?.[id] !== filter.integration) continue;
    if (filter.areaId && registry?.entityAreas?.[id] !== filter.areaId) continue;
    if (filter.labelId && !(registry?.entityLabels?.[id] || []).includes(filter.labelId)) continue;
    if (canBe.length) {
      const options: unknown = attrs.options;
      if (!Array.isArray(options) || !canBe.every(s => options.includes(s))) continue;
    }
    if (nameTest && !nameTest(id) && !nameTest(String(attrs.friendly_name || ''))) continue;
    found.push(id);
  }
  found.sort();
  return [...out, ...found].slice(0, MAX_STATUS_TILES);
}

// ---------------------------------------------------------------- levels

const WORDS: Record<Exclude<StatusLevel, 'off'>, string[]> = {
  ok: ['up', 'online', 'connected', 'home', 'running', 'ok', 'okay', 'healthy', 'active', 'ready', 'available', 'normal', 'good', 'operational', 'idle', 'standby', 'closed', 'locked', 'success', 'passing', 'alive', 'reachable', 'started', 'charging', 'full'],
  warn: ['pending', 'warning', 'warn', 'degraded', 'upgrading', 'updating', 'provisioning', 'adopting', 'heartbeat_missed', 'firmware_mismatch', 'deleting', 'restarting', 'starting', 'stopping', 'initializing', 'connecting',
    'unstable', 'slow', 'low', 'open', 'unlocked', 'opening', 'closing', 'retrying', 'stale', 'created', 'buffering'],
  bad: ['down', 'offline', 'disconnected', 'not_home', 'error', 'failed', 'failure', 'fail', 'problem', 'critical', 'unhealthy', 'fault', 'faulted', 'alarm', 'dead', 'stopped', 'crashed', 'timeout', 'timed_out', 'unreachable',
    'inform_error', 'adoption_failed', 'isolated', 'exited', 'jammed', 'triggered', 'lost', 'missing', 'unsafe'],
  info: ['maintenance', 'paused', 'pause', 'disabled', 'snoozed', 'muted', 'scheduled'],
};
const WORD_LEVEL = new Map<string, StatusLevel>();
for (const level of ['ok', 'warn', 'bad', 'info'] as const) for (const w of WORDS[level]) WORD_LEVEL.set(w, level);
const NOTHING = new Set(['unavailable', 'unknown', 'none', 'null', '']);

/** Binary sensors where "on" is the good news, and where it is the bad news. */
const ON_IS_OK = new Set(['connectivity', 'running', 'power', 'plug', 'presence', 'battery_charging']);
const ON_IS_BAD = new Set(['problem', 'safety', 'smoke', 'moisture', 'gas', 'tamper', 'carbon_monoxide', 'battery', 'cold', 'heat']);
const ON_IS_OPEN = new Set(['door', 'window', 'opening', 'garage_door', 'lock']);
const ON_IS_NEWS = new Set(['motion', 'occupancy', 'sound', 'vibration', 'moving', 'light']);

export interface LevelOptions {
  /** The user's own readings: a state and the level it stands for. They win over everything else. */
  levels?: Record<string, StatusLevel>;
  warnAt?: number;
  badAt?: number;
  /** Numbers get worse as they fall (a battery) instead of as they rise (a temperature). */
  lowIsBad?: boolean;
}

/** How healthy one entity is. */
export function levelOf(entityId: string, entity: StatusEntity | undefined, options: LevelOptions = {}): StatusLevel {
  if (!entity) return 'off';
  const raw = String(entity.state ?? '');
  const state = raw.trim().toLowerCase();
  const own = options.levels?.[state] ?? options.levels?.[raw];
  if (own) return own;
  if (NOTHING.has(state)) return 'off';

  if (state !== '' && !isNaN(Number(state))) {
    const v = Number(state);
    const { warnAt, badAt, lowIsBad } = options;
    if (typeof badAt === 'number' && (lowIsBad ? v <= badAt : v >= badAt)) return 'bad';
    if (typeof warnAt === 'number' && (lowIsBad ? v <= warnAt : v >= warnAt)) return 'warn';
    return 'ok';
  }

  const domain = domainOf(entityId);
  if (state === 'on' || state === 'off') {
    const on = state === 'on';
    if (domain === 'update') return on ? 'warn' : 'ok';
    if (domain === 'binary_sensor') {
      const dc = String(entity.attributes?.device_class || '');
      if (ON_IS_BAD.has(dc)) return on ? 'bad' : 'ok';
      if (ON_IS_OPEN.has(dc)) return on ? 'warn' : 'ok';
      if (dc === 'update') return on ? 'warn' : 'ok';
      if (ON_IS_NEWS.has(dc)) return on ? 'ok' : 'off';
      if (ON_IS_OK.has(dc) || !dc) return on ? 'ok' : 'bad';
      return on ? 'ok' : 'off';
    }
    return on ? 'ok' : 'off';
  }
  return WORD_LEVEL.get(state) ?? 'off';
}

// ----------------------------------------------------------------- names

const pretty = (entityId: string) => { const o = entityId.slice(entityId.indexOf('.') + 1).replace(/_/g, ' '); return o.charAt(0).toUpperCase() + o.slice(1); };
const friendly = (entityId: string, entity: StatusEntity | undefined) => String(entity?.attributes?.friendly_name || '').trim() || pretty(entityId);

/** "not_home" → "Not home". */
export function stateLabel(state: unknown): string {
  const s = String(state ?? '').replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/** What an on/off entity's state means in words, by its kind. */
const ON_OFF_WORDS: Record<string, [on: string, off: string]> = {
  connectivity: ['Connected', 'Disconnected'], problem: ['Problem', 'OK'], running: ['Running', 'Stopped'], power: ['On', 'Off'], plug: ['Plugged in', 'Unplugged'],
  battery: ['Low', 'OK'], battery_charging: ['Charging', 'Not charging'], door: ['Open', 'Closed'], window: ['Open', 'Closed'], garage_door: ['Open', 'Closed'], opening: ['Open', 'Closed'],
  lock: ['Unlocked', 'Locked'], moisture: ['Wet', 'Dry'], smoke: ['Smoke', 'Clear'], gas: ['Gas', 'Clear'], carbon_monoxide: ['Detected', 'Clear'], safety: ['Unsafe', 'Safe'],
  tamper: ['Tampered', 'Clear'], motion: ['Motion', 'Clear'], occupancy: ['Occupied', 'Clear'], presence: ['Home', 'Away'], update: ['Update available', 'Up to date'],
  heat: ['Hot', 'Normal'], cold: ['Cold', 'Normal'], vibration: ['Vibration', 'Still'], sound: ['Sound', 'Quiet'], light: ['Light', 'Dark'],
};

/** The state as a person would say it: "Connected" for a connectivity sensor that is on, "Update available" for an update, "Away" for someone not home. */
export function stateWords(entityId: string, entity: StatusEntity | undefined): string {
  const state = String(entity?.state ?? '').toLowerCase();
  const domain = entityId.split('.')[0];
  if (state === 'on' || state === 'off') {
    const kind = domain === 'update' ? 'update' : domain === 'binary_sensor' ? String(entity?.attributes?.device_class || '') : '';
    const words = ON_OFF_WORDS[kind];
    if (words) return words[state === 'on' ? 0 : 1];
  }
  if (domain === 'device_tracker' || domain === 'person') { if (state === 'home') return 'Home'; if (state === 'not_home') return 'Away'; }
  return stateLabel(entity?.state);
}

/**
 * The largest type, up to `base`, at which the longest word of `text` fits
 * `width`, so a name wraps between words and never through one. `tight` says
 * even the smallest size is too wide, and the word may then be broken.
 */
export function fitNameSize(text: string, base: number, width: number, smallest = 7): { size: number; tight: boolean } {
  const longest = Math.max(1, ...text.split(/\s+/).map(word => word.length));
  const fitted = width / (longest * 0.62);
  return { size: Math.max(smallest, Math.min(base, fitted)), tight: fitted < smallest };
}

/**
 * What to call each tile: its device's name when Home Assistant knows one and no
 * other tile shares that device; otherwise its own name, with the words every
 * such name ends in taken off ("Website Status" → "Website").
 */
export function tileNames(ids: string[], entities: Record<string, StatusEntity>, registry: StatusRegistry | null): Record<string, string> {
  const perDevice = new Map<string, number>();
  for (const id of ids) { const d = registry?.entityDevices?.[id]; if (d) perDevice.set(d, (perDevice.get(d) || 0) + 1); }
  const names: Record<string, string> = {};
  const own: string[] = [];
  for (const id of ids) {
    const d = registry?.entityDevices?.[id];
    const deviceName = d && perDevice.get(d) === 1 ? registry?.deviceNames?.[d] : undefined;
    if (deviceName) names[id] = deviceName; else own.push(id);
  }
  if (own.length) {
    const words = own.map(id => friendly(id, entities[id]).split(/\s+/));
    let cut = 0;
    if (own.length > 1) {
      const shortest = Math.min(...words.map(w => w.length));
      while (cut < shortest - 1 && words.every(w => w[w.length - 1 - cut].toLowerCase() === words[0][words[0].length - 1 - cut].toLowerCase())) cut += 1;
    }
    own.forEach((id, i) => { names[id] = (cut ? words[i].slice(0, words[i].length - cut) : words[i]).join(' '); });
  }
  return names;
}

// --------------------------------------------------------------- details

export type StatusDetail = 'none' | 'state' | 'since' | 'sibling';

/** How long ago, in a few characters: "now", "5 min", "3 h", "2 d". */
export function sinceText(ms: number): string {
  if (!isFinite(ms) || ms < 0) return '';
  const s = Math.floor(ms / 1000);
  if (s < 45) return 'now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}

const trimNumber = (v: number): string => {
  const a = Math.abs(v);
  const text = a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

/** An entity's value as short text: a number with its unit, a time as "how long ago", anything else as words. */
export function valueText(entity: StatusEntity | undefined, now: number): string {
  if (!entity) return '';
  const state = String(entity.state ?? '');
  if (NOTHING.has(state.toLowerCase())) return '';
  const unit = String(entity.attributes?.unit_of_measurement || '');
  if (state !== '' && !isNaN(Number(state))) return `${trimNumber(Number(state))}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
  if (entity.attributes?.device_class === 'timestamp') { const t = Date.parse(state); if (!isNaN(t)) return sinceText(Math.abs(now - t)); }
  return stateLabel(state);
}

// The registry lists entity → device; widgets ask the other way round, often, so
// the reverse is worked out once per registry.
const DEVICE_INDEX = new WeakMap<object, Map<string, string[]>>();
function onDevice(registry: StatusRegistry, device: string): string[] {
  const map = registry.entityDevices!;
  let index = DEVICE_INDEX.get(map);
  if (!index) {
    index = new Map();
    for (const id of Object.keys(map)) { const d = map[id]; const at = index.get(d); if (at) at.push(id); else index.set(d, [id]); }
    DEVICE_INDEX.set(map, index);
  }
  return index.get(device) || [];
}

/** The other entities of the same device (or, with no registry, the ones whose ids share its stem). */
export function siblingsOf(entityId: string, entities: Record<string, StatusEntity>, registry: StatusRegistry | null): Array<{ entityId: string; key: string; name: string }> {
  const device = registry?.entityDevices?.[entityId];
  let ids: string[] = [];
  if (device) ids = onDevice(registry!, device).filter(id => id !== entityId && entities[id]);
  else {
    const stem = stemOf(entityId);
    if (stem) ids = Object.keys(entities).filter(id => id !== entityId && id.slice(id.indexOf('.') + 1).startsWith(`${stem}_`));
  }
  const deviceName = device ? registry?.deviceNames?.[device] : undefined;
  const stem = stemOf(entityId);
  return ids.sort().map(id => {
    const object = id.slice(id.indexOf('.') + 1);
    const key = registry?.entityKinds?.[id] || (stem && object.startsWith(`${stem}_`) ? object.slice(stem.length + 1) : object);
    let name = friendly(id, entities[id]);
    if (deviceName && name.toLowerCase().startsWith(deviceName.toLowerCase() + ' ')) name = name.slice(deviceName.length + 1);
    return { entityId: id, key, name: name.charAt(0).toUpperCase() + name.slice(1) };
  });
}

/** "website_status" → "website": the id without its last word. */
function stemOf(entityId: string): string {
  const object = entityId.slice(entityId.indexOf('.') + 1);
  const at = object.lastIndexOf('_');
  return at > 0 ? object.slice(0, at) : '';
}

/** The sibling a key points at: by what the integration calls it first, then by how its id ends. */
export function siblingFor(entityId: string, key: string, entities: Record<string, StatusEntity>, registry: StatusRegistry | null): string | null {
  if (!key) return null;
  const device = registry?.entityDevices?.[entityId];
  if (device) {
    const same = onDevice(registry!, device).filter(id => id !== entityId && entities[id]);
    const byKind = same.find(id => registry?.entityKinds?.[id] === key);
    if (byKind) return byKind;
    const byId = same.find(id => id.endsWith(`_${key}`));
    if (byId) return byId;
  }
  // No device to go by: take words off the end of the id until a neighbour turns up.
  const words = entityId.slice(entityId.indexOf('.') + 1).split('_');
  for (let drop = 1; drop <= Math.min(3, words.length - 1); drop += 1) {
    const stem = words.slice(0, words.length - drop).join('_');
    for (const domain of ['sensor', 'binary_sensor']) {
      const id = `${domain}.${stem}_${key}`;
      if (id !== entityId && entities[id]) return id;
    }
  }
  return null;
}

// ----------------------------------------------------------------- tiles

export interface StatusTile { entityId: string; name: string; level: StatusLevel; state: string; stateText: string; detail: string }
export interface TileOptions extends LevelOptions {
  detail?: StatusDetail;
  detailKey?: string;
  sort?: 'name' | 'worst' | 'none';
  /** Leave the healthy ones out. */
  problemsOnly?: boolean;
  limit?: number;
  now?: number;
  /** Each tile's sibling, when already looked up (saves finding them again on every state change). */
  siblings?: Record<string, string | null>;
}

/** One tile per entity, named, graded and ordered. */
export function buildTiles(ids: string[], entities: Record<string, StatusEntity>, registry: StatusRegistry | null, options: TileOptions = {}): StatusTile[] {
  const now = options.now ?? Date.now();
  const names = tileNames(ids, entities, registry);
  let tiles: StatusTile[] = ids.map(id => {
    const entity = entities[id];
    const level = levelOf(id, entity, options);
    const stateText = stateWords(id, entity) || 'Unknown';
    let detail = '';
    if (options.detail === 'state') detail = valueText(entity, now) || stateText;
    else if (options.detail === 'since') { const t = Date.parse(entity?.last_changed || entity?.last_updated || ''); detail = isNaN(t) ? '' : sinceText(now - t); }
    else if (options.detail === 'sibling') { const sib = options.siblings ? options.siblings[id] : siblingFor(id, options.detailKey || '', entities, registry); detail = sib ? valueText(entities[sib], now) : ''; }
    return { entityId: id, name: names[id] || id, level, state: String(entity?.state ?? ''), stateText, detail };
  });
  if (options.problemsOnly) tiles = tiles.filter(t => t.level !== 'ok');
  const sort = options.sort || 'name';
  const byName = (a: StatusTile, b: StatusTile) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  if (sort === 'name') tiles.sort(byName);
  else if (sort === 'worst') tiles.sort((a, b) => SEVERITY[a.level] - SEVERITY[b.level] || byName(a, b));
  return typeof options.limit === 'number' && options.limit > 0 ? tiles.slice(0, options.limit) : tiles;
}

/** One level for a whole group: a problem anywhere shows, then a warning; a group that is otherwise fine stays fine. */
export function groupLevel(levels: StatusLevel[]): StatusLevel {
  for (const level of ['bad', 'warn', 'ok', 'info'] as const) if (levels.includes(level)) return level;
  return 'off';
}

export function countLevels(tiles: Array<{ level: StatusLevel }>): Record<StatusLevel, number> {
  const counts: Record<StatusLevel, number> = { ok: 0, warn: 0, bad: 0, info: 0, off: 0 };
  for (const t of tiles) counts[t.level] += 1;
  return counts;
}

const DEFAULT_LABELS: Record<StatusLevel, string> = { ok: 'OK', warn: 'Warning', bad: 'Problem', info: 'Maintenance', off: 'Unknown' };

/** What to call each level: the state most of its tiles are in ("Up", "Down"), or a plain word when it is empty. */
export function levelLabels(tiles: StatusTile[], canBe: string[] = []): Record<StatusLevel, string> {
  const labels = { ...DEFAULT_LABELS };
  if (canBe.includes('up')) labels.ok = 'Up';
  if (canBe.includes('down')) labels.bad = 'Down';
  if (canBe.includes('pending')) labels.warn = 'Pending';
  if (canBe.includes('connected')) labels.ok = 'Connected';
  if (canBe.includes('disconnected')) labels.bad = 'Disconnected';
  for (const level of STATUS_LEVELS) {
    if (level === 'off') continue;
    const tally = new Map<string, number>();
    for (const t of tiles) if (t.level === level) tally.set(t.stateText, (tally.get(t.stateText) || 0) + 1);
    // Several states sharing a level keep the plain word.
    if (tally.size === 1) labels[level] = [...tally.keys()][0];
  }
  return labels;
}

/** One line that sums the lot up: "All 42 up", "3 down", "1 pending". */
export function headline(tiles: StatusTile[], labels: Record<StatusLevel, string>): { text: string; level: StatusLevel } {
  const counts = countLevels(tiles);
  if (tiles.length === 0) return { text: 'Nothing to show', level: 'off' };
  for (const level of ['bad', 'warn'] as const) if (counts[level] > 0) return { text: `${counts[level]} ${labels[level].toLowerCase()}`, level };
  if (counts.ok === tiles.length) return { text: `All ${tiles.length} ${labels.ok === 'OK' ? 'OK' : labels.ok.toLowerCase()}`, level: 'ok' };
  if (counts.info > 0) return { text: `${counts.info} ${labels.info.toLowerCase()}`, level: 'info' };
  return { text: `${counts.ok} of ${tiles.length} ${labels.ok === 'OK' ? 'OK' : labels.ok.toLowerCase()}`, level: counts.ok ? 'ok' : 'off' };
}

// ---------------------------------------------------------------- layout

export type StatusShape = 'hexagon' | 'square' | 'circle';
export interface TileFit {
  columns: number;
  rows: number;
  /** A tile's width. */
  size: number;
  /** A tile's height (a hexagon is taller than it is wide). */
  tileHeight: number;
  gap: number;
  /** The block all the tiles make, to centre it. */
  width: number;
  height: number;
  /** Top-left corner of each tile inside the block. */
  positions: Array<{ x: number; y: number }>;
}

const HEX_RATIO = 2 / Math.sqrt(3); // height of a pointy-top hexagon per unit of width
const ROW_STEP = Math.sqrt(3) / 2;   // how far down the next row of hexagons sits, per unit of column step

export interface FitOptions {
  /** A fixed gap in pixels; left out, the gap is a share of the tile's width. */
  gap?: number;
  gapRatio?: number;
  maxSize?: number;
  minSize?: number;
}

/**
 * The largest tiles that fit `count` of them into a box: tries every number of
 * columns and keeps the one that leaves the tiles biggest. Hexagons sit point up
 * in rows that interlock, every other row shifted half a tile.
 *
 * The columns are chosen before `maxSize` is applied. When several column counts
 * would all reach the largest size allowed, the tiles are therefore set out the
 * way they would be if they could grow, in a block shaped like the box, and not
 * in the fewest columns that happen to reach that size.
 */
export function fitTiles(count: number, width: number, height: number, shape: StatusShape, options: FitOptions = {}): TileFit {
  const n = Math.max(0, Math.floor(count));
  const empty: TileFit = { columns: 0, rows: 0, size: 0, tileHeight: 0, gap: 0, width: 0, height: 0, positions: [] };
  if (n === 0 || width <= 0 || height <= 0) return empty;
  const fixed = typeof options.gap === 'number' && options.gap >= 0 ? options.gap : null;
  const ratio = options.gapRatio ?? 0.08;
  const maxSize = options.maxSize && options.maxSize > 0 ? options.maxSize : Infinity;
  const minSize = options.minSize ?? 3;
  const hex = shape === 'hexagon';

  let best = { size: -1, columns: 1, rows: n };
  for (let columns = 1; columns <= n; columns += 1) {
    const rows = Math.ceil(n / columns);
    const across = columns + (hex && rows > 1 ? 0.5 : 0);
    let byWidth: number, byHeight: number;
    if (fixed !== null) {
      byWidth = (width + fixed) / across - fixed;
      byHeight = hex ? (height - (rows - 1) * fixed * ROW_STEP) / ((rows - 1) * ROW_STEP + HEX_RATIO) : (height + fixed) / rows - fixed;
    } else {
      byWidth = width / (across * (1 + ratio) - ratio);
      byHeight = hex ? height / ((rows - 1) * (1 + ratio) * ROW_STEP + HEX_RATIO) : height / (rows * (1 + ratio) - ratio);
    }
    const size = Math.min(byWidth, byHeight);
    if (size > best.size + 1e-6) best = { size, columns, rows };
    // Wider than the box needs: more columns only shrink the tiles from here on.
    if (rows === 1) break;
  }
  const size = Math.max(minSize, Math.min(best.size, maxSize));
  const gap = fixed !== null ? fixed : size * ratio;
  const step = size + gap;
  const rowStep = hex ? step * ROW_STEP : step;
  const tileHeight = hex ? size * HEX_RATIO : size;
  const positions: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i += 1) {
    const row = Math.floor(i / best.columns), col = i % best.columns;
    positions.push({ x: col * step + (hex && row % 2 === 1 ? step / 2 : 0), y: row * rowStep });
  }
  const usedColumns = Math.min(best.columns, n);
  return {
    columns: best.columns, rows: best.rows, size, tileHeight, gap,
    width: usedColumns * step - gap + (hex && best.rows > 1 ? step / 2 : 0),
    height: (best.rows - 1) * rowStep + tileHeight,
    positions,
  };
}

/**
 * How much larger than its usual size the text of the panel a tap opens is
 * drawn. The usual size goes with the default font size (13 pixels) and is the
 * smallest it gets. A larger font grows the panel's text with it, to at most 1.6
 * times, and to no more than leaves the panel within about two thirds of the
 * component's height (for `lines` rows of text) and a name and a value side by
 * side within its width.
 */
export function panelScale(fontSize: number, lines: number, width: number, height: number): number {
  const wanted = fontSize > 0 ? fontSize / 13 : 1;
  const room = Math.min((height * 0.66) / (30 + Math.max(1, lines) * 20), (width - 16) / 200);
  return Math.max(1, Math.min(wanted, room, 1.6));
}

/** The corners of a pointy-top hexagon in a box, pulled in by `inset` on every side. */
export function hexagonPoints(width: number, height: number, inset = 0): string {
  const w = width - inset * 2, h = height - inset * 2;
  const pts = [[w / 2, 0], [w, h / 4], [w, (h * 3) / 4], [w / 2, h], [0, (h * 3) / 4], [0, h / 4]];
  return pts.map(([x, y]) => `${(x + inset).toFixed(2)},${(y + inset).toFixed(2)}`).join(' ');
}

// --------------------------------------------------------------- presets

export interface StatusPreset { id: string; label: string; hint: string; filter: StatusFilter; detailKey?: string }
/** Ready-made answers to "what to show". Each one only fills in the filter. */
export const STATUS_PRESETS: StatusPreset[] = [
  { id: 'uptime_kuma', label: 'Uptime Kuma monitors', hint: 'Every monitor in Uptime Kuma. New ones appear by themselves.', filter: { integration: 'uptime_kuma', domain: 'sensor', canBe: ['up', 'down'] }, detailKey: 'response_time' },
  { id: 'unifi_devices', label: 'UniFi devices', hint: 'Access points, switches and gateways. Needs each device\'s State sensor switched on in Home Assistant.', filter: { integration: 'unifi', domain: 'sensor', canBe: ['connected', 'disconnected'] } },
  { id: 'unifi_clients', label: 'UniFi clients', hint: 'Every phone, computer and gadget UniFi tracks.', filter: { integration: 'unifi', domain: 'device_tracker' } },
  { id: 'connectivity', label: 'Connectivity sensors', hint: 'Anything that reports connected or not: pings, hubs, bridges.', filter: { domain: 'binary_sensor', deviceClass: 'connectivity' } },
  { id: 'problems', label: 'Problem sensors', hint: 'Anything that reports a problem.', filter: { domain: 'binary_sensor', deviceClass: 'problem' } },
  { id: 'updates', label: 'Updates', hint: 'Everything that can be updated; the ones with an update waiting stand out.', filter: { domain: 'update' } },
];

const sameList = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every(x => b.includes(x));
/** Which preset a filter is, or "custom". Hand-picked and left-out entities do not count. */
export function presetOf(filter: StatusFilter): string {
  if (!hasStatusRules(filter)) return 'custom';
  const hit = STATUS_PRESETS.find(p => (p.filter.integration || '') === (filter.integration || '') && (p.filter.domain || '') === (filter.domain || '')
    && (p.filter.deviceClass || '') === (filter.deviceClass || '') && sameList(p.filter.canBe, filter.canBe) && !filter.match && !filter.areaId && !filter.labelId);
  return hit ? hit.id : 'custom';
}
