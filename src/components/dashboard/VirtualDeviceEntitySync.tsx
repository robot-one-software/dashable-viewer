'use client';

// Headless: materializes each virtual media device (MediaDevicePair) as a
// synthetic `pair:<id>` media_player entity inside the entity store, mirroring
// whichever real side is live. This is what makes virtual devices first-class
// everywhere — every picker that lists entities and every widget runtime that
// does entities[widget.entityId] (gauges, buttons, conditional styling,
// transforms, …) works without per-widget wiring. Service calls targeting
// `pair:<id>` are resolved centrally via PAIR_SOURCE_ATTR.
//
// Mounted by all three canvases (editor, kiosk, panel viewer) next to their
// configurePairs effects.

import { useEffect } from 'react';
import { useEntityStore } from '@/stores/entityStore';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { buildPairEntity, PAIR_SOURCE_ATTR } from '@/lib/mediaDevicePairs';

export const VirtualDeviceEntitySync: React.FC = () => {
  const pairs = useMediaPairsStore(s => s.pairs);
  const entitiesByConnection = useEntityStore(s => s.entitiesByConnection);

  useEffect(() => {
    const { updateEntity } = useEntityStore.getState();
    const pairIds = new Set(pairs.map(p => `pair:${p.id}`));

    entitiesByConnection.forEach((entities, connId) => {
      // Upsert a synthetic entity per pair whose live side exists on this connection.
      for (const pair of pairs) {
        const synthetic = buildPairEntity(pair, entities);
        const key = `pair:${pair.id}`;
        const existing = entities[key];
        if (!synthetic) {
          if (existing) updateEntity(connId, key, null);
          continue;
        }
        // Converge: only write when the mirrored source/state/name changed,
        // so the store update doesn't re-trigger this effect indefinitely.
        if (
          existing &&
          existing.state === synthetic.state &&
          existing.last_updated === synthetic.last_updated &&
          existing.attributes?.[PAIR_SOURCE_ATTR] === synthetic.attributes[PAIR_SOURCE_ATTR] &&
          existing.attributes?.friendly_name === synthetic.attributes.friendly_name
        ) continue;
        updateEntity(connId, key, synthetic);
      }
      // Remove synthetic entities whose pair was deleted.
      for (const id of Object.keys(entities)) {
        if (id.startsWith('pair:') && !pairIds.has(id)) updateEntity(connId, id, null);
      }
    });
  }, [pairs, entitiesByConnection]);

  return null;
};
