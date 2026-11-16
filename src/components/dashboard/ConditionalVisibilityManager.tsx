'use client';

import { useEffect, useRef } from 'react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition } from '@/components/dashboard/widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';
import type { DashboardConfig } from '@/types/dashboard';

interface ConditionalVisibilityManagerProps {
    dashboardConfig: DashboardConfig | null;
}

/**
 * ConditionalVisibilityManager - Headless component that evaluates dashboard-level
 * conditional visibility rules and stores computed overrides in the dashboard store.
 * 
 * Widgets read the overrides from the store in WidgetRenderer to apply hide/transparency.
 */
export function ConditionalVisibilityManager({ dashboardConfig }: ConditionalVisibilityManagerProps) {
    const { activeConnectionDetails } = useHomeAssistant();
    const { conditionalVisibilityConfig } = dashboardConfig || {};
    const isEditing = useDashboardStore(state => state.isEditing);
    const setConditionalVisibilityOverrides = useDashboardStore(state => state.setConditionalVisibilityOverrides);
    const allWidgets = dashboardConfig?.widgets || [];

    // Subscribe to the specific entity needed for visibility rules
    const monitoredEntity = useEntityStore(state => {
        if (!conditionalVisibilityConfig || !conditionalVisibilityConfig.entityId) return null;
        const connId = conditionalVisibilityConfig.haConnectionId || activeConnectionDetails?.id;
        if (!connId) return null;
        const entities = state.entitiesByConnection.get(connId);
        return entities ? entities[conditionalVisibilityConfig.entityId] : null;
    });

    // Track previous overrides to avoid unnecessary re-renders
    const prevOverridesRef = useRef<string>('');

    useEffect(() => {
        // If no config or no entity, clear overrides
        if (!conditionalVisibilityConfig || !conditionalVisibilityConfig.entityId || !monitoredEntity) {
            if (prevOverridesRef.current !== '') {
                setConditionalVisibilityOverrides(new Map());
                prevOverridesRef.current = '';
            }
            return;
        }

        const currentValue = getNestedValueFromPath(monitoredEntity, conditionalVisibilityConfig.attributePath || 'state');
        const newOverrides = new Map<string, { hidden: boolean; opacity: number }>();

        // All widget IDs for "not_selected" mode
        const allWidgetIds = allWidgets.map(w => w.id);

        for (const rule of (conditionalVisibilityConfig.rules || [])) {
            if (evaluateCondition(currentValue, rule.operator, rule.value)) {
                // Determine which widgets to affect
                let affectedWidgetIds: string[];
                if (rule.targetMode === 'selected') {
                    affectedWidgetIds = rule.targetWidgetIds;
                } else {
                    // 'not_selected' — affect all widgets NOT in targetWidgetIds
                    const selectedSet = new Set(rule.targetWidgetIds);
                    affectedWidgetIds = allWidgetIds.filter(id => !selectedSet.has(id));
                }

                for (const widgetId of affectedWidgetIds) {
                    if (rule.action === 'hide') {
                        newOverrides.set(widgetId, { hidden: true, opacity: 1 });
                    } else if (rule.action === 'transparency') {
                        const opacity = typeof rule.transparencyValue === 'number'
                            ? Math.max(0, Math.min(100, rule.transparencyValue)) / 100
                            : 0.5;
                        // Don't overwrite a "hidden" override with a transparency one
                        const existing = newOverrides.get(widgetId);
                        if (!existing?.hidden) {
                            newOverrides.set(widgetId, { hidden: false, opacity });
                        }
                    }
                }
            }
        }

        // Serialize for comparison to avoid unnecessary store updates
        const serialized = JSON.stringify(Array.from(newOverrides.entries()));
        if (serialized !== prevOverridesRef.current) {
            prevOverridesRef.current = serialized;
            setConditionalVisibilityOverrides(newOverrides);
        }
    }, [conditionalVisibilityConfig, monitoredEntity, isEditing, allWidgets, setConditionalVisibilityOverrides]);

    return null;
}
