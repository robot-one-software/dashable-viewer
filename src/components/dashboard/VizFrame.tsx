'use client';

import type React from 'react';
import { useLayoutEffect, useMemo, useState } from 'react';
import { AlertTriangle, GripVertical } from 'lucide-react';
import type { WidgetConfig } from '@/types/dashboard';
import { cn } from '@/lib/utils';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';

interface VizFrameProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** Shown instead of the content while editing (a missing entity, say). */
  error?: string | null;
  rootRef?: React.RefObject<HTMLDivElement>;
  children: React.ReactNode;
}

/**
 * The outer box every chart-family widget shares: position, rotation, the
 * card background and border (or none), the animation classes and the drag grip.
 */
export function VizFrame({ widget, isEditing, isDimmed, onMouseDown, error, rootRef, children }: VizFrameProps) {
  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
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
  const animationStyles = {
    '--animation-duration': `${widget.animationDuration ?? DEFAULT_ANIMATION_DURATION}s`,
    '--animation-rotation-speed': `${widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED}s`,
  } as React.CSSProperties;
  const radius = `${widget.borderRadiusTopLeft ?? 8}px ${widget.borderRadiusTopRight ?? 8}px ${widget.borderRadiusBottomRight ?? 8}px ${widget.borderRadiusBottomLeft ?? 8}px`;

  return (
    <div
      ref={rootRef}
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn('absolute group/widget', isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent')}
      style={{
        left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
        opacity: widget.opacity,
      }}
    >
      <div
        className={cn(
          'relative w-full h-full overflow-hidden',
          animationClasses,
          (isEditing && isDimmed) && 'opacity-50',
          widget.transparentBackground ? 'bg-transparent' : (widget.backgroundColor ? '' : (isEditing ? 'bg-muted/30' : 'bg-card')),
          widget.noBorder ? 'border-transparent' : (isEditing ? 'border-transparent' : 'border border-border shadow-sm'),
        )}
        style={{ ...animationStyles, borderRadius: radius, backgroundColor: widget.transparentBackground ? undefined : widget.backgroundColor || undefined }}
      >
        {error ? (
          <div className="flex flex-col items-center justify-center h-full text-destructive p-1 text-center text-xs">
            <AlertTriangle className="w-5 h-5 mb-0.5" />
            {error}
          </div>
        ) : children}
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
}

/**
 * Theme colours ("hsl(var(--primary))") as plain colours, so they can be
 * blended and used in SVG gradients. Anything else passes through.
 */
export function useResolvedColors(ref: React.RefObject<HTMLElement | null>, colors: string[]): (color: string) => string {
  const key = colors.join('|');
  const [resolved, setResolved] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const el = ref.current;
    const themed = colors.filter(c => c && c.includes('var('));
    if (!el || themed.length === 0) { setResolved(prev => (Object.keys(prev).length ? {} : prev)); return; }
    const out: Record<string, string> = {};
    const probe = document.createElement('span');
    probe.style.display = 'none';
    el.appendChild(probe);
    for (const c of themed) {
      probe.style.color = '';
      probe.style.color = c;
      const computed = getComputedStyle(probe).color;
      if (computed) out[c] = computed;
    }
    el.removeChild(probe);
    setResolved(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => (color: string) => resolved[color] || color, [resolved]);
}
