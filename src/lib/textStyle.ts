// Text style beyond family, size and weight: italic, line height, letter
// spacing, case and decoration. Pure (no React, no `@/` imports) so widgets,
// the shared font controls, conditional overrides and the unit tests agree.
//
// Every key is optional and unset means "as the widget always did", so a
// dashboard saved before these existed renders unchanged.

export type FontStyle = 'normal' | 'italic';
export type TextTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize';
export type TextDecoration = 'none' | 'underline' | 'line-through';

export interface TextStyleConfig {
  fontStyle?: FontStyle;
  /** Unitless multiplier of the font size, e.g. 1.2. */
  lineHeight?: number;
  /** Pixels; negative tightens. */
  letterSpacing?: number;
  textTransform?: TextTransform;
  textDecoration?: TextDecoration;
}

export const TEXT_STYLE_KEYS = ['fontStyle', 'lineHeight', 'letterSpacing', 'textTransform', 'textDecoration'] as const;
export type TextStyleKey = (typeof TEXT_STYLE_KEYS)[number];

export const FONT_STYLE_OPTIONS: Array<{ value: FontStyle; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'italic', label: 'Italic' },
];
export const TEXT_TRANSFORM_OPTIONS: Array<{ value: TextTransform; label: string }> = [
  { value: 'none', label: 'As written' },
  { value: 'uppercase', label: 'UPPERCASE' },
  { value: 'lowercase', label: 'lowercase' },
  { value: 'capitalize', label: 'Capitalise Words' },
];
export const TEXT_DECORATION_OPTIONS: Array<{ value: TextDecoration; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'underline', label: 'Underline' },
  { value: 'line-through', label: 'Strike through' },
];

export const LINE_HEIGHT_MIN = 0.5;
export const LINE_HEIGHT_MAX = 4;
export const LETTER_SPACING_MIN = -10;
export const LETTER_SPACING_MAX = 50;

const isFontStyle = (v: unknown): v is FontStyle => v === 'normal' || v === 'italic';
const isTransform = (v: unknown): v is TextTransform => v === 'none' || v === 'uppercase' || v === 'lowercase' || v === 'capitalize';
const isDecoration = (v: unknown): v is TextDecoration => v === 'none' || v === 'underline' || v === 'line-through';
const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

/** The text style keys of a config, validated, with unset keys left out. */
export function pickTextStyle(from: object | null | undefined): TextStyleConfig {
  const out: TextStyleConfig = {};
  if (!from) return out;
  const source = from as Record<string, unknown>;
  if (isFontStyle(source.fontStyle)) out.fontStyle = source.fontStyle;
  const lh = num(source.lineHeight, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX);
  if (lh !== undefined) out.lineHeight = lh;
  const ls = num(source.letterSpacing, LETTER_SPACING_MIN, LETTER_SPACING_MAX);
  if (ls !== undefined) out.letterSpacing = ls;
  if (isTransform(source.textTransform)) out.textTransform = source.textTransform;
  if (isDecoration(source.textDecoration)) out.textDecoration = source.textDecoration;
  return out;
}

/** `override`'s set keys win over `base`'s; neither is changed. */
export function mergeTextStyle(base: TextStyleConfig, override: object | null | undefined): TextStyleConfig {
  return { ...base, ...pickTextStyle(override) };
}

/**
 * The CSS for a text style, only the keys that are set. Spread it after a
 * widget's own defaults, so an unset key keeps whatever the widget used.
 */
export function textStyleCss(style: TextStyleConfig | null | undefined): Record<string, string | number> {
  const css: Record<string, string | number> = {};
  if (!style) return css;
  if (style.fontStyle) css.fontStyle = style.fontStyle;
  if (style.lineHeight !== undefined) css.lineHeight = style.lineHeight;
  if (style.letterSpacing !== undefined) css.letterSpacing = `${style.letterSpacing}px`;
  if (style.textTransform) css.textTransform = style.textTransform;
  if (style.textDecoration) css.textDecoration = style.textDecoration;
  return css;
}

/** True when any text style key is set (the panel opens its "More" section then). */
export const hasTextStyle = (style: TextStyleConfig | null | undefined): boolean =>
  !!style && TEXT_STYLE_KEYS.some(k => style[k] !== undefined);
