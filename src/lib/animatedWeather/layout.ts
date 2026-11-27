// The reading layout: what is on screen at a given size, and what gives way.
//
// The widget can be dragged to any size on the canvas, so "it fits" is not
// something eyeballing one size can establish. The rules here are the whole of
// it, and they are pure functions of the box so the properties panel, the
// renderer and tests/unit/animatedWeatherLayout.test.ts all agree.
//
// Two commitments:
//
//   * TEMPERATURE LEADS BY A WIDE MARGIN and never gives way. Everything else
//     is shed, in the fixed order in GIVE_WAY_ORDER, until what is left fits.
//     Nothing is clipped and nothing shrinks below its floor to squeeze in — a
//     readout either has its room or it is not drawn.
//   * SHRINKING ONLY EVER REMOVES. Make the box smaller in either dimension
//     and the set of elements on screen is a subset of what it was.
//
// Both come out of ONE mechanism rather than a pile of thresholds: a vertical
// budget, spent greedily in priority order. That matters, because the obvious
// implementation — a size threshold per element — is not monotonic and does not
// announce it. The first draft here had exactly that bug twice: the note's
// height gate bought back a chip row when the note dropped out, and its width
// gate did the same thing sideways, so narrowing a 300×300 box from 300 to 280
// ADDED the sunrise readout. The test caught both.
//
// The two rules that keep the budget monotonic, and which are easy to undo by
// accident:
//
//   1. EVERY VERTICAL COST IS A FUNCTION OF HEIGHT ALONE, and every width
//      constraint is a function of width alone. If the temperature's reserved
//      height tracked the width too (it is drawn smaller in a narrow box, so
//      it is tempting), then making the box WIDER would consume more vertical
//      budget and could drop a readout.
//   2. THE BUDGET GROWS FASTER THAN THE COSTS. Measured: the budget rises
//      0.576 px per px of height and the cumulative costs at most 0.45, and
//      above ~294 px every cost is clamped while the budget keeps going.
//
// Plain TypeScript, no React and no `@/` alias, so `npm run test:unit` loads it.

export type LayoutElement =
  | 'temperature' | 'conditionName' | 'highLow'
  | 'feelsLike' | 'humidity' | 'wind' | 'gusts' | 'pressure' | 'uv' | 'sun'
  | 'note';

/**
 * The order things give way in, least important first. `temperature` is
 * deliberately absent: it is the one element that never goes.
 */
export const GIVE_WAY_ORDER: readonly LayoutElement[] = [
  'note', 'sun', 'pressure', 'uv', 'gusts', 'humidity', 'wind', 'feelsLike',
  'conditionName', 'highLow',
];

/** The second-tier chips, in the order they are placed. */
export const CHIP_ELEMENTS: readonly LayoutElement[] = [
  'feelsLike', 'wind', 'humidity', 'gusts', 'uv', 'pressure', 'sun',
];

/**
 * How many grid columns a chip occupies.
 *
 * Sunrise AND sunset in one chip — "↑ 5:04 AM  ↓ 3:04 PM" — is about twice the
 * width of "15 km/h", and treating it as one slot is what made the second tier
 * look broken in the first build: it wrapped out of its column and pushed the
 * chip after it onto a line of its own. The renderer spans it across two grid
 * columns and the budget charges it for two, so the two cannot disagree.
 */
export const CHIP_SLOTS: Readonly<Partial<Record<LayoutElement, number>>> = { sun: 2 };
export const chipSlots = (key: LayoutElement): number => CHIP_SLOTS[key] ?? 1;

/** The most chips the second tier will ever show, however large the box. */
export const MAX_CHIPS = 7;
/** And the most rows it will spread them over. */
export const MAX_CHIP_ROWS = 3;

const PAD = 12;
/**
 * A grid column has to be this wide to hold the longest chip — "1011 hPa" at
 * the largest chip size — without truncating. A constant rather than a function
 * of the chip size ON PURPOSE: deriving it from `chipPx` would make the column
 * count depend on HEIGHT, and a taller box would then fit fewer chips per row.
 * The cost is a few unnecessarily wide columns in short boxes; the alternative
 * is a monotonicity hole. Measured at 82 first, which truncated six of seven
 * chips in a 900px-wide widget.
 */
const MIN_CHIP_W = 96;
/** Below this width the note band is not drawn at all — two words per line. */
const NOTE_MIN_W = 300;

/**
 * There are TWO layouts, not three.
 *
 * A `wide` mode that put the second tier in a right-hand column was built and
 * removed, and the reason is worth keeping: it made the chips' column about
 * half the widget's width while `chipsPerRow` still measured the whole of it,
 * so a 900px widget laid seven chips into a 430px column and truncated six of
 * them. Fixing the width was easy; what could not be fixed was that crossing
 * the wide threshold then HALVED the chip budget — drag a widget from 439px to
 * 440px and readouts disappear, which is precisely the behaviour the
 * monotonicity property exists to forbid. A landscape box reads perfectly well
 * as a tall box's layout stretched: the temperature top-left, the facts along
 * the bottom. So `wide` survives only as a GLOW geometry (a landscape box gets
 * a tighter, higher sun), which changes nothing about where text goes.
 */
export type LayoutMode = 'stack' | 'strip';

export interface LayoutInput {
  width: number;
  height: number;
  /** Elements that have data and are switched on. */
  available: Iterable<LayoutElement>;
  /**
   * The temperature can be switched off by the user. Defaults to shown.
   *
   * A SEPARATE FIELD RATHER THAN A MEMBER OF `available`, for two reasons. It
   * keeps every existing caller and every existing test meaning what it meant
   * — `available` has never carried `temperature`, because the temperature was
   * unconditional — and it keeps the two mechanisms visibly distinct. The
   * temperature is still absent from GIVE_WAY_ORDER, so SHRINKING can never
   * drop it; this is the user saying they do not want it at all, which is the
   * one way it goes.
   */
  showTemperature?: boolean;
}

export interface Layout {
  mode: LayoutMode;
  /** Everything drawn, including `temperature`. */
  visible: ReadonlySet<LayoutElement>;
  /** The chips actually placed, in placement order. */
  chips: readonly LayoutElement[];
  /** Rows the chips occupy. */
  chipRows: number;
  /** Chip slots per row at this width. */
  chipsPerRow: number;
  /** Vertical px the layout spends; never more than the box (see contentHeight). */
  contentHeight: number;
  temperaturePx: number;
  /** The height reserved for the temperature, which the numeral may not fill. */
  temperatureBlockPx: number;
  conditionPx: number;
  chipPx: number;
  notePx: number;
  /** Which glow geometry the sky should use behind this layout. */
  glow: 'default' | 'wide' | 'compact';
}

const clamp = (min: number, max: number, v: number) => Math.min(max, Math.max(min, v));

/** Chip slots per row. Width only, non-decreasing. */
export function chipsPerRow(width: number): number {
  return clamp(0, MAX_CHIPS, Math.floor((width - 2 * PAD) / MIN_CHIP_W));
}

/**
 * The height reserved for the temperature. HEIGHT ONLY — see rule 1 above.
 * The numeral is drawn at `temperaturePx`, which may be smaller in a narrow
 * box; the leftover is breathing room, not a layout input.
 */
export function temperatureBlockPx(height: number): number {
  return Math.round(clamp(26, 160, height * 0.40));
}

/** What the numeral is actually set at: the reserved block, capped by width. */
export function temperaturePx(width: number, height: number): number {
  return Math.round(Math.min(temperatureBlockPx(height), clamp(26, 160, width * 0.34)));
}

/**
 * Type sizes for the quieter tiers, from the RESERVED block — so height only,
 * and each a clamp of a linear function, hence non-decreasing. This is the
 * budgeting scale: what the layout sets aside.
 */
export function typeScale(height: number) {
  const block = temperatureBlockPx(height);
  return {
    temperatureBlockPx: block,
    // The second tier is a quiet fraction of the lead, floored so it stays legible.
    conditionPx: Math.round(clamp(11, 30, block * 0.235)),
    chipPx: Math.round(clamp(10, 20, block * 0.17)),
    notePx: Math.round(clamp(11, 19, block * 0.165)),
  };
}

/**
 * The sizes actually SET, which follow the drawn temperature rather than its
 * reserved block. In a narrow, tall box the numeral is capped by width, and the
 * quieter tiers have to come down with it or the lead disappears — measured, a
 * 111×193 box put a 38px numeral over 13px chips, a ratio of 2.9 where the
 * whole point is a wide margin.
 *
 * Every value here is ≤ its `typeScale` counterpart, which is what keeps this
 * out of the budget: the renderer can only ever use less room than was set
 * aside, so these may depend on width without touching monotonicity.
 */
export function drawnScale(width: number, height: number) {
  const lead = temperaturePx(width, height);
  const reserved = typeScale(height);
  return {
    temperaturePx: lead,
    conditionPx: Math.min(reserved.conditionPx, Math.round(clamp(11, 30, lead * 0.235))),
    chipPx: Math.min(reserved.chipPx, Math.round(clamp(10, 20, lead * 0.17))),
    notePx: Math.min(reserved.notePx, Math.round(clamp(11, 19, lead * 0.165))),
  };
}

/**
 * Cap height as a fraction of the font size.
 *
 * An approximation, and it has to be: the widget's font is user-configurable
 * (`aniWeatherFontFamily`), so there is no one true number, and the browser
 * exposes no way to read a font's cap height from CSS. 0.72 is the common
 * value across the UI sans faces this widget is set in — Inter, system-ui,
 * Roboto, Helvetica are all 0.71-0.73.
 *
 * It is only ever used to LIFT the unit, so being a little out moves the °C a
 * pixel rather than breaking the line: the baseline alignment that does the
 * load-bearing work below is exact and font-independent.
 */
export const CAP_HEIGHT_RATIO = 0.72;

/**
 * How the temperature line is set: the sizes, and the one offset that makes it
 * line up.
 *
 * Bill, on the first build: *"The temp fonts don't seem to align well at the
 * top, the C is higher than the top of the number and the F or smaller number
 * is below the top of the main number, but above the bottom of the C. Prob
 * should align the unit to the top of the temp value with the secondary value
 * aligned to the floor/bottom of the main value."*
 *
 * Both halves of that were the same cause. The row was `align-items: start`
 * with `line-height: 1.5` on the unit and `1.9` on the alternate, so each
 * glyph sat wherever its own half-leading put it inside a box whose TOP was
 * aligned — three different fonts sizes, three different amounts of leading,
 * three different glyph tops. Nothing was aligned to anything; it only looked
 * deliberate.
 *
 * The fix is to align the things that have a shared reference and compute the
 * one that does not:
 *
 *   * THE ALTERNATE SITS ON THE BASELINE, which is exactly "the floor of the
 *     main value", and `align-items: baseline` gives it for free and exactly,
 *     at any font and any size. No number here is involved.
 *   * THE UNIT IS LIFTED to put its cap top on the lead's cap top. On a shared
 *     baseline the two cap tops are `CAP_HEIGHT_RATIO * fontSize` above it, so
 *     the lift is the difference. That is `unitRisePx`.
 *
 * `altUnitRisePx` applies the same rule inside the alternate, so "45°F" is set
 * the way "7°C" is rather than being the one place the convention lapses.
 *
 * Pure and exported so tests/unit/animatedWeatherLayout.test.ts can pin the
 * relationship rather than the renderer asserting it about itself.
 */
export interface TemperatureTypeset {
  leadPx: number;
  unitPx: number;
  altPx: number;
  altUnitPx: number;
  /** px to raise the unit from the shared baseline. Always positive. */
  unitRisePx: number;
  /** The same, for the alternate's own unit. */
  altUnitRisePx: number;
  /** Space between the lead's unit and the alternate. */
  altGapPx: number;
}

export function temperatureTypeset(leadPx: number): TemperatureTypeset {
  const lead = Math.max(1, Math.round(leadPx));
  // The sizes are unchanged from the first build — a quarter and a third of
  // the lead, floored so they stay legible. Only the alignment moved.
  const unitPx = Math.max(11, Math.round(lead * 0.24));
  const altPx = Math.max(11, Math.round(lead * 0.32));
  const altUnitPx = Math.max(8, Math.round(altPx * 0.7));
  const rise = (big: number, small: number) => Math.round(CAP_HEIGHT_RATIO * Math.max(0, big - small));
  return {
    leadPx: lead,
    unitPx,
    altPx,
    altUnitPx,
    unitRisePx: rise(lead, unitPx),
    altUnitRisePx: rise(altPx, altUnitPx),
    altGapPx: Math.max(4, Math.round(lead * 0.1)),
  };
}

export function layoutMode(width: number, height: number): LayoutMode {
  if (height < 120 && width >= 260) return 'strip';
  return 'stack';
}

/** Landscape boxes get the tighter, higher sun. Geometry only — see LayoutMode. */
export function isLandscape(width: number, height: number): boolean {
  return width >= 440 && width / Math.max(1, height) >= 1.9;
}

/** What each block costs vertically. Height only. */
function costs(height: number) {
  const t = typeScale(height);
  return {
    ...t,
    temperature: Math.round(t.temperatureBlockPx * 1.06),
    highLow: Math.round(t.chipPx * 1.5),
    conditionName: Math.round(t.conditionPx * 1.35),
    chipRow: Math.round(t.chipPx * 1.6) + 8,
    note: Math.round(t.notePx * 1.45 * 2) + 8,
  };
}

export function computeLayout(input: LayoutInput): Layout {
  const width = Math.max(0, input.width);
  const height = Math.max(0, input.height);
  const available = new Set(input.available);
  const mode = layoutMode(width, height);
  const c = costs(height);
  const perRow = chipsPerRow(width);

  // The temperature is paid for first and always, even when the box cannot
  // really afford it — it is the one thing that never gives way to SIZE. The
  // user switching it off is the other thing, and it frees its budget for
  // whatever else is on, which is what makes a readout-free sky possible.
  const showTemperature = input.showTemperature !== false;
  let budget = height - 2 * PAD - (showTemperature ? c.temperature : 0);

  const visible = new Set<LayoutElement>(showTemperature ? ['temperature'] : []);
  // Then the priority order: GIVE_WAY_ORDER, backwards.
  if (available.has('highLow') && budget >= c.highLow) {
    visible.add('highLow');
    budget -= c.highLow;
  }
  if (available.has('conditionName') && budget >= c.conditionName) {
    visible.add('conditionName');
    budget -= c.conditionName;
  }

  // Pack the chips into rows of `perRow` grid columns, charging each chip its
  // own width in slots. A chip that will not fit the rest of the current row
  // starts a new one; if there is no room for a new row it is dropped, and
  // because the wide chip is LAST in CHIP_ELEMENTS, dropping it can never
  // strand a chip behind it.
  const chips: LayoutElement[] = [];
  let rows = 0;
  let usedInRow = 0;
  for (const key of CHIP_ELEMENTS) {
    if (!available.has(key)) continue;
    if (chips.length >= MAX_CHIPS) break;
    const slots = chipSlots(key);
    // `break`, not `continue`: stopping at the first chip that will not fit is
    // what keeps the dropped set a prefix of GIVE_WAY_ORDER. Skipping past a
    // wide chip to squeeze in a narrow one behind it would look thrifty and
    // would quietly break the one rule this whole module is about.
    if (perRow < slots) break; // too wide for this box at any height
    if (usedInRow + slots > perRow || rows === 0) {
      if (rows >= MAX_CHIP_ROWS || budget < c.chipRow) break;
      rows += 1;
      usedInRow = 0;
      budget -= c.chipRow;
    }
    usedInRow += slots;
    chips.push(key);
    visible.add(key);
  }

  // The note is last to be added because it is first to give way: it never
  // appears while a readout is missing, which is what keeps the dropped set a
  // prefix of GIVE_WAY_ORDER.
  const everyChipPlaced = CHIP_ELEMENTS.every(k => !available.has(k) || chips.includes(k));
  const noteFits = width >= NOTE_MIN_W && budget >= c.note && everyChipPlaced
    && (!available.has('conditionName') || visible.has('conditionName'))
    && (!available.has('highLow') || visible.has('highLow'));
  if (available.has('note') && noteFits) {
    visible.add('note');
    budget -= c.note;
  }

  const spent = height - 2 * PAD - budget;
  return {
    mode,
    visible,
    chips,
    chipRows: rows,
    chipsPerRow: perRow,
    contentHeight: spent + 2 * PAD,
    temperatureBlockPx: c.temperatureBlockPx,
    ...drawnScale(width, height),
    glow: mode === 'strip' ? 'compact' : isLandscape(width, height) ? 'wide' : 'default',
  };
}

/**
 * Where the readouts land, as fractions of the box.
 *
 * These are not decoration: they are the composition, and the contrast test
 * samples exactly them. The light source owns the top-right of every layout,
 * and text keeps out of it — that is the one rule the numbers below encode, and
 * it is why the `stack` second tier starts at 0.60 rather than halfway, and why
 * the temperature block stops at 0.55 rather than running to the edge. Both
 * were measured: at 0.97 and 0.60 respectively the contrast sweep fails.
 */
export interface TextRegion { x0: number; x1: number; y0: number; y1: number }

/**
 * Where the SMALL text starts in a stacked layout, as a fraction of the height.
 *
 * The distinction matters to the clouds, which is why this is a named export
 * rather than a number inside `textRegions`. Everything above this line is the
 * temperature block, and `temperaturePx` clamps the numeral to at least 26px —
 * so it is large-scale text at every size the widget can be dragged to, and
 * WCAG's bar for it is 3:1 rather than 4.5:1. Everything below is the second
 * tier at `chipPx` (10-20px), which is normal text.
 *
 * `motion.ts` keeps the whole cloud field above this line (CLOUD_SKY_FRACTION).
 * A cloud may still pass behind the temperature — as the reference's own clouds
 * pass behind its hero text, which is why it dims them — and may not pass
 * behind a chip.
 */
export const SECOND_TIER_TOP = 0.60;

export function textRegions(mode: LayoutMode): readonly TextRegion[] {
  switch (mode) {
    case 'strip':
      // A short strip puts the sun at mid-height on the right; the readouts run
      // along the left of it.
      return [{ x0: 0.03, x1: 0.68, y0: 0.08, y1: 0.95 }];
    default:
      return [
        { x0: 0.03, x1: 0.97, y0: SECOND_TIER_TOP, y1: 0.97 }, // the second tier, on the scrim
        { x0: 0.03, x1: 0.55, y0: 0.06, y1: SECOND_TIER_TOP }, // the temperature block
      ];
  }
}
