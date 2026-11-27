// The wire contract between the Animated Weather widget and
// /api/ai/weather-note: the voices, the facts the client sends, and the two
// lines the route sends back. Shapes and vocabulary only — no behaviour.
//
// WHY THIS IS A SEPARATE FILE FROM weatherNote.ts (POT-3220). The client needs
// the contract; it must not need the server. weatherNote.ts imports node's
// crypto for the cache fingerprint, so a type-only import of it from a browser
// module still pulled a Node-only file into the viewer's export closure — the
// closure follows type-only imports on purpose, because it is a superset of the
// bundle. The export then classified bare `crypto` as an npm package and died
// before it could publish anything; had it resolved, it would have written a
// `"crypto"` dependency (an npm squatter package) into the public viewer's
// package.json. Splitting the contour out means the browser side imports this
// file and weatherNote.ts leaves the closure entirely, so no server module is
// published to the public viewer repository at all.
//
// So: NOTHING HERE MAY IMPORT ANYTHING. Not a Node builtin, not `@/`, not a
// sibling. That is what keeps it safe for the widget, the properties panel, the
// viewer bundle and the bare `node --experimental-strip-types` test runner
// alike. weatherNote.ts re-exports all of it, so `@/lib/weatherNote` keeps
// working for the route and the tests.

/* ──────────────────────────────── the voices ─────────────────────────────── */

// ─────────────────────────────────────────────────────────────────────────────
// The four voice names below are taken from ha-ani-weather-card
// (`src/note-generator.ts`), Copyright (c) 2025 Animated Weather Card, MIT
// licensed. https://github.com/alexsto1an/ha-ani-weather-card
//
// The vocabulary is the card's; the prompts behind each voice, the fact
// contract above and the route are Dashable's own. Named here rather than left
// to the one-line comment it replaces because this file, not facts.ts, is
// where the borrowed names actually live.
//
// The MIT notice travels with this code: see the THIRD-PARTY entry in NOTICE in
// both robot-one-software/dashable-ha-panel and robot-one-software/dashable-viewer,
// since the viewer bundle carries it. `npm run check:attribution` fails if that
// entry is not there, so this pointer cannot go stale unnoticed (POT-3219).
// ─────────────────────────────────────────────────────────────────────────────
export const NOTE_VOICES = ['snarky', 'calm', 'friendly', 'dry'] as const;
export type NoteVoice = (typeof NOTE_VOICES)[number];
export const DEFAULT_NOTE_VOICE: NoteVoice = 'dry';

/* ───────────────────────────────── the facts ─────────────────────────────── */

export interface AwayWindow {
  from: string;
  to: string;
}

/**
 * What the client sends. TIMES ARE LOCAL CLOCK STRINGS (`HH:MM`), not instants,
 * and `day` is `YYYY-MM-DD`: the client knows the dashboard's timezone and the
 * server does not, so sending clock times removes both a DST disagreement and
 * an unstable cache key.
 *
 * `sanitizeFacts` in weatherNote.ts rebuilds this from an allowlist on arrival,
 * so every string in it is a clock time, a date, or a token from a fixed set.
 * There is no free text anywhere, which is what stops a calendar event's title
 * reaching the prompt. This type is the client's half of that agreement: add a
 * field here and the allowlist drops it until it is added there too.
 */
export interface WeatherFacts {
  /** Local calendar day the facts describe. Scopes the cache key to a day. */
  day: string;
  localTime?: string;
  units: { temperature: 'C' | 'F'; wind: string; precipitation: string };
  condition: string;
  temperature?: number;
  feelsLike?: number;
  humidityPct?: number;
  windSpeed?: number;
  gustSpeed?: number;
  gustAt?: string;
  high?: number;
  highAt?: string;
  low?: number;
  lowAt?: string;
  uvIndex?: number;
  uvPeak?: number;
  uvPeakAt?: string;
  precipStartsAt?: string;
  precipEndsAt?: string;
  precipType?: string;
  precipProbabilityPct?: number;
  precipTotal?: number;
  sunriseAt?: string;
  sunsetAt?: string;
  /** Times only. Never a title, a place or a description. */
  awayWindows?: AwayWindow[];
  severe?: string[];
}

/* ───────────────────────────────── the note ──────────────────────────────── */

/** What comes back. The widget shows whichever of the two fits its space. */
export interface WeatherNote {
  short: string;
  long: string;
}
