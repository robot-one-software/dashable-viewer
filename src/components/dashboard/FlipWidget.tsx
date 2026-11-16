import React, { useState, useEffect, useRef } from 'react';
import { WidgetConfig } from '@/types/dashboard';
import { cn, hexToRgba } from '@/lib/utils';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { GroupWidgetContainer } from './GroupWidgetContainer';
import { VisualBoxItem } from './shared/VisualBoxItem';
import { RotateCcw } from 'lucide-react';

interface FlipWidgetProps {
    widget: WidgetConfig;
    isEditing: boolean;
    allWidgets: WidgetConfig[];
    onUpdateWidgetConfig: (id: string, updates: Partial<WidgetConfig>) => void;
    onResizeGroupAndChildren: (id: string, width: number, height: number) => void;
    onInitiateNavigation: (url: string) => void;
    onMouseDownOnWidget: (e: React.MouseEvent<HTMLDivElement>, id: string) => void;
    toggleWidgetVisibility: (id: string) => void;
    reorderWidgets: (draggedId: string, targetId: string) => void;
    hiddenWidgetIds: Set<string>;
    callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
    onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
}

export const FlipWidget: React.FC<FlipWidgetProps> = ({
    widget,
    isEditing,
    allWidgets,
    onUpdateWidgetConfig,
    onResizeGroupAndChildren,
    onInitiateNavigation,
    onMouseDownOnWidget,
    toggleWidgetVisibility,
    reorderWidgets,
    hiddenWidgetIds,
    callService,
    onMouseDown,
}) => {
    const [activeViewIndex, setActiveViewIndex] = useState(0);

    const autoReturnTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const autoFlipIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const pauseUntilRef = useRef<number>(0);
    const directionRef = useRef<number>(1); // 1 = forward, -1 = backward

    // Get editing state from store
    const editingFlipSide = useDashboardStore(state => state.editingFlipSide);
    const editingViewIndex = useDashboardStore(state => state.editingViewIndex);
    const editingGroupId = useDashboardStore(state => state.editingGroupId);

    // HA Data Hooks
    const { entitiesByConnection } = useEntityStore();
    const { activeConnectionDetails } = useHomeAssistant();

    const isBeingEdited = editingGroupId === widget.id;

    // derived views
    const views = React.useMemo(() => {
        if (widget.views && widget.views.length > 0) return widget.views;
        return [
            { id: 'front-legacy', title: 'Front', childWidgetIds: widget.childWidgetIds || [] },
            { id: 'back-legacy', title: 'Back', childWidgetIds: widget.flipBackChildWidgetIds || [] }
        ] as any[]; // Cast to allow mixed types or effectively WidgetView[]
    }, [widget.views, widget.childWidgetIds, widget.flipBackChildWidgetIds]);

    // Entity Control Logic
    useEffect(() => {
        if (isEditing || !widget.flipActiveViewEntityId) return;

        const connId = widget.haConnectionId || activeConnectionDetails?.id;
        if (!connId) return;

        const effectiveEntities = entitiesByConnection.get(connId);
        if (!effectiveEntities) return;

        const entity = effectiveEntities[widget.flipActiveViewEntityId];
        if (entity && entity.state) {
            let targetIndex = -1;

            // 1. Input Select / Options Support
            // If the entity has an 'options' array (e.g., input_select), use the index of the current state.
            if (entity.attributes && Array.isArray(entity.attributes.options)) {
                const options = entity.attributes.options as string[];
                const idx = options.indexOf(entity.state);
                if (idx !== -1) {
                    targetIndex = idx; // 0-based index from array matches 0-based view index
                }
            }

            // 2. Numeric State Support (Fallback)
            // If no options, or option not found, try parsing state as number.
            if (targetIndex === -1) {
                const val = parseInt(entity.state, 10);
                if (!isNaN(val)) {
                    // User expects 1-based index (1 = First Slide) for numbers
                    targetIndex = val - 1;
                }
            }

            // Apply Change
            if (targetIndex >= 0 && targetIndex < views.length) {
                if (targetIndex !== activeViewIndex) {
                    setActiveViewIndex(targetIndex);
                    // Reset auto-flip timer to avoid immediate double-flip
                    if (autoFlipIntervalRef.current) {
                        clearInterval(autoFlipIntervalRef.current);
                    }
                }
            }
        }
    }, [widget.flipActiveViewEntityId, widget.haConnectionId, activeConnectionDetails, entitiesByConnection, views.length, isEditing]);

    // Auto Flip Logic
    useEffect(() => {
        if (isEditing || !widget.flipAutoFlip) {
            if (autoFlipIntervalRef.current) clearInterval(autoFlipIntervalRef.current);
            return;
        }

        // Prevent auto-flip if entity control is active? 
        // User didn't specify, but usually entity control overrides automation.
        // However, user might want auto-flip UNTIL entity changes.
        // For now, allow both but let entity take precedence if it updates.

        const delay = (widget.flipAutoFlipDelay || 3) * 1000;
        // Ensure pause is reset when auto-flip is toggled on/off to avoid stale states? 
        // pauseUntilRef.current = 0; // Optional, but safer to let it expire naturally or persist.

        autoFlipIntervalRef.current = setInterval(() => {
            // Check for Pause
            if (Date.now() < pauseUntilRef.current) return;

            setActiveViewIndex(current => {
                let next = current + directionRef.current;

                // End Behavior
                if (next >= views.length || next < 0) {
                    if (widget.flipEndBehavior === 'reverse') {
                        directionRef.current *= -1;
                        next = current + directionRef.current;
                    } else {
                        // Loop or Continuous (default)
                        next = 0;
                        directionRef.current = 1; // Reset direction just in case
                    }
                }

                return next;
            });
        }, delay);

        return () => {
            if (autoFlipIntervalRef.current) clearInterval(autoFlipIntervalRef.current);
        };
    }, [widget.flipAutoFlip, widget.flipAutoFlipDelay, widget.flipEndBehavior, views.length, isEditing]);

    // Sync internal state with editing state
    useEffect(() => {
        if (isBeingEdited) {
            if (typeof editingViewIndex === 'number') {
                setActiveViewIndex(editingViewIndex);
            } else {
                setActiveViewIndex(editingFlipSide === 'back' ? 1 : 0);
            }
        } else {
            setActiveViewIndex(0);
        }
    }, [isBeingEdited, editingViewIndex, editingFlipSide]);

    // State for animation
    const [isAnimating, setIsAnimating] = useState(false);
    const prevActiveIndexRef = useRef(activeViewIndex);
    const animatingFromRef = useRef(activeViewIndex);

    // Virtual Step for Continuous Rotation (Cube/Prism)
    // Tracks cumulative rotations to avoid rewinding when wrapping 3 -> 0
    const [virtualStep, setVirtualStep] = useState(0);

    // Track active index changes to trigger animation state and update virtual step
    useEffect(() => {
        if (activeViewIndex !== prevActiveIndexRef.current) {
            setIsAnimating(true);
            animatingFromRef.current = prevActiveIndexRef.current;

            // Calculate Virtual Step Change
            const prev = prevActiveIndexRef.current;
            const current = activeViewIndex;
            const len = views.length;

            let delta = current - prev;

            // Detect Wrap Around (Forward Loop) e.g. 3 -> 0
            if (delta === -(len - 1)) {
                delta = 1;
            }
            // Detect Wrap Around (Backward Loop) e.g. 0 -> 3
            else if (delta === (len - 1)) {
                delta = -1;
            }

            setVirtualStep(v => v + delta);

            prevActiveIndexRef.current = activeViewIndex;

            // Default duration fallback if parsing fails, but usually we handle it below
            const timer = setTimeout(() => {
                setIsAnimating(false);
            }, 600);
            return () => clearTimeout(timer);
        }
    }, [activeViewIndex, views.length]);

    // Handle initial load sync for virtual step
    useEffect(() => {
        // If we are editing and jump to a specific view, sync virtual step initially?
        // Or just let it be relative. Relative 0 start is fine.
    }, []);

    // External flip trigger: another widget's `flipWidget` action bumps a nonce
    // in the store for this widget id. On change, advance a view and flip back
    // after N seconds — the action's own setting, falling back to the flip
    // widget's Auto Return config (same behaviour as a tap-flip).
    const flipCommand = useDashboardStore(state => state.flipCommands.get(widget.id));
    const lastFlipNonceRef = useRef(0);
    useEffect(() => {
        if (isEditing) return;
        const nonce = flipCommand?.nonce ?? 0;
        if (nonce === 0 || nonce === lastFlipNonceRef.current) return;
        lastFlipNonceRef.current = nonce;
        setActiveViewIndex(prev => {
            const len = Math.max(1, views.length);
            const t = flipCommand?.targetView;
            if (typeof t === 'number') return Math.min(Math.max(0, t), len - 1);
            if (t === 'prev') return (prev - 1 + len) % len;
            return (prev + 1) % len; // 'next' (default) — wraps to the first view from the last
        });
        const back = (flipCommand?.backSeconds && flipCommand.backSeconds > 0)
            ? flipCommand.backSeconds
            : (widget.flipAutoReturn && widget.flipAutoReturnDelay ? widget.flipAutoReturnDelay : 0);
        if (back > 0) {
            if (autoReturnTimeoutRef.current) clearTimeout(autoReturnTimeoutRef.current);
            autoReturnTimeoutRef.current = setTimeout(() => setActiveViewIndex(0), back * 1000);
        }
    }, [flipCommand?.nonce, flipCommand?.backSeconds, flipCommand?.targetView, isEditing, views.length, widget.flipAutoReturn, widget.flipAutoReturnDelay]);

    const handleNextView = () => {
        if (isEditing) return;
        const nextIndex = (activeViewIndex + 1) % views.length;
        setActiveViewIndex(nextIndex);

        if (widget.flipAutoReturn && widget.flipAutoReturnDelay) {
            if (autoReturnTimeoutRef.current) clearTimeout(autoReturnTimeoutRef.current);
            autoReturnTimeoutRef.current = setTimeout(() => {
                setActiveViewIndex(0);
            }, widget.flipAutoReturnDelay * 1000);
        }
    };

    const handleClick = (e: React.MouseEvent) => {
        if (isEditing) return;

        // If a child widget's flipWidget action just targeted this container
        // (same click, bubbling up), don't ALSO tap-flip — that double-advance
        // would skip a view or bounce straight back.
        const cmd = useDashboardStore.getState().flipCommands.get(widget.id);
        if (cmd && Date.now() - cmd.at < 500) return;

        // Pause Auto-Flip on Interaction
        if (widget.flipAutoPlayPauseOnInteraction) {
            const pauseDuration = (widget.flipAutoPlayPauseDuration || 10) * 1000;
            pauseUntilRef.current = Date.now() + pauseDuration;
        }

        const target = e.target as HTMLElement;
        const currentTarget = e.currentTarget as HTMLElement;

        if (target.closest('button, a, input, [role="button"], textarea, select')) return;

        const closestWidget = target.closest('.group\\/widget') as HTMLElement;
        if (closestWidget) {
            if (closestWidget === currentTarget || closestWidget.closest('.flip-face-content')) {
                if (widget.flipTrigger === 'manual') return;
                handleNextView();
            }
        }
    };

    // Prism Calculation
    const activeView = views[activeViewIndex] as any; // Cast to access width/height on potential legacy objects
    const currentWidth = activeView?.width || widget.width;
    const currentHeight = activeView?.height || widget.height;

    // --- Independent Slide Resizing Logic ---

    // 1. Sync View -> Widget (When Switching Views)
    // When we switch to a view with specific dimensions, we must update the parent widget config
    // so the selection border (and the drag handles) snap to the correct size.
    useEffect(() => {
        if (isEditing && activeView) {
            const hasSpecificSize = activeView.width && activeView.height;
            const sizeMismatch = (activeView.width !== widget.width) || (activeView.height !== widget.height);

            if (hasSpecificSize && sizeMismatch && onUpdateWidgetConfig) {
                // Determine if we actually need to sync (avoid loops)
                // We trust the View's size as the "source of truth" when switching to it.
                onUpdateWidgetConfig(widget.id, {
                    width: activeView.width!,
                    height: activeView.height!
                });
            }
        }
    }, [activeViewIndex, isEditing]); // Run when index changes (switching slides)

    // 2. Sync Widget -> View (When Resizing)
    // When the user drags the resize handle, 'widget.width/height' updates.
    // We must capture this and save it to the *Current View* to persist it independently.
    const prevWidgetSizeRef = useRef({ w: widget.width, h: widget.height });

    useEffect(() => {
        if (isEditing && activeView) {
            const wChanged = widget.width !== prevWidgetSizeRef.current.w;
            const hChanged = widget.height !== prevWidgetSizeRef.current.h;

            if (wChanged || hChanged) {
                // The user is resizing the widget!
                // Update the VIEW's dimensions to match.

                const newViews = [...views];
                newViews[activeViewIndex] = {
                    ...activeView,
                    width: widget.width,
                    height: widget.height
                };

                if (onUpdateWidgetConfig) {
                    // We update the views array in the widget config
                    // Note: We don't need to update width/height here because they are already updated by the drag.
                    // We just attach the data to the view.
                    onUpdateWidgetConfig(widget.id, {
                        views: newViews
                    });
                }

                prevWidgetSizeRef.current = { w: widget.width, h: widget.height };
            }
        } else {
            prevWidgetSizeRef.current = { w: widget.width, h: widget.height };
        }
    }, [widget.width, widget.height, isEditing, activeViewIndex]);

    const numFaces = views.length;
    const isContinuous = widget.flipEndBehavior === 'continuous';

    // Animation Configurations (Calculated early for usage in style)
    let transitionDuration = '700ms';
    let transitionTiming = 'ease-in-out';
    let containerTransformExtra = '';
    let containerFilter = '';

    const animationType = widget.flipAnimationType || 'standard';

    switch (animationType) {
        case 'elastic-snap':
            transitionTiming = 'cubic-bezier(0.68, -0.6, 0.32, 1.6)';
            transitionDuration = '800ms';
            break;
        case 'glitch':
            transitionDuration = '150ms';
            transitionTiming = 'steps(3, end)';
            if (isAnimating) {
                containerTransformExtra = ' skewX(5deg) scale(0.98)';
                containerFilter = 'contrast(2) drop-shadow(2px 0 red) drop-shadow(-2px 0 blue) hue-rotate(90deg)';
            }
            break;
        case 'push-slide':
            transitionDuration = '600ms';
            transitionTiming = 'cubic-bezier(0.4, 0, 0.2, 1)'; // standard material easing
            if (isAnimating) {
                // Push back effect
                containerTransformExtra = ' translateZ(-200px) scale(0.7)';
            }
            break;
        case 'cube':
            // Standard smooth roll
            transitionTiming = 'cubic-bezier(0.45, 0.05, 0.55, 0.95)';
            break;
        case 'infinite-flip':
            transitionTiming = 'ease-in-out';
            // Speed up slightly for card flip feel
            transitionDuration = '600ms';
            break;
        case 'standard':
        default:
            // Standard
            break;
    }

    const style: React.CSSProperties = {
        perspective: animationType === 'glitch' ? 'none' : '1000px',
        overflow: widget.flipClipOverflow ? 'hidden' : 'visible',
        position: 'absolute',
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${currentWidth}px`,
        height: `${currentHeight}px`,
        zIndex: widget.zIndex || 'auto',
        // Apply smooth resize transition ONLY when not editing
        // This ensures dragging in editor feels responsive (no lag),
        // but flipping in live mode smoothly animates dimensions.
        transitionProperty: isEditing ? 'none' : 'width, height',
        transitionDuration: transitionDuration,
        transitionTimingFunction: transitionTiming,
    };

    const borderRadius = `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`;

    let containerTransform = '';
    const direction = widget.flipDirection || 'right';
    const axis = (direction === 'up' || direction === 'down') ? 'X' : 'Y';
    const polarity = (direction === 'left' || direction === 'up') ? 1 : -1;

    if (animationType === 'infinite-flip') {
        // Continuous / Infinite Flip
        // User prefers "Whole Page Flip" (Tumbling/Rolling) over "Peeling" (Static).
        // If Continuous, we use virtualStep to rotate infinitely (0 -> 180 -> 360...) without rewinding.

        const step = isContinuous ? virtualStep : activeViewIndex;
        const rot = step * 180 * polarity;
        containerTransform = `rotate${axis}(${rot}deg)`;

    } else if (numFaces <= 2) {
        // Simple Card Flip (2 faces)
        const rot = activeViewIndex === 1 ? 180 * polarity : 0;
        containerTransform = `rotate${axis}(${rot}deg)`;
    } else {
        // Prism / Cube (3+ Faces)
        const theta = 360 / numFaces;

        // Use Virtual Step for Continuous Rotation if enabled
        const step = isContinuous ? virtualStep : activeViewIndex;
        const rot = step * theta * polarity;

        const size = axis === 'Y' ? currentWidth : currentHeight;
        const radius = (size / 2) / Math.tan(Math.PI / numFaces);

        containerTransform = `translateZ(-${radius}px) rotate${axis}(${rot}deg)`;
    }

    const finalContainerTransform = `${containerTransform}${containerTransformExtra}`;

    return (
        <div
            className={cn(
                "flip-widget-container group/widget",
                isEditing && !hiddenWidgetIds.has(widget.id) ? "cursor-move" : "",
                widget.noBorder ? '' : (isEditing ? 'border border-dashed border-primary/50' : 'border border-transparent'),
            )}
            style={style}
            onClick={handleClick}
            onMouseDown={isEditing ? onMouseDown : undefined}
        >
            {/* EDIT MODE CONTROLS */}
            {isEditing && (
                <div className="absolute top-2 right-2 flex items-center gap-1 bg-black/80 text-white rounded-full px-2 py-1 z-50 shadow-sm border border-white/10"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        className="hover:bg-white/20 rounded-full p-0.5 w-5 h-5 flex items-center justify-center transition-colors"
                        onClick={(e) => {
                            e.stopPropagation();
                            const next = (activeViewIndex - 1 + views.length) % views.length;
                            setActiveViewIndex(next);
                        }}
                        title="Previous Slide"
                    >
                        &lt;
                    </button>
                    <span className="text-[10px] font-medium font-mono min-w-[30px] text-center select-none">
                        {activeViewIndex + 1}/{views.length}
                    </span>
                    <button
                        className="hover:bg-white/20 rounded-full p-0.5 w-5 h-5 flex items-center justify-center transition-colors"
                        onClick={(e) => {
                            e.stopPropagation();
                            const next = (activeViewIndex + 1) % views.length;
                            setActiveViewIndex(next);
                        }}
                        title="Next Slide"
                    >
                        &gt;
                    </button>
                    <div className="w-[1px] h-3 bg-white/20 mx-1" />
                    <button
                        className="hover:bg-white/20 rounded-full p-0.5 w-5 h-5 flex items-center justify-center transition-colors text-white/70 hover:text-white"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(`Set all ${views.length} slides to match the current size (${Math.round(currentWidth)}x${Math.round(currentHeight)})?`)) {
                                const newViews = views.map(v => ({
                                    ...v,
                                    width: currentWidth,
                                    height: currentHeight
                                }));
                                onUpdateWidgetConfig(widget.id, { views: newViews });
                            }
                        }}
                        title="Reset all slides to match current slide size"
                    >
                        <RotateCcw size={12} />
                    </button>
                </div>
            )}

            <div
                className={cn(
                    "flip-inner w-full h-full relative transform-style-3d",
                )}
                style={{
                    transformStyle: 'preserve-3d',
                    transform: finalContainerTransform,
                    transitionProperty: 'transform, filter, width, height', // Added width/height for resize animation
                    transitionDuration: transitionDuration,
                    transitionTimingFunction: transitionTiming,
                    filter: containerFilter
                }}
            >
                {views.map((view, index) => {
                    let faceTransform = '';
                    let opacity = 1;
                    let faceTransition = '';
                    let faceZIndex: number | 'auto' = 'auto';

                    if (animationType === 'infinite-flip') {
                        // Strict Visibility with Instant-Start Logic
                        const isFrameLag = activeViewIndex !== prevActiveIndexRef.current;
                        const effectiveIsAnimating = isAnimating || isFrameLag;
                        const effectiveFromIndex = isFrameLag ? prevActiveIndexRef.current : animatingFromRef.current;

                        let isVisible = false;
                        if (effectiveIsAnimating) {
                            isVisible = index === activeViewIndex || index === effectiveFromIndex;
                        } else {
                            isVisible = index === activeViewIndex;
                        }
                        opacity = isVisible ? 1 : 0;

                        // --- Infinite Rolling Logic (Tumbling) ---
                        // Works for both Continuous and Standard.
                        // Even = 0deg, Odd = 180deg (relative to container)
                        const isBack = index % 2 !== 0;
                        const angle = isBack ? 180 : 0;
                        faceTransform = `rotate${axis}(${angle * polarity}deg)`;

                        // Z-Index: Standard
                        faceZIndex = numFaces - index;
                        // For transparency support, active face needs highest Z
                        if (index === activeViewIndex) faceZIndex += 100;

                        faceTransition = 'none';

                    } else if (numFaces <= 2) {
                        if (index === 0) faceTransform = `rotate${axis}(0deg)`;
                        else faceTransform = `rotate${axis}(${180 * polarity}deg) translateZ(0.5px)`;
                    } else {
                        const theta = 360 / numFaces;
                        const size = axis === 'Y' ? currentWidth : currentHeight;
                        const radius = (size / 2) / Math.tan(Math.PI / numFaces);

                        faceTransform = `rotate${axis}(${index * theta * polarity * -1}deg) translateZ(${radius}px)`;
                    }

                    // Background Opacity Logic
                    let faceBackgroundColor = view.backgroundColor || widget.backgroundColor;
                    const opacitySettings = widget.flipOpacity;
                    let finalTransparentBackground = widget.transparentBackground;

                    if (typeof opacitySettings === 'number') {
                        const alpha = opacitySettings / 100;
                        if (alpha === 0) {
                            // Fully transparent requested
                            finalTransparentBackground = true;
                        } else if (faceBackgroundColor && faceBackgroundColor.startsWith('#')) {
                            // Convert hex to rgba
                            faceBackgroundColor = hexToRgba(faceBackgroundColor, alpha);
                            finalTransparentBackground = false; // Disable flag to ensure color is used
                        }
                    }

                    // Fallback Z-Index (if not set by continuous logic)
                    if (faceZIndex === 'auto' && animationType === 'infinite-flip') {
                        faceZIndex = (numFaces - index);
                    }

                    const backfaceVis = (numFaces > 2 && animationType !== 'infinite-flip' && !widget.flipHideBackfaces) ? 'visible' : (!widget.flipHideBackfaces ? 'visible' : 'hidden');

                    return (
                        <div
                            key={view.id}
                            className="flip-face absolute w-full h-full"
                            style={{
                                backfaceVisibility: backfaceVis,
                                transform: faceTransform,
                                opacity: opacity,
                                zIndex: faceZIndex,
                                transition: faceTransition, // Apply dynamic transition
                                // Only the active face is interactive: rotated-away faces
                                // stay mounted and still hit-test, so without this their
                                // children swallow touches at mirrored positions on the
                                // visible face.
                                pointerEvents: index === activeViewIndex ? 'auto' : 'none',
                            }}
                        >
                            <VisualBoxItem
                                width="100%"
                                height="100%"
                                backgroundColor={faceBackgroundColor}
                                borderColor={widget.borderColor}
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
                                effectConfig={{
                                    ...widget,
                                    transparentBackground: finalTransparentBackground
                                }}
                                borderRadius={borderRadius}
                                style={{
                                    backfaceVisibility: backfaceVis,
                                }}
                                className="w-full h-full absolute top-0 left-0 flip-face-content"
                            >
                                <GroupWidgetContainer
                                    widget={{
                                        ...widget,
                                        childWidgetIds: view.childWidgetIds,
                                        x: 0,
                                        y: 0,
                                        width: currentWidth,
                                        height: currentHeight,
                                    }}
                                    allWidgets={allWidgets}
                                    isEditing={isEditing}
                                    onUpdateWidgetConfig={onUpdateWidgetConfig}
                                    onResizeGroupAndChildren={() => { }}
                                    onInitiateNavigation={onInitiateNavigation}
                                    onMouseDownOnWidget={onMouseDownOnWidget}
                                    toggleWidgetVisibility={toggleWidgetVisibility}
                                    reorderWidgets={reorderWidgets}
                                    hiddenWidgetIds={hiddenWidgetIds}
                                    disableEditOverlay={true}
                                    callService={callService}
                                    onMouseDown={onMouseDown}
                                />
                            </VisualBoxItem>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
