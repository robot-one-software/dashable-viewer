'use client';

// Auto-hide: show the widget whenever its entity changes, hide it again after
// a quiet period. Returns whether to render at all and the animate-widget-*
// class for the current phase. Shared by Entity Value and Group.

import { useEffect, useRef, useState } from 'react';
import { AUTO_HIDE_DEFAULTS, autoHideStamp, getAutoHideAnimationClass, type AutoHideAnimation, type AutoHideTrigger } from '@/lib/autoHide';

interface UseAutoHideArgs {
  enabled: boolean | undefined;
  timeoutSeconds: number | undefined;
  trigger: AutoHideTrigger | undefined;
  animation: AutoHideAnimation | undefined;
  entity: { last_updated?: string; last_changed?: string; attributes?: Record<string, unknown> } | null | undefined;
  /** 'state' (default) or 'attributes.<name>': watch that attribute's value instead of the entity's timestamps. */
  valuePath?: string;
  isEditing: boolean;
}

export function useAutoHide({ enabled, timeoutSeconds, trigger, animation, entity, valuePath, isEditing }: UseAutoHideArgs) {
  const stamp = autoHideStamp(entity, trigger, valuePath);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [isRendered, setIsRendered] = useState(true);
  const timers = useRef<{ hide: ReturnType<typeof setTimeout> | null; unmount: ReturnType<typeof setTimeout> | null }>({ hide: null, unmount: null });

  useEffect(() => {
    const clear = () => {
      if (timers.current.hide) clearTimeout(timers.current.hide);
      if (timers.current.unmount) clearTimeout(timers.current.unmount);
      timers.current.hide = null; timers.current.unmount = null;
    };
    clear();
    // A change (or edit mode, or the feature being off) always shows the widget.
    setIsRendered(true);
    setPhase('in');
    if (isEditing || !enabled) return;
    const seconds = timeoutSeconds ?? AUTO_HIDE_DEFAULTS.timeoutSeconds;
    if (!(seconds > 0)) return;
    timers.current.hide = setTimeout(() => {
      setPhase('out');
      timers.current.unmount = setTimeout(() => setIsRendered(false), AUTO_HIDE_DEFAULTS.animationMs);
    }, seconds * 1000);
    return clear;
  }, [stamp, enabled, timeoutSeconds, animation, isEditing]);

  const animationClass = !isEditing && enabled ? getAutoHideAnimationClass(phase, animation) : '';
  return { isRendered, phase, animationClass };
}
