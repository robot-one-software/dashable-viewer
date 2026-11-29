'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { runWidgetConfigAction } from '@/lib/widgetActions';
import { perspectivePrefix } from '@/lib/widgetTransform';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { GripVertical } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useHaForecast } from '@/stores/haForecastStore';
import {
  SKY_DISSOLVE_EASE,
  SKY_DISSOLVE_SEC,
  SKY_GLOWS,
  SKY_TEXT_SECONDARY_ALPHA,
  skyPhaseFromSun,
  withScrim,
  type SkyCondition,
  type SkyPhase,
} from '@/lib/animatedWeather/sky';
import { skyReadability } from '@/lib/animatedWeather/readability';
import { haConditionName, motionPlan, skyConditionFromHa, windToKmh } from '@/lib/animatedWeather/motion';
import { chipSlots, computeLayout, temperatureTypeset, type LayoutElement } from '@/lib/animatedWeather/layout';
import {
  celestialFitsLayout,
  celestialPlacement,
  moonPhaseFraction,
  moonPhaseFromHaState,
} from '@/lib/animatedWeather/celestial';
import {
  DEFAULT_DISPLAY_UNITS,
  METRIC_SPECS,
  formatMetric,
  formatTemperature,
  leadTemperatureUnit,
  readMetric,
  temperatureDisplay,
  type DisplayUnits,
  type MetricKey,
  type MetricReading,
} from '@/lib/animatedWeather/metrics';
import { weatherFacts, type AwaySpan } from '@/lib/animatedWeather/facts';
import type { NoteVoice, WeatherFacts } from '@/lib/weatherNote.types';
import { AnimatedWeatherSky } from './animated-weather/AnimatedWeatherSky';
import { useMotionGate } from './animated-weather/useMotionGate';
import { NOTE_REASON_COPY, useWeatherNote } from './animated-weather/useWeatherNote';
import {
  ANIMATED_WEATHER_DEFAULTS,
  CHIP_METRICS,
  animatedWeatherAppearance,
  animatedWeatherParticleColors,
  animatedWeatherSpill,
  animatedWeatherSunEntityId,
  metricOverrideOf,
  metricShown,
} from '@/lib/animatedWeather/config';

// Animated Weather: the sky is the weather, the temperature leads, and every
// readout can come from an entity of the user's choosing.
//
// Everything with a decision in it lives in src/lib/animatedWeather/ and is
// unit tested there — the palettes and their contrast (sky.ts), what moves and
// the cap on it (motion.ts), what gives way as the box shrinks (layout.ts), how
// an override resolves and what happens when it cannot (metrics.ts), and the
// facts the note is allowed to know (facts.ts). This file is composition: it
// reads Home Assistant, calls those functions, and draws the result.
//
// The one rule that shapes the rendering: THIS WIDGET NEVER PUTS AN ERROR ON A
// DASHBOARD. It lives on a kitchen wall. A missing entity, an unavailable
// sensor, a wrong unit, a note service that is down or an account that is not
// entitled all produce the same thing — that readout is simply not there, and
// the sky carries on. Every diagnosis is in the properties panel instead, which
// is the one surface with somebody looking at it. The sole exception is the
// editor's "pick a weather entity" prompt, which only renders while editing.

interface AnimatedWeatherWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService?: (
    connectionId: string | null, domain: string, service: string,
    serviceData?: Record<string, unknown>, target?: { entity_id?: string | string[] },
  ) => Promise<unknown>;
  onInitiateNavigation?: (href: string) => void;
}

/** Live box size. The canvas needs pixels, and a group can scale the widget. */
function useBoxSize(ref: React.RefObject<HTMLElement | null>, fallbackW: number, fallbackH: number) {
  const [size, setSize] = useState({ width: fallbackW, height: fallbackH });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // Without a ResizeObserver the configured size is right in every case
    // except inside a scaled group, which is a better failure than nothing.
    if (typeof ResizeObserver === 'undefined') {
      setSize({ width: fallbackW, height: fallbackH });
      return;
    }
    const ro = new ResizeObserver(entries => {
      for (const e of entries) {
        const box = e.contentRect;
        if (box.width > 0 && box.height > 0) {
          setSize({ width: Math.round(box.width), height: Math.round(box.height) });
        }
      }
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, [ref, fallbackW, fallbackH]);
  return size;
}

/** Sunrise and sunset in one chip, which is how they read on a weather card. */
const sunChipText = (sunrise: MetricReading, sunset: MetricReading, units: DisplayUnits): string | null => {
  const up = formatMetric(sunrise, units);
  const down = formatMetric(sunset, units);
  if (!up && !down) return null;
  if (up && down) return `↑ ${up}  ↓ ${down}`;
  return up ? `↑ ${up}` : `↓ ${down}`;
};

export const AnimatedWeatherWidget: React.FC<AnimatedWeatherWidgetProps> = ({
  widget, isEditing, isDimmed, onMouseDown, callService, onInitiateNavigation,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useBoxSize(boxRef, widget.width, widget.height);
  const motion = useMotionGate(boxRef, widget.aniWeatherMotion ?? ANIMATED_WEATHER_DEFAULTS.motion);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const entities: Record<string, DisplayEntity> = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    const scoped = connId ? entitiesByConnection.get(connId) : undefined;
    if (scoped) return scoped;
    // A dashboard built against another connection still has to render.
    for (const rec of entitiesByConnection.values()) if (Object.keys(rec).length) return rec;
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  // `weatherEntityId` is what the properties panel writes and what the other
  // weather widgets use. The AI builder writes the generic `entityId` instead
  // (validator.ts constrains it to `weather.*` for this type), so accept that
  // too rather than having an AI-placed widget come up empty.
  const weatherEntityId = widget.weatherEntityId
    || (widget.entityId?.startsWith('weather.') ? widget.entityId : undefined);
  const weatherEntity = weatherEntityId ? entities[weatherEntityId] ?? null : null;
  const sunEntityId = animatedWeatherSunEntityId(widget);
  const sunEntity = entities[sunEntityId] ?? null;

  const { forecast: hourly } = useHaForecast(weatherEntityId, 'hourly');
  const { forecast: daily } = useHaForecast(weatherEntityId, 'daily');

  // ── The sky ───────────────────────────────────────────────────────────────

  const phase: SkyPhase = useMemo(() => {
    const forced = widget.aniWeatherForcePhase;
    if (forced && forced !== 'auto') return forced as SkyPhase;
    const elevation = typeof sunEntity?.attributes?.elevation === 'number' ? sunEntity.attributes.elevation : null;
    const rising = sunEntity?.attributes?.rising === true;
    const above = sunEntity?.state === 'above_horizon';
    // With no sun entity at all, the weather entity's own state is the best
    // signal available: HA reports `clear-night` after sunset.
    if (elevation === null && !sunEntity) {
      return weatherEntity?.state === 'clear-night' ? 'night' : 'day';
    }
    return skyPhaseFromSun(elevation, rising, above);
  }, [sunEntity, weatherEntity?.state, widget.aniWeatherForcePhase]);

  // The sun or the moon, placed from the same entity the phase comes from.
  // Suppressed in a strip, where the readouts run the width and there is no
  // sky to put it in — `celestialFitsLayout` is the one answer the renderer
  // and the contrast sweep share.
  const moonEntity = widget.aniWeatherMoonEntityId ? entities[widget.aniWeatherMoonEntityId] ?? null : null;
  const moonFraction = useMemo(() => {
    const fromSensor = moonPhaseFromHaState(moonEntity?.state);
    // A sensor that is unavailable falls back to the computed phase rather
    // than blanking the moon — `moonPhaseFromHaState` returns null for that.
    return fromSensor ?? moonPhaseFraction(Date.now());
  }, [moonEntity?.state]);

  const condition: SkyCondition = useMemo(() => {
    const forced = widget.aniWeatherForceCondition;
    if (forced && forced !== 'auto') return forced as SkyCondition;
    return skyConditionFromHa(weatherEntity?.state, phase === 'night');
  }, [weatherEntity?.state, phase, widget.aniWeatherForceCondition]);

  // ── The readouts ──────────────────────────────────────────────────────────

  const units: DisplayUnits = useMemo(() => ({
    temperature: widget.temperatureUnit ?? DEFAULT_DISPLAY_UNITS.temperature,
    wind: widget.aniWeatherWindUnit ?? DEFAULT_DISPLAY_UNITS.wind,
    pressure: widget.aniWeatherPressureUnit ?? DEFAULT_DISPLAY_UNITS.pressure,
    dualOrder: widget.aniWeatherDualOrder ?? 'cf',
    clock24: widget.aniWeatherClock24 ?? DEFAULT_DISPLAY_UNITS.clock24,
    timeZone: widget.aniWeatherTimeZone || undefined,
  }), [
    widget.temperatureUnit, widget.aniWeatherWindUnit, widget.aniWeatherPressureUnit,
    widget.aniWeatherDualOrder, widget.aniWeatherClock24, widget.aniWeatherTimeZone,
  ]);

  const readings = useMemo(() => {
    const out = {} as Record<MetricKey, MetricReading>;
    for (const key of Object.keys(METRIC_SPECS) as MetricKey[]) {
      const override = metricOverrideOf(widget, key);
      out[key] = readMetric({
        key,
        override,
        overrideEntity: override?.entityId ? entities[override.entityId] ?? null : undefined,
        weatherEntity,
        sunEntity,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.aniWeatherOverrides, entities, weatherEntity, sunEntity]);

  const sunText = sunChipText(readings.sunrise, readings.sunset, units);

  const noteEnabled = widget.aniWeatherNoteEnabled === true;

  /** Away spans from a calendar entity — START AND END TIMES ONLY. */
  const away: AwaySpan[] = useMemo(() => {
    const id = widget.aniWeatherNoteCalendarEntityId;
    if (!id) return [];
    const attrs = entities[id]?.attributes;
    const from = Date.parse(String(attrs?.start_time ?? ''));
    const to = Date.parse(String(attrs?.end_time ?? ''));
    // A Home Assistant calendar entity exposes only its current-or-next event,
    // so this is one span, not a day's diary. Its message, location and
    // description are deliberately never read.
    return Number.isFinite(from) && Number.isFinite(to) && to > from ? [{ fromMs: from, toMs: to }] : [];
  }, [widget.aniWeatherNoteCalendarEntityId, entities]);

  // The facts, in the route's own shape (src/lib/weatherNote.ts). Everything
  // sent is already in the DISPLAY units, and the units travel with it, so the
  // note never has to guess whether 7 is Celsius.
  const facts: WeatherFacts | null = useMemo(() => {
    if (!noteEnabled) return null;
    // Two conversions compose into everything below. The readouts are already
    // canonical (°C, km/h — see metrics.ts); the forecast rows are in whatever
    // the entity reports. Both end in the user's display units, because that is
    // what the facts declare and the note reads back.
    const toDisplay = {
      temperature: (celsius: number) => (units.temperature === 'fahrenheit' ? (celsius * 9) / 5 + 32 : celsius),
      wind: (kmh: number) => (
        units.wind === 'mph' ? kmh / 1.609344
          : units.wind === 'ms' ? kmh / 3.6
            : units.wind === 'kn' ? kmh / 1.852 : kmh
      ),
    };
    const entityTempUnit = weatherEntity?.attributes?.temperature_unit as string | undefined;
    const entityWindUnit = weatherEntity?.attributes?.wind_speed_unit as string | undefined;
    const rowTemperature = (v: number) => toDisplay.temperature(entityTempUnit === '°F' ? ((v - 32) * 5) / 9 : v);
    const rowWind = (v: number) => toDisplay.wind(windToKmh(v, entityWindUnit) ?? v);
    const reading = (key: MetricKey, convert?: (v: number) => number) => {
      const r = readings[key];
      if (r?.status !== 'ok' || r.value === null) return null;
      return convert ? convert(r.value) : r.value;
    };
    return weatherFacts({
      hourly,
      daily,
      condition: weatherEntity?.state ?? null,
      temperature: reading('temperature', toDisplay.temperature),
      feelsLike: reading('feelsLike', toDisplay.temperature),
      humidityPct: reading('humidity'),
      windSpeed: reading('wind', toDisplay.wind),
      uvIndex: reading('uv'),
      sunriseMs: reading('sunrise'),
      sunsetMs: reading('sunset'),
      away,
      units: {
        temperature: units.temperature === 'fahrenheit' ? 'F' : 'C',
        wind: units.wind === 'mph' ? 'mph' : units.wind === 'ms' ? 'm/s' : units.wind === 'kn' ? 'kn' : 'km/h',
        // Precipitation is passed through from the forecast rather than
        // converted, so the unit DECLARED has to be the entity's own — a US
        // integration reports inches, and telling the note "mm" would make
        // 0.4 in read as a drizzle instead of a downpour.
        // An exact match, not a substring: "mm/min" contains "in".
        precipitation: ['in', 'inch', 'inches'].includes(
          String(weatherEntity?.attributes?.precipitation_unit ?? 'mm').trim().toLowerCase(),
        ) ? 'in' : 'mm',
      },
      timeZone: units.timeZone,
      convertTemperature: rowTemperature,
      convertWind: rowWind,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteEnabled, hourly, daily, readings, weatherEntity, away, units]);

  const note = useWeatherNote({
    enabled: noteEnabled,
    facts,
    voice: (widget.aniWeatherNoteVoice ?? ANIMATED_WEATHER_DEFAULTS.noteVoice) as NoteVoice,
    // The route needs a dashboard id to scope its daily ceiling. Fall back to
    // the widget's own id so an unconfigured widget still gets a note — it
    // simply does not share one with the dashboard's other screens.
    dashboardId: (widget.aniWeatherNoteScopeId || widget.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || null,
  });

  // ── What fits ─────────────────────────────────────────────────────────────

  const available = useMemo(() => {
    const set: LayoutElement[] = [];
    if (metricShown(widget, 'conditionName')) set.push('conditionName');
    if (metricShown(widget, 'highLow') && (daily?.length || hourly?.length)) set.push('highLow');
    for (const key of CHIP_METRICS) {
      if (!metricShown(widget, key)) continue;
      if (key === 'sun') { if (sunText) set.push('sun'); continue; }
      if (readings[key as MetricKey]?.status === 'ok') set.push(key as LayoutElement);
    }
    if (note.content) set.push('note');
    return set;
  }, [widget, readings, sunText, note.content, daily, hourly]);

  // Everything, including the temperature, can be switched off — which leaves
  // the animated sky on its own. See ShowKey in config.ts for why the
  // temperature's switch is separate from its never-gives-way status.
  const showTemperature = metricShown(widget, 'temperature');
  const layout = useMemo(
    () => computeLayout({ width, height, available, showTemperature }),
    [width, height, available, showTemperature],
  );

  const celestial = useMemo(() => {
    if (widget.aniWeatherShowCelestial === false) return null;
    if (!celestialFitsLayout(layout.mode)) return null;
    const night = phase === 'night' || condition === 'clear-night';
    const placement = celestialPlacement({
      elevation: typeof sunEntity?.attributes?.elevation === 'number' ? sunEntity.attributes.elevation : null,
      azimuth: typeof sunEntity?.attributes?.azimuth === 'number' ? sunEntity.attributes.azimuth : null,
      aboveHorizon: sunEntity?.state === 'above_horizon',
    });
    if (night) {
      // The moon is drawn where the SUN is not: the sun's elevation is
      // negative at night, so its placement is invisible. Mirroring it about
      // the horizon puts the moon in the sky without a second ephemeris, and
      // is honest about being an approximation — the moon is roughly opposite
      // the sun at full and near it at new.
      const elevation = typeof sunEntity?.attributes?.elevation === 'number'
        ? Math.max(5, Math.min(70, -sunEntity.attributes.elevation))
        : 35;
      const azimuth = typeof sunEntity?.attributes?.azimuth === 'number'
        ? (sunEntity.attributes.azimuth + 180) % 360
        : 180;
      return {
        kind: 'moon' as const,
        placement: celestialPlacement({ elevation, azimuth, aboveHorizon: true }),
        moonFraction,
      };
    }
    return placement.visible ? { kind: 'sun' as const, placement, moonFraction } : null;
  }, [widget.aniWeatherShowCelestial, layout.mode, phase, condition, sunEntity, moonFraction]);

  const plan = useMemo(() => motionPlan({
    condition,
    phase,
    width,
    height,
    windKmh: windToKmh(
      typeof weatherEntity?.attributes?.wind_speed === 'number' ? weatherEntity.attributes.wind_speed : null,
      weatherEntity?.attributes?.wind_speed_unit as string | undefined,
    ) ?? (readings.wind.status === 'ok' ? readings.wind.value : null),
    windBearing: typeof weatherEntity?.attributes?.wind_bearing === 'number' ? weatherEntity.attributes.wind_bearing : null,
    // `still` and `moving` are deliberately NOT the same condition.
    //
    //   * reduced motion, or the user's own switch, means NO PARTICLES — a
    //     static sky, which is what the accessibility preference asks for. So
    //     the plan itself is empty and the canvas is not mounted at all.
    //   * a hidden tab or an off-screen widget means the particles stay in the
    //     plan and simply FREEZE: the rAF loop is cancelled, the canvas holds
    //     its last frame, and scrolling back does not pop a freshly seeded
    //     field into view. Nobody is looking either way, and a frozen frame
    //     costs exactly as little as an absent one.
    still: motion.reason === 'reduced-motion' || motion.reason === 'switched-off',
    intensity: widget.aniWeatherIntensity ?? ANIMATED_WEATHER_DEFAULTS.intensity,
    // A strip has no sky to put clouds in — the same answer
    // `celestialFitsLayout` gives the sun, for the same reason.
    mode: layout.mode,
    spill: animatedWeatherSpill(widget.aniWeatherSpill),
  }), [
    condition, phase, width, height, weatherEntity, readings.wind, motion.reason,
    widget.aniWeatherIntensity, layout.mode, widget.aniWeatherSpill,
  ]);

  // ── Day's high and low, for the temperature block ─────────────────────────

  const highLow = useMemo(() => {
    const unit = weatherEntity?.attributes?.temperature_unit as string | undefined;
    const toC = (v: number) => (unit === '°F' ? ((v - 32) * 5) / 9 : v);
    const today = daily?.[0];
    let hi = typeof today?.temperature === 'number' ? toC(today.temperature) : null;
    let lo = typeof today?.templow === 'number' ? toC(today.templow) : null;
    if (hi === null || lo === null) {
      // Fall back to the hourly forecast — bounded to the next 24 hours, the
      // same window the note's facts use. Unbounded, a Met.no entity's 48-hour
      // hourly series would put the day after tomorrow's cold snap under a
      // readout labelled today.
      const now = Date.now();
      const horizon = now + 24 * 60 * 60 * 1000;
      for (const row of hourly ?? []) {
        if (typeof row.temperature !== 'number') continue;
        const at = Date.parse(row.datetime);
        if (!Number.isFinite(at) || at < now - 3600_000 || at > horizon) continue;
        const c = toC(row.temperature);
        hi = hi === null ? c : Math.max(hi, c);
        lo = lo === null ? c : Math.min(lo, c);
      }
    }
    return hi === null && lo === null ? null : { hi, lo };
  }, [daily, hourly, weatherEntity]);

  // ── Rendering ─────────────────────────────────────────────────────────────

  // ── Colour ────────────────────────────────────────────────────────────────
  //
  // The readouts take a colour DERIVED FROM THE SKY, not a Dashable theme
  // token — which is what keeps one contrast sweep covering both themes.
  //
  // Both memos are load-bearing rather than tidiness. `resolveAppearance`
  // caches on the appearance object's identity and the phased-sky cache sits
  // behind that, so a fresh object per render would make every sample a cache
  // miss; and `skyReadability` measures a few hundred points, which is ~2 ms
  // and must not run on renders where the sky has not changed.
  // The narrow dependency lists are the point: `widget` changes on every
  // dashboard edit and these objects' identities are what the sampling caches
  // are keyed on, so depending on the whole widget would discard the caches
  // several times a second while something unrelated was being dragged.
  const appearance = useMemo(
    () => animatedWeatherAppearance(widget),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      widget.aniWeatherPalette, widget.aniWeatherSkyColors, widget.aniWeatherSunColor,
      // The fog is a sky layer and is measured with the rest of it (POT-3328),
      // so its colour belongs to the appearance rather than to the particles.
      widget.aniWeatherFogColor,
    ],
  );
  const particleColors = useMemo(
    () => animatedWeatherParticleColors(widget),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [widget.aniWeatherRainColor, widget.aniWeatherSnowColor],
  );
  const glowGeometry = SKY_GLOWS[layout.glow];
  const readability = useMemo(
    () => skyReadability(condition, phase, layout.mode, glowGeometry, appearance),
    [condition, phase, layout.mode, glowGeometry, appearance],
  );
  const SKY_TEXT_HEX = readability.textHex;
  /**
   * THE SKY THAT IS DRAWN MUST BE THE SKY THAT WAS MEASURED.
   *
   * The scrim's direction travels with the text colour — its whole job is to
   * push the lower sky away from the text — so a derivation that flipped the
   * text to near-black while the renderer kept a darkening scrim would paint
   * something no measurement had ever looked at, in the worst possible place:
   * directly under the second tier of readouts. `withScrim` is memoised, so
   * this is also the same object identity the sampling caches are keyed on.
   */
  const renderStyle = useMemo(
    () => withScrim(appearance, readability.scrim),
    [appearance, readability.scrim],
  );
  // The sky cross-fades when the condition or the time of day changes, and a
  // derived text colour changes at exactly those moments — so it fades on the
  // same curve rather than snapping half way through the dissolve.
  const dissolveSec = widget.aniWeatherDissolveSec ?? SKY_DISSOLVE_SEC;
  const textFade = `color ${dissolveSec}s cubic-bezier(${SKY_DISSOLVE_EASE.join(', ')})`;
  const secondary = { color: SKY_TEXT_HEX, opacity: SKY_TEXT_SECONDARY_ALPHA, transition: textFade };
  const fontFamily = widget.aniWeatherFontFamily || undefined;

  const chipFor = useCallback((key: LayoutElement): { label: string; value: string } | null => {
    if (key === 'sun') return sunText ? { label: '', value: sunText } : null;
    const reading = readings[key as MetricKey];
    const text = reading ? formatMetric(reading, units) : null;
    if (!text) return null;
    const spec = METRIC_SPECS[key as MetricKey];
    return { label: widget.aniWeatherHideChipLabels ? '' : spec.label, value: text };
  }, [readings, units, sunText, widget.aniWeatherHideChipLabels]);

  // The lead temperature and, in dual mode, the quieter alternate. Bill asked
  // for "C, F, C/F or F/C" with "the alternate smaller and less pronounced";
  // the first build set `7° / 45` at one size, which reads as a fraction and
  // makes the widget's one job compete with itself.
  const temperature = readings.temperature.status === 'ok' && readings.temperature.value !== null
    ? temperatureDisplay(
      readings.temperature.value,
      units.temperature,
      widget.aniWeatherDualOrder ?? 'cf',
      widget.aniWeatherDecimals === 1 ? 1 : 0,
    )
    : null;

  const conditionLabel = widget.aniWeatherConditionLabel || haConditionName(weatherEntity?.state);

  // The temperature line's sizes and its one offset — see temperatureTypeset.
  const type = temperatureTypeset(layout.temperaturePx);

  const chips = layout.chips.map(key => ({ key, chip: chipFor(key) })).filter(c => c.chip);

  const temperatureBlock = (
    <div className="flex flex-col" style={{ minWidth: 0 }}>
      {layout.visible.has('conditionName') && conditionLabel && (
        <div
          className="truncate"
          style={{ ...secondary, fontSize: layout.conditionPx, fontFamily, lineHeight: 1.2 }}
        >
          {conditionLabel}
        </div>
      )}
      {layout.visible.has('temperature') && (
      /* THE TEMPERATURE LINE IS SET ON ONE BASELINE.
        *
        * `align-items: baseline` puts the alternate on the lead's baseline —
        * "the floor of the main value" — exactly and at any font, and the unit
        * is then lifted to the lead's cap top. `position: relative` is what
        * makes that lift free: it moves the glyph and not the line box, so
        * nothing reflows and the row's height is still the lead's.
        *
        * See temperatureTypeset for why the previous `items-start` plus
        * per-span line-heights aligned nothing at all. */
      <div
        className="flex"
        style={{
          alignItems: 'baseline',
          color: SKY_TEXT_HEX, transition: textFade,
          fontSize: type.leadPx, fontFamily, lineHeight: 1, fontWeight: 300,
        }}
      >
        {/* An em dash, not a zero: a temperature we do not have must not read
          * as one we do. */}
        <span className="tabular-nums">{temperature?.lead ?? '—'}</span>
        {temperature && (
          <span
            style={{
              fontSize: type.unitPx,
              lineHeight: 1,
              opacity: 0.75,
              position: 'relative',
              top: -type.unitRisePx,
            }}
          >
            {temperature.leadUnit}
          </span>
        )}
        {temperature?.alt && (
          // Roughly a third of the lead and dimmed: present for anyone who
          // wants it, never competing with the number you read across a room.
          <span
            className="tabular-nums"
            style={{
              fontSize: type.altPx,
              lineHeight: 1,
              opacity: 0.55,
              marginLeft: type.altGapPx,
            }}
          >
            {temperature.alt}
            <span
              style={{
                fontSize: type.altUnitPx,
                opacity: 0.8,
                position: 'relative',
                top: -type.altUnitRisePx,
              }}
            >
              {temperature.altUnit}
            </span>
          </span>
        )}
      </div>
      )}
      {layout.visible.has('highLow') && highLow && (
        <div style={{ ...secondary, fontSize: layout.chipPx, fontFamily, lineHeight: 1.4 }}>
          {/* The lead unit only — see formatMetric. */}
          {highLow.hi !== null && `H ${formatTemperature(highLow.hi, leadTemperatureUnit(units))}°`}
          {highLow.hi !== null && highLow.lo !== null && '   '}
          {highLow.lo !== null && `L ${formatTemperature(highLow.lo, leadTemperatureUnit(units))}°`}
        </div>
      )}
    </div>
  );

  // A GRID of exactly the columns the budget counted, not a wrapping flex row.
  // The sunrise/sunset chip is about twice as wide as the others, and letting
  // flex wrap decide meant it broke out of its column and pushed the next chip
  // onto a line of its own. `chipSlots` is the single source of that width:
  // the budget charges it and the grid spans it.
  const chipRow = chips.length > 0 && (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.max(1, layout.chipsPerRow)}, minmax(0, 1fr))`,
        gap: `${Math.max(4, Math.round(layout.chipPx * 0.5))}px ${Math.max(8, Math.round(layout.chipPx * 0.7))}px`,
        alignItems: 'end',
      }}
    >
      {chips.map(({ key, chip }) => (
        <div
          key={key}
          className="flex flex-col"
          style={{ minWidth: 0, gridColumn: `span ${chipSlots(key)}` }}
        >
          {chip!.label && (
            <span
              className="truncate uppercase"
              style={{
                color: SKY_TEXT_HEX, transition: textFade, opacity: 0.6, fontFamily, lineHeight: 1.4,
                // 0.65 of the value, not `chipPx - 3`: the labels are uppercase
                // and the longest ("FEELS LIKE", "UV INDEX") has to fit a
                // MIN_CHIP_W column at the LARGEST chip size, where a flat
                // 3px reduction left it truncating.
                fontSize: Math.max(9, Math.round(layout.chipPx * 0.65)),
                letterSpacing: '0.02em',
              }}
            >
              {chip!.label}
            </span>
          )}
          <span
            className="truncate tabular-nums"
            style={{
              color: SKY_TEXT_HEX, transition: textFade, fontFamily, lineHeight: 1.3,
              // The sun chip carries two times in two columns — a shade
              // smaller so "↑ 5:09 AM ↓ 3:09 PM" fits the span it was charged
              // for rather than relying on the truncation it would otherwise
              // hit at the default widget width.
              fontSize: key === 'sun' ? Math.max(10, Math.round(layout.chipPx * 0.88)) : layout.chipPx,
            }}
          >
            {chip!.value}
          </span>
        </div>
      ))}
    </div>
  );

  // The long note where there is room for three lines of it, the short line
  // otherwise. Both come from the same paid call, so showing the longer one
  // costs nothing extra.
  const noteBlock = layout.visible.has('note') && note.content && (
    <div style={{ ...secondary, fontSize: layout.notePx, fontFamily, lineHeight: 1.35 }}>
      <div className="line-clamp-3">
        {height >= 380 && width >= 420 ? note.content.long : note.content.short}
      </div>
    </div>
  );

  // WHY THE NOTE IS NOT THERE — in the editor only, and never on a dashboard.
  // The widget lives on a kitchen wall and error text on a wall is worse than a
  // missing sentence, so a live dashboard says nothing at all. But someone who
  // has just switched the note on and sees no note is looking right at this,
  // and "nothing happened" is the worst answer we could give them.
  const noteDiagnosis = isEditing && !isDimmed && noteEnabled
    && note.reason !== 'ok' && note.reason !== 'loading' && (
    <div
      className="truncate"
      style={{ color: SKY_TEXT_HEX, transition: textFade, opacity: 0.55, fontSize: Math.max(9, layout.notePx - 2), fontFamily }}
      title={NOTE_REASON_COPY[String(note.reason)] || String(note.reason)}
    >
      {NOTE_REASON_COPY[String(note.reason)] || `The note service said: ${note.reason}`}
    </div>
  );

  const body = (() => {
    if (layout.mode === 'strip') {
      return (
        <div className="relative h-full w-full flex items-center" style={{ padding: 12, gap: 14 }}>
          {temperatureBlock}
          <div className="flex-1" style={{ minWidth: 0 }}>{chipRow}</div>
        </div>
      );
    }
    return (
      <div className="relative h-full w-full flex flex-col justify-between" style={{ padding: 12, gap: 8 }}>
        <div>{temperatureBlock}</div>
        <div className="flex flex-col" style={{ gap: 8 }}>
          {chipRow}
          {noteBlock}
          {noteDiagnosis}
        </div>
      </div>
    );
  })();

  const containerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    // The 3D tilt goes FIRST in the chain, matching ButtonWidget, SliderWidget,
    // ToggleSliderWidget and VisualBoxWidget — and matching
    // `WidgetDepthLayer.frameStyle`, which is what makes the depth tray tilt
    // with the widget rather than staying flat behind it.
    //
    // When a depth effect is ALSO set, WidgetRenderer strips the 3D fields from
    // the widget it hands this component and applies the whole chain on its own
    // wrapper instead, so that content and tray project identically. That makes
    // this line a no-op in exactly that case, which is why it is safe to add
    // unconditionally rather than conditioned on `depthEffect`.
    transform: `${perspectivePrefix(widget)}rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  // In live mode a widget with no weather entity selected draws its sky and
  // nothing else rather than an error. In the editor it says what to do.
  const needsEntity = !weatherEntityId;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onClick={!isEditing && widget.buttonActionType ? (e) => {
        e.preventDefault();
        runWidgetConfigAction(widget, {
          callService,
          defaultConnectionId: widget.haConnectionId || null,
          onInitiateNavigation,
        });
      } : undefined}
      className={cn('absolute group/widget', isDimmed && 'opacity-50')}
      style={containerStyles}
    >
      <div
        ref={boxRef}
        className={cn(
          'relative w-full h-full',
          // The frame's clip. With spill on it moves inside, to `.awx-clip`,
          // which is what lets a drop be drawn below the bottom edge while the
          // sky, the clouds and the rounded corners stay inside the box. The
          // readouts never overflow — each line truncates itself.
          plan.spill ? 'overflow-visible' : 'overflow-hidden',
          widget.noBorder ? 'border-transparent' : (isEditing ? 'border-transparent' : 'border-border'),
          !widget.noBorder && !isEditing && 'shadow-sm',
        )}
        style={{
          // The repo's shared CornerRadiusFields writes these four; default to
          // the same 8px the other widgets' rounded-lg gives.
          borderRadius: [
            widget.borderRadiusTopLeft, widget.borderRadiusTopRight,
            widget.borderRadiusBottomRight, widget.borderRadiusBottomLeft,
          ].map(v => `${v ?? 8}px`).join(' '),
        }}
      >
        <AnimatedWeatherSky
          condition={condition}
          phase={phase}
          plan={plan}
          width={width}
          height={height}
          glow={layout.glow}
          moving={motion.moving}
          body={celestial}
          motionAlways={widget.aniWeatherMotion === 'always'}
          dissolveSec={widget.aniWeatherDissolveSec}
          palette={renderStyle}
          particleColors={particleColors}
        />
        <div className="relative h-full w-full">
          {needsEntity && isEditing && !isDimmed ? (
            <div
              className="h-full w-full flex items-center justify-center text-center px-3"
              style={{ color: SKY_TEXT_HEX, fontSize: 12 }}
            >
              Pick a Home Assistant weather entity in Properties.
            </div>
          ) : body}
        </div>
      </div>
      {isEditing && !isDimmed && (
        <div
          className="absolute top-1 right-1 p-0.5 text-white/80 opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150"
          title="Drag widget"
        >
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
