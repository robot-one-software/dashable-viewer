
'use client';

import React, { useMemo, useCallback, useState, useRef, useEffect } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import './MultiSelectToggleWidget.css';

interface MultiSelectToggleWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: { entity_id: string }) => Promise<any>;
}

export const MultiSelectToggleWidget: React.FC<MultiSelectToggleWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const trackRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [thumbStyle, setThumbStyle] = useState<React.CSSProperties>({ left: 0, width: 0, top: 0, height: 0 });
  const [optimisticState, setOptimisticState] = useState<string | null>(null);
  const optimisticTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) {
      return entitiesByConnection.get(selectedConnId) || {};
    }
    return {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;

  const handleOptionClick = (option: string) => {
    if (isEditing || !entity) return;

    // Optimistic update
    setOptimisticState(option);
    if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);

    // Revert if no update within 15s (network lag/fail)
    optimisticTimeoutRef.current = setTimeout(() => {
      setOptimisticState(null);
    }, 15000);

    callService(
      widget.haConnectionId || null,
      entity.domain, // Use the entity's domain dynamically
      'select_option',
      { option },
      { entity_id: entity.id }
    );
  };

  const options = entity?.attributes?.options || (isEditing ? ['Option 1', 'Option 2', 'Option 3'] : []);
  const currentState = optimisticState ?? entity?.state ?? (isEditing ? 'Option 1' : null);
  const selectedIndex = options.indexOf(currentState);
  const orientation = widget.multiSelectOrientation || 'horizontal';

  // Reconciliation: If the real state catches up to the optimistic one, clear the optimistic state
  useEffect(() => {
    if (entity?.state && entity.state === optimisticState) {
      if (optimisticTimeoutRef.current) clearTimeout(optimisticTimeoutRef.current);
      setOptimisticState(null);
    }
  }, [entity?.state, optimisticState]);

  useEffect(() => {
    optionRefs.current = optionRefs.current.slice(0, options.length);
  }, [options.length]);

  const calculateThumbStyle = useCallback(() => {
    const selectedOptionEl = optionRefs.current[selectedIndex];
    if (trackRef.current && selectedOptionEl) {
      // Measure in LAYOUT coordinates (offset*), not getBoundingClientRect:
      // rect math returns screen pixels, which under a CSS transform scale
      // (e.g. the HA panel's scale-to-fit) misplaces the thumb by the scale
      // factor. offsetLeft/offsetWidth are transform-immune and identical to
      // the old math in unscaled contexts.
      const newThumbStyle: React.CSSProperties = {};
      if (orientation === 'horizontal') {
        newThumbStyle.width = `${selectedOptionEl.offsetWidth}px`;
        newThumbStyle.left = `${selectedOptionEl.offsetLeft}px`;
        newThumbStyle.height = `calc(100% - 8px)`;
        newThumbStyle.top = '4px';

        const { borderRadiusTopLeft = 24, borderRadiusTopRight = 24, borderRadiusBottomLeft = 24, borderRadiusBottomRight = 24 } = widget;
        if (selectedIndex === 0) {
          newThumbStyle.borderRadius = `${borderRadiusTopLeft > 4 ? borderRadiusTopLeft - 4 : 0}px 4px 4px ${borderRadiusBottomLeft > 4 ? borderRadiusBottomLeft - 4 : 0}px`;
        } else if (selectedIndex === options.length - 1) {
          newThumbStyle.borderRadius = `4px ${borderRadiusTopRight > 4 ? borderRadiusTopRight - 4 : 0}px ${borderRadiusBottomRight > 4 ? borderRadiusBottomRight - 4 : 0}px 4px`;
        } else {
          newThumbStyle.borderRadius = '4px';
        }

      } else { // vertical
        newThumbStyle.height = `${selectedOptionEl.offsetHeight}px`;
        newThumbStyle.top = `${selectedOptionEl.offsetTop}px`;
        newThumbStyle.width = `calc(100% - 8px)`;
        newThumbStyle.left = '4px';

        const { borderRadiusTopLeft = 24, borderRadiusTopRight = 24, borderRadiusBottomLeft = 24, borderRadiusBottomRight = 24 } = widget;
        if (selectedIndex === 0) {
          newThumbStyle.borderRadius = `${borderRadiusTopLeft > 4 ? borderRadiusTopLeft - 4 : 0}px ${borderRadiusTopRight > 4 ? borderRadiusTopRight - 4 : 0}px 4px 4px`;
        } else if (selectedIndex === options.length - 1) {
          newThumbStyle.borderRadius = `4px 4px ${borderRadiusBottomRight > 4 ? borderRadiusBottomRight - 4 : 0}px ${borderRadiusBottomLeft > 4 ? borderRadiusBottomLeft - 4 : 0}px`;
        } else {
          newThumbStyle.borderRadius = '4px';
        }
      }
      setThumbStyle(newThumbStyle);
    }
  }, [selectedIndex, options.length, widget, orientation]);

  useEffect(() => {
    const calculate = () => calculateThumbStyle();
    calculate(); // Initial calculation
    const resizeObserver = new ResizeObserver(calculate);
    if (trackRef.current) {
      resizeObserver.observe(trackRef.current);
    }
    window.addEventListener('resize', calculate);

    // Re-measure once web fonts finish loading — label widths change and a
    // thumb measured against fallback-font text lands misaligned.
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      (document as any).fonts.ready.then(calculate).catch(() => {});
    }

    // Recalculate after a short delay to handle initial layout shifts
    const timeoutId = setTimeout(calculate, 100);

    return () => {
      if (trackRef.current) {
        // eslint-disable-next-line react-hooks/exhaustive-deps
        resizeObserver.unobserve(trackRef.current);
      }
      window.removeEventListener('resize', calculate);
      clearTimeout(timeoutId);
    };
  }, [calculateThumbStyle]);


  const renderPreviewContent = () => {
    const {
      multiSelectTrackColor = '#374151',
      multiSelectThumbColor = '#4ADE80',
      multiSelectTextColor = '#F9FAFB',
      multiSelectActiveTextColor = '#1F2937',
      fontFamily = 'Inter',
      fontSize = 12,
      fontWeight = '600',
      borderRadiusTopLeft = 24,
      borderRadiusTopRight = 24,
      borderRadiusBottomLeft = 24,
      borderRadiusBottomRight = 24,
      multiSelectCaseTransform = 'none',
      multiSelectThumbShadowColor,
      multiSelectThumbShadowOffsetX,
      multiSelectThumbShadowOffsetY,
      multiSelectThumbShadowBlur,
      multiSelectThumbShadowSpread,
      widgetShadowColor,
      widgetShadowOffsetX,
      widgetShadowOffsetY,
      widgetShadowBlur,
      widgetShadowSpread,
    } = widget;

    if (isEditing && !entity) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-destructive p-2 text-center">
          <AlertTriangle className="w-1/3 h-1/3 mb-1" />
          <p className="text-xs">Select a `select` or `input_select` entity.</p>
        </div>
      );
    }

    const hasOptions = options.length > 0;

    const dynamicThumbStyle: Record<string, any> = {
      ...thumbStyle,
      '--thumb-color': multiSelectThumbColor,
    };

    if (multiSelectThumbShadowColor && multiSelectThumbShadowOffsetX !== undefined && multiSelectThumbShadowOffsetY !== undefined && multiSelectThumbShadowBlur !== undefined && multiSelectThumbShadowSpread !== undefined) {
      dynamicThumbStyle.boxShadow = `${multiSelectThumbShadowOffsetX}px ${multiSelectThumbShadowOffsetY}px ${multiSelectThumbShadowBlur}px ${multiSelectThumbShadowSpread}px ${multiSelectThumbShadowColor}`;
    }

    const trackStyle: Record<string, any> = {
      '--track-color': multiSelectTrackColor,
      borderRadius: `${borderRadiusTopLeft}px ${borderRadiusTopRight}px ${borderRadiusBottomRight}px ${borderRadiusBottomLeft}px`,
    };

    if (widgetShadowColor && widgetShadowOffsetX !== undefined && widgetShadowOffsetY !== undefined && widgetShadowBlur !== undefined && widgetShadowSpread !== undefined) {
      trackRef.current?.style.setProperty('box-shadow', `${widgetShadowOffsetX}px ${widgetShadowOffsetY}px ${widgetShadowBlur}px ${widgetShadowSpread}px ${widgetShadowColor}`);
    }


    return (
      <div
        ref={trackRef}
        className={cn("multi-select-toggle-track", orientation === 'vertical' && 'flex-col')}
        style={trackStyle as React.CSSProperties}
      >
        {hasOptions && (
          <div
            className="multi-select-toggle-thumb"
            style={dynamicThumbStyle as React.CSSProperties}
          />
        )}
        {options.map((option: string, index: number) => {
          const friendlyNames = widget.multiSelectFriendlyNames || {};
          let displayText = friendlyNames[option] || option;
          if (multiSelectCaseTransform === 'uppercase') {
            displayText = displayText.toUpperCase();
          } else if (multiSelectCaseTransform === 'lowercase') {
            displayText = displayText.toLowerCase();
          }

          return (
            <div
              key={option}
              ref={el => { optionRefs.current[index] = el; }}
              className="multi-select-toggle-option"
              onClick={() => handleOptionClick(option)}
              style={{
                fontFamily,
                fontSize: `${fontSize}px`,
                fontWeight,
                color: selectedIndex === index ? multiSelectActiveTextColor : multiSelectTextColor,
              }}
            >
              <span className="truncate px-1">{displayText}</span>
            </div>
          );
        })}
      </div>
    );
  };

  const animationType = widget.animationType ?? 'none';
  const animationDuration = widget.animationDuration ?? 1;
  const animationRotationSpeed = widget.animationRotationSpeed ?? 2;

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

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    zIndex: widget.zIndex,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties;

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn("absolute group/widget", isEditing && !isDimmed && "border-dashed border-primary", animationClasses)}
      style={widgetContainerStyles}
    >
      {renderPreviewContent()}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default MultiSelectToggleWidget;
