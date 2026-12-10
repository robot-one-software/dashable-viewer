
'use client';

import { create } from 'zustand';
import { secureGetItem, secureSetItem } from '@/lib/secureLocalStore';
import { cacheHaToken, getCachedHaToken } from '@/lib/haTokenCache';
import type {
  HAEntityState,
  HAEvent,
  ServerMessage,
  HAMessage,
  DisplayEntity,
  HAStateChangedEventData,
  HACallServiceMessage,
  ServerResultMessage,
  HAConnectionConfig,
  HAConnectionConfigsDocument,
  HAStoragePreference,
  UserPreferences,
  HACalendar,
  HACalendarEvent,
  SingleConnectionState,
  HAAuthMessage,
  HASignPathMessage,
} from '@/types/home-assistant';
import { toast } from '@/hooks/use-toast';
import { useEntityStore } from './entityStore';
import { resolveServiceTargetIds } from '@/lib/mediaDevicePairs';
import { db, auth } from '@/lib/firebase';
import { doc, getDoc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { v4 as uuidv4 } from 'uuid';

const HA_CONFIGS_COLLECTION_NAME = 'haConnectionConfigs';
const HA_CONFIGS_DOC_ID = 'mainList';
const USER_PREFERENCES_COLLECTION_NAME = 'userPreferences';
const USER_PREFERENCES_DOC_ID = 'settings';

const LOCAL_STORAGE_HA_CONFIGS_KEY = 'haObserverConnectionConfigs_local';
const RECONNECT_INTERVAL_MS = 30000;
const PING_INTERVAL_MS = 30000;
const PING_TIMEOUT_MS = 30000;

const getHttpBaseUrlFromConfig = (config: HAConnectionConfig | undefined | null): string | null => {
  if (!config || !config.url) return null;
  let { url } = config;

  // Basic protocol swap
  if (url.startsWith('ws://')) {
    url = url.replace('ws://', 'http://');
  } else if (url.startsWith('wss://')) {
    url = url.replace('wss://', 'https://');
  }

  // Remove /api/websocket suffix if present
  if (url.endsWith('/api/websocket')) {
    url = url.substring(0, url.length - '/api/websocket'.length);
  }

  // Remove trailing slash to ensure clean concatenation later
  if (url.endsWith('/')) {
    url = url.substring(0, url.length - 1);
  }

  // Final check to ensure it starts with http/https
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    // Fallback if user just entered domain or weird format, though validated elsewhere
    return null;
  }

  return url;
};

interface HAConnectionState {
  // Multi-connection state
  definedHaConfigs: HAConnectionConfig[];
  activeConnections: Map<string, SingleConnectionState>;

  // Global preference and loading states
  storagePreference: HAStoragePreference | null;
  isLoadingGlobalPreference: boolean;
  isLoadingGlobalConfigs: boolean;
  currentUserId: string | null;

  actions: {
    setCurrentUserId: (userId: string | null) => void;

    // Connection Management (for one or more connections)
    connectToInstance: (config: HAConnectionConfig, reason?: string) => void;
    disconnectFromInstance: (configId: string) => void;
    disconnectAllInstances: () => void;
    reconnectAllAutoConnectInstances: (silent?: boolean) => void;

    // Message sending (targets a specific connection)
    sendMessageToInstance: (configId: string, messageProps: Omit<HAMessage, 'id'> | (Omit<HAMessage, 'id'> & { id?: never }), wsOverride?: WebSocket | null) => Promise<any>;
    callServiceOnInstance: (
      configId: string | null, // Allow null for default/primary
      domain: string,
      service: string,
      serviceData?: Record<string, any>,
      target?: HACallServiceMessage['target'],
      returnResponse?: boolean
    ) => Promise<any>;
    signPathForInstance: (configId: string, path: string, expires?: number) => Promise<string>;
    fetchServicesForInstance: (configId: string) => Promise<Record<string, Record<string, any>> | null>;
    fetchCalendarsForInstance: (configId: string) => Promise<void>;
    fetchCalendarEventsForInstance: (configId: string, calendarEntityId: string, start: Date, end: Date) => Promise<void>;


    // Config & Preference Management
    loadUserHaConfigsAndPreference: () => Promise<void>;
    saveUserHaConfigsAndPreference: (configs: HAConnectionConfig[], preference: HAStoragePreference) => Promise<void>;
    clearUserHaConfigsAndPreference: () => Promise<void>;
    addHaConfig: (newConfig: Omit<HAConnectionConfig, 'id'>) => Promise<HAConnectionConfig | null>;
    updateHaConfig: (updatedConfig: HAConnectionConfig) => Promise<void>;
    removeHaConfig: (configId: string) => Promise<void>;
    setPrimaryHaConfig: (configId: string) => Promise<void>;

    // Internal helpers
    _handleServerMessage: (configId: string, serverMsg: ServerMessage, webSocketInstance: WebSocket) => void;
    _addEventToInstance: (configId: string, event: HAEvent) => void;
    _resetSingleConnectionState: (configId: string, retainError?: boolean) => void;
    _startPingLoop: (configId: string) => void;
    _setIsSavingPreference: (isSaving: boolean) => void;
  };
}

// Settle any in-flight requests when a connection is torn down, otherwise their
// awaiting callers (e.g. WebRTC offer/get_client_config) hang forever.
const rejectPendingRequests = (instance: SingleConnectionState | undefined, reason: string) => {
  if (!instance?.pendingRequests?.size) return;
  instance.pendingRequests.forEach(({ reject }) => {
    try { reject(new Error(reason)); } catch { /* ignore */ }
  });
  instance.pendingRequests.clear();
};

const initialSingleConnectionState = (): SingleConnectionState => ({
  ws: null,
  isConnected: false,
  isConnecting: false,
  error: null,
  events: [],
  activeConnectionDetails: null,
  pendingRequests: new Map(),
  messageIdCounter: 1,
  calendars: [],
  calendarEvents: new Map(),
  reconnectTimer: null,
  pingTimer: null,
  disconnectCount: 0,
  connectionLog: [],
});

export const useHaConnectionStore = create<HAConnectionState>((set, get) => ({
  definedHaConfigs: [],
  activeConnections: new Map(),
  storagePreference: null,
  isLoadingGlobalPreference: true,
  isLoadingGlobalConfigs: true,
  currentUserId: null,

  actions: {
    setCurrentUserId: (userId) => {
      if (get().currentUserId === userId) return;
      get().activeConnections.forEach(instance => rejectPendingRequests(instance, 'Connection closed: user changed.'));
      set({ currentUserId: userId, definedHaConfigs: [], activeConnections: new Map(), isLoadingGlobalConfigs: true, isLoadingGlobalPreference: true });
      if (userId) {
        get().actions.loadUserHaConfigsAndPreference();
      } else {
        get().actions.disconnectAllInstances();
        set({ storagePreference: null });
      }
    },

    _resetSingleConnectionState: (configId, retainError = false) => {
      const currentInstance = get().activeConnections.get(configId);
      const instanceName = currentInstance?.activeConnectionDetails?.name || configId;
      rejectPendingRequests(currentInstance, `Connection to ${instanceName} closed before a response was received.`);
      if (currentInstance?.reconnectTimer) {
        clearTimeout(currentInstance.reconnectTimer);
      }
      if (currentInstance?.pingTimer) {
        clearTimeout(currentInstance.pingTimer);
      }
      if (currentInstance?.ws) {
        currentInstance.ws.onopen = null;
        currentInstance.ws.onmessage = null;
        currentInstance.ws.onerror = null;
        currentInstance.ws.onclose = null;
        if (currentInstance.ws.readyState === WebSocket.OPEN || currentInstance.ws.readyState === WebSocket.CONNECTING) {
          currentInstance.ws.close(1000, 'Client requested disconnect');
        }
      }
      set(state => {
        const newActiveConnections = new Map(state.activeConnections);
        const existingState = newActiveConnections.get(configId);

        // FIX: Always try to retain details so widgets don't flash "empty" state during reconnects
        let detailsToRetain = existingState?.activeConnectionDetails;
        if (!detailsToRetain) {
          // Fallback: Try to recover from config if missing in state
          const config = state.definedHaConfigs.find(c => c.id === configId);
          if (config) {
            detailsToRetain = { url: config.url, token: config.token || '', name: config.name, id: config.id };
          }
        }

        newActiveConnections.set(configId, {
          ...initialSingleConnectionState(),
          error: retainError ? existingState?.error || null : null,
          activeConnectionDetails: detailsToRetain || null,
          disconnectCount: existingState?.disconnectCount || 0, // Persist count
          connectionLog: existingState?.connectionLog || [], // Persist log
        });
        return { activeConnections: newActiveConnections };
      });
    },

    reconnectAllAutoConnectInstances: (silent = false) => {
      const { definedHaConfigs, activeConnections, actions } = get();
      if (!silent) {
        console.log('[HA Store] Connect/Reconnect check triggered.');
      }
      definedHaConfigs.forEach(config => {
        if (config.isEnabled && config.attemptAutoconnect) {
          const currentState = activeConnections.get(config.id);
          const isActuallyConnected = currentState?.ws?.readyState === WebSocket.OPEN;
          const isConnecting = currentState?.isConnecting || currentState?.ws?.readyState === WebSocket.CONNECTING;

          if (!currentState || (!isActuallyConnected && !isConnecting)) {
            const reason = `Watchdog (State: ${currentState?.isConnected}, WS: ${currentState?.ws?.readyState})`;
            console.log(`[HA Store] Watchdog/Reconnect: Connecting to ${config.name} (Reason: ${reason}).`);
            actions.connectToInstance(config, reason);
          }
        }
      });
    },

    connectToInstance: (config, reason) => {
      const { activeConnections } = get();
      const instanceState = activeConnections.get(config.id) || initialSingleConnectionState();

      // Fix: Check actual WebSocket state. If store thinks we're connected but socket is dead, allow reconnect.
      const isActuallyConnected = instanceState.ws?.readyState === WebSocket.OPEN;
      const isActuallyConnecting = instanceState.ws?.readyState === WebSocket.CONNECTING;

      if ((instanceState.isConnecting || instanceState.isConnected) && (isActuallyConnected || isActuallyConnecting)) {
        return;
      }

      // Cleanup existing resources synchronously.
      // If we are forcing a reconnect on a socket that isn't cleanly closed, we should count it as a disconnect.
      const currentInstance = instanceState;
      let forcedDisconnect = false;
      if (currentInstance) {
        rejectPendingRequests(currentInstance, `Connection to ${config.name} is being re-established.`);
        if (currentInstance.reconnectTimer) clearTimeout(currentInstance.reconnectTimer);
        if (currentInstance.pingTimer) clearTimeout(currentInstance.pingTimer);
        if (currentInstance.ws) {
          currentInstance.ws.onopen = null;
          currentInstance.ws.onmessage = null;
          currentInstance.ws.onerror = null;
          currentInstance.ws.onclose = null; // Silence the old socket
          if (currentInstance.ws.readyState === WebSocket.OPEN || currentInstance.ws.readyState === WebSocket.CONNECTING) {
            currentInstance.ws.close(1000, 'Reconnecting');
            forcedDisconnect = true; // We killed it
          }
        }
      }

      const connectionDetailsForThisAttempt = { url: config.url, token: config.token || '', name: config.name, id: config.id };

      // Atomic State Update: Reset AND Set to Connecting in one go.
      set(state => {
        const newActive = new Map(state.activeConnections);
        const previousState = state.activeConnections.get(config.id);
        const previousCount = previousState?.disconnectCount || 0;
        const newCount = forcedDisconnect ? previousCount + 1 : previousCount;

        const previousLog = previousState?.connectionLog || [];
        const newLogEntry = { timestamp: new Date().toISOString(), type: 'info', message: reason ? `Connecting... (${reason})` : 'Connecting...' };
        const forcedLogEntry = forcedDisconnect ? { timestamp: new Date().toISOString(), type: 'error', message: 'Forced Reconnect (Watchdog/Retry)' } : null;

        let newLog = [...previousLog];
        if (forcedLogEntry) newLog.push(forcedLogEntry as any);
        newLog.push(newLogEntry as any);
        newLog = newLog.slice(-49);

        // We do NOT use initialSingleConnectionState() directly here for the base because we want to preserve nothing but the basic structure,
        // effectively resetting valid state BUT immediately applying isConnecting=true.
        newActive.set(config.id, {
          ...initialSingleConnectionState(),
          isConnecting: true,
          activeConnectionDetails: connectionDetailsForThisAttempt,
          // We intentionally clear error here as we are starting a fresh attempt
          error: null,
          disconnectCount: newCount,
          connectionLog: newLog
        });
        return { activeConnections: newActive };
      });

      const establishConnection = async (tokenToUse: string | undefined) => {
        if (!config.url || !tokenToUse) {
          const error = 'WebSocket URL and API Token are required for this connection.';
          set(state => { const nc = new Map(state.activeConnections); nc.set(config.id, { ...(nc.get(config.id) || initialSingleConnectionState()), activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false }); return { activeConnections: nc }; });
          return;
        }

        const trimmedUrl = config.url.trim();
        if (!trimmedUrl.startsWith('ws://') && !trimmedUrl.startsWith('wss://')) {
          const error = "Invalid URL format. Must start with 'ws://' or 'wss://'.";
          set(state => { const nc = new Map(state.activeConnections); nc.set(config.id, { ...(nc.get(config.id) || initialSingleConnectionState()), activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false }); return { activeConnections: nc }; });
          return;
        }
        const isPageSecure = typeof window !== 'undefined' && window.location.protocol === 'https:';
        if (isPageSecure && trimmedUrl.startsWith('ws://')) {
          const error = "Cannot connect to insecure WebSocket (ws://) from secure page (https://). Use 'wss://'.";
          set(state => { const nc = new Map(state.activeConnections); nc.set(config.id, { ...(nc.get(config.id) || initialSingleConnectionState()), activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false }); return { activeConnections: nc }; });
          return;
        }

        let finalWsUrl = trimmedUrl;
        try {
          const urlObj = new URL(finalWsUrl);
          if (!urlObj.pathname.endsWith('/api/websocket')) {
            urlObj.pathname = (urlObj.pathname.endsWith('/') ? urlObj.pathname : urlObj.pathname + '/') + 'api/websocket';
            finalWsUrl = urlObj.toString();
          }
        } catch (e) {
          const error = `Invalid WebSocket URL for ${config.name}: ${(e as Error).message}`;
          set(state => { const nc = new Map(state.activeConnections); nc.set(config.id, { ...(nc.get(config.id) || initialSingleConnectionState()), activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false }); return { activeConnections: nc }; });
          return;
        }

        let newWs;
        try {
          newWs = new WebSocket(finalWsUrl);
        } catch (e) {
          const error = `Failed to create WebSocket for ${config.name}: ${(e as Error).message}`;
          console.error(`[${config.id}] WebSocket creation error for URL ${finalWsUrl}:`, e);
          set(state => {
            const nc = new Map(state.activeConnections);
            const cs = nc.get(config.id) || initialSingleConnectionState();
            nc.set(config.id, { ...initialSingleConnectionState(), activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false });
            return { activeConnections: nc };
          });
          return;
        }

        newWs.onopen = () => {
          const authMessage = { type: 'auth', access_token: tokenToUse } as any;
          get().actions.sendMessageToInstance(config.id, authMessage, newWs)
            .catch(err => {
              const error = `Auth send failed for ${config.name}: ${(err as Error).message}`;
              set(state => { const nc = new Map(state.activeConnections); const cs = nc.get(config.id) || initialSingleConnectionState(); nc.set(config.id, { ...cs, activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnecting: false, isConnected: false, ws: null }); return { activeConnections: nc }; });
              newWs.close();
            });
        };

        newWs.onmessage = (event) => {
          const serverMsg = JSON.parse(event.data as string) as ServerMessage;
          get().actions._handleServerMessage(config.id, serverMsg, newWs);
        };

        newWs.onerror = (event) => {
          console.error(`WebSocket error for ${config.name} (URL: ${finalWsUrl}):`, event);
          const error = `Connection to ${config.name} failed. Check URL/network or HA server logs.`;
          set(state => { const nc = new Map(state.activeConnections); const cs = nc.get(config.id) || initialSingleConnectionState(); nc.set(config.id, { ...cs, activeConnectionDetails: connectionDetailsForThisAttempt, error, isConnected: false, isConnecting: false, ws: null }); return { activeConnections: nc }; });
        };

        newWs.onclose = (event) => {
          const currentInstanceState = get().activeConnections.get(config.id);
          if (!currentInstanceState || currentInstanceState.ws !== newWs) {
            return;
          }

          const wasConnectedOrConnecting = currentInstanceState.isConnected || currentInstanceState.isConnecting;
          const existingError = currentInstanceState.error;
          const isManualDisconnect = event.code === 1000;
          const closeError = !isManualDisconnect && !existingError ? `Connection to ${config.name} closed. Code: ${event.code}` : null;

          get().actions._resetSingleConnectionState(config.id, !!(existingError || closeError));

          if (closeError) {
            set(state => {
              const nc = new Map(state.activeConnections);
              const cs = nc.get(config.id) || initialSingleConnectionState();
              nc.set(config.id, {
                ...cs,
                activeConnectionDetails: connectionDetailsForThisAttempt,
                error: closeError,
                disconnectCount: (cs.disconnectCount || 0) + 1,
                connectionLog: [
                  ...(cs.connectionLog || []).slice(-49),
                  { timestamp: new Date().toISOString(), type: 'error', message: closeError }
                ]
              });
              return { activeConnections: nc };
            });
            if (wasConnectedOrConnecting) {
              toast({ title: 'Connection Closed', description: closeError, variant: 'destructive' });
            }
          }

          // Auto-reconnect logic
          if (!isManualDisconnect && config.attemptAutoconnect) {
            // Faster reconnect for abnormal closures (1006) or our own Ping failure (3000)
            const isAbnormal = event.code === 1006 || event.code === 3000;
            const delay = isAbnormal ? 5000 : RECONNECT_INTERVAL_MS;

            console.log(`[HA Store] Connection lost for ${config.name} (Code: ${event.code}), scheduling reconnect in ${delay}ms`);
            const timer = setTimeout(() => {
              console.log(`[HA Store] Attempting auto-reconnect for ${config.name}...`);
              get().actions.connectToInstance(config);
            }, delay);

            set(state => {
              const nc = new Map(state.activeConnections);
              const cs = nc.get(config.id) || initialSingleConnectionState();
              nc.set(config.id, { ...cs, reconnectTimer: timer });
              return { activeConnections: nc };
            });
          }
        };
        set(state => { const nc = new Map(state.activeConnections); const cs = nc.get(config.id) || initialSingleConnectionState(); nc.set(config.id, { ...cs, ws: newWs }); return { activeConnections: nc }; });
      };

      const storagePref = get().storagePreference;
      if (storagePref === 'local') {
        establishConnection(config.token);
      } else {
        auth.currentUser?.getIdToken().then(idToken => {
          if (!idToken) throw new Error("User not authenticated.");
          return fetch(`/api/connections/get-decrypted-token?id=${config.id}&type=ha`, {
            headers: { 'Authorization': `Bearer ${idToken}` }
          });
        }).then(response => {
          if (!response.ok) { return response.json().then(err => { throw new Error(err.error || 'Failed to get token response') }); }
          return response.json();
        }).then(data => {
          if (data.error) throw new Error(data.error);
          // Cache (encrypted at rest) so this device can still reach HA when
          // Dashable's API is unreachable — HA traffic never touches Dashable.
          cacheHaToken(config.id, data.token);
          establishConnection(data.token);
        }).catch(async (error) => {
          // Offline / backend-down fallback: use the encrypted cached token.
          const cached = await getCachedHaToken(config.id).catch(() => null);
          if (cached) {
            console.warn(`[HA] Token API unreachable for ${config.name}; connecting with cached token.`);
            establishConnection(cached);
            return;
          }
          const errorMessage = `Failed to get decrypted token for ${config.name}: ${(error as Error).message}`;
          console.error(errorMessage);
          toast({ title: 'Token Error', description: errorMessage, variant: 'destructive' });
          set(state => { const nc = new Map(state.activeConnections); const cs = nc.get(config.id) || initialSingleConnectionState(); nc.set(config.id, { ...cs, error: errorMessage, isConnecting: false }); return { activeConnections: nc }; });
        });
      }
    },

    disconnectFromInstance: (configId) => {
      const stateBeforeDisconnect = get().activeConnections.get(configId);
      const wasConnectedOrConnecting = stateBeforeDisconnect?.isConnected || stateBeforeDisconnect?.isConnecting;

      get().actions._resetSingleConnectionState(configId);

      const instanceName = stateBeforeDisconnect?.activeConnectionDetails?.name || get().definedHaConfigs.find(c => c.id === configId)?.name || configId;
      if (wasConnectedOrConnecting) {
        toast({ title: 'Disconnected', description: `Manually disconnected from HA instance: ${instanceName}` });
      }
    },

    disconnectAllInstances: () => {
      const { activeConnections } = get();
      let didDisconnectAnything = false;
      activeConnections.forEach((state, configId) => {
        if (state.isConnected || state.isConnecting) {
          didDisconnectAnything = true;
        }
        get().actions._resetSingleConnectionState(configId);
      });
      if (didDisconnectAnything) {
        toast({ title: 'All Disconnected', description: 'Disconnected from all Home Assistant instances.' });
      }
    },

    sendMessageToInstance: (configId: string, messageProps, wsOverride = null) => {
      return new Promise((resolve, reject) => {
        const instanceState = get().activeConnections.get(configId);
        if (!instanceState) {
          const instanceName = get().definedHaConfigs.find(c => c.id === configId)?.name || configId;
          reject(new Error(`No active connection state for ID: ${instanceName} (${configId})`));
          return;
        }

        const { ws, pendingRequests } = instanceState;
        let { messageIdCounter } = instanceState;
        const socketToUse = wsOverride || ws;

        if (socketToUse && socketToUse.readyState === WebSocket.OPEN) {
          let fullMessage: HAMessage;
          let messageIdForRequest: number | undefined = undefined;

          if (messageProps.type !== 'auth') {
            messageIdForRequest = messageIdCounter;
            set(state => {
              const nc = new Map(state.activeConnections);
              const cs = nc.get(configId);
              if (cs) nc.set(configId, { ...cs, messageIdCounter: cs.messageIdCounter + 1 });
              return { activeConnections: nc };
            });
            fullMessage = { ...messageProps, id: messageIdForRequest } as HAMessage;
          } else {
            fullMessage = messageProps as HAAuthMessage;
          }

          try {
            socketToUse.send(JSON.stringify(fullMessage));
          } catch (e) {
            const instanceName = get().activeConnections.get(configId)?.activeConnectionDetails?.name || configId;
            reject(new Error(`Failed to send message to ${instanceName}: ${(e as Error).message}`));
            return;
          }

          if (messageIdForRequest !== undefined) {
            if (messageProps.type === 'call_service' && (messageProps as HACallServiceMessage).return_response) {
              pendingRequests.set(messageIdForRequest, { resolve, reject, type: messageProps.type });
            } else if (messageProps.type !== 'subscribe_events') {
              pendingRequests.set(messageIdForRequest, { resolve, reject, type: messageProps.type });
            } else {
              resolve({ success: true, id: messageIdForRequest });
            }
          } else if (messageProps.type === 'auth') {
            resolve({ success: true });
          }
        } else {
          const instanceName = get().activeConnections.get(configId)?.activeConnectionDetails?.name || configId;
          reject(new Error(`WebSocket for ${instanceName} not connected.`));
        }
      });
    },

    _handleServerMessage: (configId, serverMsg, webSocketInstance) => {
      const instanceState = get().activeConnections.get(configId);
      if (!instanceState) return;

      const { actions } = get();
      const { pendingRequests, activeConnectionDetails } = instanceState;
      const instanceName = activeConnectionDetails?.name || configId;

      if (serverMsg.type === 'auth_ok') {
        set(state => {
          const nc = new Map(state.activeConnections);
          const cs = nc.get(configId);
          if (cs) nc.set(configId, {
            ...cs,
            isConnected: true,
            isConnecting: false,
            error: null,
            connectionLog: [
              ...((cs.connectionLog || []).slice(-49)),
              { timestamp: new Date().toISOString(), type: 'success', message: 'Connected successfully (auth_ok)' }
            ]
          });
          return { activeConnections: nc };
        });
        actions.sendMessageToInstance(configId, { type: 'subscribe_events' }, webSocketInstance).catch(err => console.error(`[${instanceName}] Failed to subscribe_events:`, err));
        actions.sendMessageToInstance(configId, { type: 'get_states' }, webSocketInstance).catch(err => console.error(`[${instanceName}] Failed to get_states:`, err));
        actions._startPingLoop(configId);

      } else if (serverMsg.type === 'auth_invalid') {
        const authFailedMsg = `Auth failed for ${instanceName}: ${serverMsg.message}`;
        set(state => {
          const nc = new Map(state.activeConnections);
          const cs = nc.get(configId);
          if (cs) nc.set(configId, { ...cs, error: authFailedMsg, isConnected: false, isConnecting: false, ws: null });
          return { activeConnections: nc };
        });
        toast({ title: 'Authentication Failed', description: authFailedMsg, variant: 'destructive' });
        webSocketInstance.close();

      } else if (serverMsg.type === 'event') {
        actions._addEventToInstance(configId, serverMsg);
        if (serverMsg.event.event_type === 'state_changed') {
          const eventData = serverMsg.event.data as HAStateChangedEventData;
          const newEntityState = eventData.new_state;
          if (newEntityState) {
            const displayEntity: DisplayEntity = {
              id: newEntityState.entity_id, state: newEntityState.state, attributes: newEntityState.attributes,
              last_updated: newEntityState.last_updated, last_changed: newEntityState.last_changed, domain: newEntityState.entity_id.split('.')[0],
            };
            useEntityStore.getState().updateEntity(configId, newEntityState.entity_id, displayEntity);
          } else {
            useEntityStore.getState().updateEntity(configId, eventData.entity_id, null);
          }
        }
      } else if (serverMsg.type === 'result' || serverMsg.type === 'pong') {
        // What this result answers. Only a get_states result may replace the
        // entity store: registry lists, todo items, history and the like are
        // arrays too, and treating them as states used to wipe every entity's
        // attributes for the connection until its next state_changed event.
        const requestType = pendingRequests.get(serverMsg.id)?.type;
        if (pendingRequests.has(serverMsg.id)) {
          pendingRequests.get(serverMsg.id)!.resolve(serverMsg);
          pendingRequests.delete(serverMsg.id);
          set(state => {
            const nc = new Map(state.activeConnections);
            const cs = nc.get(configId);
            if (cs) nc.set(configId, { ...cs, pendingRequests: new Map(cs.pendingRequests) });
            return { activeConnections: nc };
          });
        }
        const looksLikeStates = (list: unknown[]): list is HAEntityState[] =>
          list.length === 0 || list.every(item => item && typeof item === 'object'
            && typeof (item as HAEntityState).entity_id === 'string'
            && typeof (item as HAEntityState).state === 'string'
            && typeof (item as HAEntityState).attributes === 'object');
        const isStatesResult = serverMsg.type === 'result' && serverMsg.success && Array.isArray(serverMsg.result)
          // Untracked legacy requests (no recorded type) still get through when the payload is unmistakably states.
          && (requestType === 'get_states' || (requestType === undefined && looksLikeStates(serverMsg.result)));
        if (isStatesResult) {
          const initialStates = serverMsg.result as HAEntityState[];
          const newEntitiesForStore: Record<string, DisplayEntity> = {};
          initialStates.forEach(entityState => {
            newEntitiesForStore[entityState.entity_id] = {
              id: entityState.entity_id, state: entityState.state, attributes: entityState.attributes,
              last_updated: entityState.last_updated, last_changed: entityState.last_changed, domain: entityState.entity_id.split('.')[0],
            };
          });
          useEntityStore.getState().setEntitiesForConnection(configId, newEntitiesForStore);
        }
      }
    },
    _addEventToInstance: (configId, event) => set(state => {
      const nc = new Map(state.activeConnections);
      const cs = nc.get(configId);
      if (cs) {
        nc.set(configId, { ...cs, events: [event, ...cs.events.slice(0, 99)] });
        return { activeConnections: nc };
      }
      return {};
    }),

    _startPingLoop: (configId) => {
      const { actions, activeConnections } = get();
      const state = activeConnections.get(configId);
      if (state?.pingTimer) clearTimeout(state.pingTimer);

      const scheduleNextPing = () => {
        const timer = setTimeout(async () => {
          const currentState = get().activeConnections.get(configId);
          if (!currentState || !currentState.isConnected) return;

          try {
            const pingPromise = get().actions.sendMessageToInstance(configId, { type: 'ping' });
            const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Ping timeout')), PING_TIMEOUT_MS));
            await Promise.race([pingPromise, timeoutPromise]);
            scheduleNextPing();
          } catch (err) {
            console.warn(`[HA Store] Ping failed for ${configId}:`, err);
            const currentStateNow = get().activeConnections.get(configId);
            if (currentStateNow?.ws) {
              currentStateNow.ws.close(3000, "Ping Failed");
            }
          }
        }, PING_INTERVAL_MS);

        set(s => {
          const nc = new Map(s.activeConnections);
          const cs = nc.get(configId);
          if (cs) nc.set(configId, { ...cs, pingTimer: timer });
          return { activeConnections: nc };
        });
      };

      scheduleNextPing();
    },
    callServiceOnInstance: async (
      configIdFromCaller: string | null,
      domain: string,
      service: string,
      serviceData?: Record<string, any>,
      target?: HACallServiceMessage['target'],
      returnResponse?: boolean
    ) => {
      const { actions, definedHaConfigs } = get();

      // INTERCEPTION: Handle Local Device Control
      if (configIdFromCaller === 'local-device') {
        if (typeof window !== 'undefined' && window.DashableMobile) {
          // Map Service Calls to Native Bridge
          if (domain === 'media_player' && service === 'volume_set' && serviceData?.volume_level !== undefined) {
            window.DashableMobile.setVolume(serviceData.volume_level);
            return { success: true };
          }
          if (domain === 'light' && service === 'turn_on') {
            // brightness is usually 0-255 in HA service calls for lights
            // But our native bridge expects 0-1 or we handle it.
            // Mobile expects 0-1 for brightness usually.
            // Check serviceData
            let brightness = serviceData?.brightness_pct ? serviceData.brightness_pct / 100 : undefined;
            if (brightness === undefined && serviceData?.brightness !== undefined) {
              brightness = serviceData.brightness / 255;
            }

            if (brightness !== undefined) {
              window.DashableMobile.setBrightness(brightness);
              return { success: true };
            }
          }
          // Fallback or other services
          console.warn('[LocalDevice] Unsupported service call:', domain, service);
          return { success: false, error: 'Unsupported local command' };
        }
        else {
          return Promise.reject(new Error("Local Device Bridge not available. are you in the native app?"));
        }
      }

      // INTERCEPTION: Handle Global Devices Control (remote device control via Firebase)
      if (configIdFromCaller === 'global-devices') {
        console.log('[GlobalDevicesServiceCall] Intercepted service call:', { domain, service, serviceData, target });

        // Extract session ID from entity_id (format: sensor.device_{deviceId}_volume)
        const entityId = target?.entity_id || serviceData?.entity_id;
        if (!entityId) {
          console.error('[GlobalDevicesServiceCall] No entity_id provided');
          return Promise.reject(new Error("No entity_id provided for global-devices service call"));
        }

        // Parse session ID from entity attributes via entityStore
        const { useEntityStore } = await import('@/stores/entityStore');
        const { auth, rtdb } = await import('@/lib/firebase');
        const { ref, update } = await import('firebase/database');

        const entityState = useEntityStore.getState();
        const globalDeviceEntities = entityState.entitiesByConnection.get('global-devices');
        const targetEntity = globalDeviceEntities?.[entityId];
        const sessionId = targetEntity?.attributes?.session_id;

        console.log('[GlobalDevicesServiceCall] Entity lookup:', {
          entityId,
          found: !!targetEntity,
          sessionId,
          entityState: targetEntity?.state,
          availableEntities: globalDeviceEntities ? Object.keys(globalDeviceEntities).length : 0
        });

        if (!sessionId) {
          console.error('[GlobalDevicesServiceCall] No session_id found for entity:', entityId);
          return Promise.reject(new Error(`Could not find session_id for entity ${entityId}`));
        }

        // Get current user for RTDB path
        const currentUser = auth.currentUser;
        if (!currentUser || !rtdb) {
          console.error('[GlobalDevicesServiceCall] User not authenticated or RTDB not available');
          return Promise.reject(new Error("User not authenticated or RTDB not available"));
        }

        const rtdbPath = `users/${currentUser.uid}/globalSessions/${sessionId}`;
        const sessionRef = ref(rtdb, rtdbPath);
        console.log('[GlobalDevicesServiceCall] RTDB path:', rtdbPath);

        // Handle volume/brightness service calls
        if (domain === 'input_number' || domain === 'number') {
          // Generic number/input_number.set_value - determine type from entity ID
          const value = serviceData?.value;
          if (value !== undefined) {
            if (entityId.includes('_volume')) {
              const normalizedValue = value / 100;
              console.log('[GlobalDevicesServiceCall] Setting volume via input_number:', { value, normalizedValue });
              await update(sessionRef, { requestedVolume: { value: normalizedValue, requestId: Date.now() } });
              return { success: true };
            }
            if (entityId.includes('_brightness')) {
              const normalizedValue = value / 100;
              console.log('[GlobalDevicesServiceCall] Setting brightness via input_number:', { value, normalizedValue });
              await update(sessionRef, { requestedBrightness: { value: normalizedValue, requestId: Date.now() } });
              return { success: true };
            }
          }
        }

        // Handle media_player volume
        if (domain === 'media_player' && service === 'volume_set') {
          const volumeLevel = serviceData?.volume_level;
          if (volumeLevel !== undefined) {
            console.log('[GlobalDevicesServiceCall] Setting volume via media_player:', { volumeLevel });
            await update(sessionRef, { requestedVolume: { value: volumeLevel, requestId: Date.now() } });
            // Optimistic update
            useEntityStore.getState().updateEntity('global-devices', entityId, {
              ...targetEntity!,
              state: Math.round(volumeLevel * 100).toString(),
              attributes: { ...targetEntity!.attributes, volume_level: volumeLevel },
            });
            return { success: true };
          }
        }

        // Handle light brightness
        if (domain === 'light' && service === 'turn_on') {
          // brightness_pct is 0-100, need to normalize to 0-1 for mobile app
          let brightness: number | undefined;
          if (serviceData?.brightness_pct !== undefined) {
            brightness = serviceData.brightness_pct / 100; // Convert 0-100 to 0-1
          } else if (serviceData?.brightness !== undefined) {
            brightness = serviceData.brightness / 255; // Convert 0-255 to 0-1
          }
          console.log('[GlobalDevicesServiceCall] Setting brightness via light:', {
            brightness_pct: serviceData?.brightness_pct,
            brightness: serviceData?.brightness,
            normalizedBrightness: brightness
          });
          if (brightness !== undefined) {
            await update(sessionRef, { requestedBrightness: { value: brightness, requestId: Date.now() } });
            console.log('[GlobalDevicesServiceCall] RTDB update sent for brightness:', brightness);
            // Optimistic update
            useEntityStore.getState().updateEntity('global-devices', entityId, {
              ...targetEntity!,
              state: Math.round(brightness * 100).toString(),
              attributes: { ...targetEntity!.attributes, brightness_level: brightness },
            });
            return { success: true };
          }
        }

        console.warn('[GlobalDevicesServiceCall] Unsupported service call:', domain, service, serviceData);
        return { success: false, error: 'Unsupported global device command' };
      }

      let resolvedConfigId: string | null = configIdFromCaller;

      if (resolvedConfigId === null) {
        const primaryEnabledConfig = definedHaConfigs.find(c => c.isPrimary && c.isEnabled);
        if (primaryEnabledConfig) {
          resolvedConfigId = primaryEnabledConfig.id;
        } else {
          const firstEnabledConfig = definedHaConfigs.find(c => c.isEnabled);
          if (firstEnabledConfig) {
            resolvedConfigId = firstEnabledConfig.id;
          }
        }
      }

      if (resolvedConfigId === null) {
        const errorMsg = "No primary/active HA connection available for service call.";
        toast({ title: `Service Call Error`, description: errorMsg, variant: 'destructive' });
        return Promise.reject(new Error(errorMsg));
      }

      const instanceName = get().activeConnections.get(resolvedConfigId)?.activeConnectionDetails?.name || resolvedConfigId;
      const messageProps: Omit<HACallServiceMessage, 'id'> = { type: 'call_service', domain, service };
      if (target) {
        // Virtual media devices: resolve `pair:<id>` targets to the live real
        // entity (via the synthetic entity's source attribute) so ANY widget's
        // service call can target a virtual device without per-widget wiring.
        if (target.entity_id) {
          const connEntities = useEntityStore.getState().entitiesByConnection.get(resolvedConfigId) || {};
          target = { ...target, entity_id: resolveServiceTargetIds(target.entity_id, connEntities) as any };
        }
        messageProps.target = target;
      }
      if (serviceData && Object.keys(serviceData).length > 0) messageProps.service_data = serviceData;
      if (target?.entity_id && messageProps.service_data?.entity_id) delete messageProps.service_data.entity_id;
      if (returnResponse) (messageProps as HACallServiceMessage).return_response = true;

      try {
        const response = await actions.sendMessageToInstance(resolvedConfigId, messageProps) as ServerResultMessage;
        if (response && response.success) return response.result;
        else if (response && !response.success) {
          toast({ title: `Service Call Failed (${instanceName})`, description: response.error?.message || 'Unknown error', variant: 'destructive' });
          return Promise.reject(response.error?.message || 'Unknown error');
        }
        toast({ title: `Service Call Error (${instanceName})`, description: 'No response from server.', variant: 'destructive' });
        return Promise.reject('No response from server.');
      } catch (err) {
        // Fix: Detect disconnection error and trigger auto-reconnect
        const currentState = get().activeConnections.get(resolvedConfigId);
        const isActuallyConnected = currentState?.ws?.readyState === WebSocket.OPEN;

        if (!isActuallyConnected) {
          console.warn(`[HA Store] Service call failed due to disconnected socket for ${instanceName}. Attempting auto-reconnect.`);
          const config = definedHaConfigs.find(c => c.id === resolvedConfigId);
          if (config && config.attemptAutoconnect) {
            actions.connectToInstance(config);
          }
          toast({ title: `Connection Lost (${instanceName})`, description: 'Attempting to reconnect...', variant: 'default' });
        } else {
          toast({ title: `Service Call Error (${instanceName})`, description: (err as Error).message, variant: 'destructive' });
        }
        return Promise.reject(err);
      }
    },

    signPathForInstance: async (configId: string, path: string, expires: number = 30): Promise<string> => {
      const { actions } = get();
      const instanceName = get().definedHaConfigs.find(c => c.id === configId)?.name || configId;
      try {
        const messageProps: Omit<HASignPathMessage, 'id'> = {
          type: 'auth/sign_path',
          path,
          expires,
        };
        const response = await actions.sendMessageToInstance(configId, messageProps) as ServerResultMessage;
        if (response && response.success && response.result?.path) {
          return response.result.path;
        } else {
          const errorMsg = response?.error?.message || 'Failed to get a valid signed path from Home Assistant.';
          throw new Error(errorMsg);
        }
      } catch (err) {
        console.error(`[HA Store] Error signing path for instance ${instanceName}:`, err);
        throw err;
      }
    },

    fetchServicesForInstance: async (configId) => {
      const { actions, activeConnections } = get();
      const instanceState = activeConnections.get(configId);
      if (!instanceState || !instanceState.isConnected) {
        console.warn(`[HA Store] Cannot fetch services for ${configId}, not connected.`);
        return null;
      }
      try {
        const response = await actions.sendMessageToInstance(configId, { type: 'get_services' }) as ServerResultMessage;
        if (response && response.success) {
          return response.result;
        }
        return null;
      } catch (err) {
        console.error(`Error fetching services for instance ${configId}:`, err);
        return null;
      }
    },

    fetchCalendarsForInstance: async (configId) => {
      const { definedHaConfigs } = get();
      const config = definedHaConfigs.find(c => c.id === configId);

      if (!config) {
        console.warn(`[haConnectionStore] Config not found for ${configId} to fetch calendars.`);
        return;
      }

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Authentication token not available.");
      const decryptedToken = await fetch(`/api/connections/get-decrypted-token?id=${config.id}&type=ha`, { headers: { 'Authorization': `Bearer ${idToken}` } }).then(res => res.json()).then(data => data.token);

      if (!decryptedToken) {
        console.warn(`[haConnectionStore] Could not get decrypted token for ${configId}`);
        return;
      }

      const baseUrl = getHttpBaseUrlFromConfig(config);
      if (!baseUrl) {
        console.warn(`[haConnectionStore] Could not derive base HTTP URL for ${configId}`);
        return;
      }

      const apiUrl = `${baseUrl}/api/calendars`;
      try {
        const response = await fetch(apiUrl, {
          headers: {
            'Authorization': `Bearer ${decryptedToken}`,
            'Content-Type': 'application/json',
          },
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Failed to fetch calendars (${response.status}): ${errorText}`);
        }

        const calendars: HACalendar[] = await response.json();

        set(state => {
          const nc = new Map(state.activeConnections);
          const cs = nc.get(configId) || initialSingleConnectionState();
          nc.set(configId, { ...cs, calendars });
          return { activeConnections: nc };
        });

      } catch (error) {
        console.error(`Error fetching calendars via REST for instance ${configId}:`, error);
        let errorMsg = (error as Error).message;
        if (errorMsg === 'Failed to fetch') {
          errorMsg = 'Network error or CORS issue. Check HA "cors_allowed_origins" and network connection.';
        }
        toast({ title: "Calendar Fetch Error", description: errorMsg, variant: "destructive" });
      }
    },

    fetchCalendarEventsForInstance: async (configId, calendarEntityId, start, end) => {
      const { definedHaConfigs } = get();
      const config = definedHaConfigs.find(c => c.id === configId);
      if (!config) {
        console.warn(`[haConnectionStore] Config not found for ${configId} to fetch calendar events.`);
        return;
      }

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Authentication token not available.");

      // Fetch via our server-side proxy: HA's REST API from the browser is
      // subject to HA's CORS config (which broke these widgets); the server
      // has no such constraint, and the decrypted HA token never reaches
      // the browser for this path.
      const startISO = start.toISOString();
      const endISO = end.toISOString();
      const apiUrl = `/api/ha/calendar-events?configId=${encodeURIComponent(config.id)}&entityId=${encodeURIComponent(calendarEntityId)}&start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`;

      try {
        const response = await fetch(apiUrl, {
          headers: { 'Authorization': `Bearer ${idToken}` },
        });

        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || `Failed to fetch calendar events for ${calendarEntityId} (${response.status})`);
        }

        const events: HACalendarEvent[] = (await response.json()).events;

        set(state => {
          const nc = new Map(state.activeConnections);
          const cs = nc.get(configId) || initialSingleConnectionState();
          const newEventMap = new Map(cs.calendarEvents);
          newEventMap.set(calendarEntityId, events);
          nc.set(configId, { ...cs, calendarEvents: newEventMap });
          return { activeConnections: nc };
        });

      } catch (error) {
        console.error(`Error fetching calendar events via REST for instance ${configId}, entity ${calendarEntityId}:`, error);
        toast({ title: "Calendar Events Fetch Error", description: (error as Error).message, variant: "destructive" });
      }
    },

    loadUserHaConfigsAndPreference: async () => {
      const userId = get().currentUserId;
      if (!userId) {
        set({ isLoadingGlobalPreference: false, isLoadingGlobalConfigs: false, storagePreference: null, definedHaConfigs: [] });
        return;
      }
      set({ isLoadingGlobalPreference: true, isLoadingGlobalConfigs: true });
      try {
        const prefDocRef = doc(db, "users", userId, USER_PREFERENCES_COLLECTION_NAME, USER_PREFERENCES_DOC_ID);
        const prefSnap = await getDoc(prefDocRef);

        let currentPref: HAStoragePreference = 'cloud';
        if (prefSnap.exists()) {
          const data = prefSnap.data();
          if (data?.haStoragePreference) {
            currentPref = data.haStoragePreference;
          }
        }

        set({ storagePreference: currentPref, isLoadingGlobalPreference: false });

        let haConfigs: HAConnectionConfig[] = [];

        if (currentPref === 'cloud') {
          const idToken = await auth.currentUser?.getIdToken();
          if (!idToken) throw new Error("Authentication token not available.");

          const response = await fetch('/api/connections/get-configs', {
            headers: { 'Authorization': `Bearer ${idToken}` }
          });
          const data = await response.json();

          if (!response.ok) throw new Error(data.error || "Failed to fetch configurations.");
          haConfigs = data.haConfigs || [];
        } else {
          // Stored encrypted at rest (secureGetItem transparently migrates
          // pre-encryption plaintext values on first read).
          const localHaStr = await secureGetItem(LOCAL_STORAGE_HA_CONFIGS_KEY);
          if (localHaStr) { try { haConfigs = JSON.parse(localHaStr); } catch (e) { console.error("Error parsing local HA configs:", e); } }
        }

        set({ definedHaConfigs: haConfigs });

        // Autoconnect logic for HA
        haConfigs.filter(c => c.isEnabled && c.attemptAutoconnect).forEach(c => get().actions.connectToInstance(c));

      } catch (err) {
        console.error("Error loading HA configs/preference:", err);
        toast({ title: 'Load Error', description: `Could not load settings: ${(err as Error).message}`, variant: 'destructive' });
        set({ definedHaConfigs: [], storagePreference: 'cloud' });
      } finally {
        set({ isLoadingGlobalConfigs: false, isLoadingGlobalPreference: false });
      }
    },

    _setIsSavingPreference: (isSaving: boolean) => { },

    saveUserHaConfigsAndPreference: async (configs, preference) => {
      const userId = get().currentUserId;
      if (!userId) { toast({ title: "Error", description: "User not logged in.", variant: "destructive" }); return; }

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) { toast({ title: 'Auth Error', description: 'Could not get user token for secure save.', variant: 'destructive' }); return; }

      try {
        if (preference === 'cloud') {
          const response = await fetch('/api/connections/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${idToken}` },
            body: JSON.stringify({ haConfigs: configs, preference }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Failed to save configuration via API');

          if (typeof window !== 'undefined') {
            localStorage.removeItem(LOCAL_STORAGE_HA_CONFIGS_KEY);
          }
        } else {
          if (typeof window !== 'undefined') {
            await secureSetItem(LOCAL_STORAGE_HA_CONFIGS_KEY, JSON.stringify(configs));
          }
          const prefDocRef = doc(db, "users", userId, USER_PREFERENCES_COLLECTION_NAME, USER_PREFERENCES_DOC_ID);
          await setDoc(prefDocRef, { haStoragePreference: preference, updatedAt: serverTimestamp() }, { merge: true });
        }

        set({ definedHaConfigs: configs, storagePreference: preference });

        get().actions.disconnectAllInstances();
        configs.filter(c => c.isEnabled && c.attemptAutoconnect).forEach(c => get().actions.connectToInstance(c));

      } catch (error) {
        console.error("[HA Store] Error saving user configs and preference:", error);
        toast({ title: "Save Failed", description: (error as Error).message, variant: "destructive" });
      }
    },

    clearUserHaConfigsAndPreference: async () => {
      const userId = get().currentUserId;
      if (!userId) {
        toast({ title: "Error", description: "User not logged in.", variant: "destructive" });
        return;
      }
      const haConfigsDocRef = doc(db, "users", userId, HA_CONFIGS_COLLECTION_NAME, HA_CONFIGS_DOC_ID);
      try { await deleteDoc(haConfigsDocRef); } catch (e) { }
      if (typeof window !== 'undefined') {
        try { localStorage.removeItem(LOCAL_STORAGE_HA_CONFIGS_KEY); } catch (e) { }
      }

      const prefDocRef = doc(db, "users", userId, USER_PREFERENCES_COLLECTION_NAME, USER_PREFERENCES_DOC_ID);
      await setDoc(prefDocRef, { haStoragePreference: 'cloud', updatedAt: serverTimestamp() }, { merge: true });
      set({ storagePreference: 'cloud', definedHaConfigs: [] });
      get().actions.disconnectAllInstances();
    },

    addHaConfig: async (newConfigData) => {
      const newId = uuidv4();
      const currentConfigs = get().definedHaConfigs;
      const isFirstConfig = currentConfigs.length === 0;
      let configWithId: HAConnectionConfig = {
        ...newConfigData,
        id: newId,
        isPrimary: isFirstConfig || !currentConfigs.some(c => c.isPrimary),
      };

      if (configWithId.isPrimary) {
        const updatedConfigs = currentConfigs.map(c => ({ ...c, isPrimary: false }));
        await get().actions.saveUserHaConfigsAndPreference([...updatedConfigs, configWithId], get().storagePreference || 'cloud');
      } else {
        await get().actions.saveUserHaConfigsAndPreference([...currentConfigs, configWithId], get().storagePreference || 'cloud');
      }
      return configWithId;
    },
    updateHaConfig: async (updatedConfig) => {
      let newConfigs = get().definedHaConfigs.map(c => c.id === updatedConfig.id ? updatedConfig : c);
      if (updatedConfig.isPrimary) {
        newConfigs = newConfigs.map(c => c.id === updatedConfig.id ? c : { ...c, isPrimary: false });
      }
      await get().actions.saveUserHaConfigsAndPreference(newConfigs, get().storagePreference || 'cloud');
    },
    removeHaConfig: async (configIdToRemove) => {
      const currentConfigs = get().definedHaConfigs;
      const newConfigs = currentConfigs.filter(c => c.id !== configIdToRemove);

      if (currentConfigs.find(c => c.id === configIdToRemove)?.isPrimary && newConfigs.length > 0 && !newConfigs.some(c => c.isPrimary)) {
        newConfigs[0].isPrimary = true;
      }
      await get().actions.saveUserHaConfigsAndPreference(newConfigs, get().storagePreference || 'cloud');
      get().actions.disconnectFromInstance(configIdToRemove);
    },
    setPrimaryHaConfig: async (configIdToMakePrimary) => {
      const newConfigs = get().definedHaConfigs.map(c => ({
        ...c,
        isPrimary: c.id === configIdToMakePrimary
      }));
      await get().actions.saveUserHaConfigsAndPreference(newConfigs, get().storagePreference || 'cloud');
    }
  },
}));

if (typeof window !== 'undefined') {
  import('@/lib/firebase').then(firebaseModule => {
    if (firebaseModule.auth) {
      firebaseModule.auth.onAuthStateChanged(user => {
        const storeUserId = useHaConnectionStore.getState().currentUserId;
        if (user?.uid !== storeUserId) {
          useHaConnectionStore.getState().actions.setCurrentUserId(user?.uid || null);
        }
      });
    } else {
      console.warn('[haConnectionStore] Firebase auth object not available for onAuthStateChanged listener.');
    }
  }).catch(err => {
    console.error('[haConnectionStore] Error dynamically importing firebase.ts for auth listener:', err);
  });
}
