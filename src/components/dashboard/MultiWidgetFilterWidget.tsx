'use client';

import React, { useMemo, useEffect } from 'react';
import type { WidgetConfig, HACallServiceMessage } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { GripVertical } from 'lucide-react';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useEntityStore } from '@/stores/entityStore';
import { useDashboardStore } from '@/stores/dashboardStore';

import { VisualBoxItem } from './shared/VisualBoxItem';
import { applyTransforms } from './widget-properties/properties-constants';

interface LabelVisualBoxWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed?: boolean;
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
    callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
    onInitiateNavigation?: (href: string) => void;
}

export const MultiWidgetFilterWidget: React.FC<LabelVisualBoxWidgetProps> = ({
    widget,
    isEditing,
    isDimmed,
    onMouseDown,
    callService
}) => {
    const { selectedWidgetIds } = useDashboardStore();
    const { labelsByConnection, entitiesByConnection, areasByConnection, refreshHaLabels, refreshHaAreas } = useEntityStore();
    const { activeConnectionDetails } = useHomeAssistant();

    const activeConnId = widget.haConnectionId || activeConnectionDetails?.id;

    // Auto-Refresh Logic (Background)
    useEffect(() => {
        if (!activeConnId) return;

        const performRefresh = async () => {
            // Check directly from store state to avoid dependency loops or stale closures if strictly needed,
            // but here we can just rely on the effect running when activeConnId changes.
            // We blindly refresh? Or check if empty?
            // User requested "background automatically" specifically to fix "blank on load".
            // So we should try to refresh.
            // Check if we have data first to avoid spamming if unnecessary?
            // Actually, if it's a fresh load, we definitely want to ensure we have data.
            // Let's check if we have data for this connection.
            const currentLabels = useEntityStore.getState().labelsByConnection.get(activeConnId);
            const currentAreas = useEntityStore.getState().areasByConnection.get(activeConnId);

            if (!currentLabels || Object.keys(currentLabels).length === 0) {
                await refreshHaLabels(activeConnId);
            }
            if (!currentAreas || Object.keys(currentAreas).length === 0) {
                await refreshHaAreas(activeConnId);
            }
        };

        performRefresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeConnId]); // Run only when connection ID changes (or mounts)

    const displayEntities = useMemo(() => {
        if (!activeConnId) return [];

        const entityIds = new Set<string>();
        const connectionEntities = entitiesByConnection.get(activeConnId) || {};

        // 1. Process Labels
        if (widget.labelVisualBoxSelectedLabels?.length) {
            const connectionLabels = labelsByConnection.get(activeConnId) || {};
            widget.labelVisualBoxSelectedLabels.forEach(label => {
                let ids = connectionLabels[label];
                // Fallback to cache
                if (!ids && widget.labelVisualBoxCachedEntities) {
                    ids = widget.labelVisualBoxCachedEntities[label];
                }
                if (ids) ids.forEach(id => entityIds.add(id));
            });
        }

        // 2. Process Areas
        if (widget.labelVisualBoxSelectedAreas?.length) {
            const connectionAreas = areasByConnection.get(activeConnId) || {};
            widget.labelVisualBoxSelectedAreas.forEach((areaId: string) => {
                let areaData = connectionAreas[areaId]; // { name, entities }
                let ids = areaData?.entities;

                // Fallback to cache
                if (!ids && widget.labelVisualBoxCachedAreas) {
                    ids = widget.labelVisualBoxCachedAreas[areaId]?.entities;
                }

                if (ids) ids.forEach(id => entityIds.add(id));
            });
        }

        return Array.from(entityIds).map(id => connectionEntities[id]).filter(Boolean);
    }, [activeConnId, widget.labelVisualBoxSelectedLabels, widget.labelVisualBoxSelectedAreas, labelsByConnection, areasByConnection, entitiesByConnection, widget.labelVisualBoxCachedEntities, widget.labelVisualBoxCachedAreas]);


    // Layout calculations
    const itemWidth = widget.labelVisualBoxItemWidth ?? 100;
    const itemHeight = widget.labelVisualBoxItemHeight ?? 100;
    const gap = widget.labelVisualBoxGap ?? 8;

    const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

    return (
        <div
            onMouseDown={isEditing ? onMouseDown : undefined}
            className={cn(
                "absolute group/widget",
                isEditing && (isDimmed ? "border-transparent" : "outline-dashed outline-1 outline-primary")
            )}
            style={{
                left: `${widget.x}px`,
                top: `${widget.y}px`,
                width: `${widget.width}px`,
                height: `${widget.height}px`,
                zIndex: widget.zIndex,
                overflow: 'hidden', // Contain the grid
                display: 'flex',
                flexWrap: 'wrap',
                gap: `${gap}px`,
                alignContent: 'flex-start',
                // padding: '4px', // Removed per user request to allow flush positioning
                transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
            }}
        >
            {displayEntities.map((entity) => {
                const isToggle = ['light', 'switch', 'input_boolean', 'fan', 'lock'].includes(entity.domain);
                const state = entity.state?.toLowerCase();
                // Expanded logic for various domains/states
                // 'up' matches user request for server monitoring
                const isOn = ['on', 'up', 'active', 'running', 'playing', 'unlocked', 'open'].includes(state);
                const isOff = ['off', 'down', 'inactive', 'idle', 'standby', 'locked', 'closed', 'paused', 'disconnected'].includes(state);

                const handleEntityClick = () => {
                    if (isEditing) return;
                    if (isToggle) {
                        callService(activeConnId || null, 'homeassistant', 'toggle', { entity_id: entity.id });
                    }
                };

                // State Determination - Consolidated Logic
                let currentItemBgColor = widget.backgroundColor;
                let currentItemBorderColor = widget.borderColor;
                let currentIconColor = widget.labelVisualBoxIconColor || 'inherit';
                let currentIconBgColor = widget.backgroundColor || 'transparent'; // defaulting to transparent if no bg set
                let currentNameColor = widget.labelVisualBoxNameColor || 'inherit';
                let currentStateColor = widget.labelVisualBoxStateColor || 'inherit';

                if (isOn) {
                    if (widget.labelVisualBoxOnBackgroundColor) currentItemBgColor = widget.labelVisualBoxOnBackgroundColor;
                    if (widget.labelVisualBoxOnBorderColor) currentItemBorderColor = widget.labelVisualBoxOnBorderColor;

                    if (widget.labelVisualBoxIconOnColor) currentIconColor = widget.labelVisualBoxIconOnColor;
                    if (widget.labelVisualBoxIconOnBackgroundColor) currentIconBgColor = widget.labelVisualBoxIconOnBackgroundColor;

                    if (widget.labelVisualBoxNameOnColor) currentNameColor = widget.labelVisualBoxNameOnColor;
                    if (widget.labelVisualBoxStateOnColor) currentStateColor = widget.labelVisualBoxStateOnColor;
                } else if (isOff) { // Priority change: Only apply Off styles if explicitly Off. Fallback to default for Unknown.
                    // Off State overrides
                    if (widget.labelVisualBoxOffBackgroundColor) currentItemBgColor = widget.labelVisualBoxOffBackgroundColor;
                    if (widget.labelVisualBoxOffBorderColor) currentItemBorderColor = widget.labelVisualBoxOffBorderColor;

                    if (widget.labelVisualBoxIconOffColor) currentIconColor = widget.labelVisualBoxIconOffColor;
                    if (widget.labelVisualBoxIconOffBackgroundColor) currentIconBgColor = widget.labelVisualBoxIconOffBackgroundColor;

                    if (widget.labelVisualBoxNameOffColor) currentNameColor = widget.labelVisualBoxNameOffColor;
                    if (widget.labelVisualBoxStateOffColor) currentStateColor = widget.labelVisualBoxStateOffColor;
                }

                // Final safety: if no color resolved for item bg, explicit transparent
                if (!currentItemBgColor) currentItemBgColor = 'transparent';

                // Dimensions Logic
                let finalItemWidth: string | number = itemWidth;
                let finalItemHeight: string | number = itemHeight;

                // Determine base width
                if (widget.labelVisualBoxItemAutoWidthDefault) {
                    finalItemWidth = 'auto'; // or 'max-content' if preferred
                }

                // Overrides
                if (isOn) {
                    if (widget.labelVisualBoxItemAutoWidthOn) {
                        finalItemWidth = 'auto';
                    } else if (widget.labelVisualBoxItemWidthOn) {
                        finalItemWidth = widget.labelVisualBoxItemWidthOn;
                    }
                } else if (isOff) {
                    if (widget.labelVisualBoxItemAutoWidthOff) {
                        finalItemWidth = 'auto';
                    } else if (widget.labelVisualBoxItemWidthOff) {
                        finalItemWidth = widget.labelVisualBoxItemWidthOff;
                    }
                }

                if (isOn && widget.labelVisualBoxItemHeightOn) finalItemHeight = widget.labelVisualBoxItemHeightOn;
                else if (isOff && widget.labelVisualBoxItemHeightOff) finalItemHeight = widget.labelVisualBoxItemHeightOff;

                // Visibility Logic
                const hideItem = (isOn && widget.labelVisualBoxItemHideOn) ||
                    (isOff && widget.labelVisualBoxItemHideOff) ||
                    (!isOn && !isOff && widget.labelVisualBoxItemHideDefault);

                if (hideItem) {
                    return null; // Don't render, even in edit mode so user can see effect
                }

                let hideName = false;
                if (isOn && widget.labelVisualBoxNameHideOn) hideName = true;
                if (isOff && widget.labelVisualBoxNameHideOff) hideName = true;
                if (!isOn && !isOff && widget.labelVisualBoxNameHideDefault) hideName = true;

                let hideState = false;
                if (isOn && widget.labelVisualBoxStateHideOn) hideState = true;
                if (isOff && widget.labelVisualBoxStateHideOff) hideState = true;
                if (!isOn && !isOff && widget.labelVisualBoxStateHideDefault) hideState = true;

                let hideIcon = false;
                if (isOn && widget.labelVisualBoxIconHideOn) hideIcon = true;
                if (isOff && widget.labelVisualBoxIconHideOff) hideIcon = true;
                if (!isOn && !isOff && widget.labelVisualBoxIconHideDefault) hideIcon = true;

                const showName = widget.labelVisualBoxShowName && !hideName;
                const showState = widget.labelVisualBoxShowState && !hideState;
                const showIcon = widget.labelVisualBoxShowIcon && !hideIcon;

                // Text Formatting
                const nameX = widget.labelVisualBoxNameX ?? 10;
                const nameY = widget.labelVisualBoxNameY ?? 80;
                const stateX = widget.labelVisualBoxStateX ?? 80;
                const stateY = widget.labelVisualBoxStateY ?? 80;
                const iconX = widget.labelVisualBoxIconX ?? 10;
                const iconY = widget.labelVisualBoxIconY ?? 10;

                const posUnit = widget.labelVisualBoxPositioningMode === 'pixels' ? 'px' : '%';

                // Transformations
                // Needed for transforms that reference other entities
                const allEntities = entitiesByConnection.get(activeConnId || '') || {};

                let displayName = entity.attributes.friendly_name || entity.id;
                if (widget.labelVisualBoxNameTransforms) {
                    const res = applyTransforms(displayName, widget.labelVisualBoxNameTransforms, allEntities);
                    displayName = typeof res === 'object' ? res.value : res;
                    // If unit returned? usually Name doesn't have unit, but we could append if we wanted.
                    if (typeof res === 'object' && res.unit) displayName += ` ${res.unit}`;
                }

                let displayState = entity.state;
                if (widget.labelVisualBoxStateTransforms) {
                    const res = applyTransforms(displayState, widget.labelVisualBoxStateTransforms, allEntities);
                    displayState = typeof res === 'object' ? res.value : res;
                    if (typeof res === 'object' && res.unit) displayState += ` ${res.unit}`;
                }

                // Sizer Content (Ghost) logic for Auto Width
                let sizerContent: React.ReactNode = null;
                const isAutoWidth = finalItemWidth === 'auto';

                if (isAutoWidth) {
                    // Construct a ghost stack that mimics the content dimensions
                    sizerContent = (
                        <div className="flex flex-col items-center justify-center p-1" style={{ minWidth: 'min-content' }}>
                            {/* Padding matches the absolute padding or safe area */}
                            {showName && (
                                <div style={{
                                    fontSize: `${widget.labelVisualBoxNameFontSize ?? 12}px`,
                                    fontFamily: widget.labelVisualBoxNameFontFamily,
                                    fontWeight: widget.labelVisualBoxNameFontWeight,
                                    whiteSpace: 'nowrap',
                                    padding: '0 4px', // Match the visual padding
                                    lineHeight: '1.2'
                                }}>
                                    {displayName}
                                </div>
                            )}
                            {showState && (
                                <div style={{
                                    fontSize: `${widget.labelVisualBoxStateFontSize ?? 12}px`,
                                    fontFamily: widget.labelVisualBoxStateFontFamily,
                                    fontWeight: widget.labelVisualBoxStateFontWeight,
                                    whiteSpace: 'nowrap',
                                    padding: '0 4px',
                                    marginTop: '2px', // Approximate spacing
                                    lineHeight: '1.2'
                                }}>
                                    {displayState}
                                </div>
                            )}
                            {/* Ensure minimal height if only icon is shown? Icon usually fits in standard sizing. 
                               But if text is auto, we want to ensure text fits. */}
                        </div>
                    );
                }

                return (
                    <VisualBoxItem
                        key={entity.id}
                        width={finalItemWidth}
                        height={finalItemHeight}
                        sizerContent={sizerContent}
                        shape={widget.visualBoxShape}
                        // Pass computed visual effects
                        backgroundColor={currentItemBgColor}
                        borderColor={currentItemBorderColor}
                        borderWidth={widget.borderWidth}
                        glassEffectOutlineWidth={widget.glassEffectOutlineWidth}
                        glassEffectOutlineColor={widget.glassEffectOutlineColor}
                        enableFloatingDotsEffect={widget.enableFloatingDotsEffect}
                        enableModernGradientEffect={widget.enableModernGradientEffect}
                        enableAnimatedGradientEffect={widget.enableAnimatedGradientEffect}
                        enableGlassEffect={widget.enableGlassEffect}
                        enableLiftedPanelEffect={widget.enableLiftedPanelEffect}
                        enableSunkenPanelEffect={widget.enableSunkenPanelEffect}
                        enableInnerShadowEffect={widget.enableInnerShadowEffect}
                        disableSpecialEffects={false}
                        effectConfig={widget}

                        // Animation
                        animationType={widget.animationType}
                        animationDuration={widget.animationDuration}
                        animationRotationSpeed={widget.animationRotationSpeed}

                        onClick={handleEntityClick}
                        className={(!isEditing && isToggle) ? 'cursor-pointer' : ''}
                        style={{ position: 'relative' }}
                    >
                        {/* Content Layer - Pointer events none passed to children, but we utilize z-indexes now */}
                        <div className="absolute inset-0 pointer-events-none">
                            {showName && (
                                <div
                                    className={cn("absolute", !widget.labelVisualBoxNameWrap && "whitespace-nowrap overflow-hidden text-ellipsis max-w-full px-1")}
                                    style={{
                                        left: `${nameX}${posUnit}`,
                                        top: `${nameY}${posUnit}`,
                                        transform: `translate(${widget.labelVisualBoxNameTextAlign === 'left' ? '0%' : widget.labelVisualBoxNameTextAlign === 'right' ? '-100%' : '-50%'}, -50%)`,
                                        fontSize: `${widget.labelVisualBoxNameFontSize ?? 12}px`,
                                        fontFamily: widget.labelVisualBoxNameFontFamily,
                                        fontWeight: widget.labelVisualBoxNameFontWeight,
                                        textAlign: widget.labelVisualBoxNameTextAlign || 'center',
                                        color: currentNameColor,
                                        zIndex: widget.labelVisualBoxNameZIndex ?? 10,

                                        // Wrap & Line Clamp Logic
                                        whiteSpace: widget.labelVisualBoxNameWrap ? 'normal' : 'nowrap',
                                        overflow: 'hidden',
                                        maxWidth: '100%',
                                        padding: '0 4px',
                                        display: widget.labelVisualBoxNameWrap ? '-webkit-box' : 'block',
                                        WebkitLineClamp: widget.labelVisualBoxNameWrap ? (widget.labelVisualBoxNameMaxLines ?? 2) : undefined,
                                        WebkitBoxOrient: widget.labelVisualBoxNameWrap ? 'vertical' : undefined,
                                    }}
                                >
                                    {displayName}
                                </div>
                            )}
                            {showState && (
                                <div
                                    className={cn("absolute", !widget.labelVisualBoxStateWrap && "whitespace-nowrap px-1")}
                                    style={{
                                        left: `${stateX}${posUnit}`,
                                        top: `${stateY}${posUnit}`,
                                        transform: `translate(${widget.labelVisualBoxStateTextAlign === 'left' ? '0%' : widget.labelVisualBoxStateTextAlign === 'right' ? '-100%' : '-50%'}, -50%)`,
                                        fontSize: `${widget.labelVisualBoxStateFontSize ?? 12}px`,
                                        fontFamily: widget.labelVisualBoxStateFontFamily,
                                        fontWeight: widget.labelVisualBoxStateFontWeight,
                                        textAlign: widget.labelVisualBoxStateTextAlign || 'center',
                                        color: currentStateColor,
                                        zIndex: widget.labelVisualBoxStateZIndex ?? 10,

                                        // Wrap & Line Clamp Logic
                                        whiteSpace: widget.labelVisualBoxStateWrap ? 'normal' : 'nowrap',
                                        overflow: 'hidden',
                                        maxWidth: '100%',
                                        padding: '0 4px',
                                        display: widget.labelVisualBoxStateWrap ? '-webkit-box' : 'block',
                                        WebkitLineClamp: widget.labelVisualBoxStateWrap ? (widget.labelVisualBoxStateMaxLines ?? 2) : undefined,
                                        WebkitBoxOrient: widget.labelVisualBoxStateWrap ? 'vertical' : undefined,
                                    }}
                                >
                                    {displayState}
                                </div>
                            )}

                            {/* Icon Rendering */}
                            {showIcon && widget.labelVisualBoxIconName && (
                                <div
                                    className="absolute flex items-center justify-center pointer-events-none"
                                    style={{
                                        left: `${iconX}${posUnit}`,
                                        top: `${iconY}${posUnit}`,
                                        transform: `translate(${widget.labelVisualBoxIconAlign === 'left' ? '0%' : widget.labelVisualBoxIconAlign === 'right' ? '-100%' : '-50%'}, -50%)`,
                                        width: `${(widget.labelVisualBoxIconSize ?? 24) * 1.5}px`,
                                        height: `${(widget.labelVisualBoxIconSize ?? 24) * 1.5}px`,
                                        backgroundColor: currentIconBgColor,
                                        borderRadius: '50%',
                                        zIndex: widget.labelVisualBoxIconZIndex ?? 5,
                                    }}
                                >
                                    <RenderedIcon
                                        name={widget.labelVisualBoxIconName}
                                        size={widget.labelVisualBoxIconSize ?? 24}
                                        color={currentIconColor}
                                    />
                                </div>
                            )}
                        </div>
                    </VisualBoxItem>
                );
            })}

            {displayEntities.length === 0 && isEditing && (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs p-4 text-center border border-dashed border-muted">
                    Select Labels in Properties to see entities. <br /> (Check if "Refresh Labels" is needed)
                </div>
            )}

            {showDragHandle && (
                <div
                    className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150"
                    title="Drag widget"
                >
                    <GripVertical size={14} />
                </div>
            )}
        </div>
    );
};

// Helper for icons (using the existing icons map instead of dynamic imports for performance)
import { icons } from '@/components/icons';
import { LucideProps } from 'lucide-react';

const RenderedIcon = ({ name, ...props }: LucideProps & { name: string }) => {
    // Try exact
    let IconComponent = (icons as any)[name];

    // 2. Try prepending '-' (common cause of failure if keys are like '-lightbulb')
    if (!IconComponent && !name.startsWith('-')) {
        IconComponent = (icons as any)[`-${name}`];
    }

    // 3. Try toKebabCase equivalents if needed (e.g. "Lightbulb" -> "-lightbulb")
    if (!IconComponent) {
        // Simple heuristic: lowercase it and add hyphen if missing
        const lower = name.toLowerCase();
        IconComponent = (icons as any)[lower] || (icons as any)[`-${lower}`];
    }

    if (!IconComponent) return null; // Or return default icon? User mentioned happy face was bad.
    return <IconComponent {...props} />;
};
