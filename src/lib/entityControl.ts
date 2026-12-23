// What a control (a slider, a dial, a step button) needs to know about an
// entity: the number it shows, the range it moves in, and the service call
// that sets it. One table for every control, so a thermostat behaves the same
// whether it is dragged, dialled or stepped. Pure: no store, no React.

export interface ControlEntity {
  id?: string;
  entity_id?: string;
  domain?: string;
  state?: unknown;
  attributes?: Record<string, unknown> | null;
}

export interface ServiceCall {
  domain: string;
  service: string;
  data: Record<string, unknown>;
}

export interface EntityControl {
  /** The number as it stands, or null when the entity has none right now. */
  value: number | null;
  /** May be -Infinity / Infinity when the entity names no limit (a counter). */
  min: number;
  max: number;
  step: number;
  unit: string;
  /** The call that sets it to `value`; null when that cannot be done right now. */
  set: (value: number) => ServiceCall | null;
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const entityDomain = (entity: ControlEntity | null | undefined): string =>
  entity?.domain || (entity?.entity_id ?? entity?.id ?? '').split('.')[0] || '';

/** Float noise off ("21.500000000000004"), without rounding a real value away. */
export const tidy = (n: number): number => Number(n.toFixed(4));

export const clampTo = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/** `value` moved onto the control's step grid, counted from its minimum. */
export function snapToStep(value: number, control: Pick<EntityControl, 'min' | 'max' | 'step'>): number {
  const step = control.step > 0 ? control.step : 1;
  const origin = Number.isFinite(control.min) ? control.min : 0;
  return tidy(clampTo(origin + Math.round((value - origin) / step) * step, control.min, control.max));
}

const attrKey = (path?: string): string => (path ?? '').replace(/^attributes\./, '');

/**
 * The control for an entity, read at `path` where an entity has more than one
 * number to set (a thermostat's low and high targets, a light's brightness and
 * colour temperature, a cover's position and tilt). Null when the entity is
 * not something a control can set.
 */
export function entityControl(entity: ControlEntity | null | undefined, path?: string): EntityControl | null {
  if (!entity) return null;
  const domain = entityDomain(entity);
  const a = entity.attributes ?? {};
  const key = attrKey(path);
  const call = (service: string, data: Record<string, unknown>, d = domain): ServiceCall => ({ domain: d, service, data });

  switch (domain) {
    case 'climate': {
      if (key === 'humidity' || key === 'target_humidity') {
        return {
          value: num(a.humidity), min: num(a.min_humidity) ?? 30, max: num(a.max_humidity) ?? 99, step: 1, unit: '%',
          set: v => call('set_humidity', { humidity: v }),
        };
      }
      const unit = typeof a.temperature_unit === 'string' ? a.temperature_unit : '°';
      const base = {
        min: num(a.min_temp) ?? 7, max: num(a.max_temp) ?? 35,
        step: num(a.target_temp_step) ?? (unit === '°F' ? 1 : 0.5), unit,
      };
      const low = num(a.target_temp_low), high = num(a.target_temp_high);
      // Home Assistant wants both ends of a range sent together.
      if (key === 'target_temp_low') {
        return { ...base, value: low, set: v => (high === null ? null : call('set_temperature', { target_temp_low: v, target_temp_high: Math.max(high, v) })) };
      }
      if (key === 'target_temp_high') {
        return { ...base, value: high, set: v => (low === null ? null : call('set_temperature', { target_temp_low: Math.min(low, v), target_temp_high: v })) };
      }
      return { ...base, value: num(a.temperature), set: v => call('set_temperature', { temperature: v }) };
    }
    case 'water_heater':
      return {
        value: num(a.temperature), min: num(a.min_temp) ?? 30, max: num(a.max_temp) ?? 70,
        step: num(a.target_temp_step) ?? 1, unit: '°', set: v => call('set_temperature', { temperature: v }),
      };
    case 'humidifier':
      return {
        value: num(a.humidity), min: num(a.min_humidity) ?? 0, max: num(a.max_humidity) ?? 100, step: 1, unit: '%',
        set: v => call('set_humidity', { humidity: v }),
      };
    case 'input_number':
    case 'number':
      return {
        value: num(entity.state), min: num(a.min) ?? 0, max: num(a.max) ?? 100, step: num(a.step) ?? 1,
        unit: typeof a.unit_of_measurement === 'string' ? a.unit_of_measurement : '',
        set: v => call('set_value', { value: v }),
      };
    case 'counter':
      return {
        value: num(entity.state), min: num(a.minimum) ?? -Infinity, max: num(a.maximum) ?? Infinity, step: num(a.step) ?? 1, unit: '',
        set: v => call('set_value', { value: v }),
      };
    case 'light': {
      if (key === 'color_temp_kelvin') {
        return {
          value: num(a.color_temp_kelvin), min: num(a.min_color_temp_kelvin) ?? 2000, max: num(a.max_color_temp_kelvin) ?? 6500, step: 50, unit: 'K',
          set: v => call('turn_on', { color_temp_kelvin: Math.round(v) }),
        };
      }
      const raw = num(a.brightness);
      const on = entity.state === 'on';
      if (key === 'brightness') {
        return { value: on ? raw ?? 255 : 0, min: 0, max: 255, step: 1, unit: '', set: v => (v <= 0 ? call('turn_off', {}) : call('turn_on', { brightness: Math.round(v) })) };
      }
      return {
        value: on ? (raw === null ? 100 : Math.round((raw / 255) * 100)) : 0, min: 0, max: 100, step: 1, unit: '%',
        set: v => (v <= 0 ? call('turn_off', {}) : call('turn_on', { brightness_pct: Math.round(v) })),
      };
    }
    case 'media_player': {
      const duration = num(a.media_duration);
      // Where in the track: a percentage, or seconds.
      if (key === 'live.media_progress' || path === 'live.media_progress') {
        return { value: null, min: 0, max: 100, step: 0.1, unit: '%', set: v => (duration ? call('media_seek', { seek_position: tidy((v / 100) * duration) }) : null) };
      }
      if (path === 'live.media_position') {
        return { value: null, min: 0, max: duration ?? 0, step: 1, unit: 's', set: v => (duration ? call('media_seek', { seek_position: v }) : null) };
      }
      const level = num(a.volume_level);
      return {
        value: level === null ? null : Math.round(level * 100), min: 0, max: 100, step: 1, unit: '%',
        set: v => call('volume_set', { volume_level: tidy(v / 100) }),
      };
    }
    case 'fan':
      return {
        value: entity.state === 'off' ? 0 : num(a.percentage), min: 0, max: 100, step: num(a.percentage_step) ?? 1, unit: '%',
        set: v => call('set_percentage', { percentage: Math.round(v) }),
      };
    case 'cover':
      if (key === 'tilt_position' || key === 'current_tilt_position') {
        return { value: num(a.current_tilt_position), min: 0, max: 100, step: 1, unit: '%', set: v => call('set_cover_tilt_position', { tilt_position: Math.round(v) }) };
      }
      return { value: num(a.current_position), min: 0, max: 100, step: 1, unit: '%', set: v => call('set_cover_position', { position: Math.round(v) }) };
    case 'valve':
      return { value: num(a.current_position), min: 0, max: 100, step: 1, unit: '%', set: v => call('set_valve_position', { position: Math.round(v) }) };
    default:
      return null;
  }
}

export interface StepOptions {
  /** Which of the entity's numbers to move (see entityControl). */
  path?: string;
  /** Tighter limits than the entity's own. */
  min?: number | null;
  max?: number | null;
  /** Step from this instead of the entity's reported value: a tap that lands
   * before Home Assistant has reported the previous one. */
  from?: number | null;
}

/**
 * Raise or lower an entity's number by `delta`. Returns the call to make and
 * the value it sets, or null when there is nothing to step.
 */
export function stepCall(entity: ControlEntity | null | undefined, delta: number, opts: StepOptions = {}): { call: ServiceCall; value: number } | null {
  const control = entityControl(entity, opts.path);
  if (!entity || !control || !Number.isFinite(delta) || delta === 0) return null;
  const min = Math.max(control.min, opts.min ?? -Infinity);
  const max = Math.min(control.max, opts.max ?? Infinity);
  const a = entity.attributes ?? {};

  // A thermostat holding a range has no single target: move both ends, keeping
  // the gap, and stop when either end reaches its limit.
  if (entityDomain(entity) === 'climate' && !attrKey(opts.path).startsWith('target_temp_') && control.value === null) {
    const low = num(a.target_temp_low), high = num(a.target_temp_high);
    if (low !== null && high !== null) {
      const shift = delta > 0 ? Math.min(delta, max - high) : Math.max(delta, min - low);
      if (shift === 0) return null;
      return { call: { domain: 'climate', service: 'set_temperature', data: { target_temp_low: tidy(low + shift), target_temp_high: tidy(high + shift) } }, value: tidy(high + shift) };
    }
  }

  const base = opts.from ?? control.value ?? (entityDomain(entity) === 'climate' ? num(a.current_temperature) : null);
  if (base === null) return null;
  const value = tidy(clampTo(base + delta, min, max));
  if (value === base && opts.from === undefined) return null;
  const call = control.set(value);
  return call ? { call, value } : null;
}
