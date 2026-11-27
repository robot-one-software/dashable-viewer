// The widget's configuration surface, and its defaults.
//
// Bill's instruction was explicit: "all the features should be customized in
// dashable, just like this HA widget". So the surface is wide. A wide surface is
// only usable when the defaults are already right, and that is the harder half:
// with NOTHING configured this widget has to produce the result that made him
// want it — the sky doing the work, a temperature you can read across a room,
// and a quiet second tier.
//
// Hence `ANIMATED_WEATHER_DEFAULTS` and `DEFAULT_SHOW` below, and hence the
// deliberate omissions in `DEFAULT_SHOW`: gusts, pressure and UV are off out of
// the box. They are not less valuable, they are less often wanted, and a card
// that opens showing seven readouts has already lost the composition. Everything
// is one checkbox away.
//
// The note is off by default, and that is a cost decision rather than a taste
// one: every note is a metered AI call, so a widget nobody configured must not
// start spending. See plan §6 and useWeatherNote for the rest of that argument.
//
// Shared by the widget and the properties panel so they cannot disagree about
// what a default is — the bug that produces a panel showing a value the widget
// does not use. Plain TypeScript, no React and no `@/` alias.

import type { MetricKey } from './metrics.ts';
import type { NoteVoice } from '../weatherNote.types.ts';

/** A readout's source override: an entity, and optionally one of its attributes. */
export interface MetricOverrideConfig {
  entityId?: string;
  attribute?: string;
}

/**
 * Everything that can be switched on or off, including the two text lines.
 *
 * `sun` is one switch covering both sunrise and sunset, which share a chip the
 * way they do on a weather card. Matching `LayoutElement`'s names is what lets
 * the panel, the layout and the renderer agree.
 *
 * TEMPERATURE HAS A SWITCH NOW, and the distinction it used to rest on is worth
 * keeping straight because it is still true. This comment said "`temperature`
 * has no switch because it never gives way" — conflating two different things.
 * It still never GIVES WAY: it is absent from `GIVE_WAY_ORDER`, so no amount of
 * shrinking will drop it while anything else survives. What it now has is a
 * user switch, which is a different mechanism entirely. Bill: "we should be
 * able to disable everything so all we have left is the animated background,
 * looks like we need to add temp and AI description."
 */
export type ShowKey =
  | 'temperature' | 'conditionName' | 'highLow'
  | 'feelsLike' | 'wind' | 'humidity' | 'gusts' | 'uv' | 'pressure' | 'sun';

/** The second tier, in the order the layout places them. */
export const CHIP_METRICS: readonly ShowKey[] = [
  'feelsLike', 'wind', 'humidity', 'gusts', 'uv', 'pressure', 'sun',
];

/** Everything with a visibility switch, for building the properties panel. */
export const SHOW_KEYS: readonly ShowKey[] = [
  'temperature', 'conditionName', 'highLow', 'feelsLike', 'wind', 'humidity', 'gusts', 'uv', 'pressure', 'sun',
];

/** Readouts that can take an entity override. `temperature` can too. */
export const OVERRIDABLE_METRICS: readonly MetricKey[] = [
  'temperature', 'feelsLike', 'humidity', 'wind', 'gusts', 'pressure', 'uv', 'sunrise', 'sunset',
];

/**
 * On out of the box. Four readouts and two text lines: enough to be useful,
 * few enough that the sky is still the thing you notice.
 */
export const DEFAULT_SHOW: Readonly<Record<ShowKey, boolean>> = {
  temperature: true,
  conditionName: true,
  highLow: true,
  feelsLike: true,
  wind: true,
  humidity: true,
  sun: true,
  gusts: false,
  uv: false,
  pressure: false,
};

export const DEFAULT_SUN_ENTITY_ID = 'sun.sun';

export const ANIMATED_WEATHER_DEFAULTS = {
  motion: 'auto' as 'auto' | 'always' | 'off',
  intensity: 1,
  /** The note is opt-in: it is a metered AI call, not a free decoration. */
  noteEnabled: false,
  // The route's own default, so an unset widget and an unset request agree.
  noteVoice: 'dry' as NoteVoice,
  decimals: 0 as 0 | 1,
  hideChipLabels: false,
} as const;

/**
 * The fields a NEW Animated Weather widget is created with, on top of the
 * geometry `WIDGET_TEMPLATES` supplies. Spread by
 * `DEFAULT_ANIMATED_WEATHER_CONFIG` in properties-constants.ts, which is the
 * only path that creates one from the widget list.
 *
 * `aniWeatherSpill` is HERE rather than in ANIMATED_WEATHER_DEFAULTS above,
 * and the difference is the point — see `animatedWeatherSpill`. The entries
 * above are read at render time, so an unset widget picks them up; this one is
 * written once, at creation, so it reaches new widgets and no others.
 *
 * 420x300 and `noBorder` are the geometry's companions and stay in
 * properties-constants with the box they belong to.
 */
export const ANIMATED_WEATHER_NEW_WIDGET = {
  weatherSource: 'ha',
  temperatureUnit: 'celsius',
  noBorder: true,
  /** Bill asked for the drops below the card, so a new widget has them. */
  aniWeatherSpill: true,
} as const;

/**
 * Does this widget let rain, snow and leaves fall past its bottom edge?
 *
 * UNSET MEANS OFF, while a new widget is created with it ON
 * (ANIMATED_WEATHER_NEW_WIDGET). Those two are not in conflict, and keeping
 * them apart is the whole of POT-3327's second step. Bill asked for spill to be
 * the default, which is a statement about widgets nobody has configured yet —
 * not a licence to switch it on underneath someone who turned it off.
 *
 * The reason that distinction needs stating is that the properties panel used
 * to write `undefined` for "off", so a widget whose owner unticked the box is
 * byte-for-byte the same as one that was never touched. Had `undefined` been
 * made to mean "take the default", flipping the default would have turned spill
 * back on for exactly the person who said no to it — a bug report, not a
 * preference. So the default is applied once at creation, the way
 * `temperatureUnit` is, this read stays literal, and the panel now writes an
 * explicit `false` so that "deliberately off" is storable from here on.
 *
 * tests/unit/animatedWeatherSpill.test.ts pins all three cases.
 *
 * TAKES THE FIELD, not the widget, unlike its neighbours here. The widget reads
 * it inside the `motionPlan` memo, whose dependency list is deliberately the
 * individual fields rather than `widget` — a memo that re-runs on every
 * unrelated property edit would re-seed the particle field — and passing the
 * whole object would put `widget` in that list.
 */
export function animatedWeatherSpill(stored: boolean | undefined): boolean {
  return stored === true;
}

/** The subset of WidgetConfig this module reads. */
export interface AnimatedWeatherConfigFields {
  aniWeatherShow?: Partial<Record<string, boolean>>;
  aniWeatherOverrides?: Partial<Record<string, MetricOverrideConfig>>;
  aniWeatherSunEntityId?: string;
}

/** Is this readout switched on? Unset means the opinionated default. */
export function metricShown(widget: AnimatedWeatherConfigFields, key: ShowKey): boolean {
  const configured = widget.aniWeatherShow?.[key];
  return typeof configured === 'boolean' ? configured : (DEFAULT_SHOW[key] ?? false);
}

/**
 * This readout's override, or undefined when it should come off the weather
 * entity. An entry with a blank entity id counts as unset — the properties
 * panel writes one when the user clears the picker, and treating it as set
 * would drop the readout rather than restore the fallback.
 */
export function metricOverrideOf(
  widget: AnimatedWeatherConfigFields,
  key: MetricKey,
): MetricOverrideConfig | undefined {
  const entry = widget.aniWeatherOverrides?.[key];
  if (!entry?.entityId || entry.entityId.trim() === '') return undefined;
  return entry;
}

export function animatedWeatherSunEntityId(widget: AnimatedWeatherConfigFields): string {
  const configured = widget.aniWeatherSunEntityId?.trim();
  return configured || DEFAULT_SUN_ENTITY_ID;
}
