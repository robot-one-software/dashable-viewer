'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { factsAreEmpty, factsRequestKey } from '@/lib/animatedWeather/facts';
import type { NoteVoice, WeatherFacts } from '@/lib/weatherNote.types';
import {
  FAILURE_COOLDOWN_MS,
  MAX_REQUESTS_PER_MOUNT,
  interpretNoteResponse,
  type NoteState,
} from '@/lib/animatedWeather/note';


// The weather note's client half.
//
// The note itself is written by Dashable's own AI, server-side, gated to the
// paying tier: POST /api/ai/weather-note (POT-3180). That route takes the facts
// this client computed, renders them as two lines of prose, meters the call and
// caches it on the facts so identical weather is never billed twice.
//
// FAILING SILENTLY IS THE WHOLE DESIGN, not a fallback. This widget's natural
// home is a kitchen wall, and error text on a wall is worse than a missing
// sentence — so there is no error state, no retry badge and no "could not
// load". The route agrees: it never returns human-readable copy, only
// `{ note: null, reason: "<machine token>" }`. The reason is surfaced to the
// EDITOR through `NoteState.reason`, which the properties panel turns into
// prose, and nowhere else.
//
// REGENERATION IS DRIVEN BY THE FACTS CHANGING, NEVER BY A TIMER. That is the
// cost lever: a note is fractions of a cent, and the bill is that number times
// how often it is asked for, times every dashboard with the note on, forever.
// `factsRequestKey` rounds times to the half hour and temperatures to the
// degree, so a forecast that merely settles produces the same key and asks for
// nothing. Three further client-side brakes below, because a client that
// hammers a metered route is a bug the server should not have to absorb:
//
//   * one request per key per mount, ever;
//   * a transport failure is not retried for FAILURE_COOLDOWN_MS, and a
//     REFUSAL is not retried at all for the life of the mount — an unentitled
//     account must not generate traffic on every forecast refresh;
//   * a hard ceiling of MAX_REQUESTS_PER_MOUNT, so no sequence of forecast
//     changes can turn one dashboard into a billing incident.

// Re-exported so callers have one import for the note, not two.
export { NOTE_REASON_COPY, type NoteReason, type NoteState, type WeatherNoteContent } from '@/lib/animatedWeather/note';

const ENDPOINT = '/api/ai/weather-note';

export interface UseWeatherNoteInput {
  enabled: boolean;
  facts: WeatherFacts | null;
  voice: NoteVoice;
  /**
   * Scopes the server's daily per-dashboard ceiling and shares one note across
   * every screen showing this dashboard. Must match the route's
   * `normalizeDashboardId`: 1-64 chars of [A-Za-z0-9_-], starting alphanumeric.
   */
  dashboardId: string | null;
}

export function useWeatherNote(input: UseWeatherNoteInput): NoteState {
  const { currentUser } = useAuth();
  const [state, setState] = useState<NoteState>({ content: null, reason: 'disabled' });

  // Per-mount request bookkeeping. Refs, not state: changing them must never
  // cause a render, or the guard becomes the thing it is guarding against.
  const asked = useRef(new Set<string>());
  const requests = useRef(0);
  const blockedUntil = useRef(0);
  const terminal = useRef(false);

  const usable = input.enabled && !!input.facts && !factsAreEmpty(input.facts) && !!input.dashboardId;
  const key = usable ? factsRequestKey(input.facts, input.voice) : null;

  useEffect(() => {
    if (!input.enabled) { setState({ content: null, reason: 'disabled' }); return; }
    if (!input.facts || factsAreEmpty(input.facts) || !input.dashboardId) {
      setState({ content: null, reason: 'no-facts' });
      return;
    }
    if (key === null) return;
    // No Dashable account reachable — the HA panel's normal state, since the
    // panel is offline from Dashable by design.
    if (typeof currentUser?.getIdToken !== 'function') {
      setState({ content: null, reason: 'no-account' });
      return;
    }
    if (terminal.current) return;
    if (asked.current.has(key)) return;
    if (Date.now() < blockedUntil.current) return;
    if (requests.current >= MAX_REQUESTS_PER_MOUNT) return;

    asked.current.add(key);
    requests.current += 1;
    const controller = new AbortController();
    let live = true;
    setState(prev => (prev.content ? prev : { content: null, reason: 'loading' }));

    (async () => {
      try {
        const idToken = await currentUser.getIdToken();
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
          signal: controller.signal,
          body: JSON.stringify({
            facts: input.facts,
            voice: input.voice,
            dashboardId: input.dashboardId,
          }),
        });
        if (!live) return;
        const data = await res.json().catch(() => null);
        if (!live) return;

        const { state: next, retry } = interpretNoteResponse(res.status, data);
        if (retry === 'never') terminal.current = true;
        if (retry === 'later') blockedUntil.current = Date.now() + FAILURE_COOLDOWN_MS;
        setState(next);
      } catch (err) {
        if (!live || controller.signal.aborted) return;
        // A network failure on a wall tablet whose Wi-Fi dropped. Back off
        // rather than retrying, and let the key be asked again after it.
        asked.current.delete(key);
        blockedUntil.current = Date.now() + FAILURE_COOLDOWN_MS;
        setState({ content: null, reason: 'unavailable' });
      }
    })();

    return () => { live = false; controller.abort(); };
    // `facts` is read through `key`: the rounded key is deliberately the
    // trigger, so a forecast that settles without changing it asks for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, input.enabled, input.dashboardId, currentUser]);

  return state;
}
