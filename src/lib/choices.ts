// What a dropdown can choose on an entity: a select's option, a thermostat's
// mode, a player's source, a light's effect. Pure, so it can be tested.

export type ChoiceKind =
  | 'auto' | 'option' | 'hvac_mode' | 'preset_mode' | 'fan_mode' | 'swing_mode'
  | 'source' | 'sound_mode' | 'effect' | 'mode' | 'operation_mode' | 'fan_speed';

interface ChoiceSpec {
  kind: Exclude<ChoiceKind, 'auto'>;
  label: string;
  domains: string[];
  /** Attribute holding the list to choose from. */
  list: string;
  /** Attribute holding the current choice; null when it is the state itself. */
  current: string | null;
  service: string;
  /** Name of the service field that carries the choice. */
  field: string;
}

const SPECS: ChoiceSpec[] = [
  { kind: 'option', label: 'Option', domains: ['select', 'input_select'], list: 'options', current: null, service: 'select_option', field: 'option' },
  { kind: 'hvac_mode', label: 'Mode (heat, cool, off)', domains: ['climate'], list: 'hvac_modes', current: null, service: 'set_hvac_mode', field: 'hvac_mode' },
  { kind: 'preset_mode', label: 'Preset', domains: ['climate', 'fan'], list: 'preset_modes', current: 'preset_mode', service: 'set_preset_mode', field: 'preset_mode' },
  { kind: 'fan_mode', label: 'Fan', domains: ['climate'], list: 'fan_modes', current: 'fan_mode', service: 'set_fan_mode', field: 'fan_mode' },
  { kind: 'swing_mode', label: 'Swing', domains: ['climate'], list: 'swing_modes', current: 'swing_mode', service: 'set_swing_mode', field: 'swing_mode' },
  { kind: 'source', label: 'Source', domains: ['media_player'], list: 'source_list', current: 'source', service: 'select_source', field: 'source' },
  { kind: 'sound_mode', label: 'Sound mode', domains: ['media_player'], list: 'sound_mode_list', current: 'sound_mode', service: 'select_sound_mode', field: 'sound_mode' },
  { kind: 'effect', label: 'Effect', domains: ['light'], list: 'effect_list', current: 'effect', service: 'turn_on', field: 'effect' },
  { kind: 'mode', label: 'Mode', domains: ['humidifier'], list: 'available_modes', current: 'mode', service: 'set_mode', field: 'mode' },
  { kind: 'operation_mode', label: 'Mode', domains: ['water_heater'], list: 'operation_list', current: null, service: 'set_operation_mode', field: 'operation_mode' },
  { kind: 'fan_speed', label: 'Fan speed', domains: ['vacuum'], list: 'fan_speed_list', current: 'fan_speed', service: 'set_fan_speed', field: 'fan_speed' },
];

/** Domains a dropdown can be pointed at. */
export const CHOICE_DOMAINS = [...new Set(SPECS.flatMap(s => s.domains))];

export interface ChoiceEntity { state?: unknown; attributes?: Record<string, unknown> | null }

export interface Choice {
  kind: Exclude<ChoiceKind, 'auto'>;
  label: string;
  options: string[];
  current: string;
  /** The call that makes `option` the choice. */
  call: (option: string) => { domain: string; service: string; data: Record<string, string> };
}

const domainOf = (entityId: string) => entityId.split('.')[0];
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);

/** The kinds of choice an entity of this domain can offer, for a settings list. */
export function choiceKindsFor(entityId: string | undefined): Array<{ value: Exclude<ChoiceKind, 'auto'>; label: string }> {
  if (!entityId) return [];
  const domain = domainOf(entityId);
  return SPECS.filter(s => s.domains.includes(domain)).map(s => ({ value: s.kind, label: s.label }));
}

/**
 * What to choose from on this entity. With 'auto' it is the first kind the
 * entity actually has a list for. Null when there is nothing to choose.
 */
export function choiceFor(entityId: string | undefined, entity: ChoiceEntity | null | undefined, kind: ChoiceKind = 'auto'): Choice | null {
  if (!entityId || !entity) return null;
  const domain = domainOf(entityId);
  const attrs = entity.attributes ?? {};
  const candidates = SPECS.filter(s => s.domains.includes(domain) && (kind === 'auto' || s.kind === kind));
  const spec = candidates.find(s => strings(attrs[s.list]).length > 0);
  if (!spec) return null;
  const raw = spec.current === null ? entity.state : attrs[spec.current];
  return {
    kind: spec.kind,
    label: spec.label,
    options: strings(attrs[spec.list]),
    current: raw === null || raw === undefined ? '' : String(raw),
    call: option => ({ domain, service: spec.service, data: { [spec.field]: option } }),
  };
}

/** "heat_cool" → "Heat cool". A select's own options are left as written. */
export function choiceText(option: string, kind: Exclude<ChoiceKind, 'auto'>): string {
  if (kind === 'option' || kind === 'source' || kind === 'sound_mode' || !/^[a-z0-9_]+$/.test(option)) return option;
  const words = option.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
