'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import {
    DEFAULT_COLOR_PICKER_COLOR_TEMPS,
    DEFAULT_COLOR_PICKER_DOT_SIZE,
    DEFAULT_COLOR_PICKER_GAP,
    DEFAULT_COLOR_PICKER_COLUMNS,
    DEFAULT_COLOR_PICKER_ROWS,
    DEFAULT_COLOR_PICKER_PRESET,
    DEFAULT_COLOR_PICKER_COLOR_COUNT,
    getColorPickerColors,
} from './widget-properties/properties-constants';

interface ColorPickerWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed?: boolean;
    entities: Record<string, DisplayEntity>;
    callService: (configId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const hexToRgb = (hex: string): [number, number, number] | null => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result
        ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)]
        : null;
};

const rgbToHex = (r: number, g: number, b: number): string => {
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
};

// Color temperature to visual color (approximate)
const kelvinToHex = (kelvin: number): string => {
    // Simplified warm-to-cool gradient
    if (kelvin <= 2700) return '#FFB366'; // Very warm
    if (kelvin <= 3000) return '#FFC77D'; // Warm white
    if (kelvin <= 4000) return '#FFE4B5'; // Neutral warm
    if (kelvin <= 5000) return '#FFFAFA'; // Daylight
    return '#E0EFFF'; // Cool white
};

interface ColorDotProps {
    color: string;
    isActive: boolean;
    isEditing: boolean;
    size: number;
    onClick: () => void;
}

const ColorDot: React.FC<ColorDotProps> = ({ color, isActive, isEditing, size, onClick }) => (
    <button
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        disabled={isEditing}
        className={cn(
            "rounded-full transition-all duration-300 flex-shrink-0 border border-white/20",
            isActive ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110 shadow-lg' : 'opacity-80 hover:opacity-100 hover:scale-105',
            isEditing && "cursor-not-allowed"
        )}
        style={{
            backgroundColor: color,
            width: size,
            height: size,
            boxShadow: isActive ? `0 0 12px ${color}` : undefined,
        }}
    />
);

export const ColorPickerWidget: React.FC<ColorPickerWidgetProps> = ({
    widget,
    isEditing,
    isDimmed,
    entities: primaryConnectionEntities,
    callService,
    onMouseDown,
}) => {
    const { entitiesByConnection } = useEntityStore();
    const { activeConnectionDetails } = useHomeAssistant();

    // Get effective entities based on connection
    const effectiveEntities = useMemo(() => {
        const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
        if (selectedConnId) {
            return entitiesByConnection.get(selectedConnId) || {};
        }
        return primaryConnectionEntities || {};
    }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

    const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

    // Configuration values with defaults
    const layout = widget.colorPickerLayout || 'grid';
    const dotSize = widget.colorPickerDotSize ?? DEFAULT_COLOR_PICKER_DOT_SIZE;
    const gap = widget.colorPickerGap ?? DEFAULT_COLOR_PICKER_GAP;
    const columns = widget.colorPickerColumns ?? DEFAULT_COLOR_PICKER_COLUMNS;
    const rows = widget.colorPickerRows ?? DEFAULT_COLOR_PICKER_ROWS;
    const enableColors = widget.colorPickerEnableColors ?? true;
    const enableColorTemp = widget.colorPickerEnableColorTemp ?? false;
    const colorTemps = widget.colorPickerColorTemps || DEFAULT_COLOR_PICKER_COLOR_TEMPS;

    // Get colors based on preset and count
    const colors = useMemo(() => getColorPickerColors(
        widget.colorPickerPreset || DEFAULT_COLOR_PICKER_PRESET,
        widget.colorPickerColorCount || DEFAULT_COLOR_PICKER_COLOR_COUNT,
        widget.colorPickerColors
    ), [widget.colorPickerPreset, widget.colorPickerColorCount, widget.colorPickerColors]);

    // Current state from entity
    const [currentColor, setCurrentColor] = useState<string | null>(null);
    const [currentTemp, setCurrentTemp] = useState<number | null>(null);

    // Sync state from entity
    useEffect(() => {
        if (entity) {
            if (entity.attributes?.rgb_color) {
                const [r, g, b] = entity.attributes.rgb_color;
                setCurrentColor(rgbToHex(r, g, b));
            }
            if (entity.attributes?.color_temp_kelvin) {
                setCurrentTemp(entity.attributes.color_temp_kelvin);
            }
        }
    }, [entity]);

    // Handle color selection
    const handleColorSelect = useCallback((color: string) => {
        if (isEditing || !entity || !widget.entityId) return;

        // Optimistic update
        setCurrentColor(color);
        setCurrentTemp(null);

        const rgb = hexToRgb(color);
        if (rgb) {
            const connectionIdToUse = widget.haConnectionId || null;
            callService(connectionIdToUse, 'light', 'turn_on', { rgb_color: rgb }, { entity_id: widget.entityId })
                .catch(err => console.error("Error setting light color:", err));
        }
    }, [isEditing, entity, widget.entityId, widget.haConnectionId, callService]);

    // Handle temperature selection
    const handleTempSelect = useCallback((temp: number) => {
        if (isEditing || !entity || !widget.entityId) return;

        // Optimistic update
        setCurrentTemp(temp);
        setCurrentColor(null);

        const connectionIdToUse = widget.haConnectionId || null;
        callService(connectionIdToUse, 'light', 'turn_on', { color_temp_kelvin: temp }, { entity_id: widget.entityId })
            .catch(err => console.error("Error setting light temperature:", err));
    }, [isEditing, entity, widget.entityId, widget.haConnectionId, callService]);

    // Check if a color is currently active
    const isColorActive = useCallback((color: string): boolean => {
        if (!currentColor) return false;
        return currentColor.toUpperCase() === color.toUpperCase();
    }, [currentColor]);

    // Check if a temperature is currently active
    const isTempActive = useCallback((temp: number): boolean => {
        if (currentTemp === null) return false;
        // Allow some tolerance for temperature matching
        return Math.abs(currentTemp - temp) < 150;
    }, [currentTemp]);

    // Render colors based on layout
    const renderColors = () => {
        if (!enableColors) return null;

        switch (layout) {
            case 'circle':
                return renderCircleLayout(colors);
            case 'diamond':
                return renderDiamondLayout(colors);
            case 'grid':
            default:
                return renderGridLayout(colors);
        }
    };

    // Grid Layout: Wrapping grid that shows all colors
    const renderGridLayout = (items: string[]) => {
        return (
            <div
                className="flex flex-wrap justify-center items-center overflow-auto"
                style={{ gap, maxHeight: '100%' }}
            >
                {items.map((color, index) => (
                    <ColorDot
                        key={`${color}-${index}`}
                        color={color}
                        isActive={isColorActive(color)}
                        isEditing={isEditing}
                        size={dotSize}
                        onClick={() => handleColorSelect(color)}
                    />
                ))}
            </div>
        );
    };

    // Circle Layout: Colors arranged in a circle
    const renderCircleLayout = (items: string[]) => {
        const radius = Math.min(widget.width, widget.height) / 2 - dotSize;
        const centerX = widget.width / 2;
        const centerY = widget.height / 2;

        return (
            <div className="relative w-full h-full">
                {items.map((color, index) => {
                    const angle = (2 * Math.PI * index) / items.length - Math.PI / 2;
                    const x = centerX + radius * Math.cos(angle) - dotSize / 2;
                    const y = centerY + radius * Math.sin(angle) - dotSize / 2;

                    return (
                        <div
                            key={`${color}-${index}`}
                            className="absolute"
                            style={{ left: x, top: y }}
                        >
                            <ColorDot
                                color={color}
                                isActive={isColorActive(color)}
                                isEditing={isEditing}
                                size={dotSize}
                                onClick={() => handleColorSelect(color)}
                            />
                        </div>
                    );
                })}
            </div>
        );
    };

    // Diamond Layout: Pyramid/triangle arrangement that shows all colors
    const renderDiamondLayout = (items: string[]) => {
        // Calculate starting row width to fit all colors in a pyramid
        // Pyramid with n rows has n*(n+1)/2 total items
        // Solve for n: n = (-1 + sqrt(1 + 8*total)) / 2
        const total = items.length;
        const calculatedRows = Math.ceil((-1 + Math.sqrt(1 + 8 * total)) / 2);
        const startWidth = calculatedRows;

        // Create pyramid rows: 1st row has most colors, each subsequent row has one less
        const rowCounts: number[] = [];
        let remaining = total;
        let currentWidth = startWidth;

        while (remaining > 0 && currentWidth > 0) {
            const count = Math.min(currentWidth, remaining);
            rowCounts.push(count);
            remaining -= count;
            currentWidth--;
        }

        let colorIndex = 0;
        return (
            <div className="flex flex-col items-center justify-center h-full overflow-auto" style={{ gap }}>
                {rowCounts.map((count, rowIndex) => (
                    <div key={rowIndex} className="flex justify-center" style={{ gap }}>
                        {Array.from({ length: count }).map((_, i) => {
                            const color = items[colorIndex++] || items[0];
                            return (
                                <ColorDot
                                    key={`${color}-${rowIndex}-${i}`}
                                    color={color}
                                    isActive={isColorActive(color)}
                                    isEditing={isEditing}
                                    size={dotSize}
                                    onClick={() => handleColorSelect(color)}
                                />
                            );
                        })}
                    </div>
                ))}
            </div>
        );
    };

    // Render color temperature row
    const renderColorTemps = () => {
        if (!enableColorTemp) return null;

        return (
            <div
                className={cn(
                    "flex justify-center items-center",
                    // Only a *separator* border when the color row renders above it.
                    // When temps are the only row, the top border was a stray line.
                    enableColors && "mt-2 pt-2 border-t border-white/10"
                )}
                style={{ gap }}
            >
                {colorTemps.map((temp) => (
                    <ColorDot
                        key={temp}
                        color={kelvinToHex(temp)}
                        isActive={isTempActive(temp)}
                        isEditing={isEditing}
                        size={dotSize * 0.8}
                        onClick={() => handleTempSelect(temp)}
                    />
                ))}
            </div>
        );
    };

    return (
        <div
            onMouseDown={isEditing ? onMouseDown : undefined}
            className={cn(
                "absolute flex flex-col justify-center items-center p-3 rounded-2xl overflow-hidden",
                !widget.transparentBackground && "bg-slate-900/80 backdrop-blur-sm",
                !widget.noBorder && "border border-white/10",
                isEditing && "cursor-grab",
                isEditing && isDimmed && "opacity-50",
            )}
            style={{
                left: widget.x,
                top: widget.y,
                width: widget.width,
                height: widget.height,
                // Default to auto so stacking follows DOM/array order like other
                // widgets; a hardcoded z-index floated this above `auto` widgets.
                zIndex: widget.zIndex ?? undefined,
                borderRadius: widget.borderRadius ?? 16,
            }}
        >
            {!entity && (
                <div className="text-xs text-muted-foreground text-center p-2">
                    Select a light entity
                </div>
            )}
            {entity && (
                <>
                    {renderColors()}
                    {renderColorTemps()}
                </>
            )}
        </div>
    );
};
