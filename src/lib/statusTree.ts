// The Status Grid as a tree: which thing hangs off which, and where each one is
// drawn. Pure functions, no React and no Home Assistant connection.
//
// The links come from Home Assistant: a device's "uplink" sensor names the
// device it is plugged into, a wireless client says which access point it is
// on, and the device registry says which hub a device is reached through.

import { groupLevel, levelOf, type StatusEntity, type StatusLevel, type StatusRegistry, type StatusTile } from './statusGrid.ts';

export type TreeBy = 'links' | 'area';
export type TreeShape = 'down' | 'across' | 'radial';
export type TreeClients = 'none' | 'count' | 'show';
/** tile: one of the widget's entities. device: a device on the way up that has no entity of its own here. group and root: made up to hold the rest. client: something connected to a device. */
export type TreeNodeKind = 'tile' | 'device' | 'group' | 'root' | 'client';

export interface TreeNode {
  id: string;
  name: string;
  level: StatusLevel;
  kind: TreeNodeKind;
  tile?: StatusTile;
  entityId?: string;
  parent: string | null;
  children: string[];
  /** How many steps below the top. */
  depth: number;
  /** Its place among the leaves, left to right; a parent sits midway over its children. */
  slot: number;
  /** How many clients are connected to it, when that was asked for. */
  clients?: number;
}

export interface StatusTree {
  nodes: Record<string, TreeNode>;
  root: string | null;
  /** Every node, parents before children. */
  order: string[];
  /** The deepest node's depth. */
  depth: number;
  leaves: number;
}

export const MAX_TREE_NODES = 400;

/** A network address in one spelling (lower case, colons), or '' when the text is not one. */
export const macOf = (value: unknown): string =>
  (typeof value === 'string' && /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(value.trim()) ? value.trim().toLowerCase().replace(/-/g, ':') : '');

/** The sensors that say what a device is plugged into. Worked out once per registry. */
export function uplinkSensors(registry: StatusRegistry | null): string[] {
  const devices = registry?.entityDevices || {};
  const kinds = registry?.entityKinds || {};
  return Object.keys(devices).filter(id => id.startsWith('sensor.') && (kinds[id] === 'device_uplink_mac' || id.endsWith('_uplink_mac'))).sort();
}

/** device → the device above it, as Home Assistant has it right now. An uplink sensor's word beats the registry's. */
export function deviceLinks(uplinks: string[], entities: Record<string, StatusEntity>, registry: StatusRegistry | null): Record<string, string> {
  const links: Record<string, string> = { ...(registry?.deviceVia || {}) };
  const devices = registry?.entityDevices || {};
  const macs = registry?.deviceMacs || {};
  for (const id of uplinks) {
    const device = devices[id];
    const above = macs[macOf(entities[id]?.state)];
    if (device && above && above !== device) links[device] = above;
  }
  return links;
}

export interface TreeOptions {
  by?: TreeBy;
  clients?: TreeClients;
  /** What to call the top when one has to be made up. */
  rootName?: string;
  /** device → the device above it (see deviceLinks). */
  links?: Record<string, string>;
  areaNames?: Record<string, string>;
}

const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const friendly = (id: string, entity: StatusEntity | undefined) => String(entity?.attributes?.friendly_name || '').trim() || id.slice(id.indexOf('.') + 1).replace(/_/g, ' ');

/** The tiles as a tree. */
export function buildTree(tiles: StatusTile[], entities: Record<string, StatusEntity>, registry: StatusRegistry | null, options: TreeOptions = {}): StatusTree {
  const nodes: Record<string, TreeNode> = {};
  const blank = (id: string, name: string, level: StatusLevel, kind: TreeNodeKind): TreeNode => (nodes[id] = { id, name, level, kind, parent: null, children: [], depth: 0, slot: 0 });
  for (const tile of tiles.slice(0, MAX_TREE_NODES)) Object.assign(blank(tile.entityId, tile.name, tile.level, 'tile'), { tile, entityId: tile.entityId });
  const shownTiles = Object.values(nodes);

  // A child takes a parent once, and never one of its own descendants.
  const attach = (child: string, parent: string) => {
    if (child === parent || nodes[child].parent) return;
    let hops = 0;
    for (let at: string | null = parent; at; at = nodes[at].parent) { if (at === child || ++hops > 64) return; }
    nodes[child].parent = parent;
  };

  if (options.by === 'area') {
    const areas = registry?.entityAreas || {};
    for (const node of shownTiles) {
      const area = areas[node.id] || '';
      const id = `group:${area}`;
      if (!nodes[id]) blank(id, area ? (options.areaNames?.[area] || area) : 'No area', 'off', 'group');
      attach(node.id, id);
    }
  } else {
    const devices = registry?.entityDevices || {};
    const macs = registry?.deviceMacs || {};
    const links = options.links || {};
    const nodeOfDevice = new Map<string, string>();
    for (const node of shownTiles) { const device = devices[node.id]; if (device && !nodeOfDevice.has(device)) nodeOfDevice.set(device, node.id); }
    // A device on the way up with no tile of its own still gets a place, so the shape holds.
    const nodeFor = (device: string): string => {
      const have = nodeOfDevice.get(device);
      if (have) return have;
      const id = `device:${device}`;
      blank(id, registry?.deviceNames?.[device] || 'Unknown device', 'off', 'device');
      nodeOfDevice.set(device, id);
      const above = links[device];
      if (above && above !== device) attach(id, nodeFor(above));
      return id;
    };
    for (const node of shownTiles) {
      const device = devices[node.id];
      const accessPoint = macs[macOf(entities[node.id]?.attributes?.ap_mac)];
      const above = accessPoint || (device ? links[device] : undefined);
      if (above && above !== device) attach(node.id, nodeFor(above));
    }
    const clients = options.clients || 'none';
    if (clients !== 'none') {
      let room = MAX_TREE_NODES - Object.keys(nodes).length;
      for (const id of Object.keys(entities).sort()) {
        if (!id.startsWith('device_tracker.') || nodes[id]) continue;
        const device = macs[macOf(entities[id]?.attributes?.ap_mac)];
        const parent = device ? nodeOfDevice.get(device) : undefined;
        if (!parent) continue;
        nodes[parent].clients = (nodes[parent].clients || 0) + 1;
        if (clients === 'show' && room > 0) {
          Object.assign(blank(id, friendly(id, entities[id]), levelOf(id, entities[id]), 'client'), { entityId: id });
          attach(id, parent);
          room -= 1;
        }
      }
    }
  }

  // One top: the only parentless node, or a made-up one over all of them.
  let tops = Object.values(nodes).filter(node => !node.parent);
  let root: string | null = null;
  if (tops.length === 1) root = tops[0].id;
  else if (tops.length > 1) {
    blank('root', options.rootName || (options.by === 'area' ? 'Home' : 'Network'), 'off', 'root');
    tops = tops.filter(node => node.id !== 'root');
    for (const node of tops) node.parent = 'root';
    root = 'root';
  }

  for (const node of Object.values(nodes)) if (node.parent) nodes[node.parent].children.push(node.id);
  for (const node of Object.values(nodes)) {
    // Devices before the clients hanging off the same parent, each by name.
    node.children.sort((a, b) => Number(nodes[a].kind === 'client') - Number(nodes[b].kind === 'client') || byName(nodes[a], nodes[b]));
  }

  // Depth and slot, without recursion: parents first, then back up.
  const order: string[] = [];
  let depth = 0, leaves = 0;
  if (root) {
    const stack = [root];
    while (stack.length) {
      const id = stack.pop()!;
      order.push(id);
      const node = nodes[id];
      if (node.depth > depth) depth = node.depth;
      for (let i = node.children.length - 1; i >= 0; i -= 1) { nodes[node.children[i]].depth = node.depth + 1; stack.push(node.children[i]); }
    }
    for (const id of order) if (nodes[id].children.length === 0) { nodes[id].slot = leaves; leaves += 1; }
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const node = nodes[order[i]];
      if (node.children.length) node.slot = (nodes[node.children[0]].slot + nodes[node.children[node.children.length - 1]].slot) / 2;
    }
    // A made-up node is as healthy as what hangs below it.
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const node = nodes[order[i]];
      if (node.kind === 'group' || node.kind === 'root') node.level = groupLevel(node.children.map(child => nodes[child].level));
    }
  }
  return { nodes, root, order, depth, leaves };
}

// ---------------------------------------------------------------- layout

export interface TreeLayout {
  /** A node's width; clients are drawn smaller. */
  size: number;
  /** Where each node's centre is. `angle` (radians) is set in a ring layout. */
  points: Record<string, { x: number; y: number; angle?: number }>;
  /** Whether there is room for names, and how big and how wide they may be. */
  labels: boolean;
  /** Rings only: the names of the things on the rim run outwards along their spokes. */
  rim: boolean;
  labelSize: number;
  labelWidth: number;
  /** Distance between one generation and the next. */
  step: number;
}

export interface LayoutOptions { maxSize?: number; fontSize?: number; labels?: boolean }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Where to draw every node of a tree in a box: top-down, left-to-right, or in rings around the top. */
export function layoutTree(tree: StatusTree, width: number, height: number, shape: TreeShape, options: LayoutOptions = {}): TreeLayout {
  const points: TreeLayout['points'] = {};
  const fontSize = options.fontSize || 12;
  const maxSize = options.maxSize && options.maxSize > 0 ? options.maxSize : 44;
  const wanted = options.labels !== false;
  const leaves = Math.max(1, tree.leaves);
  const generations = tree.depth;
  if (!tree.root || width <= 0 || height <= 0) return { size: 0, points, labels: false, rim: false, labelSize: fontSize, labelWidth: 0, step: 0 };

  if (shape === 'across') {
    const row = height / leaves;
    const labels = wanted && row >= 10 && width >= 120;
    const labelSize = clamp(row * 0.78, 8, fontSize);
    const size = clamp(Math.min(maxSize, row * 0.74, width / (generations * 2.2 + 1)), 3, maxSize);
    const leafLabel = labels ? Math.min(width * 0.36, 150) : 0;
    const step = generations > 0 ? (width - size - leafLabel) / generations : 0;
    for (const id of tree.order) { const node = tree.nodes[id]; points[id] = { x: size / 2 + node.depth * step, y: (node.slot + 0.5) * row }; }
    return { size, points, labels, rim: false, labelSize, labelWidth: leafLabel, step };
  }

  if (shape === 'radial') {
    const half = Math.min(width, height) / 2;
    const measure = (room: number) => {
      const reach = Math.max(4, half - room - 4);
      const size = clamp(Math.min(maxSize, generations > 0 ? (reach / generations) * 0.6 : reach, generations > 0 ? ((2 * Math.PI * reach) / leaves) * 0.8 : reach), 3, maxSize);
      return { size, radius: Math.max(0, reach - size / 2) };
    };
    // Names run out from the rim when the rim is mostly the widget's own things. When it is
    // mostly what is connected to them (many, small, and named on a tap), the room goes to
    // the tree instead, and only the devices are named, beside their shapes.
    const ends = tree.order.filter(id => tree.nodes[id].children.length === 0);
    const clientEnds = ends.filter(id => tree.nodes[id].kind === 'client').length;
    const mostlyClients = clientEnds * 2 > ends.length;
    let labelWidth = wanted && !mostlyClients && half >= 110 ? clamp(half * 0.36, 36, 110) : 0;
    const beside = wanted && mostlyClients ? fontSize * 1.5 : 0;
    let fit = measure(labelWidth + beside);
    // Names round the rim need a line's height each; with less, they go.
    if (labelWidth && (2 * Math.PI * fit.radius) / leaves < fontSize * 0.95) { labelWidth = 0; fit = measure(0); }
    const step = generations > 0 ? fit.radius / generations : 0;
    // Every leaf goes on the rim, and a parent one ring in from the furthest thing
    // below it, so things of a kind share a ring whatever hangs above them.
    const below: Record<string, number> = {};
    for (let i = tree.order.length - 1; i >= 0; i -= 1) {
      const node = tree.nodes[tree.order[i]];
      below[node.id] = node.children.length ? 1 + Math.max(...node.children.map(child => below[child])) : 0;
    }
    for (const id of tree.order) {
      const node = tree.nodes[id];
      const angle = ((node.slot + 0.5) / leaves) * 2 * Math.PI - Math.PI / 2;
      const r = node.depth === 0 ? 0 : Math.max(0, fit.radius - below[id] * step);
      points[id] = { x: width / 2 + r * Math.cos(angle), y: height / 2 + r * Math.sin(angle), angle };
    }
    const rim = labelWidth > 0;
    return { size: fit.size, points, labels: rim || beside > 0, rim, labelSize: rim ? clamp(((2 * Math.PI * fit.radius) / leaves) * 0.85, 8, fontSize) : fontSize, labelWidth, step };
  }

  // Top-down.
  const column = width / leaves;
  const labels = wanted && column >= 34;
  const labelSize = clamp(column * 0.2, 8, fontSize);
  const labelRoom = labels ? labelSize * 1.35 + 2 : 0;
  const rows = generations + 1;
  const size = clamp(Math.min(maxSize, column * 0.76, (height - rows * labelRoom) / (rows + (rows - 1) * 0.9)), 3, maxSize);
  const step = generations > 0 ? (height - size - labelRoom) / generations : 0;
  const top = generations > 0 ? size / 2 : (height - labelRoom) / 2;
  for (const id of tree.order) { const node = tree.nodes[id]; points[id] = { x: (node.slot + 0.5) * column, y: top + node.depth * step }; }
  return { size, points, labels, rim: false, labelSize, labelWidth: column - 4, step };
}

/** The text cut to a width, with an ellipsis when something was left off. */
export function fitText(text: string, width: number, fontSize: number): string {
  const most = Math.floor(width / (fontSize * 0.58));
  if (text.length <= most) return text;
  if (most < 2) return '';
  return `${text.slice(0, most - 1).trimEnd()}…`;
}
