'use client';

// Text that knows what to do when it does not fit: wrap or stay on one line,
// then clip, ellipsise, bounce back and forth, or marquee. The content is
// measured (ResizeObserver) and only animates while it actually overflows;
// when it fits, it sits still and honours the normal alignment. Movement uses
// the Web Animations API because the distances are runtime pixels.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  TEXT_FLOW_DEFAULTS, axisForFlow, isOverflowing, marqueeGap, lineClampFor, bounceAnimation, marqueeAnimation, textFlowNeedsMeasure,
  type TextFlow, type TextOverflowBehavior,
} from '@/lib/textFlow';

export interface OverflowTextProps {
  flow?: TextFlow;
  behavior?: TextOverflowBehavior;
  /** px per second */
  speed?: number;
  pauseMs?: number;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  /** Font and colour for the text itself. */
  textStyle?: React.CSSProperties;
  textClassName?: string;
  title?: string;
  /** How wrapped text treats whitespace (Label keeps its pre-wrap). */
  wrapWhiteSpace?: 'normal' | 'pre-wrap';
  children: React.ReactNode;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const OverflowText: React.FC<OverflowTextProps> = ({
  flow = TEXT_FLOW_DEFAULTS.flow,
  behavior = TEXT_FLOW_DEFAULTS.behavior,
  speed = TEXT_FLOW_DEFAULTS.speed,
  pauseMs = TEXT_FLOW_DEFAULTS.pauseMs,
  align = 'left',
  verticalAlign = 'top',
  textStyle,
  textClassName,
  title,
  wrapWhiteSpace = 'normal',
  children,
}) => {
  const measured = textFlowNeedsMeasure(flow, behavior);
  return measured
    ? <MeasuredText {...{ flow, behavior, speed, pauseMs, align, verticalAlign, textStyle, textClassName, title, wrapWhiteSpace }}>{children}</MeasuredText>
    : <PlainText {...{ flow, behavior, align, textStyle, textClassName, title, wrapWhiteSpace }}>{children}</PlainText>;
};

/**
 * No measuring needed: the widget's original element, so layout is exactly
 * what it was before Text Flow existed. Single line adds nowrap (+ ellipsis).
 */
const PlainText: React.FC<Pick<OverflowTextProps, 'flow' | 'behavior' | 'align' | 'textStyle' | 'textClassName' | 'title' | 'wrapWhiteSpace' | 'children'>> =
  ({ flow, behavior, align = 'left', textStyle, textClassName, title, wrapWhiteSpace, children }) => {
    const single = flow === 'single-line';
    return (
      <p
        className={textClassName}
        title={title}
        style={{
          width: '100%',
          textAlign: align,
          overflowWrap: 'break-word',
          whiteSpace: single ? 'nowrap' : wrapWhiteSpace,
          ...(single ? { overflow: 'hidden', textOverflow: behavior === 'ellipsis' ? 'ellipsis' : 'clip' } : {}),
          ...textStyle,
        }}
      >
        {children}
      </p>
    );
  };

const MeasuredText: React.FC<Required<Pick<OverflowTextProps, 'flow' | 'behavior' | 'speed' | 'pauseMs' | 'align' | 'verticalAlign' | 'wrapWhiteSpace'>> & Pick<OverflowTextProps, 'textStyle' | 'textClassName' | 'title' | 'children'>> = ({
  flow,
  behavior,
  speed,
  pauseMs,
  align,
  verticalAlign,
  textStyle,
  textClassName,
  title,
  wrapWhiteSpace,
  children,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const animRef = useRef<Animation | null>(null);
  const [measure, setMeasure] = useState({ overflow: 0, box: 0, content: 0, lineHeight: 0 });

  const axis = axisForFlow(flow);
  const single = flow === 'single-line';
  const effectiveBehavior: TextOverflowBehavior = (behavior === 'bounce' || behavior === 'marquee') && prefersReducedMotion() ? 'clip' : behavior;
  const moving = effectiveBehavior === 'bounce' || effectiveBehavior === 'marquee';

  // Measure the content against the box, and again whenever either resizes
  // (a new value changes the content's size; a widget resize changes the box).
  useIsomorphicLayoutEffect(() => {
    const outer = outerRef.current; const content = contentRef.current;
    if (!outer || !content) return;
    const read = () => {
      const box = axis === 'x' ? outer.clientWidth : outer.clientHeight;
      // scrollHeight is the content's full height even while a line clamp
      // clips it, so the clamp cannot un-measure itself and flicker.
      const size = axis === 'x' ? content.scrollWidth : Math.max(content.scrollHeight, content.offsetHeight);
      let lineHeight = 0;
      if (!single) {
        const cs = window.getComputedStyle(content);
        const lh = parseFloat(cs.lineHeight);
        lineHeight = Number.isFinite(lh) ? lh : parseFloat(cs.fontSize) * 1.2;
      }
      setMeasure(prev => {
        const overflow = isOverflowing(size, box) ? size - box : 0;
        return prev.overflow === overflow && prev.box === box && prev.content === size && prev.lineHeight === lineHeight
          ? prev : { overflow, box, content: size, lineHeight };
      });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(outer); ro.observe(content);
    return () => ro.disconnect();
  }, [axis, single, children, flow, behavior]);

  const overflowing = measure.overflow > 0;
  const gap = useMemo(() => marqueeGap(measure.box), [measure.box]);

  // Drive the movement. Rebuilt when the distance or the settings change.
  useEffect(() => {
    animRef.current?.cancel(); animRef.current = null;
    const track = trackRef.current;
    if (!track || !moving || !overflowing || typeof track.animate !== 'function') return;
    const anim = effectiveBehavior === 'bounce'
      ? bounceAnimation(measure.overflow, speed, pauseMs, axis)
      : marqueeAnimation(measure.content, gap, speed, pauseMs, axis);
    animRef.current = track.animate(anim.keyframes as Keyframe[], { duration: anim.duration, iterations: Infinity });
    return () => { animRef.current?.cancel(); animRef.current = null; };
  }, [moving, overflowing, effectiveBehavior, measure.overflow, measure.content, gap, speed, pauseMs, axis]);

  const marquee = effectiveBehavior === 'marquee' && overflowing;
  const ellipsis = effectiveBehavior === 'ellipsis';
  const justify = verticalAlign === 'middle' ? 'center' : verticalAlign === 'bottom' ? 'flex-end' : 'flex-start';
  const textAlign = overflowing && (moving || single) ? 'left' : align;

  const outerStyle: React.CSSProperties = {
    position: 'relative', width: '100%', height: '100%', overflow: 'hidden',
    display: 'flex', flexDirection: 'column',
    justifyContent: overflowing && axis === 'y' ? 'flex-start' : justify,
    minHeight: 0,
  };

  const trackStyle: React.CSSProperties = single
    ? {
        display: marquee ? 'inline-flex' : 'block',
        whiteSpace: 'nowrap',
        width: marquee ? 'max-content' : '100%',
        textAlign,
        ...(ellipsis ? { overflow: 'hidden', textOverflow: 'ellipsis' } : {}),
        willChange: moving ? 'transform' : undefined,
      }
    : {
        display: marquee ? 'flex' : 'block',
        flexDirection: 'column',
        width: '100%',
        textAlign,
        whiteSpace: wrapWhiteSpace,
        overflowWrap: 'break-word',
        willChange: moving ? 'transform' : undefined,
        ...(ellipsis && overflowing && measure.lineHeight > 0
          ? { display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, WebkitLineClamp: lineClampFor(measure.box, measure.lineHeight), overflow: 'hidden' }
          : {}),
      };

  // Block, never inline-block: an inline-block would sit on a line box with
  // the strut's descender space beneath it, shifting the text down a few px
  // compared with the plain layout. A nowrap block still reports its full
  // text width through scrollWidth.
  const contentStyle: React.CSSProperties = {
    display: 'block',
    whiteSpace: 'inherit',
    ...textStyle,
  };

  return (
    <div ref={outerRef} style={outerStyle} title={title}>
      <div ref={trackRef} style={trackStyle}>
        <span ref={contentRef} className={textClassName} style={contentStyle}>{children}</span>
        {marquee && (
          <span aria-hidden className={textClassName} style={{ ...contentStyle, ...(axis === 'x' ? { marginLeft: gap } : { marginTop: gap }) }}>{children}</span>
        )}
      </div>
    </div>
  );
};

export default OverflowText;
