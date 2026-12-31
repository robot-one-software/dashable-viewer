// Collection widget engine: read an array of objects out of an entity
// attribute, filter / sort / limit it, expose each record as a synthetic
// entity, and clone the container's template once per record.
//
// Pure: no React, no `@/` imports, so the widget, the entity sync, the editor
// and the unit tests all share one implementation.

import type { CollectionConfig, CollectionFilter, WidgetConfig } from '../types/dashboard';
import { evaluateCondition, readEntityPath, type ConditionEntity } from './conditions.ts';
import { parseInstant } from './timeValue.ts';

// ---------------------------------------------------------------------------
// Record entity ids
// ---------------------------------------------------------------------------

export const COLLECTION_ENTITY_PREFIX = 'collection:';
export const COLLECTION_DOMAIN = 'collection';

/** The design-time entity every template child binds to ("Current record"). */
export const recordEntityId = (widgetId: string): string => `${COLLECTION_ENTITY_PREFIX}${widgetId}:record`;

/** The entity a clone of the template reads for record n. */
export const recordInstanceEntityId = (widgetId: string, index: number): string => `${COLLECTION_ENTITY_PREFIX}${widgetId}:${index}`;

export const isCollectionEntityId = (id: string | undefined | null): boolean => !!id && id.startsWith(COLLECTION_ENTITY_PREFIX);

/** `collection:<widgetId>:record` → { widgetId, index: 'record' }; `…:3` → { widgetId, index: 3 }. */
export function parseCollectionEntityId(id: string | undefined | null): { widgetId: string; index: number | 'record' } | null {
  if (!id || !id.startsWith(COLLECTION_ENTITY_PREFIX)) return null;
  const rest = id.slice(COLLECTION_ENTITY_PREFIX.length);
  const sep = rest.lastIndexOf(':');
  if (sep <= 0) return null;
  const widgetId = rest.slice(0, sep);
  const tail = rest.slice(sep + 1);
  if (tail === 'record') return { widgetId, index: 'record' };
  const n = Number(tail);
  if (!Number.isInteger(n) || n < 0) return null;
  return { widgetId, index: n };
}

/** Whether reading `sourceEntityId` would make collection `widgetId` feed on
 * itself: the source is one of its own record entities, or a record entity of
 * another collection whose own source leads back to it. Such a collection
 * never settles (each pass rebuilds its records from the ones it just
 * published), so the source is refused everywhere it could be read or picked.
 * `sourceOf` gives the configured source entity of any collection widget. */
export function collectionSourceLoops(
  widgetId: string,
  sourceEntityId: string | undefined | null,
  sourceOf: (widgetId: string) => string | undefined | null,
): boolean {
  const seen = new Set<string>();
  let next = sourceEntityId;
  for (;;) {
    const parsed = parseCollectionEntityId(next);
    if (!parsed) return false;
    if (parsed.widgetId === widgetId) return true;
    if (seen.has(parsed.widgetId)) return false; // a loop elsewhere, not through this one
    seen.add(parsed.widgetId);
    next = sourceOf(parsed.widgetId);
  }
}

/** The "Current record" entity of a collection: the one pickers list. */
export const isRecordEntityId = (id: string | undefined | null): boolean => parseCollectionEntityId(id)?.index === 'record';

// ---------------------------------------------------------------------------
// Source
// ---------------------------------------------------------------------------

export type CollectionRecord = Record<string, unknown>;

export type ExtractReason = 'ok' | 'no-source' | 'loop' | 'unavailable' | 'not-an-array' | 'parse-error' | 'empty';

export interface ExtractResult {
  records: CollectionRecord[];
  reason: ExtractReason;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Wrap a scalar array item so it still behaves as a record ({ value }). */
const toRecord = (item: unknown, index: number): CollectionRecord => {
  if (isPlainObject(item)) return item;
  return { value: item, _scalar: true, _position: index };
};

/** Read the array behind `attributePath` on `entity`. A JSON string is parsed
 * when `parseJson` is set (or when the attribute is a string that looks like
 * an array). An object whose values are objects becomes records with `_key`. */
export function extractCollection(
  entity: ConditionEntity | null | undefined,
  attributePath: string | undefined,
  opts: { parseJson?: boolean } = {},
): ExtractResult {
  if (!entity) return { records: [], reason: 'no-source' };
  if (!attributePath) return { records: [], reason: 'no-source' };
  const st = String(entity.state ?? '').toLowerCase();
  if (st === 'unavailable' || st === 'unknown') {
    // The attribute may still be there (HA keeps attributes while unavailable
    // on some integrations); only report unavailable when it is gone too.
    const raw = readEntityPath(entity, attributePath);
    if (raw === undefined || raw === null) return { records: [], reason: 'unavailable' };
  }
  let raw = readEntityPath(entity, attributePath);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (opts.parseJson || trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        raw = JSON.parse(trimmed);
      } catch {
        return { records: [], reason: 'parse-error' };
      }
    }
  }
  if (Array.isArray(raw)) {
    const records = raw.map(toRecord);
    return { records, reason: records.length ? 'ok' : 'empty' };
  }
  if (isPlainObject(raw)) {
    const entries = Object.entries(raw);
    if (entries.length && entries.every(([, v]) => isPlainObject(v))) {
      const records = entries.map(([k, v]) => ({ ...(v as CollectionRecord), _key: k }));
      return { records, reason: 'ok' };
    }
  }
  if (raw === undefined || raw === null) return { records: [], reason: 'empty' };
  return { records: [], reason: 'not-an-array' };
}

/** Dotted-path read inside a record: 'media.url', 'tags.0'. */
export function readField(record: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  return path.split('.').reduce<unknown>((acc, part) => {
    if (acc === null || acc === undefined) return undefined;
    if (Array.isArray(acc)) {
      const n = Number(part);
      return Number.isInteger(n) ? acc[n] : undefined;
    }
    if (typeof acc === 'object') return (acc as Record<string, unknown>)[part];
    return undefined;
  }, record);
}

// ---------------------------------------------------------------------------
// Field discovery
// ---------------------------------------------------------------------------

export type FieldType = 'string' | 'number' | 'boolean' | 'datetime' | 'url' | 'array' | 'object' | 'null' | 'mixed';

export interface DiscoveredField {
  path: string;
  type: FieldType;
  /** Records (of those sampled) that carry the field. */
  coverage: number;
  /** Records sampled. */
  total: number;
  /** A representative value, for the picker's detail column. */
  sample?: unknown;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const URL_RE = /^(?:https?:\/\/|\/local\/|\/api\/|\/media\/|data:image\/)/i;

export function fieldTypeOf(value: unknown): FieldType {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return 'array';
  switch (typeof value) {
    case 'number': return 'number';
    case 'boolean': return 'boolean';
    case 'string':
      if (ISO_DATE_RE.test(value.trim()) && parseInstant(value) !== null) return 'datetime';
      if (URL_RE.test(value.trim())) return 'url';
      return 'string';
    case 'object': return 'object';
    default: return 'string';
  }
}

/** Union of field paths across up to `maxRecords` records, nested to
 * `maxDepth`, with the type seen (or 'mixed') and how many records carry it. */
export function discoverFields(
  records: CollectionRecord[],
  opts: { maxRecords?: number; maxDepth?: number } = {},
): DiscoveredField[] {
  const maxRecords = opts.maxRecords ?? 50;
  const maxDepth = opts.maxDepth ?? 3;
  const sampled = records.slice(0, maxRecords);
  const seen = new Map<string, { types: Set<FieldType>; count: number; sample?: unknown; order: number }>();
  let order = 0;

  const visit = (obj: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith('_')) continue; // our own markers (_key, _scalar, …)
      const path = prefix ? `${prefix}.${k}` : k;
      const t = fieldTypeOf(v);
      let entry = seen.get(path);
      if (!entry) {
        entry = { types: new Set(), count: 0, order: order++ };
        seen.set(path, entry);
      }
      entry.count += 1;
      if (t !== 'null') entry.types.add(t);
      if (entry.sample === undefined && v !== null && v !== undefined) entry.sample = v;
      if (isPlainObject(v) && depth < maxDepth) visit(v, path, depth + 1);
    }
  };
  sampled.forEach(r => visit(r, '', 1));

  return Array.from(seen.entries())
    .sort((a, b) => a[1].order - b[1].order)
    .map(([path, e]) => {
      let type: FieldType;
      if (e.types.size === 0) type = 'null';
      else if (e.types.size === 1) type = Array.from(e.types)[0];
      else if (e.types.size === 2 && e.types.has('url') && e.types.has('string')) type = 'string';
      else if (e.types.size === 2 && e.types.has('datetime') && e.types.has('string')) type = 'string';
      else type = 'mixed';
      return { path, type, coverage: e.count, total: sampled.length, sample: e.sample };
    });
}

// ---------------------------------------------------------------------------
// Transform
// ---------------------------------------------------------------------------

const toComparable = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

const isBlankValue = (v: unknown): boolean => v === undefined || v === null || String(v).trim() === '';

/** Whether a filter row is filled in far enough to filter with. A row with no
 * field, or with no value for an operator that compares against one, is still
 * being typed and must not hide every record. "is empty" and "is not empty"
 * take no value; "between" and "not between" need both ends. */
export function filterIsComplete(filter: CollectionFilter | null | undefined): boolean {
  if (!filter || !filter.path) return false;
  const op = filter.operator || 'eq';
  if (op === 'is_null' || op === 'is_not_null') return true;
  if (isBlankValue(filter.value)) return false;
  if ((op === 'between' || op === 'not_between') && isBlankValue(filter.value2)) return false;
  return true;
}

export function filterMatches(record: CollectionRecord, filter: CollectionFilter): boolean {
  if (!filter.path) return true;
  const actual = readField(record, filter.path);
  const normalized = typeof actual === 'boolean' ? String(actual) : actual;
  return evaluateCondition(normalized, filter.operator, filter.value, filter.value2);
}

type SortAs = NonNullable<NonNullable<CollectionConfig['transform']>['sort']>['as'];

const numeric = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
};

/** Pick the comparison from the data when `as` is 'auto': numbers when both
 * sides are numeric, instants when both parse as dates, else text. */
function compareFieldValues(a: unknown, b: unknown, as: SortAs): number {
  const mode = as && as !== 'auto' ? as : undefined;
  if (mode === 'number' || (!mode && numeric(a) !== null && numeric(b) !== null)) {
    const na = numeric(a); const nb = numeric(b);
    if (na !== null && nb !== null) return na - nb;
  }
  if (mode === 'datetime' || (!mode && typeof a === 'string' && typeof b === 'string' && ISO_DATE_RE.test(a) && ISO_DATE_RE.test(b))) {
    const ia = parseInstant(a); const ib = parseInstant(b);
    if (ia !== null && ib !== null) return ia - ib;
  }
  return toComparable(a).localeCompare(toComparable(b), undefined, { numeric: true, sensitivity: 'base' });
}

/** Filter → sort → limit → optional single index. Missing sort values go last
 * in either direction. Never mutates the input. */
export function processCollection(records: CollectionRecord[], transform: CollectionConfig['transform'] | undefined): CollectionRecord[] {
  let out = records;
  const filters = (transform?.filters || []).filter(filterIsComplete);
  if (filters.length) out = out.filter(r => filters.every(f => filterMatches(r, f)));

  const sort = transform?.sort;
  if (sort?.path) {
    const dir = sort.direction === 'desc' ? -1 : 1;
    out = out
      .map((r, i) => ({ r, i, v: readField(r, sort.path) }))
      .sort((x, y) => {
        const xm = x.v === undefined || x.v === null || x.v === '';
        const ym = y.v === undefined || y.v === null || y.v === '';
        if (xm && ym) return x.i - y.i;
        if (xm) return 1;
        if (ym) return -1;
        const c = compareFieldValues(x.v, y.v, sort.as);
        return c !== 0 ? c * dir : x.i - y.i;
      })
      .map(x => x.r);
  }

  if (typeof transform?.limit === 'number' && transform.limit > 0) out = out.slice(0, transform.limit);

  if (typeof transform?.index === 'number' && transform.index >= 0) {
    const one = out[transform.index];
    out = one ? [one] : [];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Record identity and entities
// ---------------------------------------------------------------------------

const hashString = (s: string): string => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

/** Stable key for a record: the id field when mapped and present, else a
 * hash of its content. */
export function recordKey(record: CollectionRecord, idField?: string): string {
  if (idField) {
    const v = readField(record, idField);
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  return `h${hashString(JSON.stringify(record))}`;
}

export const recordSignature = (record: CollectionRecord): string => JSON.stringify(record);

export interface RecordEntity {
  id: string;
  domain: string;
  state: string;
  attributes: Record<string, unknown>;
  last_updated: string;
  last_changed?: string;
}

export interface RecordEntityContext {
  index: number;
  count: number;
  stateField?: string;
  idField?: string;
  /** Collection name shown in pickers ("Personal News"). */
  sourceName?: string;
  /** Carried from the source entity so converge checks stay stable. */
  lastUpdated?: string;
}

/** The synthetic entity for a record. `which` is 'record' for the
 * design-time "Current record" entity, or the instance index. */
export function buildRecordEntity(widgetId: string, which: 'record' | number, record: CollectionRecord | null, ctx: RecordEntityContext): RecordEntity {
  const id = which === 'record' ? recordEntityId(widgetId) : recordInstanceEntityId(widgetId, which);
  const name = ctx.sourceName || 'Collection';
  const friendly = which === 'record' ? `${name} › Current record` : `${name} › Record ${ctx.index + 1}`;
  const base: Record<string, unknown> = record ? { ...record } : {};
  const stateRaw = ctx.stateField ? readField(record, ctx.stateField) : undefined;
  const state = record
    ? (stateRaw !== undefined && stateRaw !== null && typeof stateRaw !== 'object' ? String(stateRaw) : String(ctx.index + 1))
    : 'unavailable';
  return {
    id,
    domain: COLLECTION_DOMAIN,
    state,
    attributes: {
      ...base,
      _index: ctx.index,
      _position: ctx.index + 1,
      _count: ctx.count,
      _progress: `${ctx.index + 1} of ${ctx.count}`,
      _id: record ? recordKey(record, ctx.idField) : '',
      friendly_name: friendly,
    },
    last_updated: ctx.lastUpdated || new Date(0).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Rebinding
// ---------------------------------------------------------------------------

/** Replace every reference to one entity id with another, wherever it sits in
 * a config (entityId, condition clauses, actions, colour bindings …). Works on
 * the serialised form: record ids are specific tokens that cannot collide
 * with ordinary text. */
export function rebindEntityRefs<T>(config: T, from: string, to: string): T {
  if (!from || from === to) return config;
  const json = JSON.stringify(config);
  if (!json.includes(from)) return config;
  return JSON.parse(json.split(from).join(to)) as T;
}

/** After cloning widgets with new ids (duplicate, paste, dashboard copy),
 * point `collection:<oldId>:…` references at the new container ids. */
export function remapCollectionRefs<T>(value: T, idMap: Map<string, string>): T {
  const json = JSON.stringify(value);
  if (!json || !json.includes(COLLECTION_ENTITY_PREFIX)) return value;
  const re = /collection:([^:"\\]+):/g;
  let changed = false;
  const out = json.replace(re, (m, oldId: string) => {
    const next = idMap.get(oldId);
    if (!next || next === oldId) return m;
    changed = true;
    return `collection:${next}:`;
  });
  return changed ? (JSON.parse(out) as T) : value;
}

// ---------------------------------------------------------------------------
// Layout and template instancing
// ---------------------------------------------------------------------------

export type CollectionStyle = NonNullable<NonNullable<CollectionConfig['display']>['style']>;

export const collectionStyle = (widget: Pick<WidgetConfig, 'collectionConfig'>): CollectionStyle =>
  widget.collectionConfig?.display?.style || 'rotate';

/** The size of one record cell for the container's style: rotate fills the
 * container; ticker cells share its height and take itemWidth; feed cells
 * share its width and take itemHeight. */
export const DEFAULT_COLLECTION_GAP = 12;

const clampInt = (n: unknown, min: number, max: number, fallback: number): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : fallback;
  return Math.min(max, Math.max(min, v));
};

/** slide: records on screen at once. */
export const slideVisible = (widget: Pick<WidgetConfig, 'collectionConfig'>): number =>
  clampInt(widget.collectionConfig?.display?.visible, 1, 12, 1);

/** grid: columns × rows of one page. */
export function gridShape(widget: Pick<WidgetConfig, 'collectionConfig'>): { columns: number; rows: number } {
  const d = widget.collectionConfig?.display;
  return { columns: clampInt(d?.columns, 1, 12, 3), rows: clampInt(d?.rows, 1, 12, 2) };
}

/** Records shown at once: 1 for rotate, k for slide, columns × rows for grid,
 * Infinity for the styles that lay every record out (ticker, feed). */
export function pageSize(widget: Pick<WidgetConfig, 'collectionConfig'>): number {
  switch (collectionStyle(widget)) {
    case 'slide': return slideVisible(widget);
    case 'grid': { const g = gridShape(widget); return g.columns * g.rows; }
    case 'rotate': return 1;
    default: return Number.POSITIVE_INFINITY;
  }
}

/** The size of one record cell (the template's stage) for the widget's style:
 * the container for rotate; itemWidth / itemHeight along the scroll axis for
 * ticker / feed; an equal share of the container for slide and grid. */
export function cellSize(widget: Pick<WidgetConfig, 'width' | 'height' | 'collectionConfig'>): { width: number; height: number } {
  const d = widget.collectionConfig?.display;
  const style = collectionStyle(widget);
  const w = Math.max(20, Math.round(widget.width || 0));
  const h = Math.max(20, Math.round(widget.height || 0));
  const gap = Math.max(0, d?.gap ?? DEFAULT_COLLECTION_GAP);
  const share = (total: number, n: number) => Math.max(20, Math.floor((total - gap * (n - 1)) / n));
  if (style === 'ticker') return { width: Math.max(20, Math.round(d?.itemWidth || w)), height: h };
  if (style === 'feed') return { width: w, height: Math.max(20, Math.round(d?.itemHeight || Math.max(40, Math.round(h / 3)))) };
  if (style === 'slide') {
    const k = slideVisible(widget);
    return d?.slideDirection === 'vertical' ? { width: w, height: share(h, k) } : { width: share(w, k), height: h };
  }
  if (style === 'grid') {
    const g = gridShape(widget);
    return { width: share(w, g.columns), height: share(h, g.rows) };
  }
  return { width: w, height: h };
}

/** Flip-style index control: an input_select's option position, else a
 * 1-based number in the state. Null when the entity says nothing usable. */
export function resolveIndexFromEntity(entity: { state?: string; attributes?: Record<string, unknown> } | undefined | null, count: number): number | null {
  if (!entity || !entity.state || count <= 0) return null;
  const options = entity.attributes?.options;
  if (Array.isArray(options)) {
    const idx = options.indexOf(entity.state);
    if (idx >= 0) return Math.min(idx, count - 1);
  }
  const n = parseInt(entity.state, 10);
  if (Number.isNaN(n)) return null;
  return Math.min(Math.max(0, n - 1), count - 1);
}

// ---------------------------------------------------------------------------
// Placeholders: `{field}` tokens in a clone's text fields
// ---------------------------------------------------------------------------

/** The text fields a template widget may carry `{field}` tokens in (plus the
 * prefix / suffix text of its Concatenate transforms). */
export const PLACEHOLDER_KEYS = ['labelText', 'buttonText', 'customDisplayName'] as const;
const TRANSFORM_PLACEHOLDER_KEYS = ['prefixText', 'suffixText'] as const;

const TOKEN_RE = /\{([A-Za-z_][A-Za-z0-9_.-]*)\}/g;

export const hasPlaceholders = (text: unknown): boolean => typeof text === 'string' && /\{[A-Za-z_][A-Za-z0-9_.-]*\}/.test(text);

/** Replace `{headline}` / `{media.url}` / `{_position}` with the record's
 * values. A token that resolves to nothing (or to an object) is left as is. */
export function substitutePlaceholders(text: string, record: CollectionRecord): string {
  return text.replace(TOKEN_RE, (m, path: string) => {
    const v = readField(record, path);
    if (v === undefined || v === null) return m;
    if (typeof v === 'object') return Array.isArray(v) ? v.map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ') : m;
    return String(v);
  });
}

function applyPlaceholders(widget: WidgetConfig, record: CollectionRecord): WidgetConfig {
  let out: WidgetConfig | null = null;
  for (const key of PLACEHOLDER_KEYS) {
    const v = (widget as Record<string, unknown>)[key];
    if (typeof v !== 'string' || !hasPlaceholders(v)) continue;
    if (!out) out = { ...widget };
    (out as Record<string, unknown>)[key] = substitutePlaceholders(v, record);
  }
  const transforms = (widget as { transforms?: Array<Record<string, unknown>> }).transforms;
  if (Array.isArray(transforms) && transforms.some(t => TRANSFORM_PLACEHOLDER_KEYS.some(k => hasPlaceholders(t?.[k])))) {
    if (!out) out = { ...widget };
    (out as { transforms?: unknown }).transforms = transforms.map(t => {
      let next: Record<string, unknown> | null = null;
      for (const k of TRANSFORM_PLACEHOLDER_KEYS) {
        const v = t?.[k];
        if (typeof v !== 'string' || !hasPlaceholders(v)) continue;
        if (!next) next = { ...t };
        next[k] = substitutePlaceholders(v, record);
      }
      return next || t;
    });
  }
  return out || widget;
}

/** Every widget inside a container (its children, their children, flip
 * views and legacy back faces), as a map by id. */
export function collectSubtree(container: WidgetConfig, allWidgets: WidgetConfig[]): Map<string, WidgetConfig> {
  const byId = new Map(allWidgets.map(w => [w.id, w]));
  const out = new Map<string, WidgetConfig>();
  const visit = (id: string) => {
    if (out.has(id)) return;
    const w = byId.get(id);
    if (!w) return;
    out.set(id, w);
    (w.childWidgetIds || []).forEach(visit);
    (w.flipBackChildWidgetIds || []).forEach(visit);
    (w.views || []).forEach(v => (v.childWidgetIds || []).forEach(visit));
  };
  (container.childWidgetIds || []).forEach(visit);
  // Children that only know their parent by groupId (editor-saved groups set
  // both, but be forgiving).
  allWidgets.forEach(w => { if (w.groupId === container.id) visit(w.id); });
  return out;
}

export interface TemplateInstance {
  /** Ids of the top-level clones (the container's childWidgetIds for this copy). */
  rootIds: string[];
  widgets: WidgetConfig[];
}

/** Clone the container's template for record `index`: new ids, parent links
 * remapped, and every reference to the "Current record" entity pointed at
 * that record's instance entity. */
export interface InstantiateOptions {
  /** The record itself, for `{field}` placeholders in text fields. */
  record?: CollectionRecord;
  count?: number;
}

export function instantiateTemplate(container: WidgetConfig, allWidgets: WidgetConfig[], index: number, opts: InstantiateOptions = {}): TemplateInstance {
  const subtree = collectSubtree(container, allWidgets);
  if (subtree.size === 0) return { rootIds: [], widgets: [] };
  const from = recordEntityId(container.id);
  const to = recordInstanceEntityId(container.id, index);
  const rebound = rebindEntityRefs(Array.from(subtree.values()), from, to);
  const idMap = new Map<string, string>();
  rebound.forEach(w => idMap.set(w.id, `${container.id}-r${index}-${w.id}`));
  const tokens: CollectionRecord | null = opts.record
    ? { ...opts.record, _index: index, _position: index + 1, _count: opts.count ?? '', _progress: opts.count ? `${index + 1} of ${opts.count}` : String(index + 1) }
    : null;
  const widgets = rebound.map(w => ({
    ...(tokens ? applyPlaceholders(w, tokens) : w),
    id: idMap.get(w.id)!,
    groupId: w.groupId && idMap.has(w.groupId) ? idMap.get(w.groupId)! : container.id,
    childWidgetIds: w.childWidgetIds?.map(c => idMap.get(c) || c),
    flipBackChildWidgetIds: w.flipBackChildWidgetIds?.map(c => idMap.get(c) || c),
    views: w.views?.map(v => ({ ...v, childWidgetIds: (v.childWidgetIds || []).map(c => idMap.get(c) || c) })),
  }));
  const rootSource = (container.childWidgetIds && container.childWidgetIds.length)
    ? container.childWidgetIds
    : Array.from(subtree.values()).filter(w => w.groupId === container.id).map(w => w.id);
  const rootIds = rootSource.map(id => idMap.get(id)).filter((id): id is string => !!id);
  return { rootIds, widgets };
}

/** Human line for the panel: "7 records · 11 fields". */
export function describeCollection(result: ExtractResult, shown: number, fields: number): string {
  switch (result.reason) {
    case 'no-source': return 'Pick an entity and the attribute that holds the list.';
    case 'loop': return 'A collection cannot read its own records. Pick the entity that holds the list.';
    case 'unavailable': return 'Source entity is unavailable.';
    case 'parse-error': return 'The attribute is not valid JSON.';
    case 'not-an-array': return 'The attribute is not a list of records.';
    case 'empty': return 'The list is empty right now.';
    default: {
      const total = result.records.length;
      const head = shown === total ? `${total} record${total === 1 ? '' : 's'}` : `${shown} of ${total} records`;
      return `${head} · ${fields} field${fields === 1 ? '' : 's'}`;
    }
  }
}
