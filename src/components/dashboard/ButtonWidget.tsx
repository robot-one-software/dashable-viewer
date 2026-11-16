


'use client';

import { perspectivePrefix } from '@/lib/widgetTransform';
import type React from 'react';
import { useCallback, useMemo, useState } from 'react';
import type { WidgetConfig, ConditionConfig, ActionToggleTarget } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { runWidgetTargetAction, runActionSequence } from '@/lib/widgetActions';
import { Button as ShadcnButton } from '@/components/ui/button';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { goToDashboardPage } from '@/stores/dashboardPagesStore';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { entityPictureUrl, getHttpBaseUrl } from '@/lib/haImageUrl';
import { DEFAULT_IMAGE_BORDER_COLOR, DEFAULT_IMAGE_BORDER_WIDTH } from '@/lib/companionButtons';
// Style Template Support - see src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
import { useStyleTemplate } from '@/hooks/useStyleTemplate';
import {
  getFriendlyNameHelper,
  getNestedValueFromPath,
  evaluateCondition,
  DEFAULT_BUTTON_TEXT,
  DEFAULT_BUTTON_STYLE,
  DEFAULT_BUTTON_FONT_FAMILY,
  DEFAULT_BUTTON_FONT_SIZE_PX,
  DEFAULT_BUTTON_FONT_WEIGHT,
  DEFAULT_BUTTON_TEXT_COLOR,
  DEFAULT_BUTTON_BACKGROUND_COLOR,
  DEFAULT_BUTTON_CONDITIONAL_STYLING_ENABLED,
  DEFAULT_BUTTON_CONDITIONAL_STYLING_CONFIGS,
  DEFAULT_FRUTIGER_TOP_COLOR,
  DEFAULT_FRUTIGER_BOTTOM_COLOR,
  DEFAULT_FRUTIGER_INNER_TOP_COLOR,
  DEFAULT_FRUTIGER_INNER_BOTTOM_COLOR,
  DEFAULT_FRUTIGER_TEXT_SHADOW_COLOR,
  DEFAULT_LIFTED_INNER_COLOR,
  DEFAULT_LIFTED_OUTER_COLOR,
  DEFAULT_LIFTED_GLOW_INNER_COLOR,
  DEFAULT_LIFTED_GLOW_OUTER_COLOR,
  DEFAULT_LIFTED_TEXT_COLOR,
  DEFAULT_LIFTED_TEXT_SHADOW_COLOR,
  DEFAULT_ANIMATION_TYPE,
  DEFAULT_ANIMATION_DURATION,
  DEFAULT_ROTATION_SPEED,
  applyTransforms,
} from './widget-properties/properties-constants';

interface ButtonWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  onInitiateNavigation?: (href: string) => void;
}

type OriginalWidgetStateType = { x: number; y: number; width: number; height: number };

export const ButtonWidget: React.FC<ButtonWidgetProps> = ({
  widget: rawWidget,
  isEditing,
  isDimmed,
  callService,
  onMouseDown,
  onInitiateNavigation,
}) => {
  // Apply style template if linked - merges template styles into widget config
  // See src/lib/style-properties.ts for STYLE_PROPERTY_KEYS
  const widget = useStyleTemplate(rawWidget);

  const { dashboardConfig, updateWidget: updateTargetWidget } = useDashboardStore();
  const [toggledWidgetOriginalStates, setToggledWidgetOriginalStates] = useState<Record<string, OriginalWidgetStateType>>({});

  // Latching mode: the button cycles through configured states on tap; the
  // active index persists per-widget in localStorage (client-local).
  const latchStates = widget.buttonMode === 'latch' ? (widget.buttonLatchStateConfigs || []) : [];
  const [latchIndex, setLatchIndex] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    try {
      const v = parseInt(localStorage.getItem(`dashable-latch-${widget.id}`) || '0', 10);
      return Number.isFinite(v) && v >= 0 ? v : 0;
    } catch { return 0; }
  });

  const entitiesByConnection = useEntityStore((state) => state.entitiesByConnection); // Get the Map
  const { activeConnectionDetails, definedHaConfigs } = useHomeAssistant(); // Get active connection details

  const effectiveEntities = useMemo(() => {
    const connectionIdToUse = widget.haConnectionId || activeConnectionDetails?.id;
    if (connectionIdToUse) {
      return entitiesByConnection.get(connectionIdToUse) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);
  // Image face: the live picture of an entity (an `image.` entity redraws in
  // place; see haImageUrl). Nothing is computed unless the face is switched on.
  const faceImageUrl = useMemo(() => {
    if (widget.buttonFace !== 'image' || !widget.buttonImageEntityId) return null;
    const config = widget.haConnectionId ? definedHaConfigs.find(c => c.id === widget.haConnectionId) : null;
    const httpBase = getHttpBaseUrl(config?.url || activeConnectionDetails?.url);
    return entityPictureUrl(effectiveEntities[widget.buttonImageEntityId], httpBase);
  }, [widget.buttonFace, widget.buttonImageEntityId, widget.haConnectionId, definedHaConfigs, activeConnectionDetails, effectiveEntities]);

  // HA-synced latch: when a sync entity is set and a state's Match Value
  // equals its current value, that state is active regardless of tap history
  // — the button mirrors Home Assistant. Falls back to the tapped index.
  const effectiveLatchIndex = useMemo(() => {
    if (widget.buttonMode !== 'latch' || latchStates.length === 0) return 0;
    if (widget.buttonLatchEntityId) {
      const ent = effectiveEntities[widget.buttonLatchEntityId];
      if (ent) {
        const raw = getNestedValueFromPath(ent, widget.buttonLatchAttributePath || 'state');
        const val = (raw === null || raw === undefined) ? '' : String(raw).trim().toLowerCase();
        const idx = latchStates.findIndex(st => (st.matchValue ?? '').trim() !== '' && (st.matchValue ?? '').trim().toLowerCase() === val);
        if (idx >= 0) return idx;
      }
    }
    return latchIndex % latchStates.length;
  }, [widget.buttonMode, widget.buttonLatchEntityId, widget.buttonLatchAttributePath, latchStates, latchIndex, effectiveEntities]);

  const handleClick = useCallback(async () => {
    if (isEditing) return;

    // Latching: advance to the next state (wrapping) and run the actions of
    // the state being ENTERED. Per-state sequence keys so toggling back can
    // fire even while the previous state's waits are still running.
    if (widget.buttonMode === 'latch' && latchStates.length > 0) {
      const next = (effectiveLatchIndex + 1) % latchStates.length;
      setLatchIndex(next);
      try { localStorage.setItem(`dashable-latch-${widget.id}`, String(next)); } catch { /* private mode */ }
      runActionSequence(`${widget.id}:latch${next}`, latchStates[next]?.actions, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
      return;
    }

    // Multi-action sequences (with waits) run through the shared async runner.
    if (widget.buttonActionType === 'multiAction') {
      runActionSequence(widget.id, widget.widgetActions, { callService, defaultConnectionId: widget.haConnectionId || null, onInitiateNavigation });
      return;
    }

    // Widget-targeting actions (show/hide/toggle, flip) are handled by a shared helper.
    if (runWidgetTargetAction({ ...widget, actionType: widget.buttonActionType })) return;

    if (widget.buttonActionType === 'navigateToDashboard' && widget.targetDashboardId && onInitiateNavigation) {
      let targetUrl = `/dashboard/${widget.targetDashboardId}`;
      if (widget.navigateToFullScreen) {
        targetUrl += '?fullscreen=true';
      }
      onInitiateNavigation(targetUrl);
    } else if (widget.buttonActionType === 'goToPage') {
      goToDashboardPage(widget.targetPage ?? 'next');
    } else if (widget.buttonActionType === 'toggleWidgetProperties') {
      const { actionToggleTargets = [], actionToggleType, swapProperties } = widget;
      const newOriginalStates = { ...toggledWidgetOriginalStates };
      const updatesToApply: Array<{ id: string; props: Partial<WidgetConfig> }> = [];

      actionToggleTargets.forEach((targetConfig: ActionToggleTarget) => {
        const { id, widgetAId, widgetBId } = targetConfig;

        if (actionToggleType === 'swap') {
          const widgetA = dashboardConfig?.widgets.find(w => w.id === widgetAId);
          const widgetB = dashboardConfig?.widgets.find(w => w.id === widgetBId);
          if (!widgetA || !widgetB) return;

          const posA = { x: widgetA.x, y: widgetA.y, width: widgetA.width, height: widgetA.height };
          const posB = { x: widgetB.x, y: widgetB.y, width: widgetB.width, height: widgetB.height };

          updatesToApply.push({ id: widgetA.id, props: posB });
          updatesToApply.push({ id: widgetB.id, props: posA });

        } else { // manual move
          const targetWidget = dashboardConfig?.widgets.find(w => w.id === widget.actionTargetWidgetId);
          if (!targetWidget) return;

          const originalStateKey = targetWidget.id;
          const originalState = newOriginalStates[originalStateKey];

          if (originalState) { // Revert
            updatesToApply.push({ id: targetWidget.id, props: originalState });
            delete newOriginalStates[originalStateKey];
          } else { // Apply
            newOriginalStates[originalStateKey] = { x: targetWidget.x, y: targetWidget.y, width: targetWidget.width, height: targetWidget.height };
            const toggledProps: Partial<WidgetConfig> = {};
            if (widget.actionToggledX !== undefined) toggledProps.x = widget.actionToggledX;
            if (widget.actionToggledY !== undefined) toggledProps.y = widget.actionToggledY;
            if (widget.actionToggledWidth !== undefined) toggledProps.width = widget.actionToggledWidth;
            if (widget.actionToggledHeight !== undefined) toggledProps.height = widget.actionToggledHeight;
            if (Object.keys(toggledProps).length > 0) {
              updatesToApply.push({ id: targetWidget.id, props: toggledProps });
            }
          }
        }
      });

      updatesToApply.forEach(({ id, props }) => {
        updateTargetWidget(id, props);
      });
      setToggledWidgetOriginalStates(newOriginalStates);

    } else { // Default to serviceCall or if type is not set
      const connectionIdToUse = widget.haConnectionId || null;
      if (!widget.serviceDomain || !widget.serviceName) return;

      let parsedServiceData: Record<string, any> | undefined;
      if (widget.serviceData) {
        try {
          parsedServiceData = JSON.parse(widget.serviceData);
        } catch (e) {
          console.error("ButtonWidget: Invalid JSON in serviceData:", widget.serviceData, e);
          return;
        }
      }

      const target: HACallServiceMessage['target'] = {};
      const targetEntityId = widget.serviceTargetEntityId || widget.entityId;

      if (targetEntityId) {
        target.entity_id = targetEntityId;
      }

      // Special handling for volume_mute to toggle the state
      if (widget.serviceDomain === 'media_player' && widget.serviceName === 'volume_mute') {
        const entityForMute = targetEntityId ? effectiveEntities[targetEntityId] : null;
        if (entityForMute && typeof entityForMute.attributes.is_volume_muted === 'boolean') {
          parsedServiceData = {
            ...(parsedServiceData || {}),
            is_volume_muted: !entityForMute.attributes.is_volume_muted
          };
        }
      }


      try {
        await callService(connectionIdToUse, widget.serviceDomain, widget.serviceName, parsedServiceData, Object.keys(target).length > 0 ? target : undefined);
      } catch (error) {
        console.error(`ButtonWidget: Error calling service ${widget.serviceDomain}.${widget.serviceName}:`, error);
      }
    }
  }, [isEditing, widget, effectiveEntities, callService, onInitiateNavigation, dashboardConfig, updateTargetWidget, toggledWidgetOriginalStates, latchStates, effectiveLatchIndex]);

  const {
    shouldHide,
    currentButtonText: memoButtonText,
    currentTextColor: memoTextColor,
    currentBackgroundColor: memoBackgroundColor,
    currentTextAlign,
    currentVerticalAlign,
    currentFontFamily,
    currentFontSize,
    currentFontWeight,
  } = useMemo(() => {
    const mainActionEntity = widget.entityId ? effectiveEntities[widget.entityId] : null;
    let hide = false;
    let btnText = widget.buttonText || (mainActionEntity ? getFriendlyNameHelper(widget.entityId, effectiveEntities) : DEFAULT_BUTTON_TEXT);
    if (widget.buttonTextSource === 'attribute') {
      // Label follows an entity attribute (e.g. a Companion button's `text`, so a
      // rename in Companion shows up here). Falls back to the custom text.
      const textEntityId = widget.buttonTextEntityId || widget.serviceTargetEntityId || widget.entityId;
      const textEntity = textEntityId ? effectiveEntities[textEntityId] : null;
      const value = textEntity ? getNestedValueFromPath(textEntity, widget.buttonTextAttributePath || 'state') : undefined;
      if (value !== undefined && value !== null && String(value).trim() !== '') btnText = String(value);
    }
    let txtColor = widget.textColor || (widget.buttonStyle === 'frutiger' ? 'white' : DEFAULT_BUTTON_TEXT_COLOR);
    let bgColor = widget.backgroundColor || DEFAULT_BUTTON_BACKGROUND_COLOR;
    let textAlign = widget.textAlign || 'center';
    let verticalAlign = widget.verticalAlign || 'middle';
    let fontFamily = widget.fontFamily || DEFAULT_BUTTON_FONT_FAMILY;
    let fontSize = widget.fontSize || DEFAULT_BUTTON_FONT_SIZE_PX;
    let fontWeight = widget.fontWeight || DEFAULT_BUTTON_FONT_WEIGHT;

    const conditionalStylingIsEnabled = widget.conditionalStylingEnabled ?? DEFAULT_BUTTON_CONDITIONAL_STYLING_ENABLED;
    const stylingConfigs = widget.conditionalStylingConfigs || DEFAULT_BUTTON_CONDITIONAL_STYLING_CONFIGS;

    if (conditionalStylingIsEnabled && stylingConfigs && stylingConfigs.length > 0) {
      // Apply EVERY matching condition (not just the first) so different
      // conditions can stack; later matching conditions win per key.
      for (const condition of stylingConfigs) {
        if (condition.entityId) {
          const monitoredEntity = effectiveEntities[condition.entityId];
          if (monitoredEntity) {
            const actualValue = getNestedValueFromPath(monitoredEntity, condition.attributePath || 'state');
            const conditionMet = evaluateCondition(actualValue, condition.operator, condition.value);

            if (conditionMet) {
              if (condition.hideWidget) {
                hide = true;
              }
              // Still apply styles even if hidden, so preview in edit mode is correct
              btnText = condition.buttonText || condition.labelText || btnText;
              txtColor = condition.textColor || txtColor;
              textAlign = condition.textAlign || textAlign;
              verticalAlign = condition.verticalAlign || verticalAlign;
              bgColor = condition.backgroundColor || bgColor;
              fontFamily = condition.fontFamily ?? fontFamily;
              fontSize = condition.fontSize ?? fontSize;
              fontWeight = condition.fontWeight ?? fontWeight;
            }
          }
        }
      }
    }

    // Apply transforms to button text if configured
    let transformedButtonText = btnText;
    if (widget.transforms && widget.transforms.length > 0) {
      const transformedResult = applyTransforms(btnText, widget.transforms, effectiveEntities);
      if (typeof transformedResult === 'object' && transformedResult !== null && 'value' in transformedResult) {
        transformedButtonText = String(transformedResult.value) + (transformedResult.unit ? ` ${transformedResult.unit}` : '');
      } else {
        transformedButtonText = String(transformedResult);
      }
    }

    return {
      shouldHide: hide,
      currentButtonText: transformedButtonText,
      currentTextColor: txtColor,
      currentBackgroundColor: bgColor,
      currentTextAlign: textAlign,
      currentVerticalAlign: verticalAlign,
      currentFontFamily: fontFamily,
      currentFontSize: fontSize,
      currentFontWeight: fontWeight,
    };
  }, [widget, effectiveEntities]);

  // Latch-state overrides: the active state's text/colors ARE the visual
  // indicator of which state the button is in.
  const activeLatchState = widget.buttonMode === 'latch' && latchStates.length > 0
    ? latchStates[effectiveLatchIndex]
    : undefined;
  const currentButtonText = activeLatchState?.buttonText?.trim() ? activeLatchState.buttonText : memoButtonText;
  const currentTextColor = activeLatchState?.textColor || memoTextColor;
  const currentBackgroundColor = activeLatchState?.backgroundColor || memoBackgroundColor;

  if (shouldHide && !isEditing) {
    return null;
  }

  if (!widget || typeof widget.id === 'undefined') {
    return null;
  }

  const renderPreviewContent = () => {
    const buttonStyle = widget.buttonStyle || DEFAULT_BUTTON_STYLE;

    const textStyle: React.CSSProperties = {
      fontFamily: currentFontFamily,
      fontSize: `${currentFontSize}px`,
      fontWeight: currentFontWeight,
    };

    // Border radius from style template or widget config
    const borderRadiusStyles: React.CSSProperties = {
      ...(widget.borderRadiusTopLeft !== undefined && { borderTopLeftRadius: widget.borderRadiusTopLeft }),
      ...(widget.borderRadiusTopRight !== undefined && { borderTopRightRadius: widget.borderRadiusTopRight }),
      ...(widget.borderRadiusBottomLeft !== undefined && { borderBottomLeftRadius: widget.borderRadiusBottomLeft }),
      ...(widget.borderRadiusBottomRight !== undefined && { borderBottomRightRadius: widget.borderRadiusBottomRight }),
    };

    let isButtonDisabled = false;
    if (isEditing && (isDimmed ||
      (widget.buttonActionType === 'serviceCall' && (!widget.serviceDomain || !widget.serviceName)) ||
      (widget.buttonActionType === 'navigateToDashboard' && !widget.targetDashboardId) ||
      (widget.buttonActionType === 'toggleWidgetProperties' && (!widget.actionToggleTargets || widget.actionToggleTargets.length === 0 || widget.actionToggleTargets.some(t => !t.targetWidgetId)))
    )) {
      isButtonDisabled = true;
    }

    // The face: the label, or a live picture with the label optionally over it.
    // Every style renders this where it used to render the bare label span.
    const showText = widget.buttonFace !== 'image' || !faceImageUrl || !!widget.buttonImageShowText;
    const renderFace = (spanClassName: string, spanStyle?: React.CSSProperties) => (
      <>
        {faceImageUrl && (
          <img
            src={faceImageUrl}
            alt=""
            draggable={false}
            className="absolute inset-0 w-full h-full pointer-events-none select-none"
            style={{ objectFit: widget.buttonImageFit || 'contain' }}
            onDragStart={(e) => e.preventDefault()}
          />
        )}
        {showText && <span className={cn(spanClassName, faceImageUrl && 'relative z-10')} style={spanStyle}>{currentButtonText}</span>}
      </>
    );

    const alignmentClasses = cn({
      'relative overflow-hidden': !!faceImageUrl,
      'justify-start': currentTextAlign === 'left',
      'justify-center': currentTextAlign === 'center',
      'justify-end': currentTextAlign === 'right',
      'items-start': currentVerticalAlign === 'top',
      'items-center': currentVerticalAlign === 'middle',
      'items-end': currentVerticalAlign === 'bottom',
    });

    if (faceImageUrl) {
      // Image face: the picture *is* the button. No style chrome, so a
      // Companion face (or any entity picture) sits on the dashboard at its
      // own size, with the widget's corner radius and an optional label.
      return (
        <button
          type="button"
          className={cn("w-full h-full p-0 m-0 border-0 bg-transparent relative overflow-hidden flex active:scale-95 transition-transform", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{ ...textStyle, ...borderRadiusStyles, color: currentTextColor }}
          onClick={handleClick}
          disabled={isButtonDisabled}
        >
          {renderFace("truncate px-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]")}
          {widget.buttonImageBorderEnabled && (
            // An overlay ring rather than a CSS border: it follows the corner radius, never
            // changes the size, and sits above the picture (an inset shadow on the button
            // itself would be painted underneath the <img>).
            <span
              aria-hidden
              className="absolute inset-0 pointer-events-none z-20"
              style={{
                ...borderRadiusStyles,
                boxShadow: `inset 0 0 0 ${Math.max(1, widget.buttonImageBorderWidth ?? DEFAULT_IMAGE_BORDER_WIDTH)}px ${widget.buttonImageBorderColor || DEFAULT_IMAGE_BORDER_COLOR}`,
              }}
            />
          )}
        </button>
      );
    }

    if (buttonStyle === 'lifted') {
      const buttonDynamicStyle: React.CSSProperties & Record<string, any> = {
        ...textStyle,
        color: widget.liftedTextColor || DEFAULT_LIFTED_TEXT_COLOR,
        '--lifted-text-shadow': `0 -1px ${widget.liftedTextShadowColor || DEFAULT_LIFTED_TEXT_SHADOW_COLOR}`,
        '--btn-inner': widget.liftedInnerColor || DEFAULT_LIFTED_INNER_COLOR,
        '--btn-outer': widget.liftedOuterColor || DEFAULT_LIFTED_OUTER_COLOR,
        '--btn-glow-inner': widget.liftedGlowInnerColor || DEFAULT_LIFTED_GLOW_INNER_COLOR,
        '--btn-glow-outer': widget.liftedGlowOuterColor || DEFAULT_LIFTED_GLOW_OUTER_COLOR,
      };

      return (
        <button
          type="button"
          className={cn("lifted-button", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          onClick={handleClick}
          disabled={isButtonDisabled}
          style={buttonDynamicStyle}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'frutiger') {
      const {
        frutigerTopColor = DEFAULT_FRUTIGER_TOP_COLOR,
        frutigerBottomColor = DEFAULT_FRUTIGER_BOTTOM_COLOR,
        frutigerInnerTopColor = DEFAULT_FRUTIGER_INNER_TOP_COLOR,
        frutigerInnerBottomColor = DEFAULT_FRUTIGER_INNER_BOTTOM_COLOR,
        frutigerTextShadowColor = DEFAULT_FRUTIGER_TEXT_SHADOW_COLOR,
      } = widget;

      textStyle.color = currentTextColor;
      textStyle.textShadow = `1px 1px ${frutigerTextShadowColor}`;

      const buttonDynamicStyle: React.CSSProperties = {
        background: `linear-gradient(${frutigerTopColor}, ${frutigerBottomColor})`,
      };

      const innerDynamicStyle: React.CSSProperties = {
        background: `radial-gradient(circle at 50% 100%, #30f8f8 10%, #30f8f800 55%), linear-gradient(${frutigerInnerTopColor}, ${frutigerInnerBottomColor})`,
      };

      return (
        <button
          type="button"
          className={cn("frutiger-button", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          onClick={handleClick}
          disabled={isButtonDisabled}
          style={buttonDynamicStyle}
        >
          <div className="inner" style={innerDynamicStyle}>
            {renderFace("text", textStyle)}
          </div>
        </button>
      );
    }

    else if (buttonStyle === 'minimal') {
      return (
        <button
          type="button"
          className={cn("w-full h-full bg-transparent hover:bg-accent/10 transition-all duration-200 border-b-2 border-transparent hover:border-current flex", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{ ...textStyle, color: currentTextColor }}
          onClick={handleClick}
          disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'outline') {
      return (
        <button
          type="button"
          className={cn("w-full h-full bg-transparent border-2 transition-all duration-300 flex hover:bg-white/10 active:scale-95 rounded-md", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{ ...textStyle, color: currentTextColor, borderColor: currentTextColor }}
          onClick={handleClick}
          disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'pill') {
      const pillStyle = { ...textStyle, backgroundColor: currentBackgroundColor, color: currentTextColor };
      return (
        <button
          type="button"
          className={cn("w-full h-full rounded-full shadow-md hover:shadow-lg transition-all active:scale-95 flex px-4", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={pillStyle}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'glass') {
      return (
        <button
          type="button"
          className={cn("w-full h-full backdrop-blur-md transition-all duration-300 hover:bg-white/20 shadow-lg border flex rounded-xl", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            color: currentTextColor,
            backgroundColor: currentBackgroundColor && currentBackgroundColor !== DEFAULT_BUTTON_BACKGROUND_COLOR ? currentBackgroundColor : 'rgba(255,255,255,0.1)',
            borderColor: 'rgba(255,255,255,0.2)',
            textShadow: '0 1px 2px rgba(0,0,0,0.1)'
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'neumorphic') {
      return (
        <button
          type="button"
          className={cn("w-full h-full rounded-xl transition-all active:translate-y-[1px] flex", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            color: currentTextColor,
            backgroundColor: currentBackgroundColor,
            boxShadow: `5px 5px 10px rgba(0,0,0,0.2), -5px -5px 10px rgba(255,255,255,0.1)`
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'retro') {
      return (
        <button
          type="button"
          className={cn("w-full h-full border-4 active:border-t-black/50 active:border-l-black/50 active:border-b-white/50 active:border-r-white/50 flex", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            backgroundColor: currentBackgroundColor,
            color: currentTextColor,
            borderColor: 'transparent',
            borderTopColor: 'rgba(255,255,255,0.6)',
            borderLeftColor: 'rgba(255,255,255,0.6)',
            borderBottomColor: 'rgba(0,0,0,0.6)',
            borderRightColor: 'rgba(0,0,0,0.6)',
            imageRendering: 'pixelated'
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'cyberpunk') {
      return (
        <button
          type="button"
          className={cn("w-full h-full relative transition-all duration-200 group flex", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            backgroundColor: currentBackgroundColor,
            color: currentTextColor,
            clipPath: 'polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px)',
            borderLeft: `4px solid ${currentTextColor}`
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          <div className="absolute inset-0 bg-white/20 opacity-0 group-hover:opacity-100 transition-opacity" />
          {renderFace("truncate relative z-10")}
        </button>
      );
    } else if (buttonStyle === 'ios') {
      return (
        <button
          type="button"
          className={cn("w-full h-full rounded-2xl shadow-sm hover:shadow-md transition-all active:scale-95 flex", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            backgroundColor: currentBackgroundColor,
            color: currentTextColor,
            backgroundImage: 'linear-gradient(to bottom, rgba(255,255,255,0.15), rgba(255,255,255,0))'
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'neon') {
      return (
        <button
          type="button"
          className={cn("w-full h-full border transition-all duration-300 hover:shadow-[0_0_15px_currentColor] flex rounded-md", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            backgroundColor: 'rgba(0,0,0,0.2)',
            color: currentTextColor,
            borderColor: currentTextColor,
            textShadow: `0 0 5px ${currentTextColor}`,
            boxShadow: `inset 0 0 5px ${currentTextColor}40`
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    } else if (buttonStyle === 'gradient-flow') {
      return (
        <button
          type="button"
          className={cn("w-full h-full bg-[length:200%_200%] hover:bg-right transition-all duration-1000 ease-in-out flex rounded-md", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
          style={{
            ...textStyle,
            backgroundImage: `linear-gradient(45deg, ${currentBackgroundColor}, ${widget.frutigerTopColor || '#ff0080'}, ${widget.frutigerBottomColor || '#7928ca'})`,
            color: currentTextColor,
          }}
          onClick={handleClick} disabled={isButtonDisabled}
        >
          {renderFace("truncate")}
        </button>
      );
    }

    textStyle.color = currentTextColor;
    const buttonShadcnStyle: React.CSSProperties = {
      ...textStyle,
      ...borderRadiusStyles,
      backgroundColor: currentBackgroundColor,
      // If the background color is overridden (not the default primary), remove the default gradient
      backgroundImage: currentBackgroundColor !== DEFAULT_BUTTON_BACKGROUND_COLOR ? 'none' : undefined,
      width: '100%',
      height: '100%',
    };

    return (
      <ShadcnButton
        variant="default"
        style={buttonShadcnStyle}
        className={cn("overflow-hidden", alignmentClasses, (isEditing && isDimmed) && "opacity-50 pointer-events-none")}
        onClick={handleClick}
        disabled={isButtonDisabled}
      >
        {renderFace("truncate")}
      </ShadcnButton>
    );
  };

  let errorMsg: string | null = null;
  if (isEditing && !isDimmed) {
    if (widget.buttonActionType === 'serviceCall' || !widget.buttonActionType) {
      if (!widget.serviceDomain) errorMsg = "Set Service Domain";
      else if (!widget.serviceName) errorMsg = "Set Service Name";
    } else if (widget.buttonActionType === 'navigateToDashboard' && !widget.targetDashboardId) {
      errorMsg = "Select Target Dashboard";
    } else if (widget.buttonActionType === 'toggleWidgetProperties' && (!widget.actionToggleTargets || widget.actionToggleTargets.length === 0 || widget.actionToggleTargets.some(t => !t.targetWidgetId))) {
      errorMsg = "Configure Target Widget(s)";
    }
  }


  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `${perspectivePrefix(widget)}rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  // Animation Logic
  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
  const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
  const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

  const animationClasses = cn(
    animationType === 'fade' && 'animate-fade-in-out',
    animationType === 'rotate' && 'animate-spin-continuous',
    animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
    animationType === 'shimmer' && 'animate-shimmer',
    animationType === 'glitch' && 'animate-glitch',
    animationType === 'bass' && 'animate-bass',
    (animationType as string) === 'pulse' && 'animate-pulse',
    (animationType as string) === 'bounce' && 'animate-bounce',
  );

  const animationStyles: React.CSSProperties = {
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties & Record<string, string>;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "absolute group/widget flex items-center justify-center widget-transition",
        // Editor Selection Border (Static)
        isEditing && !isDimmed ? "border-dashed border-primary" : "border-transparent",
        (shouldHide && isEditing) && "border-destructive border-dashed opacity-70"
      )}
      style={widgetContainerStyles}
    >
      <div
        className={cn(
          "w-full h-full overflow-hidden", // Added overflow-hidden to ensure border radius clips content if needed
          animationClasses,
          // Widget Visuals (Rotating)
          (widget.buttonStyle === 'lifted' || widget.buttonStyle === 'frutiger' || widget.transparentBackground || faceImageUrl)
            ? 'bg-transparent'
            : (isEditing ? 'bg-muted/30' : 'bg-card'),
          (widget.noBorder || widget.buttonStyle === 'lifted' || widget.buttonStyle === 'frutiger' || faceImageUrl)
            ? 'border-transparent'
            : (isEditing ? "border-transparent" : "border border-border shadow-sm rounded-lg")
        )}
        style={animationStyles}
      >
        {renderPreviewContent()}
      </div>
      {isEditing && !isDimmed && errorMsg && (
        <div className="absolute bottom-1 left-1 right-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          <AlertTriangle className="inline w-2.5 h-2.5 mr-0.5" /> {errorMsg}
        </div>
      )}
      {isEditing && shouldHide && (
        <div className="absolute top-1 left-1 p-0.5 bg-destructive/80 text-destructive-foreground text-xs text-center rounded-sm text-[10px] leading-tight z-10">
          Hidden if condition met
        </div>
      )}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
