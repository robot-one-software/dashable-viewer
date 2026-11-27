// Forecast → facts: the client half of the weather note.
//
// ─────────────────────────────────────────────────────────────────────────────
// The discipline here is taken from ha-ani-weather-card (`src/note-generator.ts`),
// Copyright (c) 2025 Animated Weather Card, MIT licensed: the card computes the
// facts itself — when rain starts and stops, the high and the low and when they
// land, gusts, UV — and the model's only job is to put them in a sentence. It
// is told never to invent a time or a temperature. The arithmetic below is ours;
// what is borrowed is the shape of the contract.
// https://github.com/alexsto1an/ha-ani-weather-card
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE in
// both robot-one-software/dashable-ha-panel and robot-one-software/dashable-viewer,
// since the viewer bundle carries it. `npm run check:attribution` fails if that
// entry is not there, so this pointer cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
//
// THE OUTPUT SHAPE IS THE SERVER'S, NOT THIS MODULE'S. `WeatherFacts` is
// imported from src/lib/weatherNote.types.ts — the route's own contract
// (POT-3180) — rather than defined here. The first draft of this file invented
// a parallel shape with relative minutes where the route wants local clock
// times, which `sanitizeFacts` would have silently dropped on arrival: the note
// would have rendered, said nothing about rain, and nothing would have reported
// a fault. Importing the type makes that a compile error instead.
//
// Two rules follow from the route's design, and they are why this computation
// is on the client at all:
//
//   1. THE FACTS ARE THE ONLY THING THAT LEAVES THE BROWSER. Not the raw
//      forecast, not the entity ids, not the location. A calendar contributes
//      TIMES ONLY — never an event's name, place or description. The route's
//      `sanitizeFacts` enforces that again at the boundary; this module simply
//      never builds anything else.
//   2. TIMES ARE LOCAL CLOCK STRINGS, not instants. The client knows the
//      dashboard's timezone and the server does not, so "14:00" removes both a
//      DST disagreement and an unstable cache key.
//
// Plain TypeScript, no React and no `@/` alias, so `npm run test:unit` loads it.
// The contract comes from weatherNote.types.ts, NOT from weatherNote.ts: the
// latter imports node's crypto, and the viewer's export closure follows
// type-only imports, so importing the type from there publishes a server module
// to the public viewer repository — and in fact fails the export (POT-3220).

import type { AwayWindow, NoteVoice, WeatherFacts } from '../weatherNote.types.ts';

/** The forecast row shape `useHaForecastStore` yields, structurally. */
export interface ForecastRow {
  datetime: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  precipitation?: number;
  precipitation_probability?: number;
  uv_index?: number;
  wind_speed?: number;
  wind_gust_speed?: number;
  [key: string]: unknown;
}

/** A window the user is out of the house, as instants. TIMES ONLY. */
export interface AwaySpan { fromMs: number; toMs: number }

const HORIZON_MS = 24 * 60 * 60 * 1000;
/** At or above this, a forecast hour counts as wet. */
const WET_PROBABILITY = 40;
/** Below this a reading is a trace, not precipitation. */
const TRACE_MM = 0.1;

const finite = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * An instant as the local `HH:MM` the dashboard shows, in the widget's
 * configured timezone when it has one.
 */
export function clockTime(ms: number, timeZone?: string): string | undefined {
  if (!Number.isFinite(ms)) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone,
    }).formatToParts(new Date(ms));
    const hour = parts.find(p => p.type === 'hour')?.value;
    const minute = parts.find(p => p.type === 'minute')?.value;
    if (!hour || !minute) return undefined;
    // Intl renders midnight as "24" in some locales/zones; the route's
    // validator only accepts 00-23.
    return `${hour === '24' ? '00' : hour}:${minute}`;
  } catch {
    return undefined;
  }
}

/** The local calendar day, `YYYY-MM-DD`, which scopes the server's cache key. */
export function clockDay(ms: number, timeZone?: string): string | undefined {
  if (!Number.isFinite(ms)) return undefined;
  try {
    // en-CA renders ISO-ordered dates, so no re-assembly is needed.
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone,
    }).format(new Date(ms));
  } catch {
    return undefined;
  }
}

const isWet = (row: ForecastRow): boolean => {
  const p = finite(row.precipitation_probability);
  if (p !== undefined && p >= WET_PROBABILITY) return true;
  const mm = finite(row.precipitation);
  return mm !== undefined && mm > TRACE_MM;
};

/** The precipitation type a condition implies, in the route's vocabulary. */
function precipTypeOf(condition: string | undefined): string | undefined {
  if (!condition) return undefined;
  const c = condition.toLowerCase();
  if (c.includes('hail')) return 'hail';
  if (c.includes('freezing')) return 'freezing_rain';
  if (c.includes('sleet') || c === 'snowy-rainy') return 'sleet';
  if (c.includes('snow')) return 'snow';
  if (c.includes('drizzle')) return 'drizzle';
  if (c.includes('rain') || c.includes('pouring')) return 'rain';
  return undefined;
}

/** Severe tokens the route recognises, derived from what we can actually see. */
function severeTokens(condition: string | undefined, maxGust: number | undefined, windUnitKmh: boolean): string[] {
  const out = new Set<string>();
  const c = (condition || '').toLowerCase();
  if (c.includes('lightning') || c.includes('thunder') || c.includes('storm')) out.add('thunderstorm');
  if (c.includes('hail')) out.add('hail');
  // 70 km/h is the threshold the voice rule uses too; only assert it when the
  // speed really is in km/h, since the units travel with the facts.
  if (windUnitKmh && maxGust !== undefined && maxGust >= 70) out.add('high_wind');
  return [...out];
}

export interface FactsInput {
  hourly: ForecastRow[] | null | undefined;
  /** Used for a high/low when the hourly forecast is too short. */
  daily?: ForecastRow[] | null;
  /** Home Assistant's weather state, e.g. `rainy`. */
  condition?: string | null;
  /** Current readings, already in the display units below. */
  temperature?: number | null;
  feelsLike?: number | null;
  humidityPct?: number | null;
  windSpeed?: number | null;
  uvIndex?: number | null;
  sunriseMs?: number | null;
  sunsetMs?: number | null;
  /** Spans the user is out, from a configured calendar. Times only. */
  away?: readonly AwaySpan[];
  /** The units every number above and below is already expressed in. */
  units: WeatherFacts['units'];
  /** IANA zone the dashboard shows times in; the device's zone when absent. */
  timeZone?: string;
  nowMs?: number;
  /** Convert a forecast row's temperature into the display unit. */
  convertTemperature?: (value: number) => number;
  /** Convert a forecast row's wind speed into the display unit. */
  convertWind?: (value: number) => number;
}

/**
 * The facts for the next 24 hours, in the route's shape.
 *
 * Every field is omitted rather than guessed: a fact that is not here is one
 * the note may not mention, which is how "the note never states a time or a
 * temperature the facts do not contain" is enforced at the source rather than
 * in a prompt. Returns null when there is not even a day to describe.
 */
export function weatherFacts(input: FactsInput): WeatherFacts | null {
  const nowMs = input.nowMs ?? Date.now();
  const day = clockDay(nowMs, input.timeZone);
  if (!day) return null;

  const toTemp = input.convertTemperature ?? ((v: number) => v);
  const toWind = input.convertWind ?? ((v: number) => v);
  const at = (ms: number) => clockTime(ms, input.timeZone);

  const facts: WeatherFacts = {
    day,
    localTime: at(nowMs),
    units: input.units,
    condition: input.condition || 'unknown',
  };

  const temperature = finite(input.temperature);
  if (temperature !== undefined) facts.temperature = round1(temperature);
  const feelsLike = finite(input.feelsLike);
  if (feelsLike !== undefined) facts.feelsLike = round1(feelsLike);
  const humidity = finite(input.humidityPct);
  if (humidity !== undefined) facts.humidityPct = Math.round(humidity);
  const wind = finite(input.windSpeed);
  if (wind !== undefined) facts.windSpeed = round1(wind);
  const uv = finite(input.uvIndex);
  if (uv !== undefined) facts.uvIndex = round1(uv);
  const sunrise = finite(input.sunriseMs);
  if (sunrise !== undefined) facts.sunriseAt = at(sunrise);
  const sunset = finite(input.sunsetMs);
  if (sunset !== undefined) facts.sunsetAt = at(sunset);

  const rows = (input.hourly || [])
    .map(row => ({ row, atMs: Date.parse(row.datetime) }))
    .filter(r => Number.isFinite(r.atMs))
    .filter(r => r.atMs <= nowMs + HORIZON_MS)
    // The current hour's row is in the past by up to an hour; keep it.
    .filter(r => r.atMs >= nowMs - 60 * 60 * 1000)
    .sort((a, b) => a.atMs - b.atMs);

  let maxGust: number | undefined;
  if (rows.length) {
    const rainingNow = rows[0].atMs <= nowMs && isWet(rows[0].row);

    // The first dry→wet edge after now, then the wet→dry edge after it. Rain
    // already falling has no start time — only an end — and rain that never
    // stops inside the horizon has no end time. Neither is invented.
    let wetFrom: number | undefined;
    if (!rainingNow) {
      for (const { row, atMs } of rows) {
        if (atMs < nowMs) continue;
        if (isWet(row)) { wetFrom = atMs; break; }
      }
      if (wetFrom !== undefined) facts.precipStartsAt = at(wetFrom);
    }
    const searchEndFrom = rainingNow ? nowMs : wetFrom;
    if (searchEndFrom !== undefined) {
      for (const { row, atMs } of rows) {
        if (atMs <= searchEndFrom) continue;
        if (!isWet(row)) { facts.precipEndsAt = at(atMs); break; }
      }
    }

    let high: number | undefined;
    let highAt: number | undefined;
    let low: number | undefined;
    let lowAt: number | undefined;
    let gustAt: number | undefined;
    let uvPeak: number | undefined;
    let uvPeakAt: number | undefined;
    let maxProbability: number | undefined;
    let totalPrecip = 0;
    let sawPrecip = false;
    let wetCondition: string | undefined;

    for (const { row, atMs } of rows) {
      const t = finite(row.temperature);
      if (t !== undefined) {
        const v = toTemp(t);
        if (high === undefined || v > high) { high = v; highAt = atMs; }
        if (low === undefined || v < low) { low = v; lowAt = atMs; }
      }
      const gustRaw = finite(row.wind_gust_speed) ?? finite(row.wind_speed);
      if (gustRaw !== undefined) {
        const v = toWind(gustRaw);
        if (maxGust === undefined || v > maxGust) { maxGust = v; gustAt = atMs; }
      }
      const uvRaw = finite(row.uv_index);
      if (uvRaw !== undefined && (uvPeak === undefined || uvRaw > uvPeak)) { uvPeak = uvRaw; uvPeakAt = atMs; }
      const p = finite(row.precipitation_probability);
      if (p !== undefined && (maxProbability === undefined || p > maxProbability)) maxProbability = p;
      const mm = finite(row.precipitation);
      if (mm !== undefined) { totalPrecip += mm; sawPrecip = true; }
      if (wetCondition === undefined && isWet(row)) wetCondition = row.condition;
    }

    if (high !== undefined) { facts.high = round1(high); facts.highAt = at(highAt as number); }
    if (low !== undefined) { facts.low = round1(low); facts.lowAt = at(lowAt as number); }
    if (maxGust !== undefined) { facts.gustSpeed = round1(maxGust); facts.gustAt = at(gustAt as number); }
    if (uvPeak !== undefined) { facts.uvPeak = round1(uvPeak); facts.uvPeakAt = at(uvPeakAt as number); }
    if (maxProbability !== undefined) facts.precipProbabilityPct = Math.round(maxProbability);
    if (sawPrecip && totalPrecip > TRACE_MM) facts.precipTotal = round1(totalPrecip);
    const precipType = precipTypeOf(wetCondition ?? input.condition ?? undefined);
    if (precipType && (facts.precipStartsAt || facts.precipEndsAt || facts.precipTotal)) {
      facts.precipType = precipType;
    }
  }

  // A short hourly forecast (some integrations give six hours) still has a
  // high and a low for today, off the daily forecast — but no time for them.
  if (facts.high === undefined && input.daily?.length) {
    const today = input.daily[0];
    const hi = finite(today.temperature);
    const lo = finite(today.templow);
    if (hi !== undefined) facts.high = round1(toTemp(hi));
    if (lo !== undefined) facts.low = round1(toTemp(lo));
  }

  if (input.away?.length) {
    const windows: AwayWindow[] = [];
    for (const span of input.away) {
      const from = at(span.fromMs);
      const to = at(span.toMs);
      // A span is only useful if both ends read as clock times, and only the
      // two times are ever carried — never whatever else the calendar held.
      if (from && to && span.toMs > span.fromMs) windows.push({ from, to });
    }
    if (windows.length) facts.awayWindows = windows;
  }

  const severe = severeTokens(input.condition ?? undefined, maxGust, input.units.wind === 'km/h');
  if (severe.length) facts.severe = severe;

  return facts;
}

/** True when the facts have nothing a note could be built from. */
export function factsAreEmpty(facts: WeatherFacts | null): boolean {
  if (!facts) return true;
  return facts.temperature === undefined
    && facts.high === undefined
    && facts.precipStartsAt === undefined
    && facts.condition === 'unknown';
}

/**
 * The ROUNDED PROJECTION of the facts: what makes two forecasts "the same
 * weather" for the purposes of writing a note about them.
 *
 * ONE DEFINITION, USED BY BOTH SIDES. The client decides whether to ask from
 * this; `factsFingerprint` in weatherNote.ts hashes this to decide whether the
 * server has already answered. That they are the same projection is the whole
 * point, and they were not — see below.
 *
 * Times round to the half hour, temperatures to the degree, gusts to 5. A
 * forecast that merely settles produces the same string, which means neither
 * a new request nor a new note.
 *
 * ── WHAT THIS REPLACES, AND THE BUG IT WAS ──────────────────────────────────
 *
 * This comment used to say the key was "deliberately COARSER than the
 * server's", on the reasoning that "the server must distinguish any two
 * different fact sets; this only has to distinguish fact sets worth paying
 * for". The second half is right and the first half made the cache nearly
 * useless.
 *
 * The server hashed `canonicalizeFacts(facts)` — every exact value, unrounded —
 * so a cache entry only hit when the facts were byte-identical. They come from
 * a live weather integration: 7.4 becomes 7.3, a gust moves by 0.2, a forecast
 * row shifts. So almost every request the client sent was a cache miss and a
 * billed call, and the route's own promise that "identical facts must never be
 * billed twice" held only for facts that were identical to the decimal.
 *
 * Two consequences, both of which were being paid daily:
 *
 *   * EVERY coarse-key change cost a model call, where the design intended one
 *     call per genuinely-different forecast and free re-serves in between. At a
 *     24/day per-dashboard cap that is reached by early afternoon, and the
 *     widget then shows the editor's "this dashboard has written its notes for
 *     today" for the rest of it — which is how this was found.
 *   * TWO SCREENS ON ONE DASHBOARD each billed. The route comments that the
 *     note is "shared by every screen the user has open, because every screen
 *     computes the same facts from the same forecast" — true of the rounded
 *     facts, false of the raw ones, because two screens sample the entity a few
 *     seconds apart.
 *
 * The note's PROSE is still generated from the full facts; only the cache key
 * is the rounded projection. That is the correct split: facts that round the
 * same are facts the client has already decided are not worth paying to
 * distinguish.
 */
export function factsCacheKey(facts: WeatherFacts | null, voice: NoteVoice): string {
  if (!facts) return 'none';
  const halfHour = (hhmm: string | undefined) => {
    if (!hhmm) return 'x';
    const [h, m] = hhmm.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 'x';
    return String(h * 2 + (m >= 30 ? 1 : 0));
  };
  const deg = (v: number | undefined) => (v === undefined ? 'x' : String(Math.round(v)));
  const parts = [
    voice,
    facts.day,
    facts.condition,
    halfHour(facts.precipStartsAt), halfHour(facts.precipEndsAt),
    facts.precipType ?? 'x',
    deg(facts.temperature), deg(facts.high), halfHour(facts.highAt),
    deg(facts.low), halfHour(facts.lowAt),
    facts.gustSpeed === undefined ? 'x' : String(Math.round(facts.gustSpeed / 5) * 5),
    facts.uvPeak === undefined ? 'x' : String(Math.round(facts.uvPeak)),
    (facts.awayWindows ?? []).map(w => `${halfHour(w.from)}-${halfHour(w.to)}`).join(','),
    (facts.severe ?? []).join(','),
  ];
  return parts.join('|');
}

/**
 * The client's short form of the same key, for "have the facts changed enough
 * to be worth asking?".
 *
 * djb2 over `factsCacheKey`: short, stable, and not a security boundary — it
 * only ever compares against itself inside one mount. The SERVER hashes the
 * full string with sha256 instead, because a 32-bit hash deciding whether to
 * serve a cached note is a 32-bit hash deciding whether to serve the wrong
 * note.
 */
export function factsRequestKey(facts: WeatherFacts | null, voice: NoteVoice): string {
  const s = factsCacheKey(facts, voice);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
