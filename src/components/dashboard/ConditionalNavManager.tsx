'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition } from '@/components/dashboard/widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage, useDashboardPagesStore } from '@/stores/dashboardPagesStore';
import type { DashboardConfig, ConditionalNavigationRule } from '@/types/dashboard';

interface ConditionalNavManagerProps {
    dashboardConfig: DashboardConfig | null;
    routeDashboardId: string;
    onNavigate?: (href: string) => void;
}

// Armed by a fired rule with a return mode. Module-level so it survives
// navigating around — the manager remounts wherever the user wanders and keeps
// watching. While armed, the idle return is suspended (rule overrides win).
let pendingReturn: {
    target:
        | { kind: 'dashboard'; dashboardId: string }
        | { kind: 'page'; dashboardId: string; page: number | 'next' | 'prev' };
    clearCondition?: {
        connId: string | null;
        entityId: string;
        attributePath: string;
        operator?: ConditionalNavigationRule['operator'];
        value: string;
    };
    dueAt?: number;
} | null = null;

// Time rules fire once per matching minute (survives remounts).
const timeRuleFiredAt = new Map<string, string>();

const ruleReturnMode = (rule: ConditionalNavigationRule): 'none' | 'whenCleared' | 'afterSeconds' =>
    rule.returnMode ?? (rule.returnWhenCleared ? 'whenCleared' : 'none');

export function ConditionalNavManager({ dashboardConfig, routeDashboardId, onNavigate }: ConditionalNavManagerProps) {
    const router = useRouter();
    const { activeConnectionDetails } = useHomeAssistant();
    const { conditionalNavConfig } = dashboardConfig || {};
    const isEditing = useDashboardStore(state => state.isEditing);
    // Rules may watch different entities, so subscribe to the connection map.
    const entitiesByConnection = useEntityStore(state => state.entitiesByConnection);

    // met-state per rule id: entity rules fire on the unmet→met TRANSITION
    // only, so a persistently-true condition doesn't fight manual navigation.
    const prevMetRef = useRef<Map<string, boolean>>(new Map());

    const navigate = useCallback((targetUrl: string) => {
        const duration = dashboardConfig?.transitionDurationMs ?? 500;
        const go = () => { if (onNavigate) onNavigate(targetUrl); else router.push(targetUrl); };
        if (duration > 0) setTimeout(go, duration); else go();
    }, [dashboardConfig?.transitionDurationMs, onNavigate, router]);

    /** Run the armed return's navigation and disarm. */
    const executeReturn = useCallback(() => {
        if (!pendingReturn) return;
        const target = pendingReturn.target;
        pendingReturn = null;
        if (target.kind === 'dashboard') {
            if (target.dashboardId && target.dashboardId !== routeDashboardId) {
                console.log(`[ConditionalNav] Returning to ${target.dashboardId}.`);
                navigate(`/dashboard/${target.dashboardId}`);
            }
        } else {
            // Page returns only make sense while still on the same dashboard.
            if (target.dashboardId === routeDashboardId) {
                console.log(`[ConditionalNav] Returning to page ${target.page}.`);
                goToDashboardPage(target.page);
            }
        }
    }, [routeDashboardId, navigate]);

    /** Fire a rule: arm its return (if any) and go to its target. */
    const fireRule = useCallback((rule: ConditionalNavigationRule, clearCondition?: NonNullable<typeof pendingReturn>['clearCondition']) => {
        const mode = ruleReturnMode(rule);
        const targetType = rule.targetType || 'dashboard';

        if (mode !== 'none') {
            const currentPage = useDashboardPagesStore.getState().currentPage + 1; // store is 0-based
            const target: NonNullable<typeof pendingReturn>['target'] = targetType === 'page'
                ? { kind: 'page', dashboardId: routeDashboardId, page: rule.returnPage ?? currentPage }
                : { kind: 'dashboard', dashboardId: rule.returnDashboardId || routeDashboardId };
            pendingReturn = {
                target,
                clearCondition: mode === 'whenCleared' ? clearCondition : undefined,
                dueAt: mode === 'afterSeconds' && (rule.returnAfterSeconds ?? 0) > 0
                    ? Date.now() + (rule.returnAfterSeconds as number) * 1000
                    : undefined,
            };
            // A return with no working trigger (e.g. whenCleared on a time rule)
            // would arm forever — drop it.
            if (!pendingReturn.clearCondition && !pendingReturn.dueAt) pendingReturn = null;
        }

        if (targetType === 'page') {
            console.log(`[ConditionalNav] Snapping to page ${rule.targetPage} (rule fired).`);
            goToDashboardPage(rule.targetPage ?? 'next');
        } else if (rule.dashboardId && rule.dashboardId !== routeDashboardId) {
            console.log(`[ConditionalNav] Navigating to ${rule.dashboardId} (rule fired).`);
            navigate(`/dashboard/${rule.dashboardId}`);
        }
    }, [routeDashboardId, navigate]);

    // --- Entity rules + condition-cleared returns (runs on entity updates) ---
    useEffect(() => {
        if (isEditing) return;

        const resolve = (connId: string | null, entityId: string, attributePath?: string) => {
            const cid = connId || activeConnectionDetails?.id;
            const ents = cid ? entitiesByConnection.get(cid) : undefined;
            const ent = ents ? ents[entityId] : undefined;
            if (!ent) return undefined;
            return getNestedValueFromPath(ent, attributePath || 'state');
        };

        // Armed condition-return: when the firing condition is no longer met,
        // go back. Evaluated on EVERY dashboard, so wandering is fine.
        if (pendingReturn?.clearCondition) {
            const c = pendingReturn.clearCondition;
            const val = resolve(c.connId, c.entityId, c.attributePath);
            if (val !== undefined && !evaluateCondition(val, c.operator, c.value)) {
                executeReturn();
                return;
            }
        }

        if (!conditionalNavConfig) return;
        for (const rule of conditionalNavConfig.rules || []) {
            if ((rule.triggerType || 'entity') !== 'entity') continue;
            const entityId = rule.entityId || conditionalNavConfig.entityId;
            if (!entityId) continue;
            const attributePath = rule.entityId
                ? (rule.attributePath || 'state')
                : (conditionalNavConfig.attributePath || 'state');
            const connId = conditionalNavConfig.haConnectionId || null;
            const val = resolve(connId, entityId, attributePath);
            if (val === undefined) continue;
            const met = evaluateCondition(val, rule.operator, rule.value);
            const wasMet = prevMetRef.current.get(rule.id) ?? false;
            prevMetRef.current.set(rule.id, met);
            if (!met || wasMet) continue; // fire on the transition only

            fireRule(rule, { connId, entityId, attributePath, operator: rule.operator, value: rule.value });
            break;
        }
    }, [conditionalNavConfig, entitiesByConnection, isEditing, routeDashboardId, activeConnectionDetails?.id, fireRule, executeReturn]);

    // --- Clock tick: time rules + timed returns (1s granularity) ---
    useEffect(() => {
        if (isEditing) return;
        const tick = () => {
            // Timed return due?
            if (pendingReturn?.dueAt && Date.now() >= pendingReturn.dueAt) {
                executeReturn();
                return;
            }
            // Time rules on THIS dashboard.
            if (!conditionalNavConfig) return;
            const now = new Date();
            const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            const stamp = `${now.toDateString()} ${hhmm}`;
            for (const rule of conditionalNavConfig.rules || []) {
                if (rule.triggerType !== 'time' || !rule.timeAt) continue;
                if (rule.timeAt !== hhmm) continue;
                if (rule.timeDays && rule.timeDays.length > 0 && !rule.timeDays.includes(now.getDay())) continue;
                if (timeRuleFiredAt.get(rule.id) === stamp) continue; // once per matching minute
                timeRuleFiredAt.set(rule.id, stamp);
                console.log(`[ConditionalNav] Time rule ${rule.timeAt} fired.`);
                fireRule(rule);
                break;
            }
        };
        const iv = setInterval(tick, 1000);
        return () => clearInterval(iv);
    }, [conditionalNavConfig, isEditing, fireRule, executeReturn]);

    // --- Timed returns exist for the UNATTENDED case: the moment a human
    //     touches the screen they've taken over, so the appointment dissolves
    //     (normal idle return applies from then on). Condition-cleared returns
    //     ("when the garage closes") survive interaction by design.
    useEffect(() => {
        if (isEditing) return;
        const cancelTimed = () => {
            if (pendingReturn?.dueAt && !pendingReturn.clearCondition) {
                console.log('[ConditionalNav] User interaction — cancelling timed return.');
                pendingReturn = null;
            }
        };
        const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
        events.forEach(e => window.addEventListener(e, cancelTimed, { passive: true }));
        return () => events.forEach(e => window.removeEventListener(e, cancelTimed));
    }, [isEditing]);

    // --- Idle return: no touches/keys/scrolls for N seconds → fallback target.
    //     Suspended while a rule return is armed (rule overrides win).
    const idleSecs = conditionalNavConfig?.idleReturnSeconds || 0;
    const idleTargetType = conditionalNavConfig?.idleReturnTargetType || 'dashboard';
    const idleDashboard = conditionalNavConfig?.idleReturnDashboardId;
    // Page mode defaults to page 1 — the editor's select shows "Page 1" before
    // a value is stored, so the runtime must agree.
    const idlePage = conditionalNavConfig?.idleReturnPage ?? 1;
    useEffect(() => {
        const enabled = !isEditing && idleSecs > 0 && (
            idleTargetType === 'page' ? true : (!!idleDashboard && idleDashboard !== routeDashboardId)
        );
        if (!enabled) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const fire = () => {
            if (pendingReturn) { arm(); return; } // a rule's return is in charge — check again later
            if (idleTargetType === 'page') {
                // Skip the no-op when already there, but ALWAYS re-arm: page
                // snaps keep us mounted, and rules can move the page without
                // any touch event to restart the timer.
                const current = useDashboardPagesStore.getState().currentPage + 1;
                if (typeof idlePage !== 'number' || current !== idlePage) {
                    console.log(`[ConditionalNav] Idle for ${idleSecs}s — snapping to page ${idlePage}.`);
                    goToDashboardPage(idlePage as number | 'next' | 'prev');
                }
                arm();
            } else {
                console.log(`[ConditionalNav] Idle for ${idleSecs}s — returning to ${idleDashboard}.`);
                navigate(`/dashboard/${idleDashboard}`);
            }
        };
        const arm = () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(fire, idleSecs * 1000);
        };
        const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
        events.forEach(e => window.addEventListener(e, arm, { passive: true }));
        arm();
        return () => { if (timer) clearTimeout(timer); events.forEach(e => window.removeEventListener(e, arm)); };
    }, [idleSecs, idleTargetType, idleDashboard, idlePage, isEditing, routeDashboardId, navigate]);

    return null;
}
