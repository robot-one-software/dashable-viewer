'use client';

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage, DisplayEntity } from '@/types/home-assistant';
import { useConditionOverridesDetailed } from '@/hooks/useConditionOverrides';
import { resolveColorBindings } from '@/lib/colorBindings';
import { applyUniversalOverrides, conditionsHaveShowRules } from '@/lib/conditions';

// Import all known widget components
import { LabelWidget } from './LabelWidget';
import { MultiWidgetFilterWidget } from './MultiWidgetFilterWidget';
import { EntityValueWidget } from './EntityValueWidget';
import { AnnounceWidget } from './AnnounceWidget';
import { ToggleSliderWidget } from './ToggleSliderWidget';
import { SelectWidget } from './SelectWidget';
import { EntityTableWidget } from './EntityTableWidget';
import { TodoListWidget } from './TodoListWidget';
import { KeypadWidget } from './KeypadWidget';
import { EnergyFlowWidget } from './EnergyFlowWidget';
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
import { ColorLightWidget } from './ColorLightWidget';
import { ColorPickerWidget } from './ColorPickerWidget';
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
import { HaHistoryLineChartWidget } from './HaHistoryLineChartWidget';
import { InsightGraphWidget } from './InsightGraphWidget';
import { ButtonWidget } from './ButtonWidget';
import { CountdownWidget } from './CountdownWidget';
import { AgendaWidget } from './AgendaWidget';
import { AnalogClockWidget } from './AnalogClockWidget';
import { RingClockWidget } from './RingClockWidget';
import { CalendarWidget } from './CalendarWidget';
import { SplitFlapDisplayWidget } from './SplitFlapDisplayWidget';
import { HistoricalTickerWidget } from './HistoricalTickerWidget';
import { GroupWidgetContainer } from './GroupWidgetContainer';
import { StageWidget } from './StageWidget';
import { AlertTriangle } from 'lucide-react';
import { ConnectionMonitorWidget } from './ConnectionMonitorWidget';
import { NotificationWidget } from './NotificationWidget';
import { GarageDoorWidget } from './GarageDoorWidget';
import { MediaPresetWidget } from './MediaPresetWidget';
import { MultiSelectToggleWidget } from './MultiSelectToggleWidget';
import { PlaceholderWidget } from './PlaceholderWidget';
import { WebSnippetWidget } from './WebSnippetWidget';
import { FlipWidget } from './FlipWidget';
import { CollectionWidget } from './CollectionWidget';
import { CuratorWidget } from './CuratorWidget';
import { SmartGroupWidget } from './SmartGroupWidget';
import { cn } from '@/lib/utils';
import { useDashboardStore } from '@/stores/dashboardStore';
import { DepthBackLayer, DepthFrontLayer } from './WidgetDepthLayer';

export interface WidgetRendererProps {
    widget: WidgetConfig;
    isEditing: boolean;
    isDimmed: boolean;
    onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
    entities: Record<string, DisplayEntity>;
    haBaseUrlProp: string | null;
    callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target'], returnResponse?: boolean) => Promise<any>;
    onInitiateNavigation: (href: string) => void;
    onUpdateWidgetConfig: (widgetId: string, updates: Partial<WidgetConfig>) => void;
    // Group/Container specific props
    allWidgets: WidgetConfig[];
    onResizeGroupAndChildren: (groupId: string, newWidth: number, newHeight: number, baseline?: import('@/lib/scaleGroup').GroupResizeBaseline) => void;
    onMouseDownOnWidget: (e: React.MouseEvent<HTMLDivElement>, widgetId: string) => void;
    toggleWidgetVisibility: (widgetId: string) => void;
    reorderWidgets: (draggedId: string, targetId: string) => void;
    hiddenWidgetIds: Set<string>;
    // For edit mode styling in unknown widget fallback
    selectedWidgetIds?: string[];
}

/**
 * WidgetRenderer - Shared widget rendering switch statement.
 * 
 * This component encapsulates the widget type switch statement so that
 * both DashboardCanvasNew (edit mode) and KioskCanvas (view mode) can
 * share the same rendering logic without duplication.
 * 
 * When adding a new widget type:
 * 1. Add the import at the top of this file
 * 2. Add the case in the switch statement below
 * 3. Both canvas types will automatically support the new widget
 */
export function WidgetRenderer({
    widget,
    isEditing,
    isDimmed,
    onMouseDown,
    entities,
    haBaseUrlProp,
    callService,
    onInitiateNavigation,
    onUpdateWidgetConfig,
    allWidgets,
    onResizeGroupAndChildren,
    onMouseDownOnWidget,
    toggleWidgetVisibility,
    reorderWidgets,
    hiddenWidgetIds,
    selectedWidgetIds = [],
}: WidgetRendererProps): React.ReactElement | null {
    const key = widget.id;
    const isSelected = selectedWidgetIds.includes(widget.id);

    // Read dashboard-level conditional visibility overrides
    const visibilityOverride = useDashboardStore(state => state.conditionalVisibilityOverrides.get(widget.id));
    // Action-driven show/hide (toggleWidgetVisibility) takes precedence, then the
    // widget's startHidden default, then conditional rules.
    const actionHidden = useDashboardStore(state => state.actionVisibilityOverrides.get(widget.id));
    // Register this widget's startHidden default so visibility actions can resolve
    // it even in the panel viewer (which doesn't populate store dashboardConfig).
    const registerStartHidden = useDashboardStore(state => state.registerWidgetStartHidden);
    React.useEffect(() => {
        registerStartHidden(widget.id, !!widget.startHidden);
    }, [widget.id, widget.startHidden, registerStartHidden]);

    // Raised-depth press (buttons, and visual boxes with actions — DIY
    // buttons): pointer-down visually pushes the slab toward the canvas
    // (content translates down, shadows and side walls contract).
    const [depthPressed, setDepthPressed] = React.useState(false);
    const depthPressable = widget.depthEffect === 'raised' && !isEditing && (
        widget.type === 'button-widget' ||
        (widget.type === 'visual-box' && (widget.visualBoxActions?.length ?? 0) > 0)
    );
    // Depth + 3D tilt: the content must project through the SAME transform as
    // the tray. A plain scale/press wrapper around content that carries its own
    // perspective diverges from the tray's projection (the widget's flat edge
    // visibly crosses the bezel). So when a depth widget is tilted, the depth
    // wrapper carries the full chain and the content renders untransformed.
    const depthActive = widget.depthEffect === 'recessed' || widget.depthEffect === 'raised';
    const depthHas3d = depthActive && !!(widget.perspective || widget.rotateX || widget.rotateY || widget.rotateZ || widget.rotation);

    // Conditional styling, evaluated once here for every widget type. The
    // universal overrides (position, size, opacity, background, border,
    // animation) are folded into the config the widget receives, so widget
    // types without their own conditional code honour them too; hide/show are
    // decided below. Widgets with their own merge code re-read the same list
    // through the same hook, which is memoised per widget.
    const { matched: matchedConditions, entities: conditionEntities } = useConditionOverridesDetailed(widget);
    // Colours that follow an entity come first, so a matching rule still wins.
    // Keyed by the resolved colours: the config the widget receives changes
    // only when one of them does, not on every entity update.
    const boundColors = widget.colorBindings?.length ? resolveColorBindings(widget.colorBindings, conditionEntities, widget.entityId) : null;
    const boundKey = boundColors ? JSON.stringify(boundColors) : '';
    const colouredWidget = useMemo(() => (boundKey ? { ...widget, ...(JSON.parse(boundKey) as Partial<WidgetConfig>) } : widget), [widget, boundKey]);
    const styledWidget = useMemo(() => applyUniversalOverrides(colouredWidget, matchedConditions), [colouredWidget, matchedConditions]);
    // While the panel previews one of this widget's rules, the selection ring
    // hugs the box the preview draws (its position override), not the stored one.
    const previewed = useDashboardStore(state => state.conditionPreview?.widgetId === widget.id);
    const ringBox = previewed ? styledWidget : widget;
    const contentWidget = depthHas3d
        ? { ...styledWidget, perspective: undefined, rotateX: undefined, rotateY: undefined, rotateZ: undefined, rotation: undefined }
        : styledWidget;

    // "Show widget" rules: the widget is hidden UNLESS at least one matches.
    // "Hide widget" on any matched rule hides it. Action show/hide overrides
    // still take precedence once fired.
    const hasShowRules = !!widget.conditionalStylingEnabled && conditionsHaveShowRules(widget.conditionalStylingConfigs);
    const condShown = matchedConditions.some(m => m.showWidget);
    const condHidden = matchedConditions.some(m => m.hideWidget);

    // Show rules OWN visibility when present — they must override Start Hidden
    // (a "show while open" widget is startHidden-by-design, and OR-ing the two
    // would keep it hidden forever).
    const baseHidden = hasShowRules ? !condShown : (widget.startHidden ?? false);
    const effectiveHidden = actionHidden !== undefined
        ? actionHidden
        : (visibilityOverride?.hidden ?? (baseHidden || condHidden));

    // If widget should be hidden on the live dashboard (still shown while editing)
    if (effectiveHidden && !isEditing) {
        return null;
    }

    const commonProps = {
        widget: contentWidget,
        isEditing,
        isDimmed,
        onMouseDown,
        entities,
        haBaseUrlProp,
    };

    const haInteractiveProps = {
        ...commonProps,
        callService,
    };

    const groupContainerSpecificProps = {
        allWidgets,
        onUpdateWidgetConfig,
        onResizeGroupAndChildren,
        onInitiateNavigation,
        onMouseDownOnWidget,
        toggleWidgetVisibility,
        reorderWidgets,
        hiddenWidgetIds,
    };

    const widgetContent = (() => {
        switch (widget.type) {
            case 'label-widget': return <LabelWidget key={key} {...commonProps} />;
            case 'label-visual-box-widget': return <MultiWidgetFilterWidget key={key} {...haInteractiveProps} />;
            case 'entity-value': return <EntityValueWidget key={key} {...commonProps} />;
            case 'announce-widget': return <AnnounceWidget key={key} {...commonProps} />;
            case 'toggle-slider': return <ToggleSliderWidget key={key} {...haInteractiveProps} entities={entities} onInitiateNavigation={onInitiateNavigation} />;
            case 'select-widget': return <SelectWidget key={key} {...haInteractiveProps} />;
            case 'entity-table-widget': return <EntityTableWidget key={key} {...haInteractiveProps} />;
            case 'todo-list-widget': return <TodoListWidget key={key} {...haInteractiveProps} />;
            case 'keypad-widget': return <KeypadWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'energy-flow-widget': return <EnergyFlowWidget key={key} {...commonProps} />;
            case 'power-button': return <PowerButtonWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'image-widget': return <ImageWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} onInitiateNavigation={onInitiateNavigation} />;
            case 'icon-widget': return <IconWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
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
            case 'weather-forecast-widget': return <WeatherForecastWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'digital-clock-widget': return <DigitalClockWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'digital-date-widget': return <DigitalDateWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'current-weather-icon-widget': return <CurrentWeatherIconWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'sunrise-sunset-widget': return <SunriseSunsetWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'camera-stream-widget': return <CameraStreamWidget key={key} {...haInteractiveProps} entities={entities} haBaseUrlProp={haBaseUrlProp} onInitiateNavigation={onInitiateNavigation} />;
            case 'light-control-widget': return <LightControlWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'color-light-widget': return <ColorLightWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'color-picker-widget': return <ColorPickerWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'local-media-widget': return <LocalMediaWidget key={key} {...commonProps} onUpdateWidgetConfig={onUpdateWidgetConfig} />;
            case 'webrtc-widget': return <WebRTCWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'thermostat-widget': return <ThermostatWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'round-thermostat': return <RoundThermostatWidget key={key} {...haInteractiveProps} />;
            case 'current-and-forecast-weather-widget': return <CurrentAndForecastWeatherWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'animated-weather-widget': return <AnimatedWeatherWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'radial-progress-widget': return <RadialGaugeWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'linear-gauge-widget': return <LinearGaugeWidget key={key} {...haInteractiveProps} entities={entities} />;
            case 'ha-history-line-chart-widget': return <HaHistoryLineChartWidget key={key} {...commonProps} />;
            case 'insight-graph-widget': return <InsightGraphWidget key={key} {...commonProps} />;
            case 'button-widget': return <ButtonWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'countdown-widget': return <CountdownWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'agenda-widget': return <AgendaWidget key={key} {...commonProps} />;
            case 'analog-clock': return <AnalogClockWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'ring-clock': return <RingClockWidget key={key} {...commonProps} callService={callService} onInitiateNavigation={onInitiateNavigation} />;
            case 'connection-monitor': return <ConnectionMonitorWidget key={key} {...commonProps} />;
            case 'calendar-widget': return <CalendarWidget key={key} {...haInteractiveProps} onInitiateNavigation={onInitiateNavigation} />;
            case 'split-flap-display': return <SplitFlapDisplayWidget key={key} {...commonProps} />;
            case 'historical-ticker-widget': return <HistoricalTickerWidget key={key} {...commonProps} />;
            case 'notification-widget': return <NotificationWidget key={key} {...commonProps} />;
            case 'garage-door-widget': return <GarageDoorWidget key={key} {...haInteractiveProps} />;
            case 'multi-select-toggle': return <MultiSelectToggleWidget key={key} {...haInteractiveProps} />;
            case 'placeholder-widget': return <PlaceholderWidget key={key} {...commonProps} />;
            case 'stage-widget':
                return <StageWidget
                    key={key}
                    {...commonProps}
                    {...groupContainerSpecificProps}
                    callService={callService}
                />;
            case 'web-snippet': return <WebSnippetWidget key={key} {...commonProps} />;
            case 'group':
                return <GroupWidgetContainer
                    key={key}
                    {...commonProps}
                    {...haInteractiveProps}
                    {...groupContainerSpecificProps}
                />;
            case 'flip-widget':
                return <FlipWidget
                    key={key}
                    {...commonProps}
                    {...groupContainerSpecificProps}
                    callService={callService}
                />;
            case 'curator-widget': return <CuratorWidget key={key} {...commonProps} />;
            case 'collection-widget':
                return <CollectionWidget
                    key={key}
                    {...commonProps}
                    {...groupContainerSpecificProps}
                    callService={callService}
                />;
            case 'smart-group-widget':
                return <SmartGroupWidget
                    key={key}
                    {...haInteractiveProps}
                    {...groupContainerSpecificProps}
                />;
            default:
                return (
                    <div
                        key={key}
                        style={{
                            position: 'absolute',
                            left: `${widget.x}px`,
                            top: `${widget.y}px`,
                            width: `${widget.width}px`,
                            height: `${widget.height}px`
                        }}
                        className={cn(
                            "flex flex-col items-center justify-center bg-destructive/10 text-destructive border border-dashed border-destructive rounded-md p-2 widget-transition",
                            (selectedWidgetIds.length > 0 && !isSelected) && "opacity-50"
                        )}
                        onMouseDown={onMouseDown}
                    >
                        <AlertTriangle size={Math.min(widget.width, widget.height) * 0.3} />
                        <p className="text-xs mt-1 text-center">This widget type is no longer available: {widget.type}</p>
                    </div>
                );
        }
    })();

    // Compute styles for dashboard-level conditional visibility overrides
    const visibilityWrapperStyle: React.CSSProperties = { display: 'contents' };
    if (visibilityOverride) {
        if (visibilityOverride.hidden && isEditing) {
            // In edit mode, show hidden widgets with reduced opacity and indicator
            visibilityWrapperStyle.display = 'contents';
        } else if (!visibilityOverride.hidden && visibilityOverride.opacity < 1) {
            // Transparency override — we need a real wrapper, not display:contents
            visibilityWrapperStyle.display = 'contents';
        }
    }

    // Wrap in a div to capture global interactions (haptics)
    // We use display: contents or just a transparent div?
    // Using a div might break layout if the widget relies on being a direct child of the canvas?
    // Actually, all widgets are position: absolute.
    // If we wrap them, the WRAPPER must be the one positioned, OR the wrapper must be valid.
    // BUT the widget components themselves usually set the 'style={position: absolute...}'.
    // If we wrap them, the wrapper will handle the click, but the widget inside will position itself relative to... the wrapper?
    // If the wrapper is static (default), the absolute child positions relative to the nearest positioned ancestor (the canvas).
    // So this IS SAFE! The wrapper is invisible to layout.
    return (
        <div
            data-widget-id={widget.id}
            onClickCapture={() => {
                // Trigger haptic on any interaction
                // We use 'light' as a default subtle feedback
                import('@/utils/haptics').then(m => m.triggerHaptic('light'));
                // Trigger click sound
                import('@/utils/sounds').then(m => m.playClickSound());
            }}
            style={{
                display: 'contents',
                ...(visibilityOverride && !visibilityOverride.hidden && visibilityOverride.opacity < 1 && !isEditing
                    ? {} // Can't apply opacity with display:contents, handled below
                    : {}
                ),
            }}
        >
            {/* Apply opacity wrapper when needed for dashboard-level transparency */}
            {visibilityOverride && !visibilityOverride.hidden && visibilityOverride.opacity < 1 ? (
                <div style={{
                    display: 'contents',
                    // We use CSS filter for opacity since display:contents ignores opacity
                    // Instead, we inject a style tag approach — but actually the cleanest way
                    // is to set opacity on each child. Since display:contents removes the box,
                    // we'll use a real positioned wrapper.
                }}>
                    <div style={{
                        position: 'absolute',
                        left: `${widget.x}px`,
                        top: `${widget.y}px`,
                        width: `${widget.width}px`,
                        height: `${widget.height}px`,
                        opacity: isEditing ? 1 : visibilityOverride.opacity,
                        pointerEvents: 'auto',
                        transition: 'opacity 0.3s ease',
                    }}>
                        {/* Re-render widget content with adjusted position since we're wrapping */}
                        {widgetContent}
                    </div>
                </div>
            ) : (
                <>
                    {/* Depth effect: raised widgets cast their drop shadow BELOW the content… */}
                    <DepthBackLayer widget={widget} pressed={depthPressable && depthPressed} />
                    {(() => {
                        // One wrapper handles all depth content framing: the recessed
                        // inset scale, the raised press motion, and (when tilted) the
                        // widget's full 3D chain — so content and tray always project
                        // identically. Inner div cancels the widget's absolute x/y.
                        const bezel = widget.depthEffect === 'recessed'
                            ? Math.max(2, Math.min(40, widget.depthBezel ?? 10))
                            : 0;
                        const canInset = bezel > 0 && widget.width > bezel * 2 && widget.height > bezel * 2;
                        if (!canInset && !depthPressable && !depthHas3d) return widgetContent;
                        const pressed = depthPressable && depthPressed;
                        const t: string[] = [];
                        if (pressed) t.push('translate(1px, 2.5px)'); // leftmost = screen-space, so the push reads down-right regardless of tilt
                        if (depthHas3d) {
                            if (widget.perspective) t.push(`perspective(${widget.perspective}px)`);
                            if (widget.rotateX) t.push(`rotateX(${widget.rotateX}deg)`);
                            if (widget.rotateY) t.push(`rotateY(${widget.rotateY}deg)`);
                            if (widget.rotateZ) t.push(`rotateZ(${widget.rotateZ}deg)`);
                            if (widget.rotation) t.push(`rotate(${widget.rotation}deg)`);
                        }
                        const sx = (canInset ? (widget.width - bezel * 2) / widget.width : 1) * (pressed ? 0.975 : 1);
                        const sy = (canInset ? (widget.height - bezel * 2) / widget.height : 1) * (pressed ? 0.975 : 1);
                        if (sx !== 1 || sy !== 1 || depthPressable) t.push(`scale(${sx}, ${sy})`);
                        return (
                            <div
                                style={{
                                    position: 'absolute',
                                    left: `${widget.x}px`,
                                    top: `${widget.y}px`,
                                    width: `${widget.width}px`,
                                    height: `${widget.height}px`,
                                    transform: t.length ? t.join(' ') : undefined,
                                    transition: depthPressable ? 'transform 110ms ease' : undefined,
                                    transformOrigin: 'center',
                                    zIndex: widget.zIndex,
                                }}
                                {...(depthPressable ? {
                                    onPointerDown: () => setDepthPressed(true),
                                    onPointerUp: () => setDepthPressed(false),
                                    onPointerLeave: () => setDepthPressed(false),
                                    onPointerCancel: () => setDepthPressed(false),
                                } : {})}
                            >
                                <div style={{ position: 'absolute', left: `${-widget.x}px`, top: `${-widget.y}px`, width: 0, height: 0 }}>
                                    {widgetContent}
                                </div>
                            </div>
                        );
                    })()}
                    {/* …and both modes draw their bezel/edge shading above it. */}
                    <DepthFrontLayer widget={widget} pressed={depthPressable && depthPressed} />
                    {/* Positive selection highlight (replaces the old dim-everything-else feedback).
                        The wrapper is display:contents (no box) and widgets may use overflow-hidden,
                        so we draw the ring on an absolutely-positioned inset overlay at the widget
                        bounds instead of a ring utility on the wrapper — this renders unclipped and
                        outside the content. pointer-events-none keeps the eyedropper / drag usable.
                        Every selected widget in a multi-selection gets its own overlay. */}
                    {isEditing && isSelected && (
                        <div
                            aria-hidden
                            className="rounded-md ring-2 ring-primary ring-offset-2 ring-offset-background shadow-[0_0_0_1px_hsl(var(--primary))]"
                            style={{
                                position: 'absolute',
                                left: `${ringBox.x}px`,
                                top: `${ringBox.y}px`,
                                width: `${ringBox.width}px`,
                                height: `${ringBox.height}px`,
                                zIndex: 40,
                                pointerEvents: 'none',
                                // Follow the widget's rotation so the selection box hugs
                                // rotated content (e.g. vertical text) instead of drawing
                                // a wide horizontal box around it.
                                transform: ringBox.rotation ? `rotate(${ringBox.rotation}deg)` : undefined,
                                transformOrigin: 'center',
                            }}
                        />
                    )}
                    {/* Edit mode indicator for dashboard-level hidden widgets */}
                    {isEditing && visibilityOverride?.hidden && (
                        <div style={{
                            position: 'absolute',
                            left: `${widget.x}px`,
                            top: `${widget.y + 2}px`,
                            zIndex: 50,
                            pointerEvents: 'none',
                        }}>
                            <div className="px-1.5 py-0.5 bg-orange-500/80 text-white text-[9px] leading-tight rounded-sm font-medium">
                                Dashboard Hidden
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
