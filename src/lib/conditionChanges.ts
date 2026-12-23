/**
 * What a condition can change, as a catalogue.
 *
 * A rule (or a case of a case rule) stores its overrides as plain fields. This
 * module names them: each entry is one change a person would recognise
 * ("Track on color", "Position & size", "Visibility"), the fields it owns,
 * which widgets offer it, and how to say it in a few words. The panel builds
 * its "only the changes you add" list, the chips on a collapsed rule and the
 * "which rule wins" hints from it.
 *
 * Pure module (no React, no '@/' value imports) so it is unit-tested directly.
 */
import type { ConditionConfig, ConditionOverrides } from '@/types/dashboard';

/** Which changes a widget type supports (declared by its properties panel). */
export interface AvailableOverrides {
  labelText?: boolean;
  textColor?: boolean;
  icon?: boolean;
  iconColor?: boolean;
  iconFillColor?: boolean;
  appearance?: boolean;
  animation?: boolean;
  positionAndSize?: boolean;
  typography?: boolean;
  sliderColors?: boolean;
  trackColor?: boolean;
  barColor?: boolean;
  thumbColor?: boolean;
  hideThumb?: boolean;
  disableSpecialEffects?: boolean;
  overrideImageUrlOrAttribute?: boolean;
  boxEffect?: boolean;
  customText?: boolean;
  /** Light Source: color, brightness, force on/off. */
  lightSource?: boolean;
  sceneLighting?: boolean;
  hideWidget?: boolean;
}

/** The standard panel section a change belongs to (same ids as sectionScheme.ts). */
export type ChangeSection = 'position' | 'content' | 'appearance' | 'typography' | 'effects' | 'visibility';

export const CHANGE_SECTION_TITLES: Record<ChangeSection, string> = {
  content: 'Content', appearance: 'Appearance', typography: 'Typography', position: 'Position & Size', effects: 'Effects', visibility: 'Visibility',
};

type Key = keyof ConditionOverrides;

export interface ChangeChip {
  text: string;
  /** A color to show as a swatch before the text. */
  color?: string;
}

export interface ChangeDef {
  id: string;
  label: string;
  section: ChangeSection;
  /** Extra words the "Add change" search matches. */
  keywords?: string;
  /** The override fields this change owns: removing the change clears them all. */
  keys: Key[];
  available: (a: AvailableOverrides) => boolean;
  /** Is the change present in these overrides? Default: any owned field holds a value. */
  isSet?: (o: ConditionOverrides) => boolean;
  /** What adding the change writes straight away (switch-like changes). */
  initial?: Partial<ConditionOverrides>;
  /** A few words for the rule's summary; default is the label. */
  chip?: (o: ConditionOverrides) => ChangeChip;
}

const has = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && v !== false;
const quote = (text: string, max = 18) => `“${text.length > max ? `${text.slice(0, max - 1)}…` : text}”`;
const color = (label: string, key: Key) => (o: ConditionOverrides): ChangeChip => ({ text: label, color: String(o[key] ?? '') });
const ANIMATION_NAMES: Record<string, string> = { fade: 'Fade', rotate: 'Rotate', 'rotate-reverse': 'Rotate reverse', shimmer: 'Shimmer', glitch: 'Glitch', bass: 'Bass pump' };

const one = (id: Key, label: string, section: ChangeSection, available: ChangeDef['available'], extra: Partial<ChangeDef> = {}): ChangeDef =>
  ({ id, label, section, keys: [id], available, ...extra });

export const CHANGE_DEFS: ChangeDef[] = [
  // Content
  one('labelText', 'Text', 'content', a => !!a.labelText, { keywords: 'label', chip: o => ({ text: `Text ${quote(String(o.labelText))}` }) }),
  one('customText', 'Text', 'content', a => !!a.customText, { keywords: 'label', chip: o => ({ text: `Text ${quote(String(o.customText))}` }) }),
  one('iconName', 'Icon', 'content', a => !!a.icon, { chip: o => ({ text: `Icon ${o.iconName}` }) }),
  one('iconSize', 'Icon size', 'content', a => !!a.icon, { chip: o => ({ text: `Icon size ${o.iconSize}` }) }),
  {
    id: 'image', label: 'Image', section: 'content', keywords: 'picture swap source url',
    keys: ['overrideImageUrlOrAttribute', 'overrideImageSourceType', 'overrideImageTransitionType', 'overrideImageTransitionDuration'],
    available: a => !!a.overrideImageUrlOrAttribute,
    isSet: o => has(o.overrideImageUrlOrAttribute),
    chip: () => ({ text: 'Image' }),
  },
  // Appearance
  one('backgroundColor', 'Background', 'appearance', a => !!a.appearance, { keywords: 'color colour fill', chip: color('Background', 'backgroundColor') }),
  one('textColor', 'Text color', 'appearance', a => !!a.appearance && !!a.textColor, { keywords: 'colour font', chip: color('Text', 'textColor') }),
  one('iconColor', 'Icon stroke', 'appearance', a => !!a.appearance && !!a.iconColor, { keywords: 'color colour', chip: color('Icon stroke', 'iconColor') }),
  one('iconFillColor', 'Icon fill', 'appearance', a => !!a.appearance && !!a.iconFillColor, { keywords: 'color colour', chip: color('Icon fill', 'iconFillColor') }),
  one('opacity', 'Opacity', 'appearance', a => !!a.appearance, { keywords: 'transparent fade dim', chip: o => ({ text: `Opacity ${Math.round(Number(o.opacity) * 100)}%` }) }),
  one('sliderTrackColorOn', 'Track “on” color', 'appearance', a => !!a.sliderColors, { keywords: 'colour slider', chip: color('Track on', 'sliderTrackColorOn') }),
  one('sliderTrackColorOff', 'Track “off” color', 'appearance', a => !!a.sliderColors, { keywords: 'colour slider', chip: color('Track off', 'sliderTrackColorOff') }),
  one('sliderTextColorOn', 'Text “on” color', 'appearance', a => !!a.sliderColors, { keywords: 'colour slider', chip: color('Text on', 'sliderTextColorOn') }),
  one('sliderTextColorOff', 'Text “off” color', 'appearance', a => !!a.sliderColors, { keywords: 'colour slider', chip: color('Text off', 'sliderTextColorOff') }),
  one('trackColor', 'Track color', 'appearance', a => !!a.trackColor, { keywords: 'colour slider', chip: color('Track', 'trackColor') }),
  one('barColor', 'Bar color', 'appearance', a => !!a.barColor, { keywords: 'colour slider fill', chip: color('Bar', 'barColor') }),
  one('thumbColor', 'Thumb color', 'appearance', a => !!a.thumbColor, { keywords: 'colour slider knob handle', chip: color('Thumb', 'thumbColor') }),
  one('hideThumb', 'Hide thumb', 'appearance', a => !!a.hideThumb, { keywords: 'slider knob handle', initial: { hideThumb: true }, chip: () => ({ text: 'Thumb hidden' }) }),
  one('lightColor', 'Light color', 'appearance', a => !!a.lightSource, { keywords: 'colour', chip: color('Light', 'lightColor') }),
  one('lightBrightness', 'Light brightness', 'appearance', a => !!a.lightSource, { chip: o => ({ text: `Brightness ${o.lightBrightness}%` }) }),
  one('lightOn', 'Light state', 'appearance', a => !!a.lightSource, { keywords: 'force on off', initial: { lightOn: 'on' }, chip: o => ({ text: `Light forced ${o.lightOn}` }) }),
  one('disableSpecialEffects', 'Turn special effects off', 'appearance', a => !!a.disableSpecialEffects, { keywords: 'disable glass gradient', initial: { disableSpecialEffects: true }, chip: () => ({ text: 'Effects off' }) }),
  // Typography
  one('fontFamily', 'Font', 'typography', a => !!a.typography, { keywords: 'family typeface', chip: o => ({ text: `Font ${o.fontFamily}` }) }),
  one('fontSize', 'Font size', 'typography', a => !!a.typography, { chip: o => ({ text: `Size ${o.fontSize}` }) }),
  one('fontWeight', 'Font weight', 'typography', a => !!a.typography, { keywords: 'bold', chip: o => ({ text: `Weight ${o.fontWeight}` }) }),
  one('fontStyle', 'Font style', 'typography', a => !!a.typography, { keywords: 'italic', chip: o => ({ text: String(o.fontStyle) }) }),
  one('lineHeight', 'Line height', 'typography', a => !!a.typography, { chip: o => ({ text: `Line height ${o.lineHeight}` }) }),
  one('letterSpacing', 'Letter spacing', 'typography', a => !!a.typography, { keywords: 'tracking', chip: o => ({ text: `Spacing ${o.letterSpacing}` }) }),
  one('textTransform', 'Case', 'typography', a => !!a.typography, { keywords: 'uppercase lowercase capitalize transform', chip: o => ({ text: String(o.textTransform) }) }),
  one('textDecoration', 'Decoration', 'typography', a => !!a.typography, { keywords: 'underline strikethrough', chip: o => ({ text: String(o.textDecoration) }) }),
  one('textAlign', 'Horizontal align', 'typography', a => !!a.typography, { keywords: 'left center right', chip: o => ({ text: `Align ${o.textAlign}` }) }),
  one('verticalAlign', 'Vertical align', 'typography', a => !!a.typography, { keywords: 'top middle bottom', chip: o => ({ text: `Align ${o.verticalAlign}` }) }),
  // Position & size
  {
    id: 'position', label: 'Position & size', section: 'position', keywords: 'move resize x y width height rotation rotate flip',
    keys: ['x', 'y', 'width', 'height', 'rotation', 'flipHorizontal', 'flipVertical'],
    available: a => !!a.positionAndSize,
    chip: o => {
      const moved = has(o.x) || has(o.y);
      const sized = has(o.width) || has(o.height);
      if (moved && sized) return { text: 'Moved & resized' };
      if (moved) return { text: 'Moved' };
      if (sized) return { text: 'Resized' };
      if (has(o.rotation)) return { text: `Rotated ${o.rotation}°` };
      return { text: 'Flipped' };
    },
  },
  // Effects
  {
    id: 'animation', label: 'Animation', section: 'effects', keywords: 'fade rotate shimmer glitch pulse',
    keys: ['animationType', 'animationDuration', 'animationRotationSpeed'],
    available: a => !!a.animation,
    isSet: o => has(o.animationType),
    chip: o => ({ text: ANIMATION_NAMES[String(o.animationType)] ?? 'Animation' }),
  },
  one('overrideBoxBackgroundEffect', 'Animated effect', 'effects', a => !!a.boxEffect, {
    keywords: 'background gradient dots', initial: { overrideBoxBackgroundEffect: { type: 'none' } },
    isSet: o => o.overrideBoxBackgroundEffect !== undefined && o.overrideBoxBackgroundEffect !== null,
    chip: o => ({ text: o.overrideBoxBackgroundEffect?.type === 'none' ? 'Animated effect off' : 'Animated effect' }),
  }),
  one('overrideSceneLighting', 'Scene lighting', 'effects', a => !!a.sceneLighting, {
    keywords: 'sun day night', initial: { overrideSceneLighting: { mode: 'off' } },
    isSet: o => o.overrideSceneLighting !== undefined && o.overrideSceneLighting !== null,
    chip: o => ({ text: o.overrideSceneLighting?.mode === 'off' ? 'Lighting off' : 'Scene lighting' }),
  }),
  // Visibility
  {
    id: 'visibility', label: 'Visibility', section: 'visibility', keywords: 'hide show hidden visible',
    keys: ['hideWidget', 'showWidget'],
    available: () => true,
    isSet: o => !!o.hideWidget || !!o.showWidget,
    initial: { hideWidget: true, showWidget: false },
    chip: o => ({ text: o.showWidget ? 'Shown only then' : 'Hidden' }),
  },
];

const DEF_BY_ID = new Map(CHANGE_DEFS.map(d => [d.id, d]));
const OWNED_KEYS = new Set<string>(CHANGE_DEFS.flatMap(d => d.keys as string[]));

export const changeDef = (id: string): ChangeDef | undefined => DEF_BY_ID.get(id);

export const changeIsSet = (def: ChangeDef, o: ConditionOverrides): boolean =>
  def.isSet ? def.isSet(o) : def.keys.some(k => has(o[k]));

/** The patch that removes a change: every field it owns, cleared. */
export const clearChange = (def: ChangeDef): Partial<ConditionOverrides> =>
  Object.fromEntries(def.keys.map(k => [k, undefined])) as Partial<ConditionOverrides>;

/** The changes a widget offers, in catalogue order. */
export const availableChanges = (a: AvailableOverrides): ChangeDef[] => CHANGE_DEFS.filter(d => d.available(a));

/**
 * The changes present in a set of overrides, in catalogue order. A change the
 * widget's panel does not offer still counts when its fields hold a value
 * (rules written by the AI builder or copied from another widget).
 */
export const setChanges = (o: ConditionOverrides | null | undefined): ChangeDef[] => {
  if (!o) return [];
  const seen = new Set<string>();
  const out: ChangeDef[] = [];
  for (const def of CHANGE_DEFS) {
    if (!changeIsSet(def, o)) continue;
    // "Text" exists twice (label text and slider text): each owns its own field.
    if (seen.has(def.id)) continue;
    seen.add(def.id);
    out.push(def);
  }
  return out;
};

/** Override fields that hold a value but belong to no catalogue entry. */
export const otherChangeKeys = (o: ConditionOverrides | null | undefined): string[] =>
  o ? Object.keys(o).filter(k => !OWNED_KEYS.has(k) && has((o as Record<string, unknown>)[k])) : [];

const keyWords = (key: string) => key.replace(/^override/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** A rule's changes as chips for its summary line. */
export const changeChips = (o: ConditionOverrides | null | undefined): (ChangeChip & { id: string })[] => {
  if (!o) return [];
  const chips = setChanges(o).map(def => ({ id: def.id, ...(def.chip ? def.chip(o) : { text: def.label }) }));
  for (const key of otherChangeKeys(o)) chips.push({ id: key, text: keyWords(key).replace(/^./, c => c.toUpperCase()) });
  return chips;
};

/** Sections of the panel a set of overrides touches. */
export const changeSections = (o: ConditionOverrides | null | undefined): ChangeSection[] =>
  Array.from(new Set(setChanges(o).map(d => d.section)));

type RuleLike = Pick<ConditionConfig, 'id' | 'label' | 'disabled' | 'kind' | 'cases'> & ConditionOverrides;

/** The override sets a rule can apply: its own, or one per case. */
const ruleOverrideSets = (rule: RuleLike, overridesOf: (rule: RuleLike) => ConditionOverrides): ConditionOverrides[] =>
  rule.kind === 'case' ? (rule.cases || []).map(c => c.overrides || {}) : [overridesOf(rule)];

/**
 * For each rule, the changes a LATER rule also makes: when both apply the later
 * one wins. Maps rule id → change id → the winning rule's id. Rules switched
 * off are ignored on both sides.
 */
export function laterWinners(rules: RuleLike[], overridesOf: (rule: RuleLike) => ConditionOverrides): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const idsOf = (rule: RuleLike) => new Set(ruleOverrideSets(rule, overridesOf).flatMap(o => setChanges(o).map(d => d.id)));
  const sets = rules.map(r => (r.disabled ? new Set<string>() : idsOf(r)));
  rules.forEach((rule, i) => {
    for (const id of sets[i]) {
      for (let j = rules.length - 1; j > i; j -= 1) {
        if (sets[j].has(id)) { (out[rule.id] ||= {})[id] = rules[j].id; break; }
      }
    }
  });
  return out;
}
