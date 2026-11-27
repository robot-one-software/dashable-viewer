// The note service's answer, interpreted.
//
// Everything in the note path with a branch worth testing lives here, and
// nothing else does. The hook around it (useWeatherNote.ts) is a `useEffect`
// with a `fetch` in it, which `node --test` cannot reach into; this module has
// no React, no `@/` alias and no network, so every refusal, every malformed
// body and every empty note is one assertion in
// tests/unit/animatedWeatherNoteResponse.test.ts.
//
// The reasons are the route's own machine tokens (src/app/api/ai/weather-note,
// POT-3180). They are never rendered on a dashboard — this widget lives on a
// kitchen wall and error text on a wall is worse than a missing sentence. They
// are rendered in the PROPERTIES PANEL, which is the one surface with somebody
// looking at it, through NOTE_REASON_COPY at the bottom.

/**
 * Refusals that mean "do not ask again on this mount", as opposed to "ask again
 * later". Out of tier, over budget and a switched-off feature will not change
 * because the forecast did; an upstream blip might.
 */
export const FAILURE_COOLDOWN_MS = 30 * 60 * 1000;
export const MAX_REQUESTS_PER_MOUNT = 24;

const TERMINAL_REASONS = new Set([
  'bad_request', 'unauthorized', 'kill_switch', 'out_of_tier', 'feature_disabled',
  'over_user_budget', 'over_global_calls', 'over_global_cost',
  'over_daily_dashboard_cap', 'over_account_requests', 'unconfigured', 'not_found',
]);

export interface WeatherNoteContent {
  /** One short line — the headline the layout shows. */
  short: string;
  /** A longer paragraph, shown when there is room for it. */
  long: string;
  /** Whether it came from the server-side cache rather than a fresh call. */
  cached: boolean;
}

export type NoteReason =
  | 'ok'
  | 'disabled'
  | 'no-facts'
  | 'no-account'
  | 'loading'
  | 'unavailable'
  | string;

export interface NoteState {
  content: WeatherNoteContent | null;
  /** Editor-facing only. Never rendered on a dashboard. */
  reason: NoteReason;
}

/**
 * The route's answer, turned into state — and whether to ever ask again.
 *
 * Pulled out of the hook deliberately: this is the only part of the note path
 * with branches worth testing, and inside a `useEffect` with a `fetch` in it
 * none of them can be reached from `node --test`. As a pure function every
 * refusal, every malformed body and every empty note is one assertion. See
 * tests/unit/animatedWeatherNoteResponse.test.ts.
 */
export function interpretNoteResponse(
  status: number,
  body: unknown,
): { state: NoteState; retry: 'never' | 'later' | 'done' } {
  const row = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const note = row.note as Record<string, unknown> | null | undefined;
  const ok = status >= 200 && status < 300;

  if (!ok || !note) {
    // The route always names a machine reason; a 404 (the route not deployed)
    // has no body at all, so supply one rather than showing "unavailable" for
    // a condition that will never clear on its own.
    const reason = typeof row.reason === 'string' && row.reason
      ? row.reason
      : status === 404 ? 'not_found' : 'unavailable';
    return {
      state: { content: null, reason },
      retry: TERMINAL_REASONS.has(reason) ? 'never' : 'later',
    };
  }

  const short = typeof note.short === 'string' ? note.short.trim() : '';
  const long = typeof note.long === 'string' ? note.long.trim() : '';
  if (!short && !long) {
    // A 200 with nothing in it. Not terminal — the next forecast change may
    // well produce a real note — but nothing to draw now.
    return { state: { content: null, reason: 'unavailable' }, retry: 'later' };
  }
  // Either field alone is a usable note: the widget shows whichever fits.
  return {
    state: {
      content: { short: short || long, long: long || short, cached: row.cached === true },
      reason: 'ok',
    },
    retry: 'done',
  };
}

/** Editor-facing copy for why a note is not showing. Never put on a dashboard. */
export const NOTE_REASON_COPY: Readonly<Record<string, string>> = {
  ok: 'The note is showing.',
  disabled: 'The note is switched off.',
  loading: 'Writing the note…',
  'no-facts': 'There is no forecast to write about yet.',
  'no-account': 'No Dashable account is reachable — the note does not render in the Home Assistant panel.',
  unavailable: 'The note service could not be reached. It will try again later.',
  not_found: 'The note service is not available in this deployment.',
  kill_switch: 'AI features are temporarily switched off.',
  out_of_tier: 'The AI weather note is part of the Pro plan.',
  feature_disabled: 'The AI weather note is not enabled for this account.',
  over_user_budget: "This month's AI allowance has been used.",
  over_global_calls: 'AI features are temporarily at capacity.',
  over_global_cost: 'AI features are temporarily at capacity.',
  over_daily_dashboard_cap: 'This widget has used its notes for today — it writes up to '
    + 'the daily limit per dashboard. A new one is written tomorrow, or sooner if the forecast '
    + 'changes enough to need one and there is allowance left.',
  // Deliberately different copy from the line above: this one is per ACCOUNT,
  // counts requests rather than notes, and clears on its own. Telling someone
  // their dashboard had written its notes when neither half was true is what
  // made the two worth separating.
  over_account_requests: 'This account has made a lot of note requests in a short time. '
    + 'It clears on its own; nothing is wrong with the widget.',
  unconfigured: 'The note service is not configured.',
  upstream: 'The note service is having trouble. It will try again later.',
  unparseable: 'The note service returned something unusable.',
  unverified: 'The note was rejected for mentioning a number the forecast does not contain.',
  bad_request: 'The widget sent facts the note service could not read.',
  unauthorized: 'Sign in to Dashable to use the AI weather note.',
  // The route's 500 catch-all. Transient by assumption, so it is retried.
  error: 'The note service hit an unexpected problem. It will try again later.',
};

/* ───────────────────── the entitlement status, for the panel ──────────────── */

/**
 * `GET /api/ai/weather-note` — the same bearer, no model call, no spend.
 *
 * It exists for exactly one caller: the properties panel's "why is this off".
 * `AI_REFUSAL_STATUS` in src/lib/aiEntitlement.ts says so in as many words —
 * "the properties panel maps these to copy" — and until this was wired the
 * panel was guessing from the client-side role check alone. That guess is right
 * about tier and blind to everything else: a `pro` account that has used its
 * monthly allowance, or one switched off by the global kill switch, saw "the
 * note is available on your plan" and then no note.
 */
export interface NoteEntitlement {
  entitled: boolean;
  /** `ok`, or one of AI_REFUSAL_STATUS's keys. */
  reason: string;
  role: string;
  monthlyCallLimit: number;
  monthlyCallsUsed: number;
  dailyPerDashboardCap: number;
  maxNoteChars: number;
}

const asCount = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;

/**
 * Read the status response defensively. A panel that throws on a shape it did
 * not expect takes the whole properties sidebar down with it, so every field
 * degrades to a safe value and an unreadable body becomes `null`.
 */
export function parseNoteEntitlement(status: number, body: unknown): NoteEntitlement | null {
  if (status < 200 || status >= 300) return null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const row = body as Record<string, unknown>;
  if (typeof row.entitled !== 'boolean') return null;
  return {
    entitled: row.entitled,
    reason: typeof row.reason === 'string' && row.reason ? row.reason : (row.entitled ? 'ok' : 'feature_disabled'),
    role: typeof row.role === 'string' ? row.role : 'free',
    monthlyCallLimit: asCount(row.monthlyCallLimit),
    monthlyCallsUsed: asCount(row.monthlyCallsUsed),
    dailyPerDashboardCap: asCount(row.dailyPerDashboardCap),
    maxNoteChars: asCount(row.maxNoteChars),
  };
}

/**
 * One line for the panel: what the account may do, and what it has left.
 *
 * Deliberately NOT a refusal message when entitled — the common case is a
 * working feature, and the useful thing to say then is how much allowance is
 * left, because that is the number that turns a working note into a silent one
 * part-way through a month.
 */
export function noteEntitlementCopy(status: NoteEntitlement | null): string | null {
  if (!status) return null;
  if (!status.entitled) {
    return NOTE_REASON_COPY[status.reason] || 'The AI weather note is not available on this account.';
  }
  const left = Math.max(0, status.monthlyCallLimit - status.monthlyCallsUsed);
  const plan = status.role === 'admin' ? 'Staff' : status.role.charAt(0).toUpperCase() + status.role.slice(1);
  if (status.monthlyCallLimit === 0) {
    // Entitled with no budget is reachable (a role whose limit was set to 0),
    // and it is the one "entitled" state where no note will ever be written.
    return `${plan} plan — but this account has no AI allowance this month, so no note will be written.`;
  }
  return `${plan} plan — ${left} of ${status.monthlyCallLimit} AI calls left this month, `
    + `and up to ${status.dailyPerDashboardCap} notes per dashboard per day.`;
}
