// Auto-hide: a widget that shows itself when its entity changes and hides
// again after a quiet period. Pure helpers for useAutoHide (the timer lives in
// the hook); shared by Entity Value and Group.

export type AutoHideTrigger = 'updated' | 'changed';
export type AutoHideAnimation = 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right';

export const AUTO_HIDE_DEFAULTS = {
  timeoutSeconds: 5,
  trigger: 'updated' as AutoHideTrigger,
  animation: 'fade' as AutoHideAnimation,
  /** matches the 0.3s of the animate-widget-* classes in globals.css */
  animationMs: 300,
};

export const AUTO_HIDE_TRIGGER_OPTIONS: { value: AutoHideTrigger; label: string; hint: string }[] = [
  { value: 'updated', label: 'Any update', hint: 'Every update from Home Assistant, attribute changes included, restarts the timer.' },
  { value: 'changed', label: 'State change only', hint: 'Only a change of the state value restarts the timer.' },
];

export const AUTO_HIDE_ANIMATION_OPTIONS: { value: AutoHideAnimation; label: string }[] = [
  { value: 'fade', label: 'Fade Out' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-down', label: 'Slide Down' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
];

/** 'media_title' → 'Media Title', for hints. */
export const formatWatchedAttribute = (attribute: string): string =>
  attribute.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());

/** The attribute named by a value path ('attributes.media_title' → 'media_title'), or null for the state. */
export const autoHideWatchedAttribute = (valuePath: string | undefined): string | null =>
  valuePath && valuePath.startsWith('attributes.') && valuePath.length > 'attributes.'.length
    ? valuePath.slice('attributes.'.length)
    : null;

/**
 * The value whose change restarts the timer: an entity timestamp picked by the
 * trigger, or, when an attribute is watched, that attribute's value — so a
 * media player's track title restarts it and its position ticks do not.
 */
export const autoHideStamp = (
  entity: { last_updated?: string; last_changed?: string; attributes?: Record<string, unknown> } | null | undefined,
  trigger: AutoHideTrigger | undefined,
  valuePath?: string,
): string | undefined => {
  if (!entity) return undefined;
  const attribute = autoHideWatchedAttribute(valuePath);
  if (attribute) {
    const value = entity.attributes?.[attribute];
    if (value === undefined) return undefined;
    return 'attr:' + (typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  return (trigger ?? AUTO_HIDE_DEFAULTS.trigger) === 'changed'
    ? (entity.last_changed ?? entity.last_updated)
    : entity.last_updated;
};

/** The animate-widget-* class for a phase (classes live in globals.css). */
export const getAutoHideAnimationClass = (phase: 'in' | 'out', animation?: AutoHideAnimation | string): string => {
  if (phase === 'out') {
    switch (animation) {
      case 'slide-up': return 'animate-widget-slide-out-up';
      case 'slide-down': return 'animate-widget-slide-out-down';
      case 'slide-left': return 'animate-widget-slide-out-left';
      case 'slide-right': return 'animate-widget-slide-out-right';
      case 'fade':
      default: return 'animate-widget-fade-out';
    }
  }
  return 'animate-widget-fade-in';
};
