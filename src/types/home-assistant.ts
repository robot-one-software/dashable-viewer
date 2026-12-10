

import type { Timestamp } from 'firebase/firestore';

export interface HAEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
  context: {
    id: string;
    parent_id: string | null;
    user_id: string | null;
  };
}

export interface HAEvent {
  id: number; // This is the subscription ID for event messages
  type: 'event';
  event: {
    event_type: string;
    data: Record<string, any>;
    origin: 'LOCAL' | 'REMOTE';
    time_fired: string;
    context: {
      id: string;
      parent_id: string | null;
      user_id: string | null;
    };
  };
}

export interface HAStateChangedEventData {
  entity_id: string;
  new_state: HAEntityState | null;
  old_state: HAEntityState | null;
}

export interface HAAuthMessage {
  type: 'auth';
  access_token: string;
  // `id` should not be part of auth message
}

export interface HASubscribeEventsMessage {
  id: number;
  type: 'subscribe_events';
  event_type?: string; // if omitted, all events
}

export interface HAGetStatesMessage {
  id: number;
  type: 'get_states';
}

export interface HACallServiceMessage {
  id: number;
  type: 'call_service';
  domain: string;
  service: string;
  service_data?: Record<string, any>;
  target?: {
    entity_id?: string | string[];
    device_id?: string | string[];
    area_id?: string | string[];
  };
  return_response?: boolean;
}

export interface HASignPathMessage {
  id: number;
  type: 'auth/sign_path';
  path: string;
  expires?: number;
}


// Base for messages that can have an ID
interface HAMessageBase {
  type: string;
}
export interface HAMessageWithId extends HAMessageBase {
  id: number;
  type: 'subscribe_events' | 'get_states' | 'call_service' | 'get_services' | 'get_config' | 'calendar/list' | 'auth/sign_path' | 'ping';
}

export type HAMessage =
  | HAAuthMessage
  | HASubscribeEventsMessage
  | HAGetStatesMessage
  | HACallServiceMessage
  | HASignPathMessage
  | (Omit<HAMessageWithId, 'id'> & { id?: number }); // Generic catch for messages that might get an ID dynamically

export interface ServerAuthRequiredMessage {
  type: 'auth_required';
  ha_version: string;
}

export interface ServerAuthOkMessage {
  type: 'auth_ok';
  ha_version: string;
}

export interface ServerAuthInvalidMessage {
  type: 'auth_invalid';
  message: string;
}

export interface ServerPongMessage {
  id: number;
  type: 'pong';
}

export interface ServerResultMessage {
  id: number;
  type: 'result';
  success: boolean;
  result: any;
  error?: {
    code: string;
    message: string;
  };
}

export type ServerMessage =
  | ServerAuthRequiredMessage
  | ServerAuthOkMessage
  | ServerAuthInvalidMessage
  | ServerResultMessage
  | ServerPongMessage
  | HAEvent;

// Simplified entity for display
export interface DisplayEntity {
  id: string;
  state: string;
  attributes: Record<string, any>;
  last_updated: string;
  /** When the state value itself last changed (attribute-only updates leave it alone). */
  last_changed?: string;
  domain: string;
}

// For a single Home Assistant connection configuration
export interface HAConnectionConfig {
  id: string; // Unique ID for this configuration (e.g., UUID)
  name: string; // User-friendly name (e.g., "Home", "Office")
  url: string;
  token?: string; // Now optional. Will be encrypted in DB, only present on client when entered by user.
  hasToken?: boolean; // Sent from server to indicate if a token is stored securely.
  isEnabled: boolean; // If false, app won't attempt to connect
  isPrimary: boolean; // Only one can be primary, new widgets default to this
  attemptAutoconnect: boolean; // If true and isEnabled, app tries to connect on load
}

// For storing the list of HA connection configurations
export interface HAConnectionConfigsDocument {
  configs: HAConnectionConfig[];
  updatedAt: Timestamp | ReturnType<typeof import('firebase/firestore').serverTimestamp>;
}


// For user's HA storage preference
export type HAStoragePreference = 'local' | 'cloud';

export interface UserPreferences {
  haStoragePreference?: HAStoragePreference;
  updatedAt?: Timestamp | ReturnType<typeof import('firebase/firestore').serverTimestamp>;
  // other user preferences can go here
}

// For Calendar
export interface HACalendar {
  entity_id: string;
  name: string;
}

export interface HACalendarEvent {
  start: {
    dateTime?: string;
    date?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
  };
  summary: string;
  description?: string;
  location?: string;
}

export interface SingleConnectionState {
  ws: WebSocket | null;
  isConnected: boolean;
  isConnecting: boolean;
  error: string | null;
  events: HAEvent[];
  activeConnectionDetails: { url: string; token: string; name: string; id: string } | null;
  /** `type` is the request's message type, so a result can be matched to what asked for it. */
  pendingRequests: Map<number, { resolve: (result: any) => void; reject: (error: Error) => void; type?: string }>;
  messageIdCounter: number;
  calendars: HACalendar[];
  calendarEvents: Map<string, HACalendarEvent[]>; // Keyed by calendar_entity_id
  reconnectTimer: NodeJS.Timeout | null;
  pingTimer: NodeJS.Timeout | null;
  disconnectCount: number;
  connectionLog: { timestamp: string; type: 'info' | 'error' | 'success'; message: string }[];
}
