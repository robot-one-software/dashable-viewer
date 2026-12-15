/**
 * Style Properties
 * 
 * This file defines the centralized list of style properties that can be
 * managed by Style Templates. All widget-specific styling properties that
 * should be controllable via templates must be added to STYLE_PROPERTY_KEYS.
 * 
 * IMPORTANT: When adding new styling properties to any widget, add them here too!
 * See: knowledge/dashable_ha_ecosystem - Style Templates section
 * 
 * @see useStyleTemplate hook for how these are applied
 * @see StyleTemplateConfig type for the template data structure
 */

/**
 * Complete list of style properties managed by Style Templates.
 * This is the single source of truth for what constitutes a "style" property.
 * 
 * When adding new style properties:
 * 1. Add the property key to this array
 * 2. Update StyleTemplateConfig in types/styleTemplates.ts if needed
 * 3. Existing widgets will automatically support the new property
 */
export const STYLE_PROPERTY_KEYS = [
    // ============================================================
    // COLORS
    // ============================================================
    'backgroundColor',
    'textColor',
    'borderColor',
    'iconColor',

    // Toggle/Slider specific colors
    'trackColorOn',
    'trackColorOff',
    'textColorOn',
    'textColorOff',
    'trackColor',
    'barColor',
    'thumbColor',

    // Button specific colors
    'frutigerTopColor',
    'frutigerBottomColor',
    'frutigerInnerTopColor',
    'frutigerInnerBottomColor',
    'frutigerTextShadowColor',
    'liftedInnerColor',
    'liftedOuterColor',
    'liftedGlowInnerColor',
    'liftedGlowOuterColor',
    'liftedTextShadowColor',

    // Light control specific
    'onStateColor',
    'offStateColor',
    'onStateTextColor',
    'offStateTextColor',

    // ============================================================
    // TYPOGRAPHY
    // ============================================================
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'lineHeight',
    'letterSpacing',
    'textTransform',
    'textDecoration',
    'textAlign',

    // ============================================================
    // BORDERS & CORNERS
    // ============================================================
    'borderRadius',
    'borderRadiusTopLeft',
    'borderRadiusTopRight',
    'borderRadiusBottomLeft',
    'borderRadiusBottomRight',
    'borderWidth',

    // ============================================================
    // BUTTON STYLE
    // ============================================================
    'buttonStyle', // 'default' | 'frutiger' | 'lifted' | 'minimal' | 'outline' | 'pill' | 'glass' | etc.

    // ============================================================
    // EFFECTS & APPEARANCE
    // ============================================================
    'opacity',
    'enableGlassEffect',
    'glassEffectColor',
    'glassEffectAlpha',
    'glassEffectBlur',
    'glassEffectOutlineWidth',
    'glassEffectOutlineColor',

    'enableLiftedPanelEffect',
    'liftedPanelShadowColor1',
    'liftedPanelShadowColor2',
    'liftedPanelBlur',
    'liftedPanelSpread',
    'liftedPanelOffsetX',
    'liftedPanelOffsetY',

    'enableSunkenPanelEffect',
    'sunkenPanelShadowColor1',
    'sunkenPanelShadowColor2',
    'sunkenPanelInset',
    'sunkenPanelBlur',

    'enableInnerShadowEffect',
    'innerShadowColor1',
    'innerShadowColor2',
    'innerShadowOffsetX',
    'innerShadowOffsetY',
    'innerShadowBlur',
] as const;

/**
 * Type representing any valid style property key
 */
export type StylePropertyKey = typeof STYLE_PROPERTY_KEYS[number];

/**
 * Extracts only the style properties from a widget config
 */
export function extractStyleProperties<T extends Record<string, any>>(
    config: T
): Partial<Pick<T, StylePropertyKey & keyof T>> {
    const styleProps: Record<string, any> = {};
    for (const key of STYLE_PROPERTY_KEYS) {
        if (key in config && config[key] !== undefined) {
            styleProps[key] = config[key];
        }
    }
    return styleProps as Partial<Pick<T, StylePropertyKey & keyof T>>;
}

/**
 * Checks if a property key is a style property
 */
export function isStyleProperty(key: string): key is StylePropertyKey {
    return STYLE_PROPERTY_KEYS.includes(key as StylePropertyKey);
}
