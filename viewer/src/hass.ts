// Minimal typing for the hass object Home Assistant hands to custom panels.
// We deliberately avoid depending on home-assistant-js-websocket.

export interface HassEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_updated: string;
  last_changed?: string;
}

export interface HassLike {
  states: Record<string, HassEntityState>;
  callService: (domain: string, service: string, serviceData?: Record<string, any>, target?: Record<string, any>) => Promise<any>;
  /** Send a typed websocket command to HA (used to reach the Dashable integration). */
  callWS?: <T = any>(message: { type: string; [key: string]: any }) => Promise<T>;
  /** Authenticated REST call against HA's own API (path without /api/ prefix). */
  callApi?: <T = any>(method: string, path: string, data?: Record<string, any>) => Promise<T>;
  connection?: any;
  auth?: { data?: { hassUrl?: string } };
  hassUrl?: (path?: string) => string;
}

export interface PanelInfo {
  config?: {
    /** URL of the dashboard export JSON, default /local/dashable/dashboard.json */
    json_url?: string;
  } | null;
}
