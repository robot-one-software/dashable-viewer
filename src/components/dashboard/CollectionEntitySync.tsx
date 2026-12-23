'use client';

// Headless: publishes every collection widget's records as synthetic entities
// in the entity store — `collection:<widgetId>:record` (the design-time
// "Current record" the template binds to) and `collection:<widgetId>:<n>` (one
// per record, read by the template's clones). Like VirtualDeviceEntitySync,
// this is what makes a record first-class for every picker, widget runtime and
// condition without per-widget wiring.
//
// Mounted by the three canvases (editor, kiosk, panel viewer). In the group
// editor the store holds a mock config without the container, so the source
// also comes from the store's `editingCollection` context, and the "Current
// record" mirrors `collectionPreviewIndex` there. In live mode it mirrors the
// record the container is showing (`collectionLiveIndex`).

import { useEffect, useRef } from 'react';
import type { CollectionConfig, WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import {
  buildRecordEntity,
  extractCollection,
  processCollection,
  parseCollectionEntityId,
  collectionSourceLoops,
  recordEntityId,
  COLLECTION_ENTITY_PREFIX,
  type RecordEntity,
} from '@/lib/collection';

interface CollectionSource {
  id: string;
  haConnectionId?: string;
  config: CollectionConfig;
}

interface CacheEntry {
  source: DisplayEntity | undefined;
  config: CollectionConfig;
  previewIndex: number;
  count: number;
}

const sameEntity = (a: DisplayEntity | undefined, b: RecordEntity): boolean =>
  !!a && a.state === b.state && a.last_updated === b.last_updated && JSON.stringify(a.attributes) === JSON.stringify(b.attributes);

interface CollectionEntitySyncProps {
  /** The dashboard's widgets when the canvas does not run on the dashboard
   * store (the HA panel viewer, the kiosk); the editor reads the store. */
  widgets?: WidgetConfig[];
}

export const CollectionEntitySync: React.FC<CollectionEntitySyncProps> = ({ widgets: widgetsProp }) => {
  const storeWidgets = useDashboardStore(s => s.dashboardConfig?.widgets);
  const widgets = widgetsProp ?? storeWidgets;
  const editingCollection = useDashboardStore(s => s.editingCollection);
  const previewIndex = useDashboardStore(s => s.collectionPreviewIndex);
  const liveIndex = useDashboardStore(s => s.collectionLiveIndex);
  // The group editor swaps the store config for a mock without the
  // dashboard's containers; never treat that as "the collections are gone".
  const isMockConfig = useDashboardStore(s => s.dashboardConfig?.id === 'universal-editor-mock');
  const entitiesByConnection = useEntityStore(s => s.entitiesByConnection);
  const { activeConnectionDetails } = useHomeAssistant();
  const activeConnId = activeConnectionDetails?.id;
  const cacheRef = useRef(new Map<string, CacheEntry>());

  useEffect(() => {
    const { updateEntity } = useEntityStore.getState();

    const sources: CollectionSource[] = [];
    (widgets || []).forEach((w: WidgetConfig) => {
      if (w.type === 'collection-widget') sources.push({ id: w.id, haConnectionId: w.haConnectionId, config: w.collectionConfig || { source: {} } });
    });
    if (editingCollection && !sources.some(s => s.id === editingCollection.widgetId)) {
      sources.push({ id: editingCollection.widgetId, haConnectionId: editingCollection.haConnectionId, config: editingCollection.config });
    }

    const sourceById = new Map(sources.map(s => [s.id, s.config.source.entityId]));
    const sourceOf = (id: string) => sourceById.get(id);

    // connection id → widget id → record count published there
    const published = new Map<string, Map<string, number>>();

    for (const src of sources) {
      const connId = src.haConnectionId || activeConnId;
      if (!connId) continue;
      const entities = entitiesByConnection.get(connId);
      if (!entities) continue;
      // A collection pointed at its own records (the picker lists them under
      // the source's name) would rebuild itself from what it just published,
      // without end. It gets no source instead.
      const loops = collectionSourceLoops(src.id, src.config.source.entityId, sourceOf);
      const sourceEntity = !loops && src.config.source.entityId ? entities[src.config.source.entityId] : undefined;
      const isEditing = editingCollection?.widgetId === src.id;
      const wantPreview = isEditing ? previewIndex : (liveIndex.get(src.id) ?? 0);

      const cached = cacheRef.current.get(src.id);
      const recordPublished = !!entities[recordEntityId(src.id)];
      let count: number;
      if (cached && cached.source === sourceEntity && cached.config === src.config && cached.previewIndex === wantPreview && recordPublished) {
        // Nothing this collection derives from has changed and the store
        // still carries its entities: skip the work entirely.
        count = cached.count;
      } else {
        const extracted = extractCollection(sourceEntity, src.config.source.attributePath, { parseJson: src.config.source.parseJson });
        const records = processCollection(extracted.records, src.config.transform);
        count = records.length;
        const preview = Math.min(wantPreview, Math.max(0, count - 1));
        const sourceName = (sourceEntity?.attributes?.friendly_name as string | undefined) || (loops ? undefined : src.config.source.entityId) || 'Collection';
        const base = { count, stateField: src.config.source.stateField, idField: src.config.source.idField, sourceName, lastUpdated: sourceEntity?.last_updated };
        const upsert = (e: RecordEntity) => {
          if (sameEntity(entities[e.id], e)) return;
          updateEntity(connId, e.id, e as DisplayEntity);
        };
        upsert(buildRecordEntity(src.id, 'record', records[preview] ?? null, { ...base, index: preview }));
        records.forEach((r, i) => upsert(buildRecordEntity(src.id, i, r, { ...base, index: i })));
        cacheRef.current.set(src.id, { source: sourceEntity, config: src.config, previewIndex: wantPreview, count });
      }
      let perConn = published.get(connId);
      if (!perConn) { perConn = new Map(); published.set(connId, perConn); }
      perConn.set(src.id, count);
    }

    // Remove entities of collections that are gone, and instances past the
    // current record count.
    if (isMockConfig) return;
    entitiesByConnection.forEach((entities, connId) => {
      const perConn = published.get(connId);
      for (const id of Object.keys(entities)) {
        if (!id.startsWith(COLLECTION_ENTITY_PREFIX)) continue;
        const parsed = parseCollectionEntityId(id);
        if (!parsed) continue;
        const count = perConn?.get(parsed.widgetId);
        if (count === undefined) {
          updateEntity(connId, id, null);
          cacheRef.current.delete(parsed.widgetId);
        } else if (parsed.index !== 'record' && parsed.index >= count) {
          updateEntity(connId, id, null);
        }
      }
    });
  }, [widgets, editingCollection, previewIndex, liveIndex, entitiesByConnection, activeConnId, isMockConfig]);

  return null;
};
