/**
 * Style Template Types
 * 
 * Defines the data structures for the Style Templates feature.
 * Style Templates allow users to create reusable style configurations
 * that can be linked to or copied into widgets.
 * 
 * @see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
 * @see src/hooks/useStyleTemplate.ts for application logic
 */

import type { Timestamp } from 'firebase/firestore';

/**
 * Style Template Configuration
 * 
 * Contains all the styling properties that can be saved in a template.
 * This should mirror the style properties in WidgetConfig.
 * 
 * IMPORTANT: When adding new properties here, also add them to
 * STYLE_PROPERTY_KEYS in src/lib/style-properties.ts
 */
export interface StyleTemplateConfig {
    // ============================================================
    // COLORS
    // ============================================================
    backgroundColor?: string;
    textColor?: string;
    borderColor?: string;
    iconColor?: string;

    // Toggle/Slider specific colors
    trackColorOn?: string;
    trackColorOff?: string;
    textColorOn?: string;
    textColorOff?: string;
    trackColor?: string;
    barColor?: string;
    thumbColor?: string;

    // Button specific colors (Frutiger style)
    frutigerTopColor?: string;
    frutigerBottomColor?: string;
    frutigerInnerTopColor?: string;
    frutigerInnerBottomColor?: string;
    frutigerTextShadowColor?: string;

    // Button specific colors (Lifted style)
    liftedInnerColor?: string;
    liftedOuterColor?: string;
    liftedGlowInnerColor?: string;
    liftedGlowOuterColor?: string;
    liftedTextShadowColor?: string;

    // Light control specific
    onStateColor?: string;
    offStateColor?: string;
    onStateTextColor?: string;
    offStateTextColor?: string;

    // ============================================================
    // TYPOGRAPHY
    // ============================================================
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: string;
    textAlign?: 'left' | 'center' | 'right';

    // ============================================================
    // BORDERS & CORNERS
    // ============================================================
    borderRadius?: number;
    borderRadiusTopLeft?: number;
    borderRadiusTopRight?: number;
    borderRadiusBottomLeft?: number;
    borderRadiusBottomRight?: number;
    borderWidth?: number;

    // ============================================================
    // BUTTON STYLE
    // ============================================================
    buttonStyle?: 'default' | 'frutiger' | 'lifted' | 'minimal' | 'outline' | 'pill' | 'glass' | 'neumorphic' | 'retro' | 'cyberpunk' | 'ios' | 'neon' | 'gradient-flow';

    // ============================================================
    // EFFECTS & APPEARANCE
    // ============================================================
    opacity?: number;

    // Glass effect
    enableGlassEffect?: boolean;
    glassEffectColor?: string;
    glassEffectAlpha?: number;
    glassEffectBlur?: number;
    glassEffectOutlineWidth?: number;
    glassEffectOutlineColor?: string;

    // Lifted panel effect
    enableLiftedPanelEffect?: boolean;
    liftedPanelShadowColor1?: string;
    liftedPanelShadowColor2?: string;
    liftedPanelBlur?: number;
    liftedPanelSpread?: number;
    liftedPanelOffsetX?: number;
    liftedPanelOffsetY?: number;

    // Sunken panel effect
    enableSunkenPanelEffect?: boolean;
    sunkenPanelShadowColor1?: string;
    sunkenPanelShadowColor2?: string;
    sunkenPanelInset?: number;
    sunkenPanelBlur?: number;

    // Inner shadow effect
    enableInnerShadowEffect?: boolean;
    innerShadowColor1?: string;
    innerShadowColor2?: string;
    innerShadowOffsetX?: number;
    innerShadowOffsetY?: number;
    innerShadowBlur?: number;
}

/**
 * A saved Style Template
 */
export interface StyleTemplate {
    /** Firestore document ID */
    id: string;

    /** User-defined template name */
    name: string;

    /** Optional description */
    description?: string;

    /** The style configuration */
    config: StyleTemplateConfig;

    /** 
     * Optional hint for which widget type this style is best suited for.
     * Used for UI filtering/suggestions, not enforcement.
     */
    widgetTypeHint?: string;

    /** When the template was created */
    createdAt: Timestamp;

    /** When the template was last updated */
    updatedAt: Timestamp;
}

/**
 * Mode for how a style template is applied to a widget
 */
export type StyleTemplateMode = 'link' | 'copy';
