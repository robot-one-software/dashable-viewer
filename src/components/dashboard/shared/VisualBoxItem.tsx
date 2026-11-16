'use client';

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn, hexToRgba } from '@/lib/utils';
import { getDisplacementMapDataUrl, getSpecularMapDataUrl } from '@/lib/liquidGlassUtils';
import {
    DEFAULT_LIFTED_PANEL_OFFSET_Y,
    DEFAULT_LIFTED_PANEL_OFFSET_X,
    DEFAULT_LIFTED_PANEL_BLUR,
    DEFAULT_LIFTED_PANEL_SPREAD,
    DEFAULT_SUNKEN_PANEL_INSET,
    DEFAULT_SUNKEN_PANEL_BLUR
} from '../widget-properties/properties-constants';

export const calculateDynamicShadow = (widget: WidgetConfig): string => {
    const isLifted = widget.enableLiftedPanelEffect;
    const isSunken = widget.enableSunkenPanelEffect;

    if (!isLifted && !isSunken) {
        return 'none';
    }

    if (isSunken) {
        const inset = widget.sunkenPanelInset ?? DEFAULT_SUNKEN_PANEL_INSET;
        const blur = widget.sunkenPanelBlur ?? DEFAULT_SUNKEN_PANEL_BLUR;
        const shadowColor1 = widget.sunkenPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.15)';
        const shadowColor2 = widget.sunkenPanelShadowColor2 || 'hsla(0, 0%, 100%, 0.1)';

        const staticOffsetX = (inset * 0.7).toFixed(2);
        const staticOffsetY = (inset * 0.7).toFixed(2);

        const shadow1 = `inset ${staticOffsetX}px ${staticOffsetY}px ${blur}px ${shadowColor1}`;
        const shadow2 = `inset -${staticOffsetX}px -${staticOffsetY}px ${blur}px ${shadowColor2}`;

        return `${shadow1}, ${shadow2}`;
    }

    if (isLifted) {
        const offsetY = widget.liftedPanelOffsetY ?? DEFAULT_LIFTED_PANEL_OFFSET_Y;
        const offsetX = widget.liftedPanelOffsetX ?? DEFAULT_LIFTED_PANEL_OFFSET_X;
        const blur = widget.liftedPanelBlur ?? DEFAULT_LIFTED_PANEL_BLUR;
        const spread = widget.liftedPanelSpread ?? DEFAULT_LIFTED_PANEL_SPREAD;
        const shadowColor1 = widget.liftedPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.1)';

        const shadow1 = `${offsetX}px ${offsetY}px ${blur}px ${spread}px ${shadowColor1}`;

        return shadow1;
    }

    return 'none';
};

// Helper to get SVG path data for shapes
export const getShapePathData = (shape: string, width: number, height: number): string => {
    const w = width;
    const h = height;

    switch (shape) {
        case 'circle':
            // For circle/ellipse, we can use a path that mimics an ellipse
            // M cx, cy-ry A rx, ry 0 1, 0 cx, cy+ry A rx, ry 0 1, 0 cx, cy-ry
            const rx = w / 2;
            const ry = h / 2;
            return `M ${rx},0 A ${rx},${ry} 0 1,0 ${rx},${h} A ${rx},${ry} 0 1,0 ${rx},0 Z`;
        case 'triangle':
            return `M ${w / 2},0 L ${w},${h} L 0,${h} Z`;
        case 'hexagon':
            // Pointy top hexagon
            return `M ${w / 2},0 L ${w},${h * 0.25} L ${w},${h * 0.75} L ${w / 2},${h} L 0,${h * 0.75} L 0,${h * 0.25} Z`;
        case 'octagon':
            const o = 0.3; // Approx 30% cut
            return `M ${w * o},0 L ${w * (1 - o)},0 L ${w},${h * o} L ${w},${h * (1 - o)} L ${w * (1 - o)},${h} L ${w * o},${h} L 0,${h * (1 - o)} L 0,${h * o} Z`;
        case 'star':
            // Simple 5-point star
            const cx = w / 2;
            const cy = h / 2;
            const outerRadius = Math.min(w, h) / 2;
            const innerRadius = outerRadius * 0.4;
            let path = "";
            for (let i = 0; i < 5; i++) {
                const outerAngle = (i * 72 - 90) * Math.PI / 180;
                const innerAngle = ((i * 72 + 36) - 90) * Math.PI / 180;
                const ox = cx + Math.cos(outerAngle) * outerRadius;
                const oy = cy + Math.sin(outerAngle) * outerRadius;
                const ix = cx + Math.cos(innerAngle) * innerRadius;
                const iy = cy + Math.sin(innerAngle) * innerRadius;
                path += (i === 0 ? `M ${ox},${oy}` : ` L ${ox},${oy}`) + ` L ${ix},${iy}`;
            }
            return path + " Z";
        case 'heart':
            // Heart shape
            // M 50,30 A 20,20 0,0,1 90,30 A 20,20 0,0,1 50,30
            // Bezier curve approximation scaled to w, h
            return `M ${w / 2},${h * 0.3} 
              C ${w / 2},${h * 0.1} ${w * 0.9},${h * 0.1} ${w * 0.9},${h * 0.4} 
              C ${w * 0.9},${h * 0.6} ${w / 2},${h * 0.9} ${w / 2},${h * 0.95} 
              C ${w / 2},${h * 0.9} ${w * 0.1},${h * 0.6} ${w * 0.1},${h * 0.4} 
              C ${w * 0.1},${h * 0.1} ${w / 2},${h * 0.1} ${w / 2},${h * 0.3}`;
        case 'message':
            return `M 0,0 L ${w},0 L ${w},${h * 0.8} L ${w * 0.3},${h * 0.8} L ${w * 0.1},${h} L ${w * 0.15},${h * 0.8} L 0,${h * 0.8} Z`;
        case 'cross':
            const thick = 0.33;
            const side = (1 - thick) / 2;
            return `M ${w * side},0 L ${w * (side + thick)},0 L ${w * (side + thick)},${h * side} L ${w},${h * side} L ${w},${h * (side + thick)} L ${w * (side + thick)},${h * (side + thick)} L ${w * (side + thick)},${h} L ${w * side},${h} L ${w * side},${h * (side + thick)} L 0,${h * (side + thick)} L 0,${h * side} L ${w * side},${h * side} Z`;
        case 'rectangle':
        default:
            return `M 0,0 L ${w},0 L ${w},${h} L 0,${h} Z`;
    }
};

// Export VisualBoxItem for reuse in LabelVisualBoxWidget
export interface VisualBoxItemProps {
    width: number | string;
    height: number | string;
    shape?: string;

    // Cropping
    cropTop?: number;
    cropRight?: number;
    cropBottom?: number;
    cropLeft?: number;
    backgroundColor?: string;
    borderColor?: string;
    borderWidth?: number | string;
    borderRadius?: number | string;
    borderRadiusTopLeft?: number | string;
    borderRadiusTopRight?: number | string;
    borderRadiusBottomRight?: number | string;
    borderRadiusBottomLeft?: number | string;
    glassEffectOutlineWidth?: number;
    glassEffectOutlineColor?: string;

    // Effect Flags
    enableFloatingDotsEffect?: boolean;
    enableModernGradientEffect?: boolean;
    enableAnimatedGradientEffect?: boolean;
    enableGlassEffect?: boolean;
    enableLiquidGlassEffect?: boolean;
    enableLiftedPanelEffect?: boolean;
    enableSunkenPanelEffect?: boolean;
    enableInnerShadowEffect?: boolean;
    disableSpecialEffects?: boolean;

    // Effect Configs (Partial WidgetConfig)
    effectConfig?: Partial<WidgetConfig>;

    // Animation
    animationType?: 'none' | 'fade' | 'rotate' | 'rotate-reverse' | 'shimmer' | 'glitch' | 'bass';
    animationDuration?: number;
    animationRotationSpeed?: number;

    transform?: string;
    opacity?: number;

    // Interaction
    onClick?: (e: React.MouseEvent) => void;
    onMouseDown?: (e: React.MouseEvent) => void;
    className?: string;
    style?: React.CSSProperties;

    children?: React.ReactNode;

    // Content used solely for sizing the container when width/height is auto
    sizerContent?: React.ReactNode;
}

export const VisualBoxItem: React.FC<VisualBoxItemProps> = ({
    width,
    height,
    shape = 'rectangle',
    backgroundColor,
    borderColor,
    borderWidth,
    borderRadius,
    borderRadiusTopLeft,
    borderRadiusTopRight,
    borderRadiusBottomRight,
    borderRadiusBottomLeft,
    glassEffectOutlineWidth,
    glassEffectOutlineColor,
    enableFloatingDotsEffect,
    enableModernGradientEffect,
    enableAnimatedGradientEffect,
    enableGlassEffect,
    enableLiquidGlassEffect,
    enableLiftedPanelEffect,
    enableSunkenPanelEffect,
    enableInnerShadowEffect,
    disableSpecialEffects,
    effectConfig = {},
    animationType = 'none',
    animationDuration = 4,
    animationRotationSpeed = 10,
    transform,
    opacity,
    onClick,
    onMouseDown,
    className,
    style,
    children,
    sizerContent,
    cropTop,
    cropRight,
    cropBottom,
    cropLeft
}) => {
    const clipPathId = useMemo(() => `clip-${Math.random().toString(36).substr(2, 9)}`, []);

    const isAuto = width === 'auto' || height === 'auto' || typeof width === 'string' || typeof height === 'string';

    const shapePathData = useMemo(() => {
        if (isAuto) return '';
        return getShapePathData(shape, width as number, height as number);
    }, [shape, width, height, isAuto]);

    // Helper to determine if we should use SVG background for better screenshots (html2canvas)
    const shouldUseSvgBackground = useMemo(() => {
        // We prefer SVG background for simple shapes (non-rectangle) to ensure clip-path is respected in screenshots
        // But we fall back to DIV background if complex effects (that rely on CSS/HTML specifics) are active.
        // NOW SUPPORTED IN SVG: Animated Gradient, Lifted Panel (Shadow), Sunken Panel (Inset Shadow - approx), Simple Color.
        // STILL NOT SUPPORTED (Fallback to DIV): Modern Gradient, Glass Effect, Floating Dots, Inner Shadow (unless ported).

        // Check if unsupported effects are active
        const isUnsupportedEffectActive = enableModernGradientEffect || enableGlassEffect || enableLiquidGlassEffect || enableInnerShadowEffect || enableFloatingDotsEffect;

        // If unsupported effects are off, we can use SVG!
        // This allows Simple Color, Animated Gradient, Lifted Panel, Sunken Panel to be captured correctly.
        return !isUnsupportedEffectActive && shape !== 'rectangle';
    }, [shape, enableModernGradientEffect, enableGlassEffect, enableLiquidGlassEffect, enableInnerShadowEffect, enableFloatingDotsEffect]);

    const { style: resolvedContentStyle, inlineVars: resolvedInlineVars, svgFill, svgFilter } = useMemo(() => {
        const isAnyBaseEffectActive = enableFloatingDotsEffect || enableModernGradientEffect || enableAnimatedGradientEffect || enableGlassEffect || enableLiquidGlassEffect || enableLiftedPanelEffect || enableSunkenPanelEffect || enableInnerShadowEffect;
        const isEffectDisabledByCondition = disableSpecialEffects && isAnyBaseEffectActive;

        const baseStyle: React.CSSProperties = {
            width: '100%',
            height: '100%',
            clipPath: (isAuto || shape === 'rectangle') ? 'none' : `url(#${clipPathId})`,
        };
        const vars: Record<string, any> = {};
        let fill: string | undefined = undefined;
        let filter: string | undefined = undefined;

        if (isEffectDisabledByCondition) {
            // Effects disabled, treat as simple color
            if (shouldUseSvgBackground) {
                fill = backgroundColor ?? 'hsl(var(--muted)/0.3)';
                baseStyle.backgroundColor = 'transparent';
            } else {
                baseStyle.backgroundColor = backgroundColor ?? 'hsl(var(--muted)/0.3)';
            }
        } else if (effectConfig.transparentBackground) {
            baseStyle.backgroundColor = 'transparent';
        } else if (enableGlassEffect) {
            // Glass effect: the backdrop-filter is applied on a separate layer
            // (see the render below) to avoid being clipped by overflow:hidden.
            // This div only gets the tinted background and optional outline.
            const color = effectConfig.glassEffectColor || '#FFFFFF';
            const alpha = effectConfig.glassEffectAlpha ?? 0.1;
            baseStyle.backgroundColor = hexToRgba(color, alpha);
            // For rectangles, apply the glass outline via CSS border
            const outlineWidth = effectConfig.glassEffectOutlineWidth;
            const outlineColor = effectConfig.glassEffectOutlineColor || 'rgba(255, 255, 255, 0.18)';
            if (outlineWidth != null && outlineWidth > 0) {
                baseStyle.border = `${outlineWidth}px solid ${outlineColor}`;
            }
        } else if (enableLiquidGlassEffect) {
            // Liquid Glass: transparent tinted background + subtle edge styling.
            // Backdrop blur + saturate is on VisualBoxWidget, SVG refraction is below.
            const color = effectConfig.liquidGlassTintColor || '#FFFFFF';
            const alpha = effectConfig.liquidGlassTintOpacity ?? 0.08;
            baseStyle.backgroundColor = hexToRgba(color, alpha);
            // Thin translucent border
            const borderOpacity = effectConfig.liquidGlassBorderOpacity ?? 0.15;
            if (borderOpacity > 0) {
                baseStyle.border = `1px solid rgba(255, 255, 255, ${borderOpacity})`;
            }
            // Multi-layer shadow for glass depth:
            // 1. Top-edge specular highlight (inset)
            // 2. Bottom-edge subtle light (inset)
            // 3. Outer glow/shadow for depth
            const specularIntensity = effectConfig.liquidGlassSpecularIntensity ?? 0.15;
            baseStyle.boxShadow = [
                `inset 0 1px 0 0 rgba(255, 255, 255, ${specularIntensity})`,
                `inset 0 -0.5px 0 0 rgba(255, 255, 255, ${specularIntensity * 0.3})`,
                `0 4px 24px rgba(0, 0, 0, 0.08)`,
                `0 1px 3px rgba(0, 0, 0, 0.06)`,
            ].join(', ');
        } else if (enableLiftedPanelEffect) {
            // Migrated to SVG if possible
            if (shouldUseSvgBackground) {
                fill = backgroundColor ?? 'hsl(var(--card))';
                baseStyle.backgroundColor = 'transparent';
                filter = `url(#filter-lifted-${clipPathId})`; // We'll define this filter in SVG
            } else {
                // Fallback to CSS box-shadow
                if (effectConfig) {
                    const shadow = calculateDynamicShadow(effectConfig as WidgetConfig);
                    baseStyle.boxShadow = shadow;
                }
                baseStyle.backgroundColor = backgroundColor ?? 'hsl(var(--card))';
            }
        } else if (enableSunkenPanelEffect) {
            // Migrated to SVG if possible (Inset shadow via filter?)
            // Inset shadow in SVG is tricky but doable. For now, let's try.
            if (shouldUseSvgBackground) {
                fill = backgroundColor ?? 'hsl(var(--card))';
                baseStyle.backgroundColor = 'transparent';
                filter = `url(#filter-sunken-${clipPathId})`;
            } else {
                if (effectConfig) {
                    const shadow = calculateDynamicShadow(effectConfig as WidgetConfig);
                    baseStyle.boxShadow = shadow;
                }
                baseStyle.backgroundColor = backgroundColor ?? 'hsl(var(--card))';
            }
        } else if (enableInnerShadowEffect) {
            // Inner shadow fallback
            const color1 = effectConfig.innerShadowColor1 || 'rgba(255,255,255,0.45)';
            const color2 = effectConfig.innerShadowColor2 || 'rgba(94,104,121,0.3)';
            const offsetX = effectConfig.innerShadowOffsetX ?? 5;
            const offsetY = effectConfig.innerShadowOffsetY ?? 5;
            const blur = effectConfig.innerShadowBlur ?? 9;
            baseStyle.boxShadow = `inset ${-offsetX}px ${-offsetY}px ${blur}px ${color1}, inset ${offsetX}px ${offsetY}px ${blur}px ${color2}`;
            baseStyle.backgroundColor = backgroundColor ?? 'hsl(var(--card))';
        } else if (enableFloatingDotsEffect) {
            vars['--floating-dots-duration-1'] = `${effectConfig.floatingDotsAnimationSpeed1 || 44}s`;
            vars['--floating-dots-duration-2'] = `${effectConfig.floatingDotsAnimationSpeed2 || 42}s`;
            baseStyle.backgroundColor = backgroundColor ?? 'transparent';
        } else if (enableModernGradientEffect) {
            // Modern Gradient fallback
            vars['--sphere1-duration'] = `${effectConfig.modernGradientSphere1Speed || 15}s`;
            vars['--sphere2-duration'] = `${effectConfig.modernGradientSphere2Speed || 18}s`;
            vars['--sphere3-duration'] = `${effectConfig.modernGradientSphere3Speed || 20}s`;
            vars['--glow-duration'] = `${effectConfig.modernGradientGlowSpeed || 8}s`;
            vars['--sphere1-c1-rgba'] = hexToRgba(effectConfig.modernGradientSphere1HexColor1 || '#FF0080', 0.8);
            vars['--sphere1-c2-rgba'] = hexToRgba(effectConfig.modernGradientSphere1HexColor2 || '#FF6600', 0.4);
            vars['--sphere2-c1-rgba'] = hexToRgba(effectConfig.modernGradientSphere2HexColor1 || '#4800FF', 0.8);
            vars['--sphere2-c2-rgba'] = hexToRgba(effectConfig.modernGradientSphere2HexColor2 || '#00B7FF', 0.4);
            vars['--sphere3-c1-rgba'] = hexToRgba(effectConfig.modernGradientSphere3HexColor1 || '#8559FF', 0.5);
            vars['--sphere3-c2-rgba'] = hexToRgba(effectConfig.modernGradientSphere3HexColor2 || '#62D8F9', 0.3);
            vars['--glow-color-rgba'] = hexToRgba(effectConfig.modernGradientGlowHexColor || '#4800FF', 0.15);
            baseStyle.backgroundColor = 'transparent';
        } else if (enableAnimatedGradientEffect) {
            if (shouldUseSvgBackground) {
                fill = `url(#grad-animated-${clipPathId})`; // Use mapped SVG gradient
                baseStyle.backgroundColor = 'transparent';
            } else {
                vars['--animated-gradient-duration'] = `${effectConfig.animatedGradientSpeed || 15}s`;
                vars['--animated-gradient-c1'] = effectConfig.animatedGradientColor1 || '#ee7752';
                vars['--animated-gradient-c2'] = effectConfig.animatedGradientColor2 || '#e73c7e';
                vars['--animated-gradient-c3'] = effectConfig.animatedGradientColor3 || '#23a6d5';
                vars['--animated-gradient-c4'] = effectConfig.animatedGradientColor4 || '#23d5ab';
                baseStyle.backgroundColor = 'transparent';
            }
        } else {
            // Default / Simple Case
            if (shouldUseSvgBackground) {
                fill = backgroundColor ?? 'hsl(var(--muted)/0.3)';
                baseStyle.backgroundColor = 'transparent';
            } else {
                baseStyle.backgroundColor = backgroundColor ?? 'hsl(var(--muted)/0.3)';
            }
        }

        // Apply CSS borders and radius for rectangles (auto or fixed)
        if (shape === 'rectangle') {
            if (borderWidth) baseStyle.borderWidth = typeof borderWidth === 'number' ? `${borderWidth}px` : borderWidth;
            if (borderColor) baseStyle.borderColor = borderColor;

            if (borderRadiusTopLeft || borderRadiusTopRight || borderRadiusBottomRight || borderRadiusBottomLeft) {
                const tl = typeof borderRadiusTopLeft === 'number' ? `${borderRadiusTopLeft}px` : (borderRadiusTopLeft || '0px');
                const tr = typeof borderRadiusTopRight === 'number' ? `${borderRadiusTopRight}px` : (borderRadiusTopRight || '0px');
                const br = typeof borderRadiusBottomRight === 'number' ? `${borderRadiusBottomRight}px` : (borderRadiusBottomRight || '0px');
                const bl = typeof borderRadiusBottomLeft === 'number' ? `${borderRadiusBottomLeft}px` : (borderRadiusBottomLeft || '0px');
                baseStyle.borderRadius = `${tl} ${tr} ${br} ${bl}`;
            } else if (borderRadius) {
                baseStyle.borderRadius = typeof borderRadius === 'number' ? `${borderRadius}px` : borderRadius;
            }

            // Apply Cropping if active (only for rectangle)
            if ((cropTop && cropTop > 0) || (cropRight && cropRight > 0) || (cropBottom && cropBottom > 0) || (cropLeft && cropLeft > 0)) {
                const ct = cropTop || 0;
                const cr = cropRight || 0;
                const cb = cropBottom || 0;
                const cl = cropLeft || 0;

                // Get radius strings for the inset 'round' syntax
                const tl = typeof borderRadiusTopLeft === 'number' ? `${borderRadiusTopLeft}px` : (borderRadiusTopLeft || (typeof borderRadius === 'number' ? `${borderRadius}px` : (borderRadius || '0px')));
                const tr = typeof borderRadiusTopRight === 'number' ? `${borderRadiusTopRight}px` : (borderRadiusTopRight || (typeof borderRadius === 'number' ? `${borderRadius}px` : (borderRadius || '0px')));
                const br = typeof borderRadiusBottomRight === 'number' ? `${borderRadiusBottomRight}px` : (borderRadiusBottomRight || (typeof borderRadius === 'number' ? `${borderRadius}px` : (borderRadius || '0px')));
                const bl = typeof borderRadiusBottomLeft === 'number' ? `${borderRadiusBottomLeft}px` : (borderRadiusBottomLeft || (typeof borderRadius === 'number' ? `${borderRadius}px` : (borderRadius || '0px')));

                baseStyle.clipPath = `inset(${ct}px ${cr}px ${cb}px ${cl}px round ${tl} ${tr} ${br} ${bl})`;
            }

            if (borderWidth && Number(borderWidth) > 0) { // Only apply borderStyle if borderWidth is present and > 0
                baseStyle.borderStyle = 'solid';
            }
        }

        return { style: baseStyle, inlineVars: vars, svgFill: fill, svgFilter: filter };
    }, [
        shouldUseSvgBackground,
        backgroundColor,
        className,
        clipPathId,
        disableSpecialEffects,
        effectConfig,
        enableAnimatedGradientEffect,
        enableFloatingDotsEffect,
        enableGlassEffect,
        enableLiquidGlassEffect,
        enableInnerShadowEffect,
        enableLiftedPanelEffect,
        enableModernGradientEffect,
        enableSunkenPanelEffect,
        isAuto,
        shape, // Added shape to dependencies
        borderWidth, // Added borderWidth to dependencies
        borderColor, // Added borderColor to dependencies
        borderRadius, // Added borderRadius to dependencies
        borderRadiusTopLeft,
        borderRadiusTopRight,
        borderRadiusBottomRight,
        borderRadiusTopRight,
        borderRadiusBottomRight,
        borderRadiusBottomLeft,
        cropTop,
        cropRight,
        cropBottom,
        cropLeft
    ]);

    const isAnyBaseEffectActive = enableFloatingDotsEffect || enableModernGradientEffect || enableAnimatedGradientEffect || enableGlassEffect || enableLiquidGlassEffect || enableLiftedPanelEffect || enableSunkenPanelEffect || enableInnerShadowEffect;
    const isEffectDisabledByCondition = disableSpecialEffects && isAnyBaseEffectActive;

    return (
        <div
            onClick={onClick}
            onMouseDown={onMouseDown}
            className={cn("relative group/item widget-transition", className)}
            style={{
                width, height, transform, opacity, transformStyle: 'flat', ...style, ...resolvedInlineVars
            }}
        >
            {/* Ghost Content for Auto-Sizing */}
            {sizerContent && (
                <div style={{ visibility: 'hidden', pointerEvents: 'none', position: 'relative', zIndex: -1 }}>
                    {sizerContent}
                </div>
            )}

            {/* Primary SVG: Definitions for Gradients/Filters/ClipPaths */}
            <svg width="0" height="0" style={{ position: 'absolute' }}>
                <defs>
                    <clipPath id={clipPathId} clipPathUnits="userSpaceOnUse">
                        <path d={shapePathData} />
                    </clipPath>

                    {/* Animated Gradient Definition */}
                    {enableAnimatedGradientEffect && shouldUseSvgBackground && (
                        <linearGradient id={`grad-animated-${clipPathId}`} x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor={effectConfig.animatedGradientColor1 || '#ee7752'}>
                                <animate attributeName="stop-color" values={`${effectConfig.animatedGradientColor1 || '#ee7752'};${effectConfig.animatedGradientColor2 || '#e73c7e'};${effectConfig.animatedGradientColor1 || '#ee7752'}`} dur={`${effectConfig.animatedGradientSpeed || 15}s`} repeatCount="indefinite" />
                            </stop>
                            <stop offset="50%" stopColor={effectConfig.animatedGradientColor2 || '#e73c7e'}>
                                <animate attributeName="stop-color" values={`${effectConfig.animatedGradientColor2 || '#e73c7e'};${effectConfig.animatedGradientColor3 || '#23a6d5'};${effectConfig.animatedGradientColor2 || '#e73c7e'}`} dur={`${effectConfig.animatedGradientSpeed || 15}s`} repeatCount="indefinite" />
                            </stop>
                            <stop offset="100%" stopColor={effectConfig.animatedGradientColor3 || '#23a6d5'}>
                                <animate attributeName="stop-color" values={`${effectConfig.animatedGradientColor3 || '#23a6d5'};${effectConfig.animatedGradientColor4 || '#23d5ab'};${effectConfig.animatedGradientColor3 || '#23a6d5'}`} dur={`${effectConfig.animatedGradientSpeed || 15}s`} repeatCount="indefinite" />
                            </stop>
                        </linearGradient>
                    )}

                    {/* Lifted Panel Shadow Filter */}
                    {enableLiftedPanelEffect && shouldUseSvgBackground && (
                        <filter id={`filter-lifted-${clipPathId}`} x="-50%" y="-50%" width="200%" height="200%">
                            <feDropShadow dx={effectConfig.liftedPanelOffsetX ?? 5} dy={effectConfig.liftedPanelOffsetY ?? 5} stdDeviation={effectConfig.liftedPanelBlur ?? 10} floodColor={effectConfig.liftedPanelShadowColor1 || 'rgba(0,0,0,0.5)'} />
                        </filter>
                    )}

                    {/* Sunken Panel Inset Filter (Approximate) */}
                    {enableSunkenPanelEffect && shouldUseSvgBackground && (
                        <filter id={`filter-sunken-${clipPathId}`}>
                            {/* Inset shadow approximation: offset image, negate, composite */}
                            <feGaussianBlur in="SourceAlpha" stdDeviation={effectConfig.sunkenPanelBlur ?? 4} result="blur" />
                            <feOffset dx={4} dy={4} result="offsetBlur" />
                            <feFlood floodColor={effectConfig.sunkenPanelShadowColor1 || 'rgba(0,0,0,0.5)'} result="color" />
                            <feComposite in2="offsetBlur" operator="in" in="color" result="shadow" />
                            <feComposite in2="SourceAlpha" operator="in" in="shadow" result="insetShadow" />
                            <feComposite operator="over" in="insetShadow" in2="SourceGraphic" />
                        </filter>
                    )}

                    {/* Liquid Glass Refraction Filter */}
                    {enableLiquidGlassEffect && !enableGlassEffect && !isEffectDisabledByCondition && (
                        <filter id={`filter-liquid-glass-${clipPathId}`} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
                            <feGaussianBlur in="SourceGraphic" stdDeviation="0.3" result="blurred_source" />
                            <feImage href={getDisplacementMapDataUrl()} x="0" y="0" width="100%" height="100%" result="displacement_map" preserveAspectRatio="none" />
                            <feDisplacementMap in="blurred_source" in2="displacement_map" scale={effectConfig.liquidGlassRefractionStrength ?? 30} xChannelSelector="R" yChannelSelector="G" result="displaced" />
                            <feColorMatrix in="displaced" type="saturate" values={String(effectConfig.liquidGlassSaturation ?? 1.2)} result="displaced_saturated" />
                            <feImage href={getSpecularMapDataUrl()} x="0" y="0" width="100%" height="100%" result="specular_layer" preserveAspectRatio="none" />
                            <feComponentTransfer in="specular_layer" result="specular_faded">
                                <feFuncA type="linear" slope={String(effectConfig.liquidGlassSpecularIntensity ?? 0.3)} />
                            </feComponentTransfer>
                            <feBlend in="specular_faded" in2="displaced_saturated" mode="screen" />
                        </filter>
                    )}

                </defs>
            </svg>

            <div
                className={cn(
                    "absolute inset-0 w-full h-full",
                    animationType === 'fade' && 'animate-fade-in-out',
                    animationType === 'rotate' && 'animate-spin-continuous',
                    animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
                    animationType === 'shimmer' && 'animate-shimmer',
                    animationType === 'glitch' && 'animate-glitch',
                    animationType === 'bass' && 'animate-bass',
                )}
                style={{
                    '--animation-duration': `${animationDuration}s`,
                    '--animation-rotation-speed': `${animationRotationSpeed}s`,
                } as React.CSSProperties}
            >
                {/* SVG Background Layer for Screenshot Compatibility */}
                {shouldUseSvgBackground && svgFill && !isAuto && (
                    <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ overflow: 'visible' }}>
                        <path d={shapePathData} fill={svgFill} filter={svgFilter} />
                    </svg>
                )}


                {/* Liquid Glass: SVG refraction filter overlay */}
                {!isEffectDisabledByCondition && enableLiquidGlassEffect && !enableGlassEffect && !isAuto && (
                    <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                            filter: `url(#filter-liquid-glass-${clipPathId})`,
                            clipPath: (shape === 'rectangle') ? 'none' : `url(#${clipPathId})`,
                        }}
                    />
                )}

                <div
                    className={cn(
                        "w-full h-full relative overflow-hidden",
                        !isEffectDisabledByCondition && enableFloatingDotsEffect && 'with-floating-dots',
                        !isEffectDisabledByCondition && enableModernGradientEffect && 'with-modern-gradient',
                        !isEffectDisabledByCondition && enableAnimatedGradientEffect && !shouldUseSvgBackground && 'with-animated-gradient'
                    )}
                    style={resolvedContentStyle}
                >
                    {!isEffectDisabledByCondition && enableModernGradientEffect && (
                        <div className="gradient-background-container-wrapper" style={{ width: '100%', height: '100%' }}>
                            <div className="gradient-background">
                                <div className="gradient-sphere sphere-1"></div>
                                <div className="gradient-sphere sphere-2"></div>
                                <div className="gradient-sphere sphere-3"></div>
                            </div>
                            <div className="noise-overlay"></div>
                            <div className="grid-overlay"></div>
                            <div className="glow"></div>
                        </div>
                    )}
                    {children}
                </div>

                {/* Number(...) > 0 avoids the React `0 && jsx` pitfall that
                    rendered a literal "0" when borderWidth was cleared.
                    Strokes are centred on the path, and the shape path runs
                    along the box edge — so half the stroke lands OUTSIDE the
                    box and gets clipped flat by the glass effect's
                    overflow-hidden. Inset the path by strokeWidth/2 (via a
                    scale transform, so it works for every shape) to keep the
                    whole ring inside the box. */}
                {(Number(borderWidth ?? 0) > 0 && !!borderColor && !isAuto && shape !== 'rectangle') && (() => {
                    const bw = Number(borderWidth);
                    const w = width as number, h = height as number;
                    return (
                        <svg
                            className="absolute top-0 left-0 w-full h-full pointer-events-none"
                            style={{ overflow: 'visible' }}
                        >
                            <g transform={w > bw && h > bw ? `translate(${bw / 2} ${bw / 2}) scale(${(w - bw) / w} ${(h - bw) / h})` : undefined}>
                                <path
                                    d={shapePathData}
                                    fill="none"
                                    stroke={borderColor}
                                    strokeWidth={bw}
                                    vectorEffect="non-scaling-stroke"
                                />
                            </g>
                        </svg>
                    );
                })()}
                {(glassEffectOutlineWidth != null && glassEffectOutlineWidth > 0 && enableGlassEffect && !isEffectDisabledByCondition && !isAuto && shape !== 'rectangle') && (() => {
                    const ow = glassEffectOutlineWidth;
                    const w = width as number, h = height as number;
                    return (
                        <svg
                            className="absolute top-0 left-0 w-full h-full pointer-events-none"
                            style={{ overflow: 'visible' }}
                        >
                            <g transform={w > ow && h > ow ? `translate(${ow / 2} ${ow / 2}) scale(${(w - ow) / w} ${(h - ow) / h})` : undefined}>
                                <path
                                    d={shapePathData}
                                    fill="none"
                                    stroke={glassEffectOutlineColor || 'rgba(255, 255, 255, 0.18)'}
                                    strokeWidth={ow}
                                    vectorEffect="non-scaling-stroke"
                                />
                            </g>
                        </svg>
                    );
                })()}
            </div>
        </div>
    );
};
