
import { create } from 'zustand';
import type { DisplayEntity } from '@/types/home-assistant';

/** Entities Dashable publishes itself (virtual media devices, collection
 * records). A full-state refresh from HA never carries them, so they are kept
 * across one; without this every HA state change in the panel dropped them
 * for a render and the widgets bound to them (collection images) flickered. */
export const SYNTHETIC_ENTITY_PREFIXES = ['pair:', 'collection:'] as const;
export const isSyntheticEntityId = (id: string): boolean => SYNTHETIC_ENTITY_PREFIXES.some(p => id.startsWith(p));

interface EntityState {
  entitiesByConnection: Map<string, Record<string, DisplayEntity>>; // Keyed by connectionId

  setEntitiesForConnection: (connectionId: string, entities: Record<string, DisplayEntity>) => void;
  updateEntity: (connectionId: string, entityId: string, newEntityState: DisplayEntity | null) => void;
  clearEntitiesForConnection: (connectionId: string) => void;

  clearAllEntities: () => void;

  // Label Support
  labelsByConnection: Map<string, Record<string, string[]>>; // connectionId -> label -> entityIds[]
  refreshHaLabels: (connectionId: string) => Promise<void>;

  // Area Support
  areasByConnection: Map<string, Record<string, { name: string; entities: string[] }>>; // connectionId -> areaId -> { name, entities }
  refreshHaAreas: (connectionId: string) => Promise<void>;
}

export const useEntityStore = create<EntityState>((set, get) => ({
  entitiesByConnection: new Map(),
  labelsByConnection: new Map(),
  areasByConnection: new Map(),

  setEntitiesForConnection: (connectionId, newEntities) => set((state) => {
    const newMap = new Map(state.entitiesByConnection);
    // Preserve the synthetic entities (`pair:<id>` from VirtualDeviceEntitySync,
    // `collection:<id>:…` from CollectionEntitySync) across full-state
    // refreshes, which otherwise replace the whole record and drop them.
    const prev = state.entitiesByConnection.get(connectionId);
    let merged = newEntities;
    if (prev) {
      for (const id of Object.keys(prev)) {
        if (isSyntheticEntityId(id) && !(id in newEntities)) {
          if (merged === newEntities) merged = { ...newEntities };
          merged[id] = prev[id];
        }
      }
    }
    newMap.set(connectionId, merged);
    return { entitiesByConnection: newMap };
  }),

  updateEntity: (connectionId, entityId, newEntityState) => set((state) => {
    const newMap = new Map(state.entitiesByConnection);
    const currentConnectionEntities = newMap.get(connectionId) || {};
    const updatedConnectionEntities = { ...currentConnectionEntities };

    if (newEntityState) {
      updatedConnectionEntities[entityId] = newEntityState;
    } else {
      delete updatedConnectionEntities[entityId];
    }
    newMap.set(connectionId, updatedConnectionEntities);
    return { entitiesByConnection: newMap };
  }),

  clearEntitiesForConnection: (connectionId) => set(state => {
    const newMap = new Map(state.entitiesByConnection);
    newMap.delete(connectionId);
    return { entitiesByConnection: newMap };
  }),

  clearAllEntities: () => set({ entitiesByConnection: new Map(), labelsByConnection: new Map(), areasByConnection: new Map() }),

  refreshHaLabels: async (connectionId: string) => {
    // We need to dynamically import haConnectionStore to avoid circular dependencies if it imported entityStore (which it does)
    // However, entityStore does not verify import haConnectionStore at top level.
    // Ideally, we move API calls to a service layer or keep them in haConnectionStore, but for now we'll fetch directly here using the token logic replicated or accessed via store.

    // Better approach: Access the token from haConnectionStore
    const { useHaConnectionStore } = await import('./haConnectionStore');
    const { definedHaConfigs, storagePreference } = useHaConnectionStore.getState();
    const config = definedHaConfigs.find(c => c.id === connectionId);

    if (!config) {
      console.warn(`[EntityStore] Config not found for ${connectionId} to fetch labels.`);
      return;
    }

    // Local mode keeps the token on-device; cloud mode fetches from the API
    // with an encrypted-cache fallback so this works offline too.
    let decryptedToken: string | null = null;
    if (storagePreference === 'local' && config.token) {
      decryptedToken = config.token;
    } else {
      const { auth } = await import('@/lib/firebase');
      const { fetchCloudHaTokenWithCache } = await import('@/lib/haTokenCache');
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      decryptedToken = await fetchCloudHaTokenWithCache(config.id, idToken || null);
    }

    if (!decryptedToken) {
      console.warn(`[EntityStore] Could not get decrypted token for ${connectionId}`);
      return;
    }

    let baseUrl = config.url;
    if (baseUrl.startsWith('ws://')) baseUrl = baseUrl.replace('ws://', 'http://');
    else if (baseUrl.startsWith('wss://')) baseUrl = baseUrl.replace('wss://', 'https://');
    if (baseUrl.endsWith('/api/websocket')) baseUrl = baseUrl.substring(0, baseUrl.length - '/api/websocket'.length);
    if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);

    const apiUrl = `${baseUrl}/api/template`;
    const template = `
      {
        "labels": {
          {% for l in labels() %}
          {{ l | to_json }}: {{ label_entities(l) | default([]) | to_json }}{{ "," if not loop.last }}
          {% endfor %}
        }
      }
    `;

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${decryptedToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ template }),
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch labels: ${response.statusText}`);
      }

      const result = await response.json();
      // result is the rendered template string, which we need to parse as JSON
      // But /api/template returns the rendered string effectively as the body? No, it returns a string in the response?
      // Actually /api/template returns a string (the rendered template).
      // Since our template outputs JSON structure, we can parse it.

      const parsedData = typeof result === 'string' ? JSON.parse(result) : result;
      // Sometimes it might perform automatic JSON parsing if the content-type is json, but typically for template it's text/plain.
      // Let's try to parse the rendered string if it's not already an object.

      const labelsData = parsedData.labels || {};

      set(state => {
        const newMap = new Map(state.labelsByConnection);
        newMap.set(connectionId, labelsData);
        return { labelsByConnection: newMap };
      });

    } catch (error) {
      console.error(`[EntityStore] Error fetching labels for ${connectionId}:`, error);
    }
  },

  refreshHaAreas: async (connectionId: string) => {
    const { useHaConnectionStore } = await import('./haConnectionStore');
    const { definedHaConfigs, storagePreference } = useHaConnectionStore.getState();
    const config = definedHaConfigs.find(c => c.id === connectionId);

    if (!config) {
      console.warn(`[EntityStore] Config not found for ${connectionId} to fetch areas.`);
      return;
    }

    try {
      // Local mode keeps the token on-device; cloud mode fetches from the API
      // with an encrypted-cache fallback so this works offline too.
      let decryptedToken: string | null = null;
      if (storagePreference === 'local' && config.token) {
        decryptedToken = config.token;
      } else {
        const { auth } = await import('@/lib/firebase');
        const { fetchCloudHaTokenWithCache } = await import('@/lib/haTokenCache');
        const idToken = await auth.currentUser?.getIdToken().catch(() => null);
        decryptedToken = await fetchCloudHaTokenWithCache(config.id, idToken || null);
      }

      if (!decryptedToken) {
        console.warn(`[EntityStore] Could not get decrypted token for ${connectionId}`);
        return;
      }

      let baseUrl = config.url;
      if (baseUrl.startsWith('ws://')) baseUrl = baseUrl.replace('ws://', 'http://');
      else if (baseUrl.startsWith('wss://')) baseUrl = baseUrl.replace('wss://', 'https://');
      if (baseUrl.endsWith('/api/websocket')) baseUrl = baseUrl.substring(0, baseUrl.length - '/api/websocket'.length);
      if (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);

      const apiUrl = `${baseUrl}/api/template`;
      const template = `
        {
          "areas": {
            {% for a in areas() %}
            {{ a | to_json }}: {
              "name": {{ area_name(a) | default(a) | to_json }},
              "entities": {{ area_entities(a) | default([]) | to_json }}
            }{{ "," if not loop.last }}
            {% endfor %}
          }
        }
      `;

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${decryptedToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ template }),
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch areas: ${response.statusText}`);
      }

      const result = await response.json();
      const parsedData = typeof result === 'string' ? JSON.parse(result) : result;
      const areasData = parsedData.areas || {};

      set(state => {
        const newMap = new Map(state.areasByConnection);
        newMap.set(connectionId, areasData);
        return { areasByConnection: newMap };
      });
    } catch (error) {
      console.error(`[EntityStore] Error fetching areas for ${connectionId}:`, error);
    }
  },
}));
