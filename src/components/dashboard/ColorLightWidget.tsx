'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { Power, Sun, Palette, MoreHorizontal, Lightbulb, User } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { Glow } from './shared/Glow';
import {
    getFriendlyNameHelper,
    DEFAULT_ANIMATION_TYPE,
    DEFAULT_ANIMATION_DURATION,
    DEFAULT_ROTATION_SPEED,
} from './widget-properties/properties-constants';

interface ColorLightWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed?: boolean;
    entities: Record<string, DisplayEntity>;
    callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const COLORS = [
    '#ef4444', // red-500
    '#f97316', // orange-500
    '#f59e0b', // amber-500
    '#eab308', // yellow-500
    '#84cc16', // lime-500
    '#22c55e', // green-500

    '#10b981', // emerald-500
    '#14b8a6', // teal-500
    '#06b6d4', // cyan-500
    '#3b82f6', // blue-500
    '#6366f1', // indigo-500

    '#8b5cf6', // violet-500
    '#a855f7', // purple-500
    '#d946ef', // fuchsia-500
    '#f43f5e', // rose-500
];

const hexToRgb = (hex: string): [number, number, number] | null => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result
        ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
        : null;
};

const rgbToHex = (r: number, g: number, b: number): string => {
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
};

const ColorButton = ({ color, currentColor, isEditing, onClick }: { color: string, currentColor: string, isEditing: boolean, onClick: (c: string) => void }) => (
    <button
        onClick={(e) => { e.stopPropagation(); onClick(color); }}
        disabled={isEditing}
        className={cn(
            "w-6 h-6 rounded-full transition-all duration-500 flex-shrink-0 border border-white/10",
            currentColor === color ? 'scale-125 shadow-lg ring-2 ring-white ring-offset-2 ring-offset-slate-900' : 'hover:scale-110 opacity-70 hover:opacity-100',
            isEditing && "cursor-not-allowed"
        )}
        style={{ backgroundColor: color }}
    />
);

export const ColorLightWidget: React.FC<ColorLightWidgetProps> = ({
    widget,
    isEditing,
    isDimmed,
    entities: primaryConnectionEntities,
    callService,
    onMouseDown,
}) => {
    const [currentBrightnessPct, setCurrentBrightnessPct] = useState<number>(0);
    const [isBrightnessDragging, setIsBrightnessDragging] = useState(false);

    // Optimistic State
    const [optimisticIsOn, setOptimisticIsOn] = useState<boolean | null>(null);
    const optimisticTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const { entitiesByConnection } = useEntityStore();
    const { activeConnectionDetails } = useHomeAssistant();

    const effectiveEntities = useMemo(() => {
        const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
        if (selectedConnId) {
            return entitiesByConnection.get(selectedConnId) || {};
        }
        return primaryConnectionEntities || {};
    }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

    const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
    const isLightOn = optimisticIsOn !== null ? optimisticIsOn : (entity?.state === 'on');

    // Reconciliation
    useEffect(() => {
        if (entity && optimisticIsOn !== null) {
            const actualIsOn = entity.state === 'on';
            if (actualIsOn === optimisticIsOn) {
                if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
                setOptimisticIsOn(null);
            }
        }
    }, [entity?.state, optimisticIsOn]);

    const displayName = widget.customDisplayName || getFriendlyNameHelper(widget.entityId, effectiveEntities);

    // Try to get room/area from attributes or just use a placeholder
    // In a real app, area_id registry lookup would be better, but we'll try to guess or leave blank
    const roomName = entity?.attributes?.area_name || entity?.attributes?.room || 'ROOM';

    // Current color
    const [currentColor, setCurrentColor] = useState<string>('#3b82f6');

    useEffect(() => {
        if (entity) {
            if (entity.state === 'on' && typeof entity.attributes.brightness === 'number' && !isBrightnessDragging) {
                setCurrentBrightnessPct(Math.round((entity.attributes.brightness / 255) * 100));
            } else if (entity.state === 'off' && !isBrightnessDragging) {
                setCurrentBrightnessPct(0);
            }

            if (entity.attributes.rgb_color) {
                const [r, g, b] = entity.attributes.rgb_color;
                setCurrentColor(rgbToHex(r, g, b));
            }
        }
    }, [entity, isBrightnessDragging]);

    const handleToggle = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isEditing || !entity || !widget.entityId) return;

        const nextState = !isLightOn;
        setOptimisticIsOn(nextState);

        if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
        optimisticTimeoutRef.current = setTimeout(() => {
            setOptimisticIsOn(null);
        }, 5000);

        const connectionIdToUse = widget.haConnectionId || null;
        callService(connectionIdToUse, 'light', 'toggle', undefined, { entity_id: widget.entityId })
            .catch(err => {
                console.error("Error toggling light:", err);
                if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
                setOptimisticIsOn(null);
            });
    };

    const handleBrightnessChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseInt(e.target.value);
        setCurrentBrightnessPct(val);
    };

    const handleBrightnessCommit = useCallback(() => {
        setIsBrightnessDragging(false);
        if (!entity || !widget.entityId) return; // Should we allow setting brightness when off? Usually turns it on.

        const connectionIdToUse = widget.haConnectionId || null;
        const serviceData: Record<string, any> = { brightness_pct: currentBrightnessPct };

        callService(connectionIdToUse, 'light', 'turn_on', serviceData, { entity_id: widget.entityId })
            .catch(err => console.error("Error setting light brightness:", err));
    }, [currentBrightnessPct, entity, widget.entityId, widget.haConnectionId, callService]);

    const handleColorSelect = (color: string) => {
        if (isEditing || !entity || !widget.entityId) return;

        // Optimistic update
        setCurrentColor(color);

        const rgb = hexToRgb(color);
        if (rgb) {
            const connectionIdToUse = widget.haConnectionId || null;
            callService(connectionIdToUse, 'light', 'turn_on', { rgb_color: rgb }, { entity_id: widget.entityId })
                .catch(err => console.error("Error setting light color:", err));
        }
    };

    // Calculate a random delay based on ID for staggered animations if we had multiple
    const animationDelay = '0s';

    // Expansion State
    const [isExpanded, setIsExpanded] = useState(false);
    const expandTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleWidgetClick = () => {
        if (isEditing) return;

        // If not configured to expand, do nothing special (besides existing interactions)
        if (!widget.expandedHeight) return;

        if (isExpanded) {
            // Collapse immediately if already expanded
            setIsExpanded(false);
            if (expandTimeoutRef.current) clearTimeout(expandTimeoutRef.current);
        } else {
            // Expand
            setIsExpanded(true);
            // Setup auto-close if configured
            if (widget.autoCloseDelay && widget.autoCloseDelay > 0) {
                if (expandTimeoutRef.current) clearTimeout(expandTimeoutRef.current);
                expandTimeoutRef.current = setTimeout(() => {
                    setIsExpanded(false);
                }, widget.autoCloseDelay * 1000);
            }
        }
    };

    // Cleanup timeout on unmount
    useEffect(() => {
        return () => {
            if (expandTimeoutRef.current) clearTimeout(expandTimeoutRef.current);
        };
    }, []);

    // Slider flow color style
    const sliderStyle = {
        '--slider-color': currentColor,
    } as React.CSSProperties;

    // Animation Properties
    const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
    const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
    const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

    const inlineStyleVars: Record<string, any> = {
        '--animation-duration': `${animationDuration}s`,
        '--animation-rotation-speed': `${animationRotationSpeed}s`,
    };

    return (
        <div
            onMouseDown={isEditing ? onMouseDown : undefined}
            onClick={handleWidgetClick}
            className={cn(
                // `isolate` forces a stacking context so the inner content's
                // z-10 (power button, name) can't escape and float above other
                // widgets now that the root defaults to z-index:auto.
                "relative group cursor-default isolate",
                !isEditing && "hover:scale-[1.03] active:scale-95", // Scale effect only when not editing
                isEditing && "cursor-grab",
                isExpanded && "z-50", // Ensure high z-index when expanded
                animationType === 'fade' && 'animate-fade-in-out',
                animationType === 'rotate' && 'animate-spin-continuous',
                animationType === 'shimmer' && 'animate-shimmer',
                animationType === 'glitch' && 'animate-glitch',
                animationType === 'bass' && 'animate-bass',
            )}
            style={{
                left: widget.x,
                top: widget.y,
                width: widget.width,
                height: isExpanded ? (widget.expandedHeight || widget.height) : widget.height,
                // Stacking is driven by DOM/array order (reorderWidgets). Forcing a
                // positive z-index here floated this widget above every `auto`
                // widget regardless of stack position. Default to auto; only pop
                // to the front while expanded, or honor an explicit zIndex if set.
                zIndex: isExpanded ? 50 : (widget.zIndex ?? undefined),
                position: 'absolute',
                animationDelay,
                ...inlineStyleVars
            } as React.CSSProperties}
        >
            {/* Morphing Background Layer */}
            {widget.showBackgroundGlow !== false && (
                <div className={cn(
                    "absolute inset-0 transition-all duration-1000 ease-in-out",
                    "animate-morph",
                    isLightOn ? 'bg-slate-800/90 shadow-[0_0_50px_-12px_rgba(0,0,0,0.5)]' : 'bg-slate-950/40 border border-slate-800/50',
                    isEditing && isDimmed && "opacity-50",
                    isExpanded ? "shadow-2xl ring-1 ring-white/10 scale-100" : "scale-90", // Scale down slightly when collapsed
                )}
                    style={{
                        borderRadius: '30px'
                    }}
                />
            )}

            {/* Dynamic Background Glow */}
            {isLightOn && widget.showBackgroundGlow !== false && (
                <Glow color={currentColor} className="opacity-60 blur-3xl scale-150 z-0" />
            )}

            {/* Content Container - Safe from clipping */}
            <div className="relative z-10 flex flex-col justify-between h-full p-6 overflow-hidden">
                <div className="flex justify-between items-start relative flex-shrink-0">
                    <div className="space-y-0.5 truncate pr-2 flex-1">
                        <div className="flex items-center gap-2" style={{ justifyContent: widget.nameTextAlign === 'center' ? 'center' : widget.nameTextAlign === 'right' ? 'flex-end' : 'flex-start' }}>
                            <h3
                                className={cn("transition-all duration-700 truncate", isLightOn ? 'text-white' : 'text-slate-500')}
                                style={{
                                    fontFamily: widget.nameFontFamily || 'Inter',
                                    fontSize: `${widget.nameFontSize || 18}px`,
                                    fontWeight: widget.nameFontWeight || '700',
                                }}
                            >
                                {displayName}
                            </h3>
                            {isLightOn && (
                                <span className={cn("w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse flex-shrink-0 mb-1")} />
                            )}
                        </div>
                        <div className="flex items-center gap-2" style={{ justifyContent: widget.roomTextAlign === 'center' ? 'center' : widget.roomTextAlign === 'right' ? 'flex-end' : 'flex-start' }}>
                            <span
                                className="text-slate-500 uppercase tracking-widest truncate"
                                style={{
                                    fontFamily: widget.roomFontFamily || 'Inter',
                                    fontSize: `${widget.roomFontSize || 10}px`,
                                    fontWeight: widget.roomFontWeight || '700',
                                }}
                            >
                                {widget.customRoomName || roomName}
                            </span>
                        </div>
                    </div>
                    <button
                        onClick={handleToggle}
                        className={cn(
                            "p-3.5 rounded-full transition-all duration-500 transform flex-shrink-0 outline-none",
                            isLightOn
                                ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/40 rotate-0'
                                : 'bg-slate-900 text-slate-600 rotate-45 border border-slate-800',
                            !isEditing && "active:scale-90 hover:brightness-110"
                        )}
                    >
                        <Power size={22} />
                    </button>
                </div>

                {/* Controls Area */}
                <div className={cn(
                    "mt-2 space-y-5 transition-all duration-700 relative overflow-y-auto overflow-x-hidden no-scrollbar pb-2",
                    (isLightOn && isExpanded) ? 'opacity-100 translate-y-0 delay-200' : 'opacity-0 pointer-events-none translate-y-4'
                )}>
                    {/* Brightness Flow Slider */}
                    <div className="space-y-2.5">
                        <div className="flex justify-between items-center text-[10px] text-slate-400 font-black uppercase tracking-tighter">
                            <span className="flex items-center gap-1.5"><Sun size={12} className="text-blue-400" /> Brightness</span>
                            <span className="bg-slate-900/50 px-2 py-0.5 rounded-md border border-slate-800">{currentBrightnessPct}%</span>
                        </div>
                        <div className="relative h-2 w-full group/slider" onClick={(e) => e.stopPropagation() /* Prevent collapsing when clicking slider */}>
                            <input
                                type="range"
                                min="0"
                                max="100"
                                value={currentBrightnessPct}
                                onMouseDown={() => !isEditing && setIsBrightnessDragging(true)}
                                onTouchStart={() => !isEditing && setIsBrightnessDragging(true)}
                                onMouseUp={handleBrightnessCommit}
                                onTouchEnd={handleBrightnessCommit}
                                onChange={handleBrightnessChange}
                                disabled={isEditing}
                                className={cn(
                                    "absolute inset-0 w-full h-2 bg-slate-900 rounded-full appearance-none cursor-pointer accent-blue-500 z-20 opacity-0",
                                    isEditing && "cursor-not-allowed"
                                )}
                            />
                            {/* Custom Track with Flow Animation */}
                            <div className="absolute inset-0 bg-slate-900 rounded-full overflow-hidden h-2">
                                <div
                                    className={cn("h-full transition-all duration-300 ease-out", isLightOn ? 'slider-flow' : 'bg-slate-700')}
                                    style={{
                                        width: `${currentBrightnessPct}%`,
                                        filter: `drop-shadow(0 0 8px ${isLightOn ? 'rgba(59,130,246,0.5)' : 'transparent'})`,
                                        ...sliderStyle
                                    }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Dynamic Color Palette */}
                    <div className="space-y-2.5">
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-black uppercase tracking-tighter">
                            <Palette size={12} className="text-blue-400" /> Atmosphere
                        </div>
                        <div className="flex flex-col gap-2 bg-slate-900/30 p-3 rounded-2xl border border-white/5 backdrop-blur-sm"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Row 1: 6 colors */}
                            <div className="flex justify-center gap-2">
                                {COLORS.slice(0, 6).map((c) => (
                                    <ColorButton key={c} color={c} currentColor={currentColor} isEditing={isEditing} onClick={handleColorSelect} />
                                ))}
                            </div>
                            {/* Row 2: 5 colors */}
                            <div className="flex justify-center gap-2">
                                {COLORS.slice(6, 11).map((c) => (
                                    <ColorButton key={c} color={c} currentColor={currentColor} isEditing={isEditing} onClick={handleColorSelect} />
                                ))}
                            </div>
                            {/* Row 3: 4 colors */}
                            <div className="flex justify-center gap-2">
                                {COLORS.slice(11, 15).map((c) => (
                                    <ColorButton key={c} color={c} currentColor={currentColor} isEditing={isEditing} onClick={handleColorSelect} />
                                ))}
                            </div>
                        </div>
                    </div>
                </div>


            </div>
        </div>
    );
};
