// Buttons that come from the Bitfocus Companion Home Assistant integration
// (github.com/robot-one-software/hass-bitfocus-companion), and the bulk
// "buttons from entities" layout that works for any HA button entity.
//
// Nothing here changes how a button renders unless the config it produces is
// applied; a dashboard without Companion never meets these fields.

import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';

type EntityLike = Pick<DisplayEntity, 'id' | 'domain' | 'attributes'> | null | undefined;

/** Attribute the integration sets on every button entity (its Companion control id). */
const COMPANION_MARKER = 'control_id';

/**
 * True for a `button.` entity created by the Companion integration. Every one
 * of its buttons carries `control_id` (null until the integration has read
 * Companion's page map), a numeric `page`/`row`/`column`, and `rotary`/`exists`
 * flags, so the shape is checked rather than one value.
 */
export function isCompanionButtonEntity(entity: EntityLike): entity is DisplayEntity {
  if (!entity || entity.domain !== 'button') return false;
  const a = entity.attributes;
  if (!a || typeof a !== 'object') return false;
  if (typeof a.image_entity === 'string') return true;
  return COMPANION_MARKER in a && typeof a.page === 'number' && typeof a.row === 'number' && typeof a.column === 'number';
}

/**
 * Companion's page up / page down / page number keys. They turn the page of the
 * surface that presses them; a press from Home Assistant has no surface, so they
 * do nothing and are not offered.
 */
export function isCompanionNavigationButton(entity: EntityLike): boolean {
  const kind = entity?.attributes?.button_type;
  return typeof kind === 'string' && ['PAGEUP', 'PAGEDOWN', 'PAGENUM'].includes(kind.toUpperCase());
}

/**
 * A rotary button's rotate-left / rotate-right entity (the integration sets
 * `direction` on those; the press entity has none).
 */
export function companionRotaryDirection(entity: EntityLike): 'left' | 'right' | undefined {
  const direction = entity?.attributes?.direction;
  return direction === 'left' || direction === 'right' ? direction : undefined;
}

/** The `image.` entity carrying this button's live face, when images are enabled. */
export function companionImageEntityId(entity: EntityLike): string | undefined {
  const value = entity?.attributes?.image_entity;
  return typeof value === 'string' && value.startsWith('image.') ? value : undefined;
}

/**
 * Widget fields that make a button look and read like its Companion
 * counterpart: the live face as the image, the label from the `text`
 * attribute. Returns null when the integration is not streaming images (the
 * label still follows `text` in that case, via `companionLabelDefaults`).
 */
export function companionFaceDefaults(entity: EntityLike): Partial<WidgetConfig> | null {
  const imageEntityId = companionImageEntityId(entity);
  if (!imageEntityId) return null;
  return {
    buttonFace: 'image',
    buttonImageEntityId: imageEntityId,
    buttonImageFit: 'contain',
    buttonImageShowText: false,
    ...companionLabelDefaults(entity),
  };
}

/** Label follows the Companion button text, so a rename in Companion flows through. */
export function companionLabelDefaults(entity: EntityLike): Partial<WidgetConfig> {
  return {
    buttonTextSource: 'attribute',
    buttonTextEntityId: entity?.id,
    buttonTextAttributePath: 'attributes.text',
  };
}

/** Default outline for image faces when the border option is on. */
export const DEFAULT_IMAGE_BORDER_COLOR = 'rgba(255,255,255,0.45)';
export const DEFAULT_IMAGE_BORDER_WIDTH = 2;

/** Fields that return a button to a plain styled one (face text, custom label). */
export const PLAIN_FACE: Partial<WidgetConfig> = {
  buttonFace: undefined,
  buttonImageEntityId: undefined,
  buttonTextSource: undefined,
  buttonTextEntityId: undefined,
  buttonTextAttributePath: undefined,
};

/**
 * A picture wants a square: when a button switches to an image face, grow the
 * short side to match the long one (the user can resize afterwards).
 */
export function squareFrame(widget: Pick<WidgetConfig, 'width' | 'height'>): Partial<WidgetConfig> {
  const w = widget.width || 0;
  const h = widget.height || 0;
  if (w > 0 && w === h) return {};
  const side = Math.max(w, h) || 90;
  return { width: side, height: side };
}

/**
 * The entity's own name, without the device name HA prefixes onto
 * `friendly_name` ("Dungeon Bitfocus USB Main" → "USB Main"). Prefers the
 * registry's entity name when given; falls back to stripping the prefix.
 */
export function shortEntityName(friendlyName: string, deviceName?: string | null, registryName?: string | null): string {
  if (registryName && registryName.trim()) return registryName.trim();
  const name = (friendlyName || '').trim();
  if (deviceName && deviceName.trim()) {
    const prefix = deviceName.trim();
    if (name.toLowerCase().startsWith(prefix.toLowerCase()) && name.length > prefix.length) {
      const rest = name.slice(prefix.length).replace(/^[\s:\-–—]+/, '');
      if (rest) return rest;
    }
  }
  return name;
}

// ---------------------------------------------------------------------------
// Bulk add

export interface ButtonSource {
  entityId: string;
  /** Short name (no device prefix); the default label for ordinary buttons. */
  name: string;
  attributes: Record<string, unknown>;
}

export interface BulkButtonOptions {
  /** Show each Companion button's live image as the face (needs `image_entity`). */
  useCompanionImages: boolean;
  /** Label Companion buttons from their `text` attribute rather than the entity name. */
  labelFromCompanionText: boolean;
  /** Companion buttons keep their Stream Deck positions ('deck') or flow with the rest ('grid'). */
  layout: 'deck' | 'grid';
  /** Side of a square Companion button, px. */
  size: number;
  gap: number;
  /** Style for text-faced buttons; ignored for image faces. */
  buttonStyle?: WidgetConfig['buttonStyle'];
  /** Outline image faces, so dark Companion faces stand out on a dark dashboard. */
  imageBorder: boolean;
  imageBorderColor: string;
  imageBorderWidth: number;
}

export const DEFAULT_BULK_OPTIONS: BulkButtonOptions = {
  useCompanionImages: true,
  labelFromCompanionText: true,
  layout: 'deck',
  size: 90,
  gap: 10,
  imageBorder: false,
  imageBorderColor: DEFAULT_IMAGE_BORDER_COLOR,
  imageBorderWidth: DEFAULT_IMAGE_BORDER_WIDTH,
};

export interface BuildButtonsOptions extends Partial<BulkButtonOptions> {
  /** The palette's button template (type, default size, style). */
  template: Omit<WidgetConfig, 'id'>;
  /** Width of the area the buttons are laid into, in dashboard pixels. */
  areaWidth: number;
  /** Top-left of the block. */
  origin?: { x: number; y: number };
}

/** Deterministic ids so the store's id remapping has something to map from. */
const tempId = (index: number) => `new-button-${index}`;

const isCompanionSource = (source: ButtonSource) =>
  isCompanionButtonEntity({ id: source.entityId, domain: 'button', attributes: source.attributes });
const directionOf = (source: ButtonSource) =>
  companionRotaryDirection({ id: source.entityId, domain: 'button', attributes: source.attributes });

/** One Stream Deck cell: the press entity and, for a dial, its rotate entities. */
interface DeckCell {
  page: number;
  row: number;
  column: number;
  press?: ButtonSource;
  left?: ButtonSource;
  right?: ButtonSource;
}

/** Height of the rotate-left / rotate-right strip under a dial's face, as a share of the face. */
const DIAL_ARROW_SHARE = 0.3;

const isDial = (cell: DeckCell) => !!cell.press && !!(cell.left || cell.right);
const innerGapFor = (gap: number) => Math.min(gap, 6);
const arrowHeightFor = (size: number) => Math.max(24, Math.round(size * DIAL_ARROW_SHARE));
/** A cell's height: the square, plus the arrow strip when it is a dial. */
const cellHeight = (cell: DeckCell, size: number, gap: number) =>
  isDial(cell) ? size + innerGapFor(gap) + arrowHeightFor(size) : size;

/** Stream Deck order: page, then row, then column; non-Companion sources keep their order after. */
export function deckOrder(sources: ButtonSource[]): ButtonSource[] {
  const pos = (s: ButtonSource) => [Number(s.attributes.page ?? 0), Number(s.attributes.row ?? 0), Number(s.attributes.column ?? 0)];
  return sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => {
      const ca = isCompanionSource(a.source), cb = isCompanionSource(b.source);
      if (ca !== cb) return ca ? -1 : 1;
      if (ca && cb) {
        const pa = pos(a.source), pb = pos(b.source);
        for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
        const rank = (s: ButtonSource) => ({ undefined: 0, left: 1, right: 2 })[String(directionOf(s))] ?? 0;
        if (rank(a.source) !== rank(b.source)) return rank(a.source) - rank(b.source);
      }
      return a.index - b.index;
    })
    .map(x => x.source);
}

/** Average glyph width as a share of the font size, and the room a button keeps around its label. */
const LABEL_CHAR_SHARE = 0.6;
const LABEL_PADDING = 36;
const MAX_LABEL_FIT_WIDTH = 260;

/**
 * Width for the ordinary (text-faced) buttons of one batch: the template's
 * width, grown so the longest label is not cut off, up to a limit. One width
 * for the whole batch keeps the rows lined up.
 */
export function labelFitWidth(names: string[], template: { width?: number; fontSize?: number | string }): number {
  const base = template.width || 120;
  const fontSize = Number(template.fontSize) || 14;
  const longest = Math.max(0, ...names.map(n => (n || '').length));
  const wanted = Math.ceil(longest * fontSize * LABEL_CHAR_SHARE) + LABEL_PADDING;
  return Math.max(base, Math.min(wanted, Math.max(base, MAX_LABEL_FIT_WIDTH)));
}

/**
 * One button widget per entity, wired to press it, laid out in a grid.
 *
 * With the 'deck' layout, Companion buttons (which know their `page`, `row`
 * and `column`) are placed exactly as they sit on the Stream Deck, one block
 * per page, so a whole deck lands on the dashboard looking like itself.
 * Everything else — and everything, with the 'grid' layout — flows into rows
 * in deck order, as many columns as fit the area.
 */
export function buildButtonWidgets(sources: ButtonSource[], options: BuildButtonsOptions): WidgetConfig[] {
  const opts: BulkButtonOptions = { ...DEFAULT_BULK_OPTIONS, ...stripUndefined(options) };
  const { gap, size } = opts;
  const origin = options.origin ?? { x: 20, y: 20 };
  const template = options.template;
  const ordered = deckOrder(sources);

  // Companion sources collapse into cells (a dial is one cell with up to three
  // entities); everything else flows on its own.
  const cells = new Map<string, DeckCell>();
  const flowing: Array<ButtonSource | DeckCell> = [];
  for (const source of ordered) {
    const row = Number(source.attributes.row);
    const column = Number(source.attributes.column);
    const page = Number(source.attributes.page ?? 1);
    const positioned = isCompanionSource(source)
      && Number.isInteger(row) && Number.isInteger(column) && row >= 0 && column >= 0;
    if (!positioned) { flowing.push(source); continue; }
    const key = `${Number.isInteger(page) ? page : 1}/${row}/${column}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { page: Number.isInteger(page) ? page : 1, row, column };
      cells.set(key, cell);
      if (opts.layout !== 'deck') flowing.push(cell);
    }
    const direction = directionOf(source);
    if (direction === 'left') cell.left = source;
    else if (direction === 'right') cell.right = source;
    else cell.press = source;
  }

  const widgets: WidgetConfig[] = [];
  let index = 0;
  let nextY = origin.y;
  const nextId = () => tempId(index++);

  // Deck layout: Companion pages, lowest first, each block starting at the left.
  if (opts.layout === 'deck') {
    const pages = Array.from(new Set(Array.from(cells.values()).map(c => c.page))).sort((a, b) => a - b);
    for (const page of pages) {
      const pageCells = Array.from(cells.values()).filter(c => c.page === page);
      const maxRow = Math.max(...pageCells.map(c => c.row));
      let rowY = nextY;
      for (let row = 0; row <= maxRow; row++) {
        const rowCells = pageCells.filter(c => c.row === row);
        for (const cell of rowCells) {
          widgets.push(...cellWidgets(cell, template, opts, nextId, origin.x + cell.column * (size + gap), rowY));
        }
        rowY += Math.max(size, ...rowCells.map(c => cellHeight(c, size, gap))) + gap;
      }
      nextY = rowY + gap * 2;
    }
  }

  // Everything else: rows. Cells stay square; other buttons use the template
  // size, widened to fit the longest label among them.
  const flowWidth = labelFitWidth(
    flowing.flatMap(item => ('entityId' in item ? [item.name] : [])),
    template,
  );
  let x = origin.x;
  let y = nextY;
  let rowHeight = 0;
  for (const item of flowing) {
    const isCell = !('entityId' in item);
    const w = isCell ? size : flowWidth;
    const h = isCell ? cellHeight(item, size, gap) : (template.height || 40);
    if (x > origin.x && x + w > options.areaWidth) {
      x = origin.x;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    if (isCell) widgets.push(...cellWidgets(item, template, opts, nextId, x, y));
    else widgets.push(buttonWidget(item, template, opts, { id: nextId(), x, y, width: w, height: h }));
    x += w + gap;
    rowHeight = Math.max(rowHeight, h);
  }

  return widgets;
}

/**
 * The widgets for one cell at (x, y). A plain button fills the square. A dial
 * keeps the same square for its face (press) and hangs two arrow buttons,
 * rotate left and rotate right, underneath — so a knob reads as one control
 * and its face is the same size as its neighbours'.
 */
function cellWidgets(
  cell: DeckCell,
  template: Omit<WidgetConfig, 'id'>,
  opts: BulkButtonOptions,
  nextId: () => string,
  x: number,
  y: number,
): WidgetConfig[] {
  const { size, gap } = opts;
  const arrows = [cell.left, cell.right];
  const out: WidgetConfig[] = [];
  if (cell.press) {
    out.push(buttonWidget(cell.press, template, opts, { id: nextId(), x, y, width: size, height: size }));
  }
  if (!arrows.some(Boolean)) return out;
  const innerGap = innerGapFor(gap);
  // With a face the arrows form a strip under it; without one they share the square.
  const arrowTop = cell.press ? y + size + innerGap : y;
  const arrowHeight = cell.press ? arrowHeightFor(size) : size;
  const arrowWidth = Math.floor((size - innerGap) / 2);
  arrows.forEach((arrow, i) => {
    if (!arrow) return;
    out.push({
      ...buttonWidget(arrow, template, opts, { id: nextId(), x: x + i * (arrowWidth + innerGap), y: arrowTop, width: arrowWidth, height: arrowHeight }),
      // Arrows are plain text buttons whatever the face options say.
      buttonFace: undefined,
      buttonImageEntityId: undefined,
      buttonTextSource: undefined,
      buttonTextEntityId: undefined,
      buttonTextAttributePath: undefined,
      buttonImageBorderEnabled: undefined,
      buttonImageBorderColor: undefined,
      buttonImageBorderWidth: undefined,
      buttonText: i === 0 ? '\u25C0' : '\u25B6',
      buttonStyle: opts.buttonStyle || 'outline',
    });
  });
  return out;
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function buttonWidget(
  source: ButtonSource,
  template: Omit<WidgetConfig, 'id'>,
  opts: BulkButtonOptions,
  frame: { id: string; x: number; y: number; width: number; height: number },
): WidgetConfig {
  const entity: EntityLike = { id: source.entityId, domain: 'button', attributes: source.attributes };
  const companion = isCompanionButtonEntity(entity);
  const face = companion && opts.useCompanionImages ? companionFaceDefaults(entity) : null;
  const label = companion && opts.labelFromCompanionText ? companionLabelDefaults(entity) : {};
  return {
    ...JSON.parse(JSON.stringify(template)),
    ...(opts.buttonStyle ? { buttonStyle: opts.buttonStyle } : {}),
    ...frame,
    buttonActionType: 'serviceCall',
    serviceDomain: 'button',
    serviceName: 'press',
    serviceTargetEntityId: source.entityId,
    buttonText: source.name,
    ...label,
    ...(face ?? {}),
    ...(face && opts.imageBorder
      ? { buttonImageBorderEnabled: true, buttonImageBorderColor: opts.imageBorderColor, buttonImageBorderWidth: opts.imageBorderWidth }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Placement

export interface Rect { x: number; y: number; width: number; height: number }

/**
 * The top-left of the first clear area that fits a block of `block.width` x
 * `block.height` inside `area`, scanning left-to-right, top-to-bottom in
 * `step` px moves and keeping `margin` px from every occupied rect. When
 * nothing fits inside the area, the block goes below everything that is there,
 * so new buttons never land on top of existing ones.
 */
export function findFreeSpot(
  occupied: Rect[],
  block: { width: number; height: number },
  area: Rect,
  options: { step?: number; margin?: number } = {},
): { x: number; y: number } {
  const step = options.step ?? 20;
  const margin = options.margin ?? 10;
  const taken = occupied.filter(r => r.width > 0 && r.height > 0);
  const collides = (x: number, y: number) => taken.some(r =>
    x < r.x + r.width + margin && x + block.width + margin > r.x &&
    y < r.y + r.height + margin && y + block.height + margin > r.y);
  const maxX = area.x + area.width - block.width;
  const maxY = area.y + area.height - block.height;
  for (let y = area.y + margin; y <= maxY; y += step) {
    for (let x = area.x + margin; x <= maxX; x += step) {
      if (!collides(x, y)) return { x, y };
    }
  }
  // Nothing fits: start a fresh band under the lowest widget in the area.
  const inArea = taken.filter(r => r.x < area.x + area.width && r.x + r.width > area.x);
  const bottom = inArea.length ? Math.max(...inArea.map(r => r.y + r.height)) : area.y;
  return { x: area.x + margin, y: Math.max(area.y + margin, bottom + margin) };
}

/** The bounding box of a set of widgets. */
export function boundingBox(widgets: Rect[]): Rect {
  if (widgets.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const minX = Math.min(...widgets.map(w => w.x));
  const minY = Math.min(...widgets.map(w => w.y));
  const maxX = Math.max(...widgets.map(w => w.x + w.width));
  const maxY = Math.max(...widgets.map(w => w.y + w.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
