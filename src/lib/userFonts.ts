// Fonts: the built-in list, a user's own Google Fonts library, and the fonts a
// dashboard carries with it. Pure (no React, no `@/` imports) so the pickers,
// the settings page, the export route, the HA panel and the unit tests share
// one set of rules.
//
// A dashboard may name any family in the user's library. When it leaves the
// account (HA panel sync, a .dashable.json file) the families it uses travel
// as `dashboard.fonts`, and whoever renders it loads those from Google Fonts.

/** One Google Fonts family and the faces to load. */
export interface DashboardFont {
  family: string;
  /** Static weights to load, e.g. [400, 700]. Default 400. */
  weights?: number[];
  /** Variable-weight axis range, e.g. [100, 900]; wins over `weights`. */
  weightRange?: [number, number];
  /** Load italic faces too. */
  italic?: boolean;
  /** Google's category: 'Sans Serif', 'Serif', 'Display', 'Handwriting', 'Monospace'. */
  category?: string;
}

export const MAX_USER_FONTS = 40;
export const GOOGLE_FONTS_CSS = 'https://fonts.googleapis.com/css2';

/** The families every account has, always loaded by the app shell and the panel. */
export const BUILT_IN_FONT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'Inter', label: 'Inter (Sans-Serif)' },
  { value: 'Roboto', label: 'Roboto (Sans-Serif)' },
  { value: 'Open Sans', label: 'Open Sans (Sans-Serif)' },
  { value: 'Lato', label: 'Lato (Sans-Serif)' },
  { value: 'Montserrat', label: 'Montserrat (Modern Sans-Serif)' },
  { value: 'Source Code Pro', label: 'Source Code Pro (Monospace)' },
  { value: 'Bitcount Prop Single', label: 'Bitcount Prop Single (Display)' },
  { value: 'Arial', label: 'Arial (Sans-Serif)' },
  { value: 'Verdana', label: 'Verdana (Sans-Serif)' },
  { value: 'Georgia', label: 'Georgia (Serif)' },
  { value: 'Times New Roman', label: 'Times New Roman (Serif)' },
  { value: 'Courier New', label: 'Courier New (Monospace)' },
  { value: 'Limelight', label: 'Limelight (Display)' },
  { value: 'Comforter', label: 'Comforter (Handwriting)' },
  { value: 'Notable', label: 'Notable (Display)' },
  { value: 'Lacquer', label: 'Lacquer (Display)' },
  { value: 'Permanent Marker', label: 'Permanent Marker (Handwriting)' },
  { value: 'Orbitron', label: 'Orbitron (Display/Sci-Fi)' },
  { value: 'Monofett', label: 'Monofett (Display)' },
  { value: 'Saira Stencil One', label: 'Saira Stencil One (Display)' },
  { value: 'Syncopate', label: 'Syncopate (Display)' },
  { value: 'Noto Color Emoji', label: 'Noto Color Emoji' },
];

const BUILT_IN_SET = new Set(BUILT_IN_FONT_OPTIONS.map(f => f.value.toLowerCase()));
export const isBuiltInFont = (family: string | undefined | null): boolean =>
  !!family && BUILT_IN_SET.has(family.trim().toLowerCase());

export const sameFamily = (a: string | undefined | null, b: string | undefined | null): boolean =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Trim, collapse spaces, and turn "Roboto+Slab" into "Roboto Slab". */
export const normalizeFamily = (raw: string): string =>
  decodeURIComponent(raw).replace(/\+/g, ' ').replace(/\s+/g, ' ').trim();

// ----- Google Fonts CSS2 URL -----

const uniqSorted = (nums: number[]): number[] =>
  [...new Set(nums.filter(n => Number.isFinite(n) && n >= 1 && n <= 1000))].sort((a, b) => a - b);

/** The `family=` spec for one font: name plus its axis tuples, in the order Google requires. */
export function fontFamilySpec(font: DashboardFont): string {
  const name = normalizeFamily(font.family).replace(/ /g, '+');
  const range = font.weightRange && font.weightRange[0] < font.weightRange[1] ? font.weightRange : null;
  const weights = range ? [] : uniqSorted(font.weights ?? []);
  const needsAxis = !!range || weights.length > 0 && !(weights.length === 1 && weights[0] === 400 && !font.italic) || !!font.italic;
  if (!needsAxis) return name;
  const w = range ? [`${range[0]}..${range[1]}`] : (weights.length ? weights : [400]).map(String);
  if (font.italic) {
    // ital,wght tuples: all uprights first, then all italics, each by weight.
    const tuples = [...w.map(x => `0,${x}`), ...w.map(x => `1,${x}`)];
    return `${name}:ital,wght@${tuples.join(';')}`;
  }
  return `${name}:wght@${w.join(';')}`;
}

/**
 * One stylesheet URL for all the fonts, or null when there are none.
 * `text` limits the glyphs (a cheap preview of many families at once).
 */
export function googleFontsHref(fonts: DashboardFont[], opts?: { text?: string }): string | null {
  const seen = new Set<string>();
  const specs: string[] = [];
  for (const f of fonts) {
    const key = normalizeFamily(f.family || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    specs.push(`family=${fontFamilySpec(f)}`);
  }
  if (specs.length === 0) return null;
  const text = opts?.text ? `&text=${encodeURIComponent([...new Set(opts.text)].join(''))}` : '';
  return `${GOOGLE_FONTS_CSS}?${specs.join('&')}${text}&display=swap`;
}

// ----- Parsing what a user pastes -----

/** Parse one `family=` value ("Roboto+Slab:ital,wght@0,400;1,700") into a font. */
function parseFamilySpec(spec: string): DashboardFont | null {
  const [rawName, axes] = spec.split(':');
  const family = normalizeFamily(rawName || '');
  if (!family) return null;
  const font: DashboardFont = { family };
  if (!axes) return font;
  const at = axes.indexOf('@');
  if (at < 0) return font;
  const tags = axes.slice(0, at).split(',');
  const wghtIdx = tags.indexOf('wght');
  const italIdx = tags.indexOf('ital');
  const weights: number[] = [];
  let italic = false;
  let range: [number, number] | null = null;
  for (const tuple of axes.slice(at + 1).split(';')) {
    const parts = tuple.split(',');
    if (italIdx >= 0 && parts[italIdx] === '1') italic = true;
    const w = wghtIdx >= 0 ? parts[wghtIdx] : (tags.length === 1 && tags[0] === 'wght' ? parts[0] : undefined);
    if (!w) continue;
    const m = /^(\d+)\.\.(\d+)$/.exec(w);
    if (m) range = [Number(m[1]), Number(m[2])];
    else if (/^\d+$/.test(w)) weights.push(Number(w));
  }
  if (range) font.weightRange = range;
  else if (weights.length) font.weights = uniqSorted(weights);
  if (italic) font.italic = true;
  return font;
}

/**
 * Fonts named by a pasted Google Fonts URL, `<link>` snippet, `@import`, a
 * specimen page link, or a plain family name. Empty when nothing is found.
 */
export function parseFontInput(input: string): DashboardFont[] {
  const text = (input || '').trim();
  if (!text) return [];
  const out: DashboardFont[] = [];
  const push = (f: DashboardFont | null) => { if (f && !out.some(o => sameFamily(o.family, f.family))) out.push(f); };

  // css2 URLs, anywhere in the text (a <link> or @import snippet included).
  const css2 = /fonts\.googleapis\.com\/css2?\?([^"'\s)]+)/g;
  let m: RegExpExecArray | null;
  let matchedUrl = false;
  while ((m = css2.exec(text))) {
    matchedUrl = true;
    for (const part of m[1].split('&')) {
      if (!part.startsWith('family=')) continue;
      // The css (v1) API separates families with '|' and weights with ':'.
      for (const spec of part.slice('family='.length).split('|')) push(parseFamilySpec(spec));
    }
  }
  if (matchedUrl) return out;

  // Specimen pages: fonts.google.com/specimen/Roboto+Slab
  const specimen = /fonts\.google\.com\/(?:specimen|noto\/specimen)\/([^/?#\s"']+)/g;
  while ((m = specimen.exec(text))) { matchedUrl = true; push({ family: normalizeFamily(m[1]) }); }
  if (matchedUrl) return out;

  // Plain names, one per line or comma-separated.
  for (const name of text.split(/[\n,]+/)) {
    const family = normalizeFamily(name).replace(/^["']|["']$/g, '');
    if (family && /^[A-Za-z0-9 .'-]{2,60}$/.test(family)) push({ family });
  }
  return out;
}

// ----- Libraries and dashboards -----

/** Add fonts to a library without duplicates; an existing family gains the new faces. */
export function mergeFonts(library: DashboardFont[], incoming: DashboardFont[], max = MAX_USER_FONTS): DashboardFont[] {
  const out = library.map(f => ({ ...f }));
  for (const f of incoming) {
    const family = normalizeFamily(f.family || '');
    if (!family) continue;
    const existing = out.find(o => sameFamily(o.family, family));
    if (existing) {
      if (f.weightRange) existing.weightRange = f.weightRange;
      else if (f.weights?.length) existing.weights = uniqSorted([...(existing.weights ?? []), ...f.weights]);
      if (f.italic) existing.italic = true;
      if (f.category && !existing.category) existing.category = f.category;
      continue;
    }
    if (out.length >= max) break;
    out.push({ ...f, family });
  }
  return out;
}

export const removeFont = (library: DashboardFont[], family: string): DashboardFont[] =>
  library.filter(f => !sameFamily(f.family, family));

/** Every family a config names, in any `…fontFamily` key, at any depth. */
export function collectFontFamilies(value: unknown, into = new Set<string>()): Set<string> {
  if (!value || typeof value !== 'object') return into;
  if (Array.isArray(value)) { value.forEach(v => collectFontFamilies(v, into)); return into; }
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (/fontFamily$/i.test(key) && typeof v === 'string' && v.trim()) into.add(normalizeFamily(v));
    else if (v && typeof v === 'object') collectFontFamilies(v, into);
  }
  return into;
}

/**
 * The fonts a dashboard needs to carry: library fonts (and any it already
 * carries) whose family some widget uses, minus the built-ins. Sorted by name.
 */
export function collectDashboardFonts(
  dashboard: { widgets?: unknown; fonts?: DashboardFont[] },
  library: DashboardFont[],
): DashboardFont[] {
  const used = collectFontFamilies(dashboard.widgets);
  const known = mergeFonts(dashboard.fonts ?? [], library, Number.POSITIVE_INFINITY);
  return known
    .filter(f => !isBuiltInFont(f.family) && [...used].some(u => sameFamily(u, f.family)))
    .sort((a, b) => a.family.localeCompare(b.family));
}

// ----- Picker options -----

export interface FontOption { value: string; label: string; detail?: string; group: 'built-in' | 'library' | 'dashboard' | 'missing' }

/**
 * The picker's list: built-ins, the user's library, fonts the open dashboard
 * carries that are not in the library, and the current value when it is none
 * of those (so a stale choice still shows, marked).
 */
export function fontOptions(library: DashboardFont[], dashboardFonts: DashboardFont[] = [], current?: string): FontOption[] {
  const out: FontOption[] = BUILT_IN_FONT_OPTIONS.map(f => ({ ...f, group: 'built-in' as const }));
  const label = (f: DashboardFont) => f.category ? `${f.family} (${f.category})` : f.family;
  for (const f of library) {
    if (isBuiltInFont(f.family) || out.some(o => sameFamily(o.value, f.family))) continue;
    out.push({ value: f.family, label: label(f), detail: 'Your library', group: 'library' });
  }
  for (const f of dashboardFonts) {
    if (out.some(o => sameFamily(o.value, f.family))) continue;
    out.push({ value: f.family, label: label(f), detail: 'This dashboard', group: 'dashboard' });
  }
  if (current && current.trim() && !out.some(o => sameFamily(o.value, current))) {
    out.push({ value: current, label: current, detail: 'Not in your library', group: 'missing' });
  }
  return out;
}

// ----- Loading in a page -----

export const USER_FONTS_LINK_ATTR = 'data-dashable-user-fonts';

/** Keep exactly one <link rel=stylesheet> tagged `attr` at `href`, or none. No-op without a DOM. */
export function syncFontStylesheet(href: string | null, attr = USER_FONTS_LINK_ATTR): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>(`link[${attr}]`);
  if (!href) { link?.remove(); return; }
  if (link && link.getAttribute('href') === href) return;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.setAttribute(attr, 'true');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}
