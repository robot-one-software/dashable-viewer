import { useDashboardStore } from '@/stores/dashboardStore';
import type { VisualBoxAction, WidgetConfig } from '@/types/dashboard';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { useEntityStore } from '@/stores/entityStore';
import { stepCall } from '@/lib/entityControl';

export interface ActionSequenceContext {
  /** The widget's callService (connection id first, like everywhere else). */
  callService?: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id?: string | string[] }) => Promise<any>;
  /** Connection used when a step doesn't set its own haConnectionId. */
  defaultConnectionId?: string | null;
  onInitiateNavigation?: (href: string) => void;
}

// toggleWidgetProperties needs the target's pre-toggle frame to revert on the
// next press. Module-level (not per-widget React state) so sequences from any
// widget share one revert history per target.
const toggleOriginalStates = new Map<string, { x: number; y: number; width: number; height: number }>();

// One sequence at a time per source widget: taps during a running sequence are
// ignored (so a double-tap can't fire a garage action twice).
const runningSequences = new Set<string>();

// A step button is tapped faster than Home Assistant reports back: three taps
// on "+" must add three steps, not one three times. Each step remembers what it
// sent, and a tap within this window steps from that instead of the stale state.
const STEP_MEMORY_MS = 2500;
const recentSteps = new Map<string, { value: number; at: number }>();

/** Fields (from a WidgetConfig single-action or a VisualBoxAction) of a step. */
export interface StepValueActionConfig {
  haConnectionId?: string;
  stepEntityId?: string;
  stepAttributePath?: string;
  stepAmount?: number;
  stepMin?: number;
  stepMax?: number;
}

/** Raise or lower an entity's number by the step's amount. */
export function runStepValueAction(cfg: StepValueActionConfig, ctx: ActionSequenceContext): void {
  const entityId = cfg.stepEntityId;
  if (!entityId || !ctx.callService) return;
  const connectionId = cfg.haConnectionId || ctx.defaultConnectionId || null;
  const byConnection = useEntityStore.getState().entitiesByConnection;
  // No connection named: the entity is on whichever one knows it.
  const entity = connectionId
    ? byConnection.get(connectionId)?.[entityId]
    : [...byConnection.values()].map(entities => entities[entityId]).find(Boolean);
  if (!entity) return;
  const key = `${connectionId ?? ''}|${entityId}|${cfg.stepAttributePath ?? ''}`;
  const recent = recentSteps.get(key);
  const result = stepCall(entity, Number(cfg.stepAmount ?? 1), {
    path: cfg.stepAttributePath,
    min: cfg.stepMin,
    max: cfg.stepMax,
    from: recent && Date.now() - recent.at < STEP_MEMORY_MS ? recent.value : undefined,
  });
  if (!result) return;
  recentSteps.set(key, { value: result.value, at: Date.now() });
  ctx.callService(connectionId, result.call.domain, result.call.service, result.call.data, { entity_id: entityId })
    .catch(err => { recentSteps.delete(key); console.error('[actions] Step failed:', err); });
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Execute one non-wait action step. */
const runStep = (action: VisualBoxAction, ctx: ActionSequenceContext): void => {
  if (runWidgetTargetAction(action)) return;
  const store = useDashboardStore.getState();
  switch (action.actionType) {
    case 'stepValue':
      runStepValueAction(action, ctx);
      break;
    case 'goToPage':
      goToDashboardPage(action.targetPage ?? 'next');
      break;
    case 'navigateToDashboard': {
      if (!action.targetDashboardId || !ctx.onInitiateNavigation) return;
      let targetUrl = `/dashboard/${action.targetDashboardId}`;
      if (action.navigateToFullScreen) targetUrl += '?fullscreen=true';
      ctx.onInitiateNavigation(targetUrl);
      break;
    }
    case 'toggleWidgetProperties': {
      const widgets = store.dashboardConfig?.widgets || [];
      for (const target of action.actionToggleTargets || []) {
        if (action.actionToggleType === 'swap') {
          const a = widgets.find(w => w.id === target.widgetAId);
          const b = widgets.find(w => w.id === target.widgetBId);
          if (!a || !b) continue;
          const posA = { x: a.x, y: a.y, width: a.width, height: a.height };
          store.updateWidget(a.id, { x: b.x, y: b.y, width: b.width, height: b.height });
          store.updateWidget(b.id, posA);
        } else {
          const t = widgets.find(w => w.id === target.targetWidgetId);
          if (!t) continue;
          const original = toggleOriginalStates.get(t.id);
          if (original) {
            store.updateWidget(t.id, original);
            toggleOriginalStates.delete(t.id);
          } else {
            toggleOriginalStates.set(t.id, { x: t.x, y: t.y, width: t.width, height: t.height });
            const props: Partial<WidgetConfig> = {};
            if (target.toggledX !== undefined) props.x = target.toggledX;
            if (target.toggledY !== undefined) props.y = target.toggledY;
            if (target.toggledWidth !== undefined) props.width = target.toggledWidth;
            if (target.toggledHeight !== undefined) props.height = target.toggledHeight;
            if (Object.keys(props).length > 0) store.updateWidget(t.id, props);
          }
        }
      }
      break;
    }
    case 'serviceCall': {
      if (!ctx.callService || !action.serviceDomain || !action.serviceName) return;
      let parsedServiceData: Record<string, any> | undefined;
      if (action.serviceData) {
        try { parsedServiceData = JSON.parse(action.serviceData); }
        catch (e) { console.error('[actions] Invalid JSON in serviceData:', e); return; }
      }
      const target: { entity_id?: string } = {};
      if (!parsedServiceData?.entity_id && action.serviceTargetEntityId) target.entity_id = action.serviceTargetEntityId;
      ctx.callService(action.haConnectionId || ctx.defaultConnectionId || null, action.serviceDomain, action.serviceName, parsedServiceData, target.entity_id ? target : undefined)
        .catch(err => console.error('[actions] Service call failed:', err));
      break;
    }
    default:
      break;
  }
};

/**
 * Run an ordered action sequence (any action kinds + `wait` pauses). Waits use
 * awaited setTimeout — fully async, the UI never blocks. Fire-and-forget: the
 * sequence keeps running even if the source widget unmounts (e.g. you navigate
 * away after tapping "close garage in 10s"). Re-entrant taps on the same
 * source widget are ignored while its sequence is running.
 */
export async function runActionSequence(
  sourceWidgetId: string,
  actions: VisualBoxAction[] | undefined,
  ctx: ActionSequenceContext,
): Promise<void> {
  if (!actions?.length) return;
  if (runningSequences.has(sourceWidgetId)) return;
  runningSequences.add(sourceWidgetId);
  try {
    for (const action of actions) {
      if (action.actionType === 'wait') {
        const secs = Math.max(0, Number(action.waitSeconds) || 0);
        if (secs > 0) await sleep(secs * 1000);
        continue;
      }
      runStep(action, ctx);
    }
  } finally {
    runningSequences.delete(sourceWidgetId);
  }
}

/**
 * Execute a widget's own tap-action config (`buttonActionType` + its single-
 * action fields, or a multiAction sequence). The single-action field names on
 * WidgetConfig match the VisualBoxAction step shape, so plain actions reuse
 * the sequence step executor. Shared by display widgets with tap actions
 * (clocks, dates, calendar, weather) so they stay in sync with buttons.
 */
export function runWidgetConfigAction(widget: WidgetConfig, ctx: ActionSequenceContext): void {
  const type = widget.buttonActionType;
  if (!type) return;
  if (type === 'multiAction') {
    runActionSequence(widget.id, widget.widgetActions, ctx);
    return;
  }
  runStep({ ...(widget as unknown as VisualBoxAction), actionType: type as VisualBoxAction['actionType'] }, ctx);
}

/** Fields (from a WidgetConfig single-action or a VisualBoxAction) that drive
 * the widget-targeting tap actions. */
export interface WidgetTargetActionConfig {
  actionType?: string;
  visibilityTargetWidgetId?: string;
  visibilityMode?: 'toggle' | 'show' | 'hide';
  visibilityAutoHideSeconds?: number;
  flipTargetWidgetId?: string;
  flipBackSeconds?: number;
  flipTargetView?: number | 'next' | 'prev';
  countdownTargetWidgetId?: string;
  countdownDurationSeconds?: number;
  unlockMinutes?: number;
}

/**
 * Handle the tap-action kinds that target another widget on the dashboard
 * (`toggleWidgetVisibility`, `flipWidget`, `startCountdown`). Shared by every widget executor so
 * they stay in sync. Returns true when it recognised and consumed the action,
 * so the caller can stop before its own service-call/navigate branches.
 */
export function runWidgetTargetAction(cfg: WidgetTargetActionConfig): boolean {
  const store = useDashboardStore.getState();
  if (cfg.actionType === 'toggleWidgetVisibility') {
    if (cfg.visibilityTargetWidgetId) {
      store.applyVisibilityAction(cfg.visibilityTargetWidgetId, cfg.visibilityMode || 'toggle', cfg.visibilityAutoHideSeconds);
    }
    return true;
  }
  if (cfg.actionType === 'flipWidget') {
    if (cfg.flipTargetWidgetId) {
      store.triggerFlipWidget(cfg.flipTargetWidgetId, cfg.flipBackSeconds, cfg.flipTargetView);
    }
    return true;
  }
  if (cfg.actionType === 'unlockKiosk') {
    const unlockMinutes = (cfg as { unlockMinutes?: number }).unlockMinutes ?? 5;
    store.unlockKiosk(unlockMinutes);
    // The editor page listens for this and drops straight into edit mode —
    // entering the code should feel like the Escape it just re-enabled.
    // (0 minutes = relock; never announce that as an unlock.)
    if (unlockMinutes > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('dashable:kiosk-unlocked'));
    }
    return true;
  }
  if (cfg.actionType === 'startCountdown') {
    // Show the target (it's typically startHidden) and start its run; the
    // widget handles completion (fires its own completion action, then
    // auto-hides again if configured).
    if (cfg.countdownTargetWidgetId && cfg.countdownDurationSeconds && cfg.countdownDurationSeconds > 0) {
      store.applyVisibilityAction(cfg.countdownTargetWidgetId, 'show');
      store.triggerCountdownWidget(cfg.countdownTargetWidgetId, cfg.countdownDurationSeconds);
    }
    return true;
  }
  return false;
}
