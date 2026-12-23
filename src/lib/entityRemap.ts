
import type { WidgetConfig } from '@/types/dashboard';

// Every place an entity id can live inside a widget is a property with one of
// these key names (all end in "EntityId"/"entityId", plus the array form).
// Walking by KEY — rather than a hardcoded list of nested paths — catches
// conditions, actions, transforms, nav/visibility configs, flip views, etc.,
// and stays correct as new nested entity fields are added.
const ENTITY_STRING_KEYS = new Set<string>([
  'entityId',
  'serviceTargetEntityId',
  'flipActiveViewEntityId',
  'calendarEntityId',
  'conditionEntityId',
  'prefixEntityId',
  'suffixEntityId',
]);
const ENTITY_ARRAY_KEYS = new Set<string>(['additionalEntityIds']);

// Fields added since that list was written do not all appear in it
// (`weatherEntityId`, `compareEntityId`, `energyGridPowerEntity`,
// `includeEntities`…). A field that was missed kept the author's own entity id
// in a published bundle and was never offered to the installer to map, so any
// key NAMED like an entity field counts when its value is SHAPED like an entity
// id. The shape test is what makes the naming rule safe.
const ENTITY_ID_SHAPE = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const ENTITY_KEY_NAME = /(?:^e|E)ntity(?:Id)?$/;
const ENTITY_ARRAY_KEY_NAME = /(?:^e|E)ntityIds$|(?:^e|E)ntities$/;

/** True when this key/value pair is one entity id. */
const isEntityValue = (key: string, value: unknown): value is string =>
  typeof value === 'string' && !!value
  && (ENTITY_STRING_KEYS.has(key) || (ENTITY_KEY_NAME.test(key) && ENTITY_ID_SHAPE.test(value)));

/** True when this key holds a list of entity ids. */
const isEntityList = (key: string, value: unknown): value is unknown[] =>
  Array.isArray(value)
  && (ENTITY_ARRAY_KEYS.has(key)
    || (ENTITY_ARRAY_KEY_NAME.test(key) && value.length > 0 && value.every(v => typeof v === 'string' && ENTITY_ID_SHAPE.test(v))));

export type EntityUsageContext = 'data' | 'condition' | 'action' | 'calendar' | 'transform' | 'control';

export interface EntityReference {
  entityId: string;
  /** Total number of places this entity is referenced across the given widgets. */
  count: number;
  /** Ids of the widgets that reference it. */
  widgetIds: Set<string>;
  /** Attribute paths read from this entity, e.g. 'state', 'attributes.volume_level'. */
  attributes: Set<string>;
  /** Where the entity is used: data source, condition trigger, action target, … */
  contexts: Set<EntityUsageContext>;
}

// Which context + sibling attribute key(s) each entity key implies. For the
// generic 'entityId' the context is data unless the container is a condition
// (has an operator), handled below.
const KEY_META: Record<string, { context: EntityUsageContext; attrKeys: string[] }> = {
  entityId: { context: 'data', attrKeys: ['valueAttributePath', 'attributePath', 'imageAttribute'] },
  conditionEntityId: { context: 'condition', attrKeys: ['attributePath'] },
  serviceTargetEntityId: { context: 'action', attrKeys: [] },
  calendarEntityId: { context: 'calendar', attrKeys: [] },
  prefixEntityId: { context: 'transform', attrKeys: ['prefixAttributePath'] },
  suffixEntityId: { context: 'transform', attrKeys: ['suffixAttributePath'] },
  flipActiveViewEntityId: { context: 'control', attrKeys: ['attributePath'] },
};

// Recursively visit every entity-bearing value in an object graph, reporting
// the containing object so callers can read sibling attribute paths + context.
const visitEntityValues = (
  node: any,
  visit: (id: string, container: Record<string, any>, key: string) => void,
): void => {
  if (Array.isArray(node)) {
    node.forEach(item => visitEntityValues(item, visit));
    return;
  }
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (isEntityValue(key, value)) {
        visit(value, node as Record<string, any>, key);
      } else if (isEntityList(key, value)) {
        value.forEach(v => { if (typeof v === 'string' && v) visit(v, node as Record<string, any>, key); });
      } else {
        visitEntityValues(value, visit);
      }
    }
  }
};

/** Collect every distinct entity referenced across the given widgets, with the
 *  attributes used from each and where each is used. */
export const collectEntityRefs = (widgets: WidgetConfig[]): EntityReference[] => {
  const map = new Map<string, EntityReference>();
  widgets.forEach(w => {
    visitEntityValues(w, (id, container, key) => {
      let ref = map.get(id);
      if (!ref) { ref = { entityId: id, count: 0, widgetIds: new Set(), attributes: new Set(), contexts: new Set() }; map.set(id, ref); }
      ref.count += 1;
      ref.widgetIds.add(w.id);

      const meta = KEY_META[key];
      // Generic entityId inside a condition object (has an operator) is a
      // condition trigger, not the widget's primary data source.
      const context: EntityUsageContext = key === 'entityId' && typeof container.operator === 'string'
        ? 'condition'
        : (meta?.context ?? 'data');
      ref.contexts.add(context);

      for (const ak of meta?.attrKeys ?? []) {
        const av = container[ak];
        if (typeof av === 'string' && av) ref.attributes.add(av);
      }
    });
  });
  return Array.from(map.values()).sort((a, b) => a.entityId.localeCompare(b.entityId));
};

// Deep-rebuild a value, rewriting any entity-key values through the mapping.
const rewriteEntityValues = (node: any, mapping: Record<string, string>): any => {
  if (Array.isArray(node)) {
    return node.map(item => rewriteEntityValues(item, mapping));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(node)) {
      if (isEntityValue(key, value)) {
        out[key] = mapping[value] ?? value;
      } else if (isEntityList(key, value)) {
        // An entity mapped to nothing is taken out of a list rather than left as a blank entry.
        out[key] = value.map(v => (typeof v === 'string' ? (mapping[v] ?? v) : v)).filter(v => v !== '');
      } else {
        out[key] = rewriteEntityValues(value, mapping);
      }
    }
    return out;
  }
  return node;
};

/** Return copies of the widgets with every entity reference rewritten per the old→new mapping. */
export const remapEntities = (widgets: WidgetConfig[], mapping: Record<string, string>): WidgetConfig[] =>
  widgets.map(w => rewriteEntityValues(w, mapping) as WidgetConfig);
