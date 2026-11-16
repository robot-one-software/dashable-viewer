'use client';

/**
 * useStyleTemplate Hook
 * 
 * Resolves the effective configuration for a widget by merging its linked
 * Style Template (if any) with its own configuration.
 * 
 * When a widget is linked to a style template (styleTemplateMode === 'link'),
 * the template's style properties take precedence over the widget's own values.
 * 
 * When a widget has copied a style template (styleTemplateMode === 'copy'),
 * the style was already applied to the widget's config at copy time, so no
 * runtime merging is needed.
 * 
 * IMPORTANT: Any widget that should support Style Templates must use this hook
 * at the top of its renderer component. See target widgets:
 * - ButtonWidget
 * - SliderWidget
 * - ToggleSliderWidget
 * - PowerButtonWidget
 * - LightControlWidget
 * 
 * @see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
 * @see src/types/styleTemplates.ts for StyleTemplateConfig
 */

import { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { useStyleTemplateStore } from '@/stores/styleTemplateStore';
import { STYLE_PROPERTY_KEYS } from '@/lib/style-properties';

/**
 * Resolves the effective widget configuration with style template applied.
 * 
 * @param widget - The widget configuration
 * @returns The effective configuration with template styles merged (if linked)
 * 
 * @example
 * ```tsx
 * function ButtonWidget({ widget }: ButtonWidgetProps) {
 *   const effectiveWidget = useStyleTemplate(widget);
 *   
 *   // Use effectiveWidget for all style properties
 *   const backgroundColor = effectiveWidget.backgroundColor || '#000';
 *   // ...
 * }
 * ```
 */
export function useStyleTemplate(widget: WidgetConfig): WidgetConfig {
    // Subscribe to both the getter AND the templates array to react when templates load
    const templates = useStyleTemplateStore(state => state.templates);
    const getTemplateById = useStyleTemplateStore(state => state.getTemplateById);

    // Fetch template when widget is linked - now reacts when templates array changes
    const template = useMemo(() => {
        if (widget.styleTemplateId && widget.styleTemplateMode === 'link') {
            return getTemplateById(widget.styleTemplateId);
        }
        return null;
    }, [widget.styleTemplateId, widget.styleTemplateMode, getTemplateById, templates]);

    // Merge template styles into widget config
    const effectiveConfig = useMemo(() => {
        if (!template) {
            return widget;
        }

        // Create a merged config where template style properties override widget's own
        const merged = { ...widget };

        for (const key of STYLE_PROPERTY_KEYS) {
            const templateValue = template.config[key as keyof typeof template.config];
            if (templateValue !== undefined) {
                (merged as any)[key] = templateValue;
            }
        }

        return merged;
    }, [widget, template]);

    return effectiveConfig;
}

/**
 * Checks if a widget is currently linked to a style template.
 * Useful for property editors to know when to disable styling controls.
 * 
 * @param widget - The widget configuration
 * @returns true if the widget is linked to a style template
 */
export function isWidgetLinkedToStyleTemplate(widget: WidgetConfig): boolean {
    return !!widget.styleTemplateId && widget.styleTemplateMode === 'link';
}

/**
 * Gets the name of the linked style template, if any.
 * Useful for displaying in property editors.
 * 
 * @param widget - The widget configuration  
 * @returns The template name, or null if not linked
 */
export function useLinkedTemplateName(widget: WidgetConfig): string | null {
    const getTemplateById = useStyleTemplateStore(state => state.getTemplateById);

    if (!widget.styleTemplateId || widget.styleTemplateMode !== 'link') {
        return null;
    }

    const template = getTemplateById(widget.styleTemplateId);
    return template?.name ?? null;
}
