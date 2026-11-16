import type { DisplayEntity } from '@/types/home-assistant';
import type { MediaDevicePair } from '@/types/dashboard';

// "Virtual" media players — a physical speaker that HA shows twice (its native
// integration entity + a Music Assistant entity). This module classifies the
// real players, resolves which of a pair's two entities is actually active
// (Siri-started shows on native; Dashable-started shows on MA), and suggests
// automatic pairings by name.

export type PlayerKind = 'music-assistant' | 'apple' | 'sonos' | 'cast' | 'dlna' | 'other';

export const PLAYER_KIND_LABEL: Record<PlayerKind, string> = {
  'music-assistant': 'Music Assistant',
  apple: 'Apple / AirPlay',
  sonos: 'Sonos',
  cast: 'Google / Cast',
  dlna: 'DLNA',
  other: 'Other',
};

/** Music Assistant players expose these attributes (native ones never do).
 * This is an attribute-only heuristic — prefer isMaEntity() when a registry
 * platform is available, since MA doesn't always publish these attributes. */
export const isMaPlayer = (entity?: DisplayEntity | null): boolean =>
  !!(entity?.attributes && (
    entity.attributes.active_queue !== undefined ||
    entity.attributes.mass_player_id !== undefined ||
    entity.attributes.mass_player_type !== undefined
  ));

/** Authoritative Music Assistant check: the entity's integration platform is
 * `music_assistant`. Falls back to the attribute heuristic when the registry
 * platform isn't known (e.g. registry fetch failed). */
export const isMaEntity = (entity?: DisplayEntity | null, platform?: string): boolean => {
  const p = (platform || '').toLowerCase();
  if (p === 'music_assistant' || p === 'mass') return true;
  return isMaPlayer(entity);
};

/** Best-effort device kind from the integration platform, falling back to
 * attribute heuristics when the platform isn't known. */
export const detectPlayerKind = (entity: DisplayEntity | undefined, platform?: string): PlayerKind => {
  if (isMaEntity(entity, platform)) return 'music-assistant';
  const p = (platform || '').toLowerCase();
  if (p === 'apple_tv') return 'apple';
  if (p === 'sonos') return 'sonos';
  if (p === 'cast') return 'cast';
  if (p === 'dlna_dmr' || p === 'dlna') return 'dlna';
  const a = entity?.attributes || {};
  if (typeof a.app_name === 'string' || a.app_id !== undefined) return 'cast';
  if (a.group_members !== undefined && a.night_sound !== undefined) return 'sonos';
  return 'other';
};

const STATE_RANK: Record<string, number> = { playing: 3, buffering: 2, paused: 1 };
const rank = (e?: DisplayEntity | null): number => (e ? (STATE_RANK[e.state] ?? 0) : -1);

export interface ResolvedPlayer {
  entityId: string;
  source: 'ma' | 'native';
  entity: DisplayEntity;
}

/** Pick the entity of a pair that reflects what's actually playing right now.
 * Higher activity wins (playing > buffering > paused > idle); on a tie both
 * are actively playing, so the most recently updated one is the real source.
 * When neither is active, prefer MA (the reliable control target). */
export const resolveActivePlayer = (
  pair: MediaDevicePair,
  entities: Record<string, DisplayEntity>,
): ResolvedPlayer | null => {
  const nat = pair.nativeEntityId ? entities[pair.nativeEntityId] : undefined;
  const ma = pair.maEntityId ? entities[pair.maEntityId] : undefined;
  const rn = rank(nat), rm = rank(ma);

  if (rn <= 0 && rm <= 0) {
    if (ma) return { entityId: pair.maEntityId!, source: 'ma', entity: ma };
    if (nat) return { entityId: pair.nativeEntityId!, source: 'native', entity: nat };
    return null;
  }
  if (rn > rm && nat) return { entityId: pair.nativeEntityId!, source: 'native', entity: nat };
  if (rm > rn && ma) return { entityId: pair.maEntityId!, source: 'ma', entity: ma };

  // Both active at the same rank → the more recently changed one is real.
  const tn = nat ? Date.parse(nat.last_updated) || 0 : 0;
  const tm = ma ? Date.parse(ma.last_updated) || 0 : 0;
  if (tm >= tn && ma) return { entityId: pair.maEntityId!, source: 'ma', entity: ma };
  if (nat) return { entityId: pair.nativeEntityId!, source: 'native', entity: nat };
  return ma ? { entityId: pair.maEntityId!, source: 'ma', entity: ma } : null;
};

export interface ResolvedMediaRef {
  /** The concrete entity_id to read state from and send services to. */
  entityId: string;
  entity: DisplayEntity | null;
  /** Which side of a pair resolved active; null for a plain entity. */
  source: 'ma' | 'native' | null;
  isPair: boolean;
}

/** Resolve a widget target that may be a `pair:<id>` virtual device into the
 * entity that's actually active right now. Plain entity ids pass through
 * unchanged. Use anywhere a media_player target can be a virtual device
 * (slider volume, media presets, entity value, etc.). */
export const resolveMediaRef = (
  ref: string | undefined | null,
  entities: Record<string, DisplayEntity>,
  pairs: MediaDevicePair[],
): ResolvedMediaRef | null => {
  if (!ref) return null;
  if (!ref.startsWith('pair:')) {
    return { entityId: ref, entity: entities[ref] ?? null, source: null, isPair: false };
  }
  const pair = pairs.find(p => p.id === ref.slice(5));
  if (!pair) return null;
  const resolved = resolveActivePlayer(pair, entities);
  if (resolved) return { entityId: resolved.entityId, entity: resolved.entity, source: resolved.source, isPair: true };
  // Pair exists but neither side is available yet — fall back to a stable id so
  // controls still target the right speaker once it comes online.
  const fallbackId = pair.maEntityId || pair.nativeEntityId;
  if (!fallbackId) return null;
  return { entityId: fallbackId, entity: entities[fallbackId] ?? null, source: null, isPair: true };
};

/** Attribute stamped on synthetic `pair:<id>` entities carrying the entity_id
 * of the live source they mirror. Service-call layers use it to resolve a
 * pair target to the real player. */
export const PAIR_SOURCE_ATTR = '_dashable_pair_source';

/** Build the synthetic media_player entity that represents a virtual device in
 * the entity store. It mirrors the live side's state/attributes (so every
 * widget's state reads, condition checks and attribute pickers just work) under
 * the pair's own id and display name. Returns null when neither side exists. */
export const buildPairEntity = (
  pair: MediaDevicePair,
  entities: Record<string, DisplayEntity>,
): DisplayEntity | null => {
  const resolved = resolveActivePlayer(pair, entities);
  if (!resolved) return null;
  const src = resolved.entity;
  return {
    id: `pair:${pair.id}`,
    domain: 'media_player',
    state: src.state,
    last_updated: src.last_updated,
    attributes: {
      ...src.attributes,
      friendly_name: pair.name || src.attributes?.friendly_name,
      [PAIR_SOURCE_ATTR]: resolved.entityId,
    },
  };
};

/** Resolve a service-call entity target that may be (or contain) `pair:<id>`
 * refs into real entity ids, using the synthetic entities' source attribute. */
export const resolveServiceTargetIds = (
  entityId: string | string[],
  entities: Record<string, DisplayEntity>,
): string | string[] => {
  const one = (id: string): string =>
    id.startsWith('pair:') ? (entities[id]?.attributes?.[PAIR_SOURCE_ATTR] || id) : id;
  return Array.isArray(entityId) ? entityId.map(one) : one(entityId);
};

const genId = (name: string): string =>
  `pair-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device'}-${Math.random().toString(36).slice(2, 6)}`;

// Generic device-type words integrations tack onto a friendly name that Music
// Assistant drops — stripping the trailing one lets "Dining Room Google Speaker"
// (Cast) match "Dining Room" (MA), and "HA Voice Media Player" match "HA Voice".
// Ordered longest-first so multi-word suffixes win over their prefixes.
const GENERIC_SUFFIXES = [
  'google nest mini', 'google nest hub', 'google nest audio', 'google home mini',
  'google home max', 'google home', 'google speaker', 'google cast', 'google nest',
  'nest hub', 'nest mini', 'nest audio', 'media player', 'chromecast', 'speaker',
];

// Normalize a friendly name for matching: drop trailing "(2)/2/3" suffixes MA
// adds, punctuation, case, and one trailing generic device word.
// "Kitchen HomePod 2" ~ "Kitchen HomePod"; "Dining Room Google Speaker" ~ "Dining Room".
const normalizeName = (name: string): string => {
  let s = name.toLowerCase().replace(/\s*[\(\[]?\d+[\)\]]?\s*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
  for (const g of GENERIC_SUFFIXES) {
    if (s === g) return '';
    if (s.endsWith(' ' + g)) { s = s.slice(0, -(g.length + 1)).trim(); break; }
  }
  return s;
};

/** A media_player's device-registry entry, as needed for hardware matching. */
export interface DeviceRegInfo {
  identifiers?: Array<[string, string] | string[]>;
  connections?: Array<[string, string] | string[]>;
}

const HEX12 = /^[0-9a-f]{12}$/;
const normTok = (s: string): string => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Hardware match keys for one device: its registry identifier values and MAC
 * connections, normalized. Music Assistant encodes the real hardware id in its
 * identifier (`RINCON_…` Sonos, a Cast UUID, or `ap<mac>`/`up<mac>` AirPlay/eSP),
 * which then joins onto the native integration's identifier or MAC. Stripping an
 * `ap`/`up` prefix that leaves exactly 12 hex recovers the underlying MAC. */
export const deviceMatchTokens = (info?: DeviceRegInfo | null): string[] => {
  const out = new Set<string>();
  for (const id of info?.identifiers || []) {
    const n = normTok(id[1]);
    if (n.length >= 6) out.add(n);
    const dep = n.replace(/^(ap|up)/, '');
    if (HEX12.test(dep)) out.add(dep);
  }
  for (const c of info?.connections || []) {
    if (c[0] === 'mac') { const n = normTok(c[1]); if (n.length >= 6) out.add(n); }
  }
  return [...out];
};

export interface AutoPairOptions {
  /** entity_id → integration platform (authoritative MA detection). */
  platforms?: Record<string, string>;
  /** entity_id → hardware match tokens (from deviceMatchTokens). Primary signal. */
  tokens?: Record<string, string[]>;
  /** entity_id → friendly name from the registry (used when the live state
   * store lacks friendly_name, e.g. offline cache). Improves name matching and
   * the default device name. */
  names?: Record<string, string>;
}

/** Best available friendly name for an entity: live state → registry → object id. */
export const bestName = (
  entity?: DisplayEntity | null,
  regName?: string,
): string =>
  entity?.attributes?.friendly_name || regName || (entity?.id || '').replace('media_player.', '') || '';

/** Suggest native↔MA pairings, skipping entities already in an existing pair.
 * Primary signal is a shared hardware id from the device registry (survives
 * renames); friendly-name matching is the fallback for entities without one. */
export const buildAutoPairs = (
  entities: Record<string, DisplayEntity>,
  existing: MediaDevicePair[],
  opts: AutoPairOptions = {},
): MediaDevicePair[] => {
  const { platforms, tokens, names } = opts;
  const nameFor = (e: DisplayEntity) => bestName(e, names?.[e.id]);
  const used = new Set<string>();
  existing.forEach(p => { if (p.nativeEntityId) used.add(p.nativeEntityId); if (p.maEntityId) used.add(p.maEntityId); });

  const players = Object.values(entities).filter(e => e.id.startsWith('media_player.') && !used.has(e.id));
  const isMa = (e: DisplayEntity) => isMaEntity(e, platforms?.[e.id]);
  const ma = players.filter(isMa);
  const native = players.filter(e => !isMa(e));

  const out: MediaDevicePair[] = [];
  const pairUp = (nat: DisplayEntity, m: DisplayEntity) => {
    used.add(nat.id); used.add(m.id);
    const name = nameFor(m) || nameFor(nat);
    out.push({ id: genId(name), name, nativeEntityId: nat.id, maEntityId: m.id });
  };

  // Pass 1 — hardware id. Index native entities by every match token, then look
  // each MA entity up by its own tokens (first unused native wins).
  if (tokens) {
    const natByToken = new Map<string, DisplayEntity>();
    for (const n of native) for (const t of (tokens[n.id] || [])) if (!natByToken.has(t)) natByToken.set(t, n);
    for (const m of ma) {
      if (used.has(m.id)) continue;
      for (const t of (tokens[m.id] || [])) {
        const nat = natByToken.get(t);
        if (nat && !used.has(nat.id)) { pairUp(nat, m); break; }
      }
    }
  }

  // Pass 2 — friendly name (suffix-normalized), for anything still unpaired.
  const nameOf = (e: DisplayEntity) => normalizeName(nameFor(e));
  const nativeByName = new Map<string, DisplayEntity>();
  for (const n of native) { if (used.has(n.id)) continue; const k = nameOf(n); if (k && !nativeByName.has(k)) nativeByName.set(k, n); }
  for (const m of ma) {
    if (used.has(m.id)) continue;
    const nat = nativeByName.get(nameOf(m));
    if (nat && !used.has(nat.id)) pairUp(nat, m);
  }
  return out;
};

export const newPairId = genId;
