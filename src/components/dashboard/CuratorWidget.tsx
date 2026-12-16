'use client';

// Curator widget: one ha-curator feed sensor as a news block, with the same
// five layouts and defaults as the card bundled with the integration, plus
// Dashable's fonts, colours and conditional styling.
//
// Reads `attributes.stories` from the selected sensor; the engine that picks,
// orders and formats them is src/lib/curator.ts (pure, unit-tested).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, Newspaper, ImageOff } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getHttpBaseUrl } from '@/lib/haImageUrl';
import { resolveStaticImageUrl } from '@/lib/imageSource';
import { pickTextStyle, textStyleCss } from '@/lib/textStyle';
import {
  aspectCss,
  curatorStories,
  feedBanner,
  feedName,
  formatPublished,
  isCuratorFeed,
  openableUrl,
  pickStoryImage,
  relativeTime,
  resolveCuratorConfig,
  selectStories,
  splitFeature,
  stepIndex,
  storiesKey,
  type CuratorStory,
  type ResolvedCuratorConfig,
} from '@/lib/curator';

interface CuratorWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  entities: Record<string, DisplayEntity>;
  haBaseUrlProp: string | null;
}

const DEFAULT_ACCENT = 'hsl(var(--primary))';
const DEFAULT_BREAKING = '#e53935';
const DEFAULT_TEXT = 'hsl(var(--foreground))';

interface TextStyles {
  title: React.CSSProperties;
  headline: React.CSSProperties;
  summary: React.CSSProperties;
  meta: React.CSSProperties;
}

const px = (n: number | undefined, dflt: number) => `${n ?? dflt}px`;

const clampLines = (lines: number): React.CSSProperties => ({
  display: '-webkit-box',
  WebkitLineClamp: lines,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
});

export const CuratorWidget: React.FC<CuratorWidgetProps> = ({
  widget, isEditing, isDimmed, onMouseDown, entities: primaryEntities, haBaseUrlProp,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails, definedHaConfigs } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    if (widget.haConnectionId) return entitiesByConnection.get(widget.haConnectionId) || {};
    if (activeConnectionDetails?.id) return entitiesByConnection.get(activeConnectionDetails.id) || primaryEntities || {};
    return primaryEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryEntities]);

  const httpBaseUrl = useMemo(() => {
    if (widget.haConnectionId) return getHttpBaseUrl(definedHaConfigs.find(c => c.id === widget.haConnectionId)?.url);
    return getHttpBaseUrl(haBaseUrlProp || activeConnectionDetails?.url);
  }, [widget.haConnectionId, definedHaConfigs, haBaseUrlProp, activeConnectionDetails]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : undefined;
  const cfg = useMemo(() => resolveCuratorConfig(widget.curatorConfig), [widget.curatorConfig]);
  const allStories = useMemo(() => curatorStories(entity), [entity]);
  const stories = useMemo(() => selectStories(allStories, cfg), [allStories, cfg]);
  const batchKey = storiesKey(entity);

  // Relative times re-render once a minute.
  const wantsClock = cfg.showUpdated || (cfg.showPublished && cfg.timeFormat === 'relative');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!wantsClock) return;
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [wantsClock]);

  // Rotation.
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => { setIndex(0); }, [batchKey, cfg.layout, cfg.categories, cfg.sort, cfg.maxStories]);
  useEffect(() => {
    if (cfg.layout !== 'rotate' || stories.length < 2) return;
    if (paused && cfg.pauseOnHover) return;
    const id = window.setInterval(() => setIndex(i => stepIndex(i, stories.length)), cfg.rotateInterval * 1000);
    return () => window.clearInterval(id);
  }, [cfg.layout, cfg.rotateInterval, cfg.pauseOnHover, paused, stories.length]);

  // Pictures that failed to load fall through to the fallback, then a placeholder.
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const failedRef = useRef(failed);
  failedRef.current = failed;
  const onImgError = useCallback((src: string) => {
    if (failedRef.current.has(src)) return;
    setFailed(prev => { const next = new Set(prev); next.add(src); return next; });
  }, []);

  const openStory = useCallback((s: CuratorStory) => {
    if (isEditing || cfg.tapAction !== 'url') return;
    const url = openableUrl(s);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }, [isEditing, cfg.tapAction]);

  // Typography. Headlines use the widget's standard font keys so style
  // templates and conditional typography overrides apply to them.
  const text: TextStyles = useMemo(() => ({
    title: {
      fontFamily: widget.curatorTitleFontFamily || widget.fontFamily || undefined,
      fontSize: px(widget.curatorTitleFontSize, 18),
      fontWeight: widget.curatorTitleFontWeight || '600',
      color: widget.curatorTitleColor || widget.textColor || DEFAULT_TEXT,
    },
    headline: {
      fontFamily: widget.fontFamily || undefined,
      fontSize: px(widget.fontSize, 17),
      fontWeight: widget.fontWeight || '600',
      color: widget.textColor || DEFAULT_TEXT,
      lineHeight: 1.25,
      ...textStyleCss(pickTextStyle(widget)),
    },
    summary: {
      fontFamily: widget.curatorSummaryFontFamily || widget.fontFamily || undefined,
      fontSize: px(widget.curatorSummaryFontSize, 14),
      fontWeight: widget.curatorSummaryFontWeight || '400',
      color: widget.curatorSummaryColor || widget.textColor || DEFAULT_TEXT,
      opacity: widget.curatorSummaryColor ? 1 : 0.8,
      lineHeight: 1.35,
    },
    meta: {
      fontFamily: widget.curatorMetaFontFamily || widget.fontFamily || undefined,
      fontSize: px(widget.curatorMetaFontSize, 12),
      fontWeight: widget.curatorMetaFontWeight || '500',
      color: widget.curatorMetaColor || widget.textColor || DEFAULT_TEXT,
      opacity: widget.curatorMetaColor ? 1 : 0.75,
    },
  }), [widget]);

  const accent = cfg.accentColor || DEFAULT_ACCENT;
  const breaking = cfg.breakingColor || DEFAULT_BREAKING;
  const chipText = cfg.chipTextColor || '#fff';
  const divider = cfg.dividerColor || 'hsl(var(--border))';
  const gap = cfg.dense ? Math.max(4, Math.round(cfg.gap / 2)) : cfg.gap;
  const pad = cfg.dense ? Math.max(4, Math.round(cfg.padding / 2)) : cfg.padding;

  // ---- pieces ------------------------------------------------------------

  const Thumb: React.FC<{ story: CuratorStory; className?: string; style?: React.CSSProperties; fill?: boolean }> = ({ story, className, style, fill }) => {
    const candidate = pickStoryImage(story, failed);
    const src = candidate ? resolveStaticImageUrl(candidate, httpBaseUrl) : null;
    const box: React.CSSProperties = {
      borderRadius: fill ? undefined : `${cfg.imageRadius}px`,
      aspectRatio: fill ? undefined : aspectCss(cfg.imageAspect),
      overflow: 'hidden',
      flexShrink: 0,
      position: fill ? 'absolute' : 'relative',
      inset: fill ? 0 : undefined,
      background: 'hsl(var(--muted))',
      ...style,
    };
    return (
      <div className={cn('curator-thumb', className)} style={box}>
        {src ? (
          <img
            src={src}
            alt={story.image_alt || ''}
            loading="lazy"
            draggable={false}
            onError={() => onImgError(candidate!)}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: cfg.imageFit, display: 'block' }}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center opacity-40">
            <ImageOff size={22} />
          </div>
        )}
      </div>
    );
  };

  const Byline: React.FC<{ story: CuratorStory; rank?: number; onDark?: boolean }> = ({ story, rank, onDark }) => {
    const parts: React.ReactNode[] = [];
    if (cfg.showRank && rank !== undefined) parts.push(<span key="rank" style={{ opacity: 0.7 }}>{rank}.</span>);
    if (cfg.showBreaking && story.breaking) parts.push(
      <span key="breaking" style={{ background: breaking, color: chipText, borderRadius: 999, padding: '1px 8px', fontSize: '0.85em', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Breaking</span>
    );
    if (cfg.showSource && story.source) parts.push(<span key="source" style={{ fontWeight: 600 }}>{story.source}</span>);
    if (cfg.showCategory && story.category) parts.push(
      <span key="cat" style={{ background: accent, color: chipText, borderRadius: 999, padding: '1px 8px', fontSize: '0.85em', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{story.category}</span>
    );
    if (cfg.showPublished && story.published) parts.push(<span key="when" style={{ opacity: 0.8 }}>{formatPublished(story.published, cfg.timeFormat, now)}</span>);
    if (!parts.length) return null;
    return (
      <div className="flex flex-wrap items-center" style={{ ...text.meta, gap: '6px 8px', color: onDark ? '#fff' : text.meta.color, opacity: onDark ? 0.95 : text.meta.opacity }}>
        {parts}
      </div>
    );
  };

  const Headline: React.FC<{ story: CuratorStory; style?: React.CSSProperties; lines?: number }> = ({ story, style, lines }) => (
    cfg.showHeadline ? <div style={{ ...text.headline, ...clampLines(lines ?? cfg.headlineLines), ...style }}>{story.headline}</div> : null
  );

  const Summary: React.FC<{ story: CuratorStory; lines?: number }> = ({ story, lines }) => (
    cfg.showSummary && story.summary ? <div style={{ ...text.summary, ...clampLines(lines ?? cfg.summaryLines) }}>{story.summary}</div> : null
  );

  const clickable = cfg.tapAction === 'url' && !isEditing;

  /** A story in the list / feature-rest form: image beside or above the text, or behind the headline. */
  const Story: React.FC<{ story: CuratorStory; rank: number; compact?: boolean }> = ({ story, rank, compact }) => {
    const pos = cfg.showImages ? cfg.imagePosition : 'none';
    const onClick = () => openStory(story);
    if (pos === 'background') {
      return (
        <div onClick={onClick} className={cn('relative overflow-hidden', clickable && 'cursor-pointer')}
          style={{ borderRadius: `${cfg.imageRadius}px`, minHeight: compact ? 90 : 140, display: 'grid' }}>
          <Thumb story={story} fill />
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.78) 100%)' }} />
          <div className="relative flex flex-col justify-end" style={{ gridArea: '1 / 1', padding: pad * 0.75, gap: 6, paddingTop: compact ? 36 : 64 }}>
            <Headline story={story} style={{ color: '#fff', textShadow: '0 1px 3px rgba(0,0,0,0.6)' }} />
            <Byline story={story} rank={rank} onDark />
            {!compact && <Summary story={story} />}
          </div>
        </div>
      );
    }
    const thumb = pos !== 'none' ? (
      <Thumb story={story} style={pos === 'top' ? { width: '100%' } : { width: `${cfg.imageWidth}px` }} />
    ) : null;
    return (
      <div onClick={onClick}
        className={cn('flex', pos === 'top' ? 'flex-col' : 'flex-row items-start', clickable && 'cursor-pointer')}
        style={{ gap: pos === 'top' ? Math.max(6, gap * 0.75) : gap }}>
        {pos !== 'right' && thumb}
        <div className="flex min-w-0 flex-1 flex-col" style={{ gap: 5 }}>
          <Headline story={story} />
          <Byline story={story} rank={rank} />
          {!compact && <Summary story={story} />}
        </div>
        {pos === 'right' && thumb}
      </div>
    );
  };

  const Divider: React.FC = () => (cfg.divider ? <div style={{ height: 1, background: divider, flexShrink: 0 }} /> : null);

  // ---- layouts -------------------------------------------------------------

  const renderList = (items: CuratorStory[], compact = false) => (
    <div className="flex flex-col" style={{ gap }}>
      {items.map((s, i) => (
        <React.Fragment key={s.id || i}>
          {i > 0 && <Divider />}
          <Story story={s} rank={i + 1} compact={compact} />
        </React.Fragment>
      ))}
    </div>
  );

  const renderGrid = () => (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cfg.columns}, minmax(0, 1fr))`, gap }}>
      {stories.map((s, i) => {
        const pos = cfg.showImages ? (cfg.imagePosition === 'background' ? 'background' : 'top') : 'none';
        return (
          <div key={s.id || i} onClick={() => openStory(s)} className={cn('flex min-w-0 flex-col', clickable && 'cursor-pointer')} style={{ gap: 6 }}>
            {pos === 'background' ? (
              <div className="relative overflow-hidden" style={{ borderRadius: `${cfg.imageRadius}px`, display: 'grid', minHeight: 120 }}>
                <Thumb story={s} fill />
                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.78) 100%)' }} />
                <div className="relative flex flex-col justify-end" style={{ gridArea: '1 / 1', padding: pad * 0.6, gap: 6, paddingTop: 56 }}>
                  <Headline story={s} style={{ color: '#fff', textShadow: '0 1px 3px rgba(0,0,0,0.6)' }} />
                  <Byline story={s} rank={i + 1} onDark />
                </div>
              </div>
            ) : (
              <>
                {pos === 'top' && <Thumb story={s} style={{ width: '100%' }} />}
                <Headline story={s} />
                <Byline story={s} rank={i + 1} />
              </>
            )}
            <Summary story={s} />
          </div>
        );
      })}
    </div>
  );

  const renderFeature = () => {
    const { lead, rest } = splitFeature(stories);
    if (!lead) return null;
    return (
      <div className="flex flex-col" style={{ gap }}>
        <div onClick={() => openStory(lead)} className={cn('flex flex-col', clickable && 'cursor-pointer')} style={{ gap: 8 }}>
          {cfg.showImages && cfg.imagePosition !== 'none' ? (
            <div className="relative overflow-hidden" style={{ borderRadius: `${cfg.imageRadius}px`, display: 'grid', minHeight: 160, aspectRatio: aspectCss(cfg.imageAspect === 'auto' ? '16:9' : cfg.imageAspect) }}>
              <Thumb story={lead} fill />
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,0.8) 100%)' }} />
              <div className="relative flex flex-col justify-end" style={{ gridArea: '1 / 1', padding: pad, gap: 6 }}>
                <Headline story={lead} style={{ color: '#fff', fontSize: `calc(${text.headline.fontSize} * 1.3)`, textShadow: '0 1px 3px rgba(0,0,0,0.6)' }} />
                <Byline story={lead} rank={1} onDark />
              </div>
            </div>
          ) : (
            <>
              <Headline story={lead} style={{ fontSize: `calc(${text.headline.fontSize} * 1.3)` }} />
              <Byline story={lead} rank={1} />
            </>
          )}
          <Summary story={lead} />
        </div>
        {rest.length > 0 && <Divider />}
        {renderList(rest.map(s => s), true)}
      </div>
    );
  };

  const renderRotate = () => {
    const story = stories[Math.min(index, stories.length - 1)];
    if (!story) return null;
    const anim = cfg.rotateTransition === 'fade' ? 'animate-image-fade-in' : cfg.rotateTransition === 'slide' ? 'animate-image-slide-in-left' : '';
    return (
      <div className="flex h-full min-h-0 flex-col" style={{ gap }}>
        <div key={`${batchKey}-${index}`} className={cn('min-h-0 flex-1', anim)}>
          <Story story={story} rank={index + 1} />
        </div>
        {cfg.showDots && stories.length > 1 && (
          <div className="flex items-center justify-center" style={{ gap: 6 }}>
            {stories.map((s, i) => (
              <button key={s.id || i} type="button" aria-label={`Story ${i + 1}`}
                onClick={e => { e.stopPropagation(); setIndex(i); }}
                style={{ width: 7, height: 7, borderRadius: 999, border: 'none', padding: 0, cursor: 'pointer', background: i === index ? accent : 'currentColor', opacity: i === index ? 1 : 0.3 }} />
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderHeadlines = () => (
    <div className="flex flex-col" style={{ gap: Math.max(4, gap * 0.6) }}>
      {stories.map((s, i) => (
        <div key={s.id || i} onClick={() => openStory(s)} className={cn('flex items-baseline min-w-0', clickable && 'cursor-pointer')} style={{ gap: 10 }}>
          {cfg.showRank && <span style={{ ...text.meta, flexShrink: 0 }}>{i + 1}.</span>}
          {cfg.showBreaking && s.breaking && <span style={{ ...text.meta, color: breaking, fontWeight: 700, textTransform: 'uppercase', flexShrink: 0 }}>Breaking</span>}
          {cfg.showSource && s.source && <span style={{ ...text.meta, flexShrink: 0, whiteSpace: 'nowrap' }}>{s.source}</span>}
          <span style={{ ...text.headline, fontSize: `calc(${text.headline.fontSize} * 0.92)`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>{s.headline}</span>
          {cfg.showPublished && s.published && <span style={{ ...text.meta, flexShrink: 0, whiteSpace: 'nowrap' }}>{formatPublished(s.published, cfg.timeFormat, now)}</span>}
        </div>
      ))}
    </div>
  );

  // ---- states --------------------------------------------------------------

  const notice = (msg: string) => (
    <div className="flex h-full w-full flex-col items-center justify-center text-center" style={{ ...text.meta, gap: 8, padding: pad, opacity: 0.7 }}>
      <Newspaper size={22} />
      <span>{msg}</span>
    </div>
  );

  const banner = cfg.showStatus ? feedBanner(entity) : null;
  const lastUpdated = typeof entity?.attributes?.last_updated === 'string' ? entity.attributes.last_updated : null;

  const renderBody = () => {
    if (!widget.entityId) return notice(isEditing ? 'Select a Curator feed in Properties' : '');
    if (!entity) return notice(isEditing ? `${widget.entityId} is not available` : '');
    if (!isCuratorFeed(entity)) return notice(isEditing ? 'This sensor is not a Curator feed. Pick a sensor.curator_* entity.' : '');
    if (!stories.length) return notice(cfg.emptyText);
    switch (cfg.layout) {
      case 'grid': return renderGrid();
      case 'feature': return renderFeature();
      case 'rotate': return renderRotate();
      case 'headlines': return renderHeadlines();
      default: return renderList(stories);
    }
  };

  // ---- shell ---------------------------------------------------------------

  const containerStyle: React.CSSProperties = {
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
    opacity: widget.opacity ?? 1,
    backgroundColor: widget.transparentBackground ? 'transparent' : widget.backgroundColor || 'hsl(var(--card))',
    borderRadius: `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`,
    borderColor: widget.noBorder ? 'transparent' : widget.borderColor || undefined,
    borderWidth: widget.noBorder ? 0 : widget.borderWidth ?? 1,
    borderStyle: 'solid',
    color: widget.textColor || DEFAULT_TEXT,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cn('absolute group/widget overflow-hidden', !widget.noBorder && !widget.transparentBackground && 'shadow-sm')}
      style={containerStyle}
      data-widget-type="curator-widget"
    >
      <div className="flex h-full w-full flex-col" style={{ padding: pad, gap }}>
        {cfg.showHeader && widget.entityId && (
          <div className="flex items-baseline justify-between" style={{ gap: 12, flexShrink: 0 }}>
            <div style={{ ...text.title, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cfg.title || feedName(entity, 'Curator')}</div>
            {cfg.showUpdated && lastUpdated && (
              <div style={{ ...text.meta, whiteSpace: 'nowrap' }}>Updated {relativeTime(lastUpdated, now)}</div>
            )}
          </div>
        )}
        {banner && (
          <div style={{
            ...text.meta, opacity: 1, flexShrink: 0, borderRadius: 6, padding: '4px 10px',
            background: banner.tone === 'error' ? 'rgba(229,57,53,0.15)' : banner.tone === 'warn' ? 'rgba(255,152,0,0.15)' : 'rgba(33,150,243,0.12)',
            color: banner.tone === 'error' ? '#e53935' : banner.tone === 'warn' ? '#fb8c00' : '#1e88e5',
          }}>{banner.text}</div>
        )}
        <div className={cn('min-h-0 flex-1', cfg.layout === 'rotate' ? 'overflow-hidden' : 'overflow-y-auto')} style={{ scrollbarWidth: 'thin' }}>
          {renderBody()}
        </div>
      </div>
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default CuratorWidget;
