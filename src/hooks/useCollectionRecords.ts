'use client';

import { useMemo } from 'react';
import type { CollectionConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useDashboardStore } from '@/stores/dashboardStore';
import { collectionSourceLoops, extractCollection, processCollection, type CollectionRecord, type ExtractResult } from '@/lib/collection';

export interface CollectionRecordsResult {
  connectionId: string | undefined;
  entity: DisplayEntity | undefined;
  extracted: ExtractResult;
  /** After filter / sort / limit / index. */
  records: CollectionRecord[];
}

/** The records a collection config resolves to right now. Re-computes only
 * when the source entity object changes (HA replaces it on every
 * state_changed, attribute-only updates included) or the config changes. */
export function useCollectionRecords(config: CollectionConfig | undefined, haConnectionId?: string, widgetId?: string): CollectionRecordsResult {
  const { activeConnectionDetails } = useHomeAssistant();
  const connectionId = haConnectionId || activeConnectionDetails?.id;
  const entityId = config?.source?.entityId;
  // A collection pointed at its own records has no source (see collectionSourceLoops).
  const loops = useDashboardStore(s => !!widgetId && collectionSourceLoops(widgetId, entityId, id => (
    s.dashboardConfig?.widgets.find(w => w.id === id)?.collectionConfig?.source?.entityId
    ?? (s.editingCollection?.widgetId === id ? s.editingCollection.config.source?.entityId : undefined)
  )));
  const entity = useEntityStore(s => (connectionId && entityId && !loops) ? s.entitiesByConnection.get(connectionId)?.[entityId] : undefined);
  const attributePath = config?.source?.attributePath;
  const parseJson = config?.source?.parseJson;
  const transform = config?.transform;
  return useMemo(() => {
    const extracted: ExtractResult = loops ? { records: [], reason: 'loop' } : extractCollection(entity, attributePath, { parseJson });
    const records = processCollection(extracted.records, transform);
    return { connectionId, entity, extracted, records };
  }, [connectionId, entity, attributePath, parseJson, transform, loops]);
}
