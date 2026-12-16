// Curator widget engine: read the stories a ha-curator feed sensor publishes,
// pick and order the ones a widget shows, and format what goes on screen.
//
// Pure: no React, no `@/` imports, so the widget, its properties panel and
// the unit tests share one implementation. Mirrors the defaults of the card
// bundled with the integration (custom_components/curator/www/curator-card.js)
// so a feed looks the same in Home Assistant and in Dashable out of the box.

import type {
  CuratorConfig,
  CuratorImageAspect,
  CuratorImagePosition,
  CuratorLayout,
  CuratorSort,
  CuratorTimeFormat,
  CuratorTransition,
} from '../types/dashboard';

/** One story as the integration publishes it. Unknown values are null. */
export interface CuratorStory {
  id?: string | null;
  headline?: string | null;
  summary?: string | null;
  source?: string | null;
  url?: string | null;
  published?: string | null;
  importance?: number | null;
  category?: string | null;
  breaking?: boolean | null;
  image_url?: string | null;
  image_fallback_url?: string | null;
  image_alt?: string | null;
  image_credit?: string | null;
  image_type?: string | null;
}

/** The parts of an entity the engine reads. */
export interface CuratorFeedLike {
  state?: string;
  attributes?: Record<string, unknown> | null;
}

export const CURATOR_REPO_URL = 'https://github.com/robot-one-software/ha-curator';
/** Opens the user's own Home Assistant on the Curator repository in HACS / Marketplace. */
export const CURATOR_INSTALL_URL =
  'https://my.home-assistant.io/redirect/hacs_repository/?owner=robot-one-software&repository=ha-curator&category=Integration';

export type ResolvedCuratorConfig = Required<CuratorConfig>;

export const CURATOR_DEFAULTS: ResolvedCuratorConfig = Object.freeze({
  layout: 'list',
  title: '',
  showHeader: true,
  showUpdated: true,
  showStatus: true,
  maxStories: 6,
  columns: 2,
  sort: 'importance',
  categories: [],
  showImages: true,
  imagePosition: 'left',
  imageAspect: '16:9',
  imageFit: 'cover',
  imageWidth: 120,
  imageRadius: 8,
  showHeadline: true,
  showSummary: true,
  showSource: true,
  showCategory: true,
  showPublished: true,
  showBreaking: true,
  showRank: false,
  divider: true,
  timeFormat: 'relative',
  headlineLines: 2,
  summaryLines: 3,
  dense: false,
  rotateInterval: 10,
  rotateTransition: 'fade',
  pauseOnHover: true,
  showDots: true,
  tapAction: 'url',
  accentColor: '',
  breakingColor: '',
  chipTextColor: '',
  dividerColor: '',
  emptyText: 'No stories yet',
  padding: 16,
  gap: 12,
}) as ResolvedCuratorConfig;

export const CURATOR_LAYOUTS: Array<{ value: CuratorLayout; label: string; hint: string }> = [
  { value: 'list', label: 'List', hint: 'Image beside the text, one story per row' },
  { value: 'grid', label: 'Grid', hint: 'Tiles in columns' },
  { value: 'feature', label: 'Feature', hint: 'One lead story, then a compact list' },
  { value: 'rotate', label: 'Rotate', hint: 'One story at a time' },
  { value: 'headlines', label: 'Headlines', hint: 'One line per story' },
];
export const CURATOR_IMAGE_POSITIONS: Array<{ value: CuratorImagePosition; label: string }> = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'top', label: 'Above the text' },
  { value: 'background', label: 'Behind the headline' },
  { value: 'none', label: 'None' },
];
export const CURATOR_IMAGE_ASPECTS: CuratorImageAspect[] = ['16:9', '4:3', '3:2', '1:1', 'auto'];
export const CURATOR_TIME_FORMATS: Array<{ value: CuratorTimeFormat; label: string }> = [
  { value: 'relative', label: 'Relative (2 hours ago)' },
  { value: 'time', label: 'Time' },
  { value: 'date', label: 'Date' },
  { value: 'datetime', label: 'Date and time' },
];
export const CURATOR_SORTS: Array<{ value: CuratorSort; label: string }> = [
  { value: 'importance', label: 'Importance (feed order)' },
  { value: 'newest', label: 'Newest first' },
];
export const CURATOR_TRANSITIONS: Array<{ value: CuratorTransition; label: string }> = [
  { value: 'fade', label: 'Fade' },
  { value: 'slide', label: 'Slide' },
  { value: 'none', label: 'None (cut)' },
];

const clampInt = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, Math.round(n)));
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T =>
  (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : dflt);
const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);
const str = (v: unknown, dflt: string): string => (typeof v === 'string' ? v : dflt);

/** The stored config with defaults filled in and every number clamped. */
export function resolveCuratorConfig(cfg: CuratorConfig | null | undefined): ResolvedCuratorConfig {
  const c = cfg || {};
  const d = CURATOR_DEFAULTS;
  return {
    layout: oneOf(c.layout, CURATOR_LAYOUTS.map(l => l.value), d.layout),
    title: str(c.title, d.title),
    showHeader: bool(c.showHeader, d.showHeader),
    showUpdated: bool(c.showUpdated, d.showUpdated),
    showStatus: bool(c.showStatus, d.showStatus),
    maxStories: clampInt(c.maxStories, 1, 50, d.maxStories),
    columns: clampInt(c.columns, 1, 6, d.columns),
    sort: oneOf(c.sort, ['importance', 'newest'], d.sort),
    categories: Array.isArray(c.categories) ? c.categories.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [],
    showImages: bool(c.showImages, d.showImages),
    imagePosition: oneOf(c.imagePosition, CURATOR_IMAGE_POSITIONS.map(p => p.value), d.imagePosition),
    imageAspect: oneOf(c.imageAspect, CURATOR_IMAGE_ASPECTS, d.imageAspect),
    imageFit: oneOf(c.imageFit, ['cover', 'contain'], d.imageFit),
    imageWidth: clampInt(c.imageWidth, 40, 400, d.imageWidth),
    imageRadius: clampInt(c.imageRadius, 0, 64, d.imageRadius),
    showHeadline: bool(c.showHeadline, d.showHeadline),
    showSummary: bool(c.showSummary, d.showSummary),
    showSource: bool(c.showSource, d.showSource),
    showCategory: bool(c.showCategory, d.showCategory),
    showPublished: bool(c.showPublished, d.showPublished),
    showBreaking: bool(c.showBreaking, d.showBreaking),
    showRank: bool(c.showRank, d.showRank),
    divider: bool(c.divider, d.divider),
    timeFormat: oneOf(c.timeFormat, CURATOR_TIME_FORMATS.map(t => t.value), d.timeFormat),
    headlineLines: clampInt(c.headlineLines, 1, 6, d.headlineLines),
    summaryLines: clampInt(c.summaryLines, 1, 10, d.summaryLines),
    dense: bool(c.dense, d.dense),
    rotateInterval: clampInt(c.rotateInterval, 2, 120, d.rotateInterval),
    rotateTransition: oneOf(c.rotateTransition, ['fade', 'slide', 'none'], d.rotateTransition),
    pauseOnHover: bool(c.pauseOnHover, d.pauseOnHover),
    showDots: bool(c.showDots, d.showDots),
    tapAction: oneOf(c.tapAction, ['url', 'none'], d.tapAction),
    accentColor: str(c.accentColor, d.accentColor),
    breakingColor: str(c.breakingColor, d.breakingColor),
    chipTextColor: str(c.chipTextColor, d.chipTextColor),
    dividerColor: str(c.dividerColor, d.dividerColor),
    emptyText: str(c.emptyText, d.emptyText),
    padding: clampInt(c.padding, 0, 48, d.padding),
    gap: clampInt(c.gap, 0, 32, d.gap),
  };
}

/** Drop every key that equals its default so stored configs stay small. */
export function stripCuratorDefaults(cfg: CuratorConfig): CuratorConfig {
  const out: CuratorConfig = {};
  for (const [k, v] of Object.entries(cfg) as Array<[keyof CuratorConfig, unknown]>) {
    if (v === undefined || v === null) continue;
    const dflt = CURATOR_DEFAULTS[k];
    if (Array.isArray(v) && Array.isArray(dflt) && v.length === 0) continue;
    if (!Array.isArray(v) && v === dflt) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

const attrs = (e: CuratorFeedLike | null | undefined): Record<string, unknown> =>
  (e && e.attributes && typeof e.attributes === 'object' ? e.attributes : {}) as Record<string, unknown>;

/** True for a sensor the Curator integration publishes (a `stories` list plus its identity attributes). */
export function isCuratorFeed(e: CuratorFeedLike | null | undefined): boolean {
  const a = attrs(e);
  return Array.isArray(a.stories) && ('feed_id' in a || 'schema_version' in a || 'batch_id' in a);
}

/** Entity ids of every Curator feed in a connection, feed name order. */
export function findCuratorFeeds<T extends CuratorFeedLike>(entities: Record<string, T>): string[] {
  return Object.keys(entities)
    .filter(id => isCuratorFeed(entities[id]))
    .sort((x, y) => feedName(entities[x], x).localeCompare(feedName(entities[y], y)));
}

/** The feed's display name: `feed_name`, else the friendly name, else the id. */
export function feedName(e: CuratorFeedLike | null | undefined, fallback = 'Curator'): string {
  const a = attrs(e);
  return (typeof a.feed_name === 'string' && a.feed_name) || (typeof a.friendly_name === 'string' && a.friendly_name) || fallback;
}

/** The stories on a feed, in the integration's order (importance first). */
export function curatorStories(e: CuratorFeedLike | null | undefined): CuratorStory[] {
  const list = attrs(e).stories;
  if (!Array.isArray(list)) return [];
  return list.filter((s): s is CuratorStory => !!s && typeof s === 'object' && typeof (s as CuratorStory).headline === 'string');
}

/** Distinct categories across the stories, alphabetical, as written in the data. */
export function storyCategories(stories: CuratorStory[]): string[] {
  const seen = new Map<string, string>();
  for (const s of stories) {
    const c = typeof s.category === 'string' ? s.category.trim() : '';
    if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function publishedMs(s: CuratorStory): number | null {
  if (!s.published) return null;
  const t = Date.parse(s.published);
  return Number.isFinite(t) ? t : null;
}

/** Filter by category, order, and trim to the configured count. */
export function selectStories(stories: CuratorStory[], cfg: ResolvedCuratorConfig): CuratorStory[] {
  let out = stories;
  if (cfg.categories.length) {
    const wanted = new Set(cfg.categories.map(c => c.trim().toLowerCase()));
    out = out.filter(s => wanted.has(String(s.category ?? '').trim().toLowerCase()));
  }
  if (cfg.sort === 'newest') {
    out = [...out].sort((a, b) => (publishedMs(b) ?? -Infinity) - (publishedMs(a) ?? -Infinity));
  }
  return out.slice(0, cfg.maxStories);
}

/** A key that changes when the story list changes, for resetting rotation. */
export function storiesKey(e: CuratorFeedLike | null | undefined): string {
  const a = attrs(e);
  return `${a.batch_id ?? ''}|${a.last_updated ?? ''}|${Array.isArray(a.stories) ? a.stories.length : 0}`;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago"; older dates as a short date. */
export function relativeTime(iso: string | null | undefined, now = Date.now(), lang?: string): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const diff = Math.round((t - now) / 1000);
  const abs = Math.abs(diff);
  if (abs < 60) return 'just now';
  const rtf = typeof Intl !== 'undefined' && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat(lang || 'en', { numeric: 'auto' }) : null;
  const say = (n: number, unit: Intl.RelativeTimeFormatUnit) => {
    if (rtf) return rtf.format(n, unit);
    const k = Math.abs(n);
    return `${k} ${unit}${k === 1 ? '' : 's'} ${n < 0 ? 'ago' : 'from now'}`;
  };
  if (abs < 3600) return say(Math.round(diff / 60), 'minute');
  if (abs < 86400) return say(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86400) return say(Math.round(diff / 86400), 'day');
  const d = new Date(t);
  return d.toLocaleDateString(lang, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

/** The story's time in the configured format. */
export function formatPublished(iso: string | null | undefined, format: CuratorTimeFormat, now = Date.now(), lang?: string): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  switch (format) {
    case 'time': return d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
    case 'date': return d.toLocaleDateString(lang, { month: 'short', day: 'numeric' });
    case 'datetime': return d.toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    default: return relativeTime(iso, now, lang);
  }
}

export interface CuratorBanner { tone: 'error' | 'warn' | 'info'; text: string }

/** The status line the card shows under the header, or null when the feed is healthy. */
export function feedBanner(e: CuratorFeedLike | null | undefined): CuratorBanner | null {
  const a = attrs(e);
  const status = typeof a.status === 'string' ? a.status : '';
  const err = typeof a.last_error === 'string' && a.last_error ? `: ${a.last_error}` : '';
  if (status === 'error') return { tone: 'error', text: `Refresh failed${err}` };
  if (status === 'stale' || a.stale === true) return { tone: 'warn', text: `Showing older stories${err}` };
  if (status === 'not_ready') return { tone: 'info', text: 'Waiting for the first refresh' };
  if (status === 'paused') return { tone: 'info', text: 'Feed paused' };
  return null;
}

export interface CuratorFeedSummary {
  name: string;
  status: string;
  storyCount: number;
  lastUpdated: string | null;
  aiConnection: string | null;
}

/** What the properties panel says about the selected feed. */
export function feedSummary(e: CuratorFeedLike | null | undefined, id = ''): CuratorFeedSummary {
  const a = attrs(e);
  return {
    name: feedName(e, id),
    status: typeof a.status === 'string' ? a.status : 'unknown',
    storyCount: curatorStories(e).length,
    lastUpdated: typeof a.last_updated === 'string' ? a.last_updated : null,
    aiConnection: typeof a.ai_connection === 'string' ? a.ai_connection : null,
  };
}

/** Something an <img> may load: http(s), or a Home Assistant path such as /local/curator/…. */
export function isImageRef(v: unknown): v is string {
  return typeof v === 'string' && (/^https?:\/\//i.test(v) || v.startsWith('/'));
}

/** The story's picture then its fallback, each only if it is a usable reference. */
export function imageCandidates(s: CuratorStory): string[] {
  return [s.image_url, s.image_fallback_url].filter(isImageRef);
}

/** The first candidate that has not failed to load, or null for the placeholder. */
export function pickStoryImage(s: CuratorStory, failed: ReadonlySet<string>): string | null {
  return imageCandidates(s).find(u => !failed.has(u)) ?? null;
}

/** CSS aspect-ratio for the thumbnail box. */
export function aspectCss(aspect: CuratorImageAspect): string {
  switch (aspect) {
    case '4:3': return '4 / 3';
    case '3:2': return '3 / 2';
    case '1:1': return '1 / 1';
    case 'auto': return 'auto';
    default: return '16 / 9';
  }
}

/** Lead story and the rest, for the feature layout. */
export function splitFeature(stories: CuratorStory[]): { lead: CuratorStory | null; rest: CuratorStory[] } {
  return { lead: stories[0] ?? null, rest: stories.slice(1) };
}

/** Only http(s) links open; anything else is ignored. */
export function openableUrl(s: CuratorStory): string | null {
  return typeof s.url === 'string' && /^https?:\/\//i.test(s.url) ? s.url : null;
}

/** Next rotation index, wrapping. */
export function stepIndex(current: number, count: number, delta = 1): number {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}
