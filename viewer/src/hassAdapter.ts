// Bridges the hass object into Dashable's stores so the UNCHANGED widget
// engine (WidgetRenderer + entityStore + useHomeAssistant) renders live data.
//
// HA re-assigns `hass` on the panel element on every state change, so pushing
// the full state map into entityStore on each assignment gives us live
// updates without our own websocket, tokens, or subscriptions.

import { useEntityStore } from '@/stores/entityStore';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import type { DisplayEntity } from '@/types/home-assistant';
import { resolveServiceTargetIds } from '@/lib/mediaDevicePairs';
import { useHaForecastStore } from '@/stores/haForecastStore';
import type { HassLike } from './hass';

export const VIEWER_CONNECTION_ID = 'local-ha';

let seeded = false;
let currentHass: HassLike | undefined;
// HA replaces a state object only when that entity changes, so an unchanged
// reference can keep its DisplayEntity: widgets bound to it then do not
// re-render on every unrelated state change.
let lastStates: Record<string, any> = {};
let lastRecord: Record<string, DisplayEntity> = {};
const activeSubscriptions = new Set<() => void>();

// WebRTC camera widgets talk to HA through two low-level surfaces of the
// connection store: `actions.sendMessageToInstance` (request/response and the
// camera/webrtc/offer SUBSCRIPTION) and a raw `ws` they attach a 'message'
// listener to for subscription events (matched by predicted message id from
// `messageIdCounter`). The viewer has no socket of its own — this fake mimics
// just that surface and we relay real events from hass.connection into it.
class FakeHaSocket {
  readyState = 1; // WebSocket.OPEN
  private listeners = new Set<(event: { data: string }) => void>();
  addEventListener(type: string, fn: (event: { data: string }) => void) {
    if (type === 'message') this.listeners.add(fn);
  }
  removeEventListener(type: string, fn: (event: { data: string }) => void) {
    if (type === 'message') this.listeners.delete(fn);
  }
  dispatch(message: unknown) {
    const event = { data: JSON.stringify(message) };
    this.listeners.forEach(fn => { try { fn(event); } catch { /* listener error */ } });
  }
  send() { /* no-op — sends go through sendMessageToInstance */ }
  close() { /* no-op */ }
}

const fakeSocket = new FakeHaSocket();

const bumpMessageId = (): number => {
  const state = useHaConnectionStore.getState();
  const conns = new Map(state.activeConnections);
  const inst: any = conns.get(VIEWER_CONNECTION_ID);
  const id = inst?.messageIdCounter ?? 1;
  conns.set(VIEWER_CONNECTION_ID, { ...inst, messageIdCounter: id + 1 });
  useHaConnectionStore.setState({ activeConnections: conns } as any);
  return id;
};

/**
 * sendMessageToInstance routed through hass.connection. Subscription-type
 * messages (camera/webrtc/offer) use subscribeMessage and their events are
 * replayed onto the fake socket with the id the widget predicted.
 */
const bridgedSendMessage = async (_connectionId: string, message: any): Promise<any> => {
  const conn = currentHass?.connection;
  if (!conn) return { success: false, error: { message: 'Home Assistant connection not ready.' } };
  const myId = bumpMessageId();

  if (message?.type === 'camera/webrtc/offer' && typeof conn.subscribeMessage === 'function') {
    try {
      const unsub = await conn.subscribeMessage(
        (event: unknown) => fakeSocket.dispatch({ id: myId, type: 'event', event }),
        message,
      );
      activeSubscriptions.add(unsub);
      return { id: myId, type: 'result', success: true, result: null };
    } catch (err: any) {
      return { id: myId, type: 'result', success: false, error: { message: err?.message || String(err) } };
    }
  }

  try {
    const result = await conn.sendMessagePromise(message);
    return { id: myId, type: 'result', success: true, result };
  } catch (err: any) {
    return { id: myId, type: 'result', success: false, error: { message: err?.message || String(err) } };
  }
};

/** Tear down any live HA subscriptions (called when the panel unmounts). */
export const disposeHassBridge = (): void => {
  activeSubscriptions.forEach(unsub => { try { unsub(); } catch { /* already gone */ } });
  activeSubscriptions.clear();
};

/** Base URL for entity_picture / camera images — inside HA it's same-origin. */
export const hassBaseUrl = (hass: HassLike): string => {
  try {
    if (typeof hass.hassUrl === 'function') return hass.hassUrl('').replace(/\/$/, '');
  } catch { /* ignore */ }
  return hass.auth?.data?.hassUrl || window.location.origin;
};

/**
 * One-time setup: register a synthetic "this Home Assistant" connection so
 * useHomeAssistant() resolves activeConnectionDetails, and defuse the store
 * actions that would try to load configs from Firestore/Dashable.
 */
const seedConnection = (hass: HassLike): void => {
  if (seeded) return;
  seeded = true;

  const url = hassBaseUrl(hass);
  const config = {
    id: VIEWER_CONNECTION_ID,
    name: 'Home Assistant',
    url,
    token: '',
    isEnabled: true,
    isPrimary: true,
    attemptAutoconnect: false,
  } as any;

  const store = useHaConnectionStore.getState() as any;
  useHaConnectionStore.setState({
    definedHaConfigs: [config],
    storagePreference: 'local',
    currentUserId: 'ha-viewer',
    isLoadingGlobalPreference: false,
    isLoadingGlobalConfigs: false,
    activeConnections: new Map([[VIEWER_CONNECTION_ID, {
      isConnected: true,
      isConnecting: false,
      error: null,
      activeConnectionDetails: { id: VIEWER_CONNECTION_ID, name: 'Home Assistant', url },
      // WebRTC widgets check ws.readyState and listen on it for subscription
      // events; messageIdCounter lets them predict their subscription id.
      ws: fakeSocket,
      messageIdCounter: 1,
      // Agenda/calendar widgets read this Map unconditionally — without it
      // they crash into the error boundary before the first fetch completes.
      calendarEvents: new Map(),
    } as any]]),
    // Defuse Dashable-facing actions (nothing in the viewer may talk to the
    // backend or clobber the seeded connection) and bridge low-level HA
    // messaging through hass.connection.
    actions: {
      ...store.actions,
      setCurrentUserId: () => {},
      loadUserHaConfigsAndPreference: async () => {},
      connectToInstance: () => {},
      disconnectFromInstance: () => {},
      sendMessageToInstance: bridgedSendMessage,
      // Calendars: the web app proxies HA's REST calendar API through the
      // Dashable backend (CORS); inside the panel we're same-origin with an
      // authenticated hass object, so call HA's API directly.
      fetchCalendarEventsForInstance: async (configId: string, calendarEntityId: string, start: Date, end: Date) => {
        const hass = currentHass as any;
        if (!hass?.callApi) return;
        try {
          const events = await hass.callApi(
            'GET',
            `calendars/${calendarEntityId}?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
          );
          const s = useHaConnectionStore.getState();
          const nc = new Map(s.activeConnections);
          const cs = nc.get(configId);
          if (!cs) return;
          const newEventMap = new Map(cs.calendarEvents);
          newEventMap.set(calendarEntityId, events);
          nc.set(configId, { ...cs, calendarEvents: newEventMap });
          useHaConnectionStore.setState({ activeConnections: nc } as any);
        } catch (e) {
          console.error('[viewer] calendar fetch failed:', e);
        }
      },
    },
  } as any);
};

const toDisplayEntity = (s: { entity_id: string; state: string; attributes: Record<string, any>; last_updated: string; last_changed?: string }): DisplayEntity => ({
  id: s.entity_id,
  state: s.state,
  attributes: s.attributes || {},
  last_updated: s.last_updated,
  last_changed: s.last_changed,
  domain: s.entity_id.split('.')[0] || 'unknown',
});

// HA weather forecasts for the weather widgets (weather.get_forecasts with
// return_response over the panel's own hass connection). Configured once.
let forecastFetcherConfigured = false;
const configureForecastFetcher = (): void => {
  if (forecastFetcherConfigured) return;
  forecastFetcherConfigured = true;
  useHaForecastStore.getState().configureFetcher(async (entityId, type) => {
    const conn = currentHass?.connection;
    if (!conn?.sendMessagePromise) return null;
    const resp = await conn.sendMessagePromise({
      type: 'call_service', domain: 'weather', service: 'get_forecasts',
      service_data: { type }, target: { entity_id: entityId }, return_response: true,
    });
    return resp?.response?.[entityId]?.forecast ?? null;
  });
};

/** Push the current hass state map into the entity store (called per update). */
export const applyHass = (hass: HassLike): void => {
  if (!hass?.states) return;
  currentHass = hass;
  seedConnection(hass);
  configureForecastFetcher();
  const record: Record<string, DisplayEntity> = {};
  for (const key of Object.keys(hass.states)) {
    const s = hass.states[key];
    record[key] = s === lastStates[key] && lastRecord[key] ? lastRecord[key] : toDisplayEntity(s);
  }
  lastStates = hass.states;
  lastRecord = record;
  useEntityStore.getState().setEntitiesForConnection(VIEWER_CONNECTION_ID, record);
};

/** callService in the shape Dashable widgets expect, routed through hass. */
export const makeCallService = (getHass: () => HassLike | undefined) =>
  async (_connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => {
    const hass = getHass();
    if (!hass) throw new Error('Home Assistant connection not ready.');
    // Virtual media devices: resolve `pair:<id>` targets to the live real
    // entity via the synthetic entity's source attribute.
    if (target?.entity_id) {
      const entities = useEntityStore.getState().entitiesByConnection.get(VIEWER_CONNECTION_ID) || {};
      target = { ...target, entity_id: resolveServiceTargetIds(target.entity_id, entities) };
    }
    return hass.callService(domain, service, serviceData, target);
  };
