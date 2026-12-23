

'use client';

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { useConditionOverrides } from '@/hooks/useConditionOverrides';
import { conditionsHaveShowRules } from '@/lib/conditions';
import { resolveColorBindings } from '@/lib/colorBindings';
// Import all known widget components
import { LabelWidget } from './LabelWidget';
import { EntityValueWidget } from './EntityValueWidget';
import { AnnounceWidget } from './AnnounceWidget';
import { ToggleSliderWidget } from './ToggleSliderWidget';
import { PowerButtonWidget } from './PowerButtonWidget';
import { ImageWidget } from './ImageWidget';
import { IconWidget } from './IconWidget';
import { VisualBoxWidget } from './VisualBoxWidget';
import { LightSourceWidget } from './LightSourceWidget';
import { VectorDrawingWidget } from './VectorDrawingWidget';
import { SliderWidget } from './SliderWidget';
import { MediaPlayerWidget } from './MediaPlayerWidget';
import { WeatherForecastWidget } from './WeatherForecastWidget';
import { DigitalClockWidget } from './DigitalClockWidget';
import { DigitalDateWidget } from './DigitalDateWidget';
import { CurrentWeatherIconWidget } from './CurrentWeatherIconWidget';
import { SunriseSunsetWidget } from './SunriseSunsetWidget';
import { CameraStreamWidget } from './CameraStreamWidget';
import { LightControlWidget } from './LightControlWidget';
import { LocalMediaWidget } from './LocalMediaWidget';
import { WebRTCWidget } from './WebRTCWidget';
import { ThermostatWidget } from './ThermostatWidget';
import { RoundThermostatWidget } from './RoundThermostatWidget';
import { CurrentAndForecastWeatherWidget } from './CurrentAndForecastWeatherWidget';
import { AnimatedWeatherWidget } from './AnimatedWeatherWidget';
import { RadialGaugeWidget } from './RadialGaugeWidget';
import { TrendWidget } from './TrendWidget';
import { BreakdownWidget } from './BreakdownWidget';
import { SpeakerGroupWidget } from './SpeakerGroupWidget';
import { MusicBrowserWidget } from './MusicBrowserWidget';
import { StatusGridWidget } from './StatusGridWidget';
import { ChartWidget } from './ChartWidget';
import { LinearGaugeWidget } from './LinearGaugeWidget';
import { ColorLightWidget } from './ColorLightWidget';
import { InsightGraphWidget } from './InsightGraphWidget';
import { MultiWidgetFilterWidget } from './MultiWidgetFilterWidget';
import { WebSnippetWidget } from './WebSnippetWidget';
import { FlipWidget } from './FlipWidget';
import { CollectionWidget } from './CollectionWidget';
import { CuratorWidget } from './CuratorWidget';
import { HaHistoryLineChartWidget } from './HaHistoryLineChartWidget';
import { ButtonWidget } from './ButtonWidget';
import { CountdownWidget } from './CountdownWidget';
import { SelectWidget } from './SelectWidget';
import { EntityTableWidget } from './EntityTableWidget';
import { TodoListWidget } from './TodoListWidget';
import { KeypadWidget } from './KeypadWidget';
import { EnergyFlowWidget } from './EnergyFlowWidget';
import { AgendaWidget } from './AgendaWidget';
import { AnalogClockWidget } from './AnalogClockWidget';
import { RingClockWidget } from './RingClockWidget';
import { CalendarWidget } from './CalendarWidget';
import { SplitFlapDisplayWidget } from './SplitFlapDisplayWidget';
import { ColorPickerWidget } from './ColorPickerWidget';
import { HistoricalTickerWidget } from './HistoricalTickerWidget';
import { AlertTriangle, LayoutDashboard as DashboardIcon } from 'lucide-react';
import { ConnectionMonitorWidget } from './ConnectionMonitorWidget';
import { NotificationWidget } from './NotificationWidget';
import { GarageDoorWidget } from './GarageDoorWidget';
import { MediaPresetWidget } from './MediaPresetWidget';
import { MultiSelectToggleWidget } from './MultiSelectToggleWidget';
import { PlaceholderWidget } from './PlaceholderWidget';
import { SmartGroupWidget } from './SmartGroupWidget';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useAutoHide } from '@/hooks/useAutoHide';
import { evaluateCondition, getNestedValueFromPath, DEFAULT_PANEL_PADDING, DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { useDashboardStore } from '@/stores/dashboardStore';

// Guard against cycles in the widget graph (a container that — via a broken
// save — ends up containing itself or an ancestor). Legit nesting is a few
// levels deep; a cycle recurses forever and stack-overflows the tab.
const GroupNestDepthContext = React.createContext(0);
const MAX_GROUP_NEST_DEPTH = 12;

// Central visibility for NESTED children. Only the top-level WidgetRenderer
// consulted action show/hide overrides, conditional "show widget" rules, and
// the startHidden registry — so a widget buried inside a flip/group never
// hid (or revealed) at runtime. Every child of a container renders through
// this gate, mirroring WidgetRenderer's precedence exactly:
// action override → conditional-nav override → show-rules (which OWN base
// visibility when present) → startHidden. Always visible while editing.
// Keep in sync with WidgetRenderer's effectiveHidden logic.
const NestedVisibilityGate: React.FC<{
  widget: WidgetConfig;
  isEditing: boolean;
  entities: Record<string, DisplayEntity>;
  children: React.ReactNode;
}> = ({ widget, isEditing, entities, children }) => {
  const actionHidden = useDashboardStore(state => state.actionVisibilityOverrides.get(widget.id));
  const visibilityOverride = useDashboardStore(state => state.conditionalVisibilityOverrides.get(widget.id));
  const registerStartHidden = useDashboardStore(state => state.registerWidgetStartHidden);
  // Register the default so toggle-mode visibility actions resolve the
  // current state correctly even in the panel viewer.
  React.useEffect(() => {
    registerStartHidden(widget.id, !!widget.startHidden);
  }, [widget.id, widget.startHidden, registerStartHidden]);

  const matched = useConditionOverrides(widget);
  const hasShowRules = !!widget.conditionalStylingEnabled && conditionsHaveShowRules(widget.conditionalStylingConfigs);
  const condShown = matched.some(m => m.showWidget);
  const condHidden = matched.some(m => m.hideWidget);
  const baseHidden = hasShowRules ? !condShown : (widget.startHidden ?? false);
  const effectiveHidden = actionHidden !== undefined
    ? actionHidden
    : (visibilityOverride?.hidden ?? (baseHidden || condHidden));
  if (effectiveHidden && !isEditing) return null;
  return <>{children}</>;
};

interface GroupWidgetContainerProps {
  widget: WidgetConfig;
  allWidgets: WidgetConfig[];
  isEditing: boolean;
  isDimmed?: boolean;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onUpdateWidgetConfig: (widgetId: string, updates: Partial<WidgetConfig>) => void;
  onResizeGroupAndChildren: (groupId: string, newWidth: number, newHeight: number, baseline?: import('@/lib/scaleGroup').GroupResizeBaseline) => void;
  onInitiateNavigation: (href: string) => void;
  onMouseDownOnWidget: (event: React.MouseEvent<HTMLDivElement>, widgetId: string) => void;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  toggleWidgetVisibility: (widgetId: string) => void;
  reorderWidgets: (draggedId: string, targetId: string) => void;
  hiddenWidgetIds: Set<string>;
  disableEditOverlay?: boolean;
  childWidgetIds?: string[];
}

const calculateDynamicShadow = (widget: WidgetConfig): string => {
  const isLifted = widget.enableLiftedPanelEffect;
  const isSunken = widget.enableSunkenPanelEffect;

  if (!isLifted && !isSunken) {
    return 'none';
  }

  if (isSunken) {
    const inset = widget.sunkenPanelInset ?? 3;
    const blur = widget.sunkenPanelBlur ?? 5;
    const shadowColor1 = widget.sunkenPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.15)';
    const shadowColor2 = widget.sunkenPanelShadowColor2 || 'hsla(0, 0%, 100%, 0.1)';

    const staticOffsetX = (inset * 0.7).toFixed(2);
    const staticOffsetY = (inset * 0.7).toFixed(2);

    const shadow1 = `inset ${staticOffsetX}px ${staticOffsetY}px ${blur}px ${shadowColor1}`;
    const shadow2 = `inset -${staticOffsetX}px -${staticOffsetY}px ${blur}px ${shadowColor2}`;

    return `${shadow1}, ${shadow2}`;
  }

  if (isLifted) {
    const offsetY = widget.liftedPanelOffsetY ?? 10;
    const offsetX = widget.liftedPanelOffsetX ?? 0;
    const blur = widget.liftedPanelBlur ?? 20;
    const spread = widget.liftedPanelSpread ?? -10;
    const shadowColor1 = widget.liftedPanelShadowColor1 || 'hsla(0, 0%, 0%, 0.1)';

    const shadow1 = `${offsetX}px ${offsetY}px ${blur}px ${spread}px ${shadowColor1}`;

    return shadow1;
  }

  return 'none';
};

const GroupWidgetContainerComponent: React.FC<GroupWidgetContainerProps> = ({
  widget,
  allWidgets,
  isEditing,
  isDimmed,
  callService,
  onUpdateWidgetConfig,
  onResizeGroupAndChildren,
  onInitiateNavigation,
  onMouseDownOnWidget,
  onMouseDown,
  toggleWidgetVisibility,
  reorderWidgets,
  hiddenWidgetIds,
  childWidgetIds: propChildWidgetIds,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const nestDepth = React.useContext(GroupNestDepthContext);
  const conditionOverrides = useConditionOverrides(widget);

  const computedStyles = useMemo(() => {
    const defaults = {
      shouldHide: false,
      x: widget.x,
      y: widget.y,
      width: widget.width,
      height: widget.height,
      rotation: widget.rotation ?? 0,
      opacity: widget.opacity ?? 1,
      perspective: widget.perspective,
      rotateX: widget.rotateX,
      rotateY: widget.rotateY,
      rotateZ: widget.rotateZ,
      flipHorizontal: widget.flipHorizontal ?? false,
      flipVertical: widget.flipVertical ?? false,
    };

    let computedResult = { ...defaults };

    // Every matching rule applies, later ones win per key (shared engine).
    for (const condition of conditionOverrides) {
      computedResult = {
        shouldHide: computedResult.shouldHide || !!condition.hideWidget,
        x: condition.x ?? computedResult.x,
        y: condition.y ?? computedResult.y,
        width: condition.width ?? computedResult.width,
        height: condition.height ?? computedResult.height,
        rotation: condition.rotation ?? computedResult.rotation,
        opacity: condition.opacity ?? computedResult.opacity,
        perspective: computedResult.perspective,
        rotateX: computedResult.rotateX,
        rotateY: computedResult.rotateY,
        rotateZ: computedResult.rotateZ,
        flipHorizontal: computedResult.flipHorizontal,
        flipVertical: computedResult.flipVertical,
      };
    }
    return computedResult;
  }, [widget, conditionOverrides]);

  const entities = useMemo(() => {
    if (activeConnectionDetails?.id && entitiesByConnection.has(activeConnectionDetails.id)) {
      return entitiesByConnection.get(activeConnectionDetails.id) || {};
    }
    return {};
  }, [activeConnectionDetails, entitiesByConnection]);

  const haBaseUrlProp = activeConnectionDetails?.url || null;


  const targetChildIds = propChildWidgetIds || widget.childWidgetIds;
  const childWidgets = targetChildIds
    ? targetChildIds.map(id => allWidgets.find(w => w.id === id)).filter((w): w is WidgetConfig => !!w)
    : [];

  // Colours that follow an entity, for the parts of the group: a nested part
  // is not drawn by WidgetRenderer, which does this for top-level widgets. A
  // part keeps its identity until one of its colours changes.
  const paintCache = React.useRef(new Map<string, { base: WidgetConfig; key: string; painted: WidgetConfig }>());
  const paintedChildren = childWidgets.map(child => {
    if (!child.colorBindings?.length) return child;
    const connId = child.haConnectionId || activeConnectionDetails?.id;
    const colours = resolveColorBindings(child.colorBindings, (connId ? entitiesByConnection.get(connId) : undefined) ?? entities ?? {}, child.entityId);
    if (!colours) return child;
    const key = JSON.stringify(colours);
    const hit = paintCache.current.get(child.id);
    if (hit && hit.base === child && hit.key === key) return hit.painted;
    const painted = { ...child, ...colours } as WidgetConfig;
    paintCache.current.set(child.id, { base: child, key, painted });
    return painted;
  });

  // Auto-hide: the group watches its own entityId and hides after a quiet
  // period, like Entity Value (shared hook).
  const watchConnId = widget.haConnectionId || activeConnectionDetails?.id;
  const watchEntity = widget.autoHideEnabled && widget.entityId && watchConnId
    ? entitiesByConnection.get(watchConnId)?.[widget.entityId] ?? null
    : null;
  const { isRendered: autoHideRendered, animationClass: autoHideClass } = useAutoHide({
    enabled: widget.autoHideEnabled,
    timeoutSeconds: widget.autoHideTimeoutSeconds,
    trigger: widget.autoHideTrigger,
    animation: widget.autoHideAnimation,
    entity: watchEntity,
    valuePath: widget.autoHideValuePath,
    isEditing,
  });

  if ((computedStyles.shouldHide || !autoHideRendered) && !isEditing) {
    return null;
  }

  const { x, y, width, height, rotation, opacity, perspective, rotateX, rotateY, rotateZ, flipHorizontal, flipVertical } = computedStyles;

  const transformParts = [];
  if (perspective) transformParts.push(`perspective(${perspective}px)`);
  if (rotateX) transformParts.push(`rotateX(${rotateX}deg)`);
  if (rotateY) transformParts.push(`rotateY(${rotateY}deg)`);
  if (rotateZ) transformParts.push(`rotateZ(${rotateZ}deg)`);
  if (rotation) transformParts.push(`rotate(${rotation}deg)`); // 2D rotation
  if (flipHorizontal) transformParts.push('scaleX(-1)');
  if (flipVertical) transformParts.push('scaleY(-1)');
  const transform = transformParts.join(' ');


  const groupContainerStyles: React.CSSProperties = {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    position: 'absolute',
    transform,
    // 'flat', not 'preserve-3d': children are coplanar, so flattening renders
    // identically — but preserve-3d depth-sorts children individually, and
    // glass-effect children (backdrop-filter forces flattening to z=0) then
    // paint OVER regions the tilt pushes behind z=0, eating their clicks
    // (3D-tilted groups had dead touch areas on the tipped-back half).
    transformStyle: 'flat',
    opacity: opacity,
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
  };

  const needsPaddingForEffects = widget.enableLiftedPanelEffect || widget.enableSunkenPanelEffect;

  const innerEffectDivStyle: React.CSSProperties = {
    padding: needsPaddingForEffects ? `${widget.panelPadding ?? DEFAULT_PANEL_PADDING}px` : '0px',
    borderRadius: 'inherit',
    width: '100%',
    height: '100%',
    boxShadow: calculateDynamicShadow(widget),
    transition: 'box-shadow 0.2s ease-out',
  };

  const passDownIsDimmed = isDimmed;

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

  if (nestDepth >= MAX_GROUP_NEST_DEPTH) {
    console.warn(`[GroupWidgetContainer] Nesting depth ${nestDepth} exceeded at "${widget.id}" — likely a container cycle in the config; not rendering deeper.`);
    return null;
  }

  return (
    <GroupNestDepthContext.Provider value={nestDepth + 1}>
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        "group/widget widget-transition",
        "relative",
        isEditing && (isDimmed || computedStyles.shouldHide ? "border-dashed border-transparent" : "border-dashed border-accent"),
        (computedStyles.shouldHide && isEditing) && "border-destructive opacity-70",
        autoHideClass,
      )}
      style={{ ...groupContainerStyles, overflow: 'visible' }}
      title={isEditing ? `Group: ${widget.labelText || widget.id}` : widget.labelText}
    >
      <div
        className={cn(
          "w-full h-full rounded-[inherit]",
          animationClasses,
          widget.transparentBackground ? 'bg-transparent' : (isEditing ? 'bg-accent/10' : 'bg-transparent'),
          widget.noBorder && "border-transparent",
        )}
        style={{ ...innerEffectDivStyle, ...animationStyles }}
      >
        <div
          className={cn(
            "relative w-full h-full rounded-[inherit]",
            // Clipped by default so a rounded or shaped group stays tidy; a group
            // can let its widgets paint past it (light glows, edge-fade spill),
            // exactly as they would ungrouped.
            widget.groupAllowOverflow ? "overflow-visible" : "overflow-hidden",
            isEditing && "pointer-events-none"
          )}
        >
          {paintedChildren.map(childWidget => {
            const key = childWidget.id;
            const childIsDimmed = passDownIsDimmed;
            const renderGated = (rendered: React.ReactNode) => (
              <NestedVisibilityGate key={key} widget={childWidget} isEditing={isEditing} entities={entities}>
                {rendered}
              </NestedVisibilityGate>
            );

            const commonProps = {
              widget: childWidget,
              isEditing,
              isDimmed: childIsDimmed,
              onMouseDown: () => { }, // Pass an empty function to prevent individual interaction
            };

            const haInteractiveProps = {
              ...commonProps,
              callService,
            };

            const groupContainerSpecificProps = {
              allWidgets: allWidgets,
              onUpdateWidgetConfig,
              onResizeGroupAndChildren,
              onInitiateNavigation,
              onMouseDownOnWidget,
              toggleWidgetVisibility,
              reorderWidgets,
              hiddenWidgetIds,
            };

            return renderGated((() => {
            switch (childWidget.type) {
              case 'label-widget': return <LabelWidget key={key} {...commonProps} />;
              case 'entity-value': return <EntityValueWidget key={key} {...commonProps} />;
              case 'announce-widget': return <AnnounceWidget key={key} {...commonProps} />;
              case 'toggle-slider': return <ToggleSliderWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'power-button': return <PowerButtonWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'image-widget': return <ImageWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} onInitiateNavigation={onInitiateNavigation} />;
              case 'icon-widget': return <IconWidget key={key} {...commonProps} />;
              case 'visual-box': return <VisualBoxWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'light-source': return <LightSourceWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'vector-drawing-widget': return <VectorDrawingWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'slider-widget': return <SliderWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'media-player-widget': return <MediaPlayerWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} />;
              case 'media-preset': return <MediaPresetWidget key={key} {...commonProps} />;
              case 'gauge-widget':
            case 'radial-gauge-widget': return <RadialGaugeWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'trend-widget': return <TrendWidget key={key} {...commonProps} entities={entities} />;
            case 'breakdown-widget': return <BreakdownWidget key={key} {...commonProps} entities={entities} />;
            case 'speaker-group-widget': return <SpeakerGroupWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'music-browser-widget': return <MusicBrowserWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} />;
            case 'status-grid-widget': return <StatusGridWidget key={key} {...commonProps} entities={entities} />;
            case 'chart-widget': return <ChartWidget key={key} {...commonProps} entities={entities} />;
              case 'weather-forecast-widget': return <WeatherForecastWidget key={key} {...commonProps} />;
              case 'digital-clock-widget': return <DigitalClockWidget key={key} {...commonProps} />;
              case 'digital-date-widget': return <DigitalDateWidget key={key} {...commonProps} />;
              case 'current-weather-icon-widget': return <CurrentWeatherIconWidget key={key} {...commonProps} />;
              case 'sunrise-sunset-widget': return <SunriseSunsetWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'camera-stream-widget': return <CameraStreamWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} onInitiateNavigation={onInitiateNavigation} />;
              case 'curator-widget': return <CuratorWidget key={key} {...commonProps} entities={entities} haBaseUrlProp={haBaseUrlProp} />;
              case 'light-control-widget': return <LightControlWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'color-picker-widget': return <ColorPickerWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'local-media-widget': return <LocalMediaWidget key={key} {...commonProps} onUpdateWidgetConfig={onUpdateWidgetConfig} />;
              case 'webrtc-widget': return <WebRTCWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'thermostat-widget': return <ThermostatWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'round-thermostat': return <RoundThermostatWidget key={key} {...haInteractiveProps} />;
              case 'current-and-forecast-weather-widget': return <CurrentAndForecastWeatherWidget key={key} {...commonProps} />;
              case 'animated-weather-widget': return <AnimatedWeatherWidget key={key} {...haInteractiveProps} />;
              case 'radial-progress-widget': return <RadialGaugeWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'linear-gauge-widget': return <LinearGaugeWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'ha-history-line-chart-widget': return <HaHistoryLineChartWidget key={key} {...commonProps} />;
              case 'button-widget': return <ButtonWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'countdown-widget': return <CountdownWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
              case 'select-widget': return <SelectWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'entity-table-widget': return <EntityTableWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'todo-list-widget': return <TodoListWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'keypad-widget': return <KeypadWidget key={key} {...haInteractiveProps} entities={entities} onInitiateNavigation={onInitiateNavigation} />;
              case 'energy-flow-widget': return <EnergyFlowWidget key={key} {...commonProps} entities={entities} />;
              case 'agenda-widget': return <AgendaWidget key={key} {...commonProps} />;
              case 'analog-clock': return <AnalogClockWidget key={key} {...commonProps} />;
              case 'ring-clock': return <RingClockWidget key={key} {...commonProps} callService={callService} onInitiateNavigation={onInitiateNavigation} />;
              case 'connection-monitor': return <ConnectionMonitorWidget key={key} {...commonProps} />;
              case 'calendar-widget': return <CalendarWidget key={key} {...commonProps} />;
              case 'split-flap-display': return <SplitFlapDisplayWidget key={key} {...commonProps} />;
              case 'historical-ticker-widget': return <HistoricalTickerWidget key={key} {...commonProps} />;
              case 'notification-widget': return <NotificationWidget key={key} {...commonProps} />;
              case 'garage-door-widget': return <GarageDoorWidget key={key} {...haInteractiveProps} />;
              case 'multi-select-toggle': return <MultiSelectToggleWidget key={key} {...haInteractiveProps} />;
              case 'placeholder-widget': return <PlaceholderWidget key={key} {...commonProps} />;
              case 'smart-group-widget':
                return <SmartGroupWidget
                  key={key}
                  {...haInteractiveProps}
                  {...groupContainerSpecificProps}
                  entities={entities}
                  haBaseUrlProp={haBaseUrlProp}
                />;
              case 'group':
                return <GroupWidgetContainer
                  key={key}
                  {...commonProps}
                  {...haInteractiveProps}
                  {...groupContainerSpecificProps}
                />;
              case 'color-light-widget': return <ColorLightWidget key={key} {...haInteractiveProps} entities={entities} />;
              case 'insight-graph-widget': return <InsightGraphWidget key={key} {...commonProps} />;
              case 'label-visual-box-widget': return <MultiWidgetFilterWidget key={key} {...haInteractiveProps} />;
              case 'web-snippet': return <WebSnippetWidget key={key} {...commonProps} />;
              case 'flip-widget':
                return <FlipWidget
                  key={key}
                  {...commonProps}
                  {...groupContainerSpecificProps}
                  callService={callService}
                />;
              case 'collection-widget':
                return <CollectionWidget
                  key={key}
                  {...commonProps}
                  {...groupContainerSpecificProps}
                  callService={callService}
                />;
              default:
                return null;
            }
            })());
          })}
        </div>
      </div>
    </div>
    </GroupNestDepthContext.Provider>
  );
};

export const GroupWidgetContainer = React.memo(GroupWidgetContainerComponent);
