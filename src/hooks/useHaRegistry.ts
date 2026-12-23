'use client';

import { useEffect, useState } from 'react';
import { useHaConnectionStore } from '@/stores/haConnectionStore';

export interface HaRegistry {
  areas: Array<{ id: string; name: string }>;
  labels: Array<{ id: string; name: string }>;
  /** entity id → area id (its own, or its device's). */
  entityAreas: Record<string, string>;
  /** entity id → label ids (its own plus its device's). */
  entityLabels: Record<string, string[]>;
  /** entity id → the integration that provides it ("uptime_kuma", "unifi"…). */
  entityPlatforms: Record<string, string>;
  /** entity id → the device it belongs to. */
  entityDevices: Record<string, string>;
  /** entity id → what the integration calls this entity ("status", "response_time"…). */
  entityKinds: Record<string, string>;
  /** Entities hidden in Home Assistant. */
  hiddenEntities: Record<string, true>;
  /** device id → its name (the user's own name for it first). */
  deviceNames: Record<string, string>;
  /** device id → the device it is reached through (a hub, a bridge). */
  deviceVia: Record<string, string>;
  /** A network address, lower case with colons → the device that has it. */
  deviceMacs: Record<string, string>;
}

const KEEP_MS = 5 * 60_000;
/** A refresh asked for sooner than this after the last load waits its turn. */
const REFRESH_MS = 10_000;
const cache = new Map<string, { at: number; promise: Promise<HaRegistry> }>();

const EMPTY: HaRegistry = { areas: [], labels: [], entityAreas: {}, entityLabels: {}, entityPlatforms: {}, entityDevices: {}, entityKinds: {}, hiddenEntities: {}, deviceNames: {}, deviceVia: {}, deviceMacs: {} };

async function load(connectionId: string): Promise<HaRegistry> {
  const { sendMessageToInstance } = useHaConnectionStore.getState().actions;
  const list = async (type: string): Promise<any[]> => {
    try {
      const response = await sendMessageToInstance(connectionId, { type } as never);
      const rows = response?.result ?? response;
      return Array.isArray(rows) ? rows : [];
    } catch { return []; }
  };
  const [entityRows, deviceRows, areaRows, labelRows] = await Promise.all([
    list('config/entity_registry/list'), list('config/device_registry/list'), list('config/area_registry/list'), list('config/label_registry/list'),
  ]);
  const deviceArea: Record<string, string> = {}, deviceLabels: Record<string, string[]> = {}, deviceNames: Record<string, string> = {};
  const deviceVia: Record<string, string> = {}, deviceMacs: Record<string, string> = {};
  for (const d of deviceRows) {
    if (!d?.id) continue;
    if (typeof d.via_device_id === 'string' && d.via_device_id) deviceVia[d.id] = d.via_device_id;
    for (const link of Array.isArray(d.connections) ? d.connections : []) {
      if (Array.isArray(link) && link[0] === 'mac' && typeof link[1] === 'string') deviceMacs[link[1].toLowerCase().replace(/-/g, ':')] = d.id;
    }
    if (d.area_id) deviceArea[d.id] = d.area_id;
    if (Array.isArray(d.labels) && d.labels.length) deviceLabels[d.id] = d.labels;
    const name = d.name_by_user || d.name;
    if (typeof name === 'string' && name) deviceNames[d.id] = name;
  }
  const entityAreas: Record<string, string> = {}, entityLabels: Record<string, string[]> = {};
  const entityPlatforms: Record<string, string> = {}, entityDevices: Record<string, string> = {}, entityKinds: Record<string, string> = {}, hiddenEntities: Record<string, true> = {};
  for (const e of entityRows) {
    if (!e?.entity_id) continue;
    const area = e.area_id || (e.device_id ? deviceArea[e.device_id] : undefined);
    if (area) entityAreas[e.entity_id] = area;
    const labels = [...(Array.isArray(e.labels) ? e.labels : []), ...((e.device_id && deviceLabels[e.device_id]) || [])];
    if (labels.length) entityLabels[e.entity_id] = [...new Set(labels)];
    if (e.platform) entityPlatforms[e.entity_id] = e.platform;
    if (e.device_id) entityDevices[e.entity_id] = e.device_id;
    if (e.translation_key) entityKinds[e.entity_id] = e.translation_key;
    if (e.hidden_by) hiddenEntities[e.entity_id] = true;
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return {
    areas: areaRows.filter(a => a?.area_id).map(a => ({ id: a.area_id, name: a.name || a.area_id })).sort(byName),
    labels: labelRows.filter(l => l?.label_id).map(l => ({ id: l.label_id, name: l.name || l.label_id })).sort(byName),
    entityAreas, entityLabels, entityPlatforms, entityDevices, entityKinds, hiddenEntities, deviceNames, deviceVia, deviceMacs,
  };
}

/**
 * Hand a connection its registry instead of asking Home Assistant for it: for a
 * page that draws sample pictures, and for tests. It is kept until cleared
 * (pass null), and is never refreshed.
 */
export function primeHaRegistry(connectionId: string, registry: Partial<HaRegistry> | null): void {
  if (!registry) { cache.delete(connectionId); return; }
  cache.set(connectionId, { at: Infinity, promise: Promise.resolve({ ...EMPTY, ...registry }) });
}

/**
 * Home Assistant's areas, labels, devices and integrations, and which entities
 * belong to each. Not part of the live state feed, so asked for once per
 * connection and kept a few minutes.
 *
 * `refreshKey` asks for a fresh copy when it changes (a widget passes the number
 * of entities, so one that appears later is looked up too).
 */
export function useHaRegistry(connectionId: string | null, enabled = true, refreshKey?: unknown): HaRegistry | null {
  const connected = useHaConnectionStore(state => (connectionId ? !!state.activeConnections.get(connectionId)?.isConnected : false));
  const [registry, setRegistry] = useState<HaRegistry | null>(null);
  useEffect(() => {
    if (!enabled || !connectionId || !connected) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (entry: { promise: Promise<HaRegistry> }) => {
      entry.promise.then(r => { if (alive) setRegistry(r); }).catch(() => { cache.delete(connectionId); });
    };
    const fresh = () => {
      const entry = { at: Date.now(), promise: load(connectionId) };
      cache.set(connectionId, entry);
      show(entry);
    };
    const hit = cache.get(connectionId);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (!hit || age >= KEEP_MS) fresh();
    else {
      show(hit);
      // Something changed since this copy was read: read it again, but not in a burst.
      if (refreshKey !== undefined && hit.at !== Infinity) {
        // Another widget may have read it again in the meantime; then that copy will do.
        const again = () => { const now = cache.get(connectionId); if (now && now !== hit) show(now); else fresh(); };
        if (age >= REFRESH_MS) again();
        else timer = setTimeout(() => { if (alive) again(); }, REFRESH_MS - age);
      }
    }
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [connectionId, connected, enabled, refreshKey]);
  return enabled ? registry : null;
}
