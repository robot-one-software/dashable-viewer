'use client';

import React, { useMemo, useEffect } from 'react';
import type { WidgetConfig, HACallServiceMessage } from '@/types/dashboard';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { WidgetRenderer } from './WidgetRenderer';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { getNestedValueFromPath, evaluateCondition } from './widget-properties/properties-constants';

interface SmartGroupWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed?: boolean;
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
    callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
    onInitiateNavigation?: (href: string) => void;
    // We need to pass through all props required by WidgetRenderer for the children
    entities: any;
    haBaseUrlProp: string | null;
    onUpdateWidgetConfig: any;
    allWidgets: WidgetConfig[];
    onResizeGroupAndChildren: any;
    onMouseDownOnWidget: any;
    toggleWidgetVisibility: any;
    reorderWidgets: any;
    hiddenWidgetIds: any;
    selectedWidgetIds?: string[];
}

export const SmartGroupWidget: React.FC<SmartGroupWidgetProps> = (props) => {
    const {
        widget,
        isEditing,
        isDimmed,
        onMouseDown,
        selectedWidgetIds = []
    } = props;

    const { labelsByConnection, entitiesByConnection, areasByConnection, refreshHaLabels, refreshHaAreas } = useEntityStore();
    const { activeConnectionDetails } = useHomeAssistant();
    const activeConnId = widget.haConnectionId || activeConnectionDetails?.id;

    // Auto-Refresh Logic (consistency with MultiWidgetFilter)
    useEffect(() => {
        if (!activeConnId) return;
        const performRefresh = async () => {
            const currentLabels = useEntityStore.getState().labelsByConnection.get(activeConnId);
            const currentAreas = useEntityStore.getState().areasByConnection.get(activeConnId);
            if (!currentLabels || Object.keys(currentLabels).length === 0) await refreshHaLabels(activeConnId);
            if (!currentAreas || Object.keys(currentAreas).length === 0) await refreshHaAreas(activeConnId);
        };
        performRefresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeConnId]);

    // Resolve Entities
    const displayEntities = useMemo(() => {
        if (!activeConnId || !widget.smartGroupConfig?.source) return [];

        const source = widget.smartGroupConfig.source;
        const entityIds = new Set<string>();
        const connectionEntities = entitiesByConnection.get(activeConnId) || {};
        const connectionLabels = labelsByConnection.get(activeConnId) || {};
        const connectionAreas = areasByConnection.get(activeConnId) || {};

        // 1. Labels
        if (source.labels?.length) {
            source.labels.forEach((label: string) => {
                const ids = connectionLabels[label];
                if (ids) ids.forEach((id: string) => entityIds.add(id));
            });
        }

        // 2. Areas
        if (source.areas?.length) {
            source.areas.forEach((areaId: string) => {
                const areaData = connectionAreas[areaId];
                if (areaData?.entities) {
                    areaData.entities.forEach((id: string) => entityIds.add(id));
                }
            });
        }

        // 3. Domains Filters on top? Or separate source?
        // Usually domains filter the results
        // Note: The proposed type had source.domains.
        let resultIds = Array.from(entityIds);

        // Filter by Domain if specified
        if (source.domains?.length) {
            resultIds = resultIds.filter(id => {
                if (typeof id !== 'string') return false;
                const domain = id.split('.')[0];
                return source.domains?.includes(domain);
            });
        }

        // Include/Exclude explicit
        if (source.includeEntities?.length) {
            source.includeEntities.forEach((id: string) => {
                if (!resultIds.includes(id)) resultIds.push(id);
            });
        }

        if (source.excludeEntities?.length) {
            resultIds = resultIds.filter(id => !source.excludeEntities?.includes(id));
        }

        // Return objects with both the ID (string) and the entity data
        // This is critical because entity objects in the store don't include entity_id as a property
        let items = resultIds
            .map(id => ({ entityId: id, entity: connectionEntities[id] }))
            .filter(item => item.entity);

        // Live value filter: membership follows the data (e.g. battery < 60).
        const vf = widget.smartGroupConfig?.valueFilter;
        if (vf?.operator) {
            items = items.filter(({ entity }) => {
                const actual = getNestedValueFromPath(entity, vf.attributePath || 'state');
                return evaluateCondition(actual, vf.operator, vf.value);
            });
        }

        // Live sort (numeric-aware): worst battery first, hottest room first, etc.
        const sort = widget.smartGroupConfig?.sort;
        if (sort?.by) {
            const dir = sort.direction === 'desc' ? -1 : 1;
            const keyOf = (item: { entityId: string; entity: any }) => {
                if (sort.by === 'name') return String(item.entity.attributes?.friendly_name || item.entityId);
                if (sort.by === 'entityId') return item.entityId;
                return String(getNestedValueFromPath(item.entity, sort.attributePath || 'state') ?? '');
            };
            items = [...items].sort((a, b) => {
                const ka = keyOf(a); const kb = keyOf(b);
                const na = parseFloat(ka); const nb = parseFloat(kb);
                if (!isNaN(na) && !isNaN(nb)) return (na - nb) * dir;
                return ka.localeCompare(kb) * dir;
            });
        }

        return items;
    }, [activeConnId, widget.smartGroupConfig, labelsByConnection, areasByConnection, entitiesByConnection]);


    // Grid / List Styles
    const layout = widget.smartGroupConfig?.layout || { type: 'grid' };
    const gap = layout.gap ?? 8;

    // Render Logic - Template Config
    const templateConfig = widget.smartGroupConfig?.templateConfig;
    // Multi-widget template (a saved group composition). Takes precedence.
    const templateWidgets = widget.smartGroupConfig?.templateWidgets;

    // For a composition, the natural cell size is the bounding box of its
    // root widgets (usually the group container itself).
    const templateBounds = useMemo(() => {
        if (!templateWidgets?.length) return null;
        const ids = new Set(templateWidgets.map(t => t.id));
        const roots = templateWidgets.filter(t => !t.groupId || !ids.has(t.groupId));
        if (!roots.length) return null;
        const minX = Math.min(...roots.map(r => r.x || 0));
        const minY = Math.min(...roots.map(r => r.y || 0));
        const maxX = Math.max(...roots.map(r => (r.x || 0) + (r.width || 0)));
        const maxY = Math.max(...roots.map(r => (r.y || 0) + (r.height || 0)));
        return { minX, minY, width: Math.max(20, maxX - minX), height: Math.max(20, maxY - minY) };
    }, [templateWidgets]);

    // Item size calculations - moved up to be used in hook
    const itemWidth = layout.itemWidth ?? templateBounds?.width ?? templateConfig?.width ?? 100;
    const itemHeight = layout.itemHeight ?? templateBounds?.height ?? templateConfig?.height ?? 100;

    const calculatedWidgets = useMemo(() => {
        if (!templateConfig && !templateWidgets?.length) return [];

        const generated: WidgetConfig[] = [];
        let currentX = 0;
        let currentY = 0;

        // Simple Grid Logic
        // We assume row-major flow
        const containerWidth = widget.width;

        displayEntities.forEach(({ entityId: childEntityId, entity }, index) => {
            // Check bounds
            if (currentX + itemWidth > containerWidth && currentX > 0) {
                // Wrap to next row
                currentX = 0;
                currentY += itemHeight + gap;
            }

            if (templateWidgets?.length && templateBounds) {
                // COMPOSITION INSTANCING: clone the whole template set with
                // remapped ids, rebind every entity-bound widget to this
                // entity, and place the roots at the cell position. Children
                // keep their template coords (container-relative) and resolve
                // through allWidgets in the renderer.
                const idMap = new Map(templateWidgets.map(t => [t.id, `${widget.id}-i${index}-${t.id}`]));
                const tplIds = new Set(templateWidgets.map(t => t.id));
                const scaleX = itemWidth / templateBounds.width;
                const scaleY = itemHeight / templateBounds.height;
                templateWidgets.forEach(t => {
                    const isRoot = !t.groupId || !tplIds.has(t.groupId);
                    const clone: WidgetConfig = {
                        ...t,
                        id: idMap.get(t.id)!,
                        groupId: t.groupId && tplIds.has(t.groupId) ? idMap.get(t.groupId)! : widget.id,
                        childWidgetIds: t.childWidgetIds?.map(cid => idMap.get(cid) || cid),
                        flipBackChildWidgetIds: t.flipBackChildWidgetIds?.map(cid => idMap.get(cid) || cid),
                        views: t.views?.map(v => ({ ...v, childWidgetIds: (v.childWidgetIds || []).map(cid => idMap.get(cid) || cid) })),
                        // Roots move to the cell (normalized to the template's
                        // origin and scaled to the cell size); children stay
                        // container-relative, scaled to match.
                        x: isRoot ? currentX + ((t.x || 0) - templateBounds.minX) * scaleX : (t.x || 0) * scaleX,
                        y: isRoot ? currentY + ((t.y || 0) - templateBounds.minY) * scaleY : (t.y || 0) * scaleY,
                        width: (t.width || 0) * scaleX,
                        height: (t.height || 0) * scaleY,
                        // Rebind: anything the designer bound to a placeholder
                        // entity follows the matched entity — the switch AND
                        // the entity-value showing its name.
                        entityId: t.entityId ? childEntityId : t.entityId,
                        haConnectionId: activeConnId,
                    } as WidgetConfig;
                    generated.push(clone);
                });
            } else if (templateConfig) {
                // SINGLE-WIDGET template (original path).
                // Create a transient widget config for this instance
                // We use a deterministic pseudo-ID so React keys are stable-ish
                const instanceId = `${widget.id}-child-${childEntityId}`;

                const instanceConfig: WidgetConfig = {
                    ...templateConfig,
                    id: instanceId,
                    type: templateConfig.type || 'unknown',
                    // Override Position
                    x: currentX,
                    y: currentY,
                    width: itemWidth,
                    height: itemHeight,
                    // Override Entity (CRITICAL) - use the ID we preserved, not entity.entity_id
                    entityId: childEntityId,
                    // Clear static text to allow dynamic name
                    customText: undefined,
                    labelText: undefined, // for label-widget
                    // Ensure it belongs to us (though it's transient)
                    groupId: widget.id,
                    // Inherit connection
                    haConnectionId: activeConnId,
                } as any; // Cast because templateConfig is Partial

                generated.push(instanceConfig);
            }

            // Advance X
            currentX += itemWidth + gap;
        });

        return generated;
    }, [displayEntities, widget.width, itemWidth, itemHeight, gap, templateConfig, templateWidgets, templateBounds, widget.id, activeConnId]);

    // NOW we can check for template missing and return early if needed
    if (!templateConfig && !templateWidgets?.length) {
        return (
            <div
                style={{
                    left: `${widget.x}px`,
                    top: `${widget.y}px`,
                    width: `${widget.width}px`,
                    height: `${widget.height}px`,
                }}
                className={cn(
                    "absolute border border-dashed border-muted flex items-center justify-center text-xs text-muted-foreground p-4 text-center",
                    isEditing && "outline outline-1 outline-primary"
                )}
                onMouseDown={isEditing ? onMouseDown : undefined}
            >
                <div>
                    <strong>Smart Group</strong><br />
                    No template selected. <br />
                    Go to Properties -&gt; Import Template.
                </div>
            </div>
        );
    }


    const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

    // Resolve specific entities for children interaction
    // We pass this to WidgetRenderer so children don't have to rely solely on store lookup (paranoia check)
    const childEntities = activeConnId ? (entitiesByConnection.get(activeConnId) || {}) : props.entities;

    return (
        <div
            onMouseDown={isEditing ? onMouseDown : undefined}
            className={cn(
                "absolute group/widget overflow-hidden", // Overflow hidden to contain children
                isEditing && (isDimmed ? "border-transparent" : "outline-dashed outline-1 outline-primary")
            )}
            style={{
                left: `${widget.x}px`,
                top: `${widget.y}px`,
                width: `${widget.width}px`,
                height: `${widget.height}px`,
                zIndex: widget.zIndex,
                // We use relative positioning for children inside?
                // No, children will be absolute relative to THIS container.
            }}
        >
            {/* 
               We render the children manually using WidgetRenderer. 
               We must pass `isEditing={false}` to children essentially, 
               because we don't want them to be individually draggable/selectable inside the group 
               (unless we implement "edit group contents" later).
               For now, they are just display.
            */}
            {calculatedWidgets.filter(w => w.groupId === widget.id).map(childWidget => (
                <WidgetRenderer
                    key={childWidget.id}
                    widget={childWidget}
                    isEditing={false} // Force read-only for children
                    isDimmed={false}
                    onMouseDown={() => { }} // No-op
                    entities={childEntities}
                    haBaseUrlProp={props.haBaseUrlProp}
                    callService={isEditing ? async () => { } : props.callService}
                    onInitiateNavigation={props.onInitiateNavigation || (() => { })}
                    onUpdateWidgetConfig={() => { }} // Read only
                    // Instance clones resolve their own children through this
                    // (composition templates render group containers whose
                    // childWidgetIds point at sibling clones).
                    allWidgets={calculatedWidgets}
                    onResizeGroupAndChildren={() => { }}
                    onMouseDownOnWidget={() => { }}
                    toggleWidgetVisibility={() => { }}
                    reorderWidgets={() => { }}
                    hiddenWidgetIds={new Set()}
                />
            ))}

            {displayEntities.length === 0 && isEditing && (
                <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs p-4 text-center">
                    No entities found for current filter.
                </div>
            )}

            {showDragHandle && (
                <div
                    className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-50 cursor-grab transition-opacity duration-150 bg-background/50 rounded"
                    title="Drag widget"
                >
                    <GripVertical size={14} />
                </div>
            )}
        </div>
    );
};
