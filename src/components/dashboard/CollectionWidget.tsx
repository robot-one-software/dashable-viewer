'use client';

// Collection widget: a container whose children are the design for ONE record
// of an array read from an entity attribute. In edit mode it shows that
// template (bound to the "Current record" entity); in live mode it clones the
// template once per record and steps through the copies — rotate (one at a
// time with a transition), slide (k side by side, pushed along), ticker
// (marquee), feed (stacked rows) or grid (pages of columns × rows).
// Data and instancing live in src/lib/collection.ts; the records come from
// useCollectionRecords; the record entities from CollectionEntitySync.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetConfig, CollectionTransition } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GroupWidgetContainer } from './GroupWidgetContainer';
import { useCollectionRecords } from '@/hooks/useCollectionRecords';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useEntityStore } from '@/stores/entityStore';
import {
  DEFAULT_COLLECTION_GAP,
  cellSize,
  collectionStyle,
  describeCollection,
  discoverFields,
  gridShape,
  instantiateTemplate,
  pageSize,
  readField,
  resolveIndexFromEntity,
  type CollectionRecord,
  type TemplateInstance,
} from '@/lib/collection';
import { Newspaper } from 'lucide-react';

interface CollectionWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  allWidgets: WidgetConfig[];
  onUpdateWidgetConfig: (id: string, updates: Partial<WidgetConfig>) => void;
  onResizeGroupAndChildren: (id: string, width: number, height: number) => void;
  onInitiateNavigation: (url: string) => void;
  onMouseDownOnWidget: (e: React.MouseEvent<HTMLDivElement>, id: string) => void;
  toggleWidgetVisibility: (id: string) => void;
  reorderWidgets: (draggedId: string, targetId: string) => void;
  hiddenWidgetIds: Set<string>;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
}

const DEFAULT_DISPLAY_MS = 8000;
const DEFAULT_TRANSITION_MS = 600;
const DEFAULT_TICKER_SPEED = 60; // px per second
const MAX_INSTANCES = 60;
/** After a swipe, tap or action the timer waits this long before moving on. */
const INTERACTION_PAUSE_MS = 10000;
const SWIPE_MIN_PX = 40;
const TAP_MAX_PX = 8;

const noop = () => {};

interface Instance extends TemplateInstance {
  index: number;
  record: CollectionRecord;
  /** The dashboard's widgets plus this copy's clones, for the cell's container. */
  all: WidgetConfig[];
  /** The transient group config that lays the clones out inside the cell. */
  cell: WidgetConfig;
}

/** CSS animation for one face of a rotate / grid-page handover. Declarative
 * keyframes (src/app/globals.css, `dashable-col-*`) rather than a JS two-phase
 * transition: they finish even when the tab is throttled (kiosk screens,
 * background panes), and `both` holds the end pose. */
function faceAnimation(transition: CollectionTransition, direction: 'in' | 'out', ms: number): React.CSSProperties {
  if (transition === 'none' || ms <= 0) return direction === 'out' ? { opacity: 0 } : {};
  return { animation: `dashable-col-${transition}-${direction} ${ms}ms ease both` };
}

const chunk = <T,>(items: T[], size: number): T[][] => {
  if (!Number.isFinite(size) || size <= 0) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

export const CollectionWidget: React.FC<CollectionWidgetProps> = ({
  widget,
  isEditing,
  isDimmed = false,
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
  const cfg = widget.collectionConfig;
  const display = cfg?.display || {};
  const style = collectionStyle(widget);
  const cell = cellSize(widget);
  const perPage = pageSize(widget);
  const gap = Math.max(0, display.gap ?? DEFAULT_COLLECTION_GAP);
  const transition: CollectionTransition = display.transition || 'fade';
  const transitionMs = transition === 'none' ? 0 : (display.transitionDurationMs ?? DEFAULT_TRANSITION_MS);
  const displayMs = display.displayDurationMs ?? DEFAULT_DISPLAY_MS;
  const pauseOnHover = display.pauseOnHover !== false;
  const vertical = style === 'slide' && display.slideDirection === 'vertical';
  // The styles that step through the records (and so can be navigated).
  const stepped = style === 'rotate' || style === 'slide' || style === 'grid';

  const { records, extracted, connectionId } = useCollectionRecords(cfg, widget.haConnectionId, widget.id);
  const count = Math.min(records.length, MAX_INSTANCES);

  // ----- Live mode: one clone of the template per record -----
  const instances = useMemo<Instance[]>(() => {
    if (isEditing) return [];
    return records.slice(0, MAX_INSTANCES).map((record, index) => {
      const inst = instantiateTemplate(widget, allWidgets, index, { record, count: Math.min(records.length, MAX_INSTANCES) });
      const cellWidget = {
        id: `${widget.id}-cell-${index}`,
        type: 'group',
        x: 0, y: 0,
        width: cell.width, height: cell.height,
        childWidgetIds: inst.rootIds,
        transparentBackground: true,
        noBorder: true,
      } as WidgetConfig;
      return { ...inst, index, record, all: [...allWidgets, ...inst.widgets], cell: cellWidget };
    });
  }, [isEditing, records, widget, allWidgets, cell.width, cell.height]);

  // ----- Navigation state -----
  // `current` is the record for rotate, the first visible record for slide
  // and the page for grid.
  const maxIndex = style === 'slide' ? Math.max(0, count - perPage)
    : style === 'grid' ? Math.max(0, Math.ceil(count / perPage) - 1)
    : Math.max(0, count - 1);
  const navigable = !isEditing && stepped && maxIndex > 0;
  const [current, setCurrent] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);
  const currentRef = useRef(0);
  currentRef.current = current;
  const [hovered, setHovered] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = hovered && pauseOnHover;
  const pauseUntilRef = useRef(0);

  const goTo = useCallback((next: number) => {
    const from = currentRef.current;
    if (next === from) return;
    // Slide pushes its track; only rotate and grid swap faces.
    setLeaving(transitionMs > 0 && style !== 'slide' ? from : null);
    setCurrent(next);
  }, [transitionMs, style]);

  const step = useCallback((delta: number) => {
    const span = maxIndex + 1;
    goTo(((currentRef.current + delta) % span + span) % span);
  }, [goTo, maxIndex]);

  const interact = useCallback((delta: number) => {
    pauseUntilRef.current = Date.now() + INTERACTION_PAUSE_MS;
    step(delta);
  }, [step]);

  useEffect(() => {
    if (leaving === null) return;
    const t = setTimeout(() => setLeaving(null), transitionMs + 50);
    return () => clearTimeout(t);
  }, [leaving, current, transitionMs]);

  // Keep the index inside the list when records come and go.
  useEffect(() => {
    if (current > maxIndex) setCurrent(0);
  }, [maxIndex, current]);

  // The timer: re-armed whenever the index changes, so a manual step restarts
  // the dwell; while paused it polls until the pause lifts.
  useEffect(() => {
    if (!navigable) return;
    let t = 0;
    const arm = (ms: number) => { t = window.setTimeout(tick, ms); };
    const tick = () => {
      if (pausedRef.current || Date.now() < pauseUntilRef.current) { arm(500); return; }
      const cur = currentRef.current;
      goTo(cur >= maxIndex ? 0 : cur + 1);
    };
    arm(Math.max(500, displayMs + transitionMs));
    return () => clearTimeout(t);
  }, [navigable, current, maxIndex, displayMs, transitionMs, goTo]);

  // An index entity (input_number 1-N / input_select option) picks the record.
  const indexEntityId = display.indexEntityId;
  const indexEntity = useEntityStore(s => (connectionId && indexEntityId) ? s.entitiesByConnection.get(connectionId)?.[indexEntityId] : undefined);
  const indexState = indexEntity?.state;
  const indexSeenRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!stepped || isEditing || !indexEntity || count === 0) return;
    const idx = resolveIndexFromEntity(indexEntity, count);
    if (idx === null) return;
    const target = style === 'grid' ? Math.floor(idx / perPage) : Math.min(idx, maxIndex);
    // A change of the entity is an interaction (hold the record a while); the
    // value found at mount only sets the starting record.
    if (indexSeenRef.current !== undefined && indexSeenRef.current !== indexState) pauseUntilRef.current = Date.now() + INTERACTION_PAUSE_MS;
    indexSeenRef.current = indexState;
    goTo(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexState, indexEntityId, count, perPage, style, stepped, isEditing]);

  // Another widget's "Flip a Widget" action aimed at this collection:
  // next / previous / a record number.
  const command = useDashboardStore(s => s.flipCommands.get(widget.id));
  const lastNonceRef = useRef(0);
  useEffect(() => {
    if (isEditing || !stepped) return;
    const nonce = command?.nonce ?? 0;
    if (nonce === 0 || nonce === lastNonceRef.current) return;
    lastNonceRef.current = nonce;
    pauseUntilRef.current = Date.now() + INTERACTION_PAUSE_MS;
    const t = command?.targetView;
    if (typeof t === 'number') goTo(Math.min(Math.max(0, style === 'grid' ? Math.floor(t / perPage) : t), maxIndex));
    else step(t === 'prev' ? -1 : 1);
  }, [command?.nonce, command?.targetView, isEditing, stepped, style, perPage, maxIndex, goTo, step]);

  // Tell the store which record is up, so the "Current record" entity follows
  // it in live mode (for a "3 of 7" or the live headline outside the box).
  const liveRecordIndex = style === 'grid' ? current * perPage : current;
  useEffect(() => {
    if (isEditing) return;
    useDashboardStore.getState().setCollectionLiveIndex(widget.id, stepped ? liveRecordIndex : 0);
  }, [isEditing, stepped, liveRecordIndex, widget.id]);

  // ----- Gestures: swipe (default on) and tap-halves (default off) -----
  const swipeOn = display.swipe !== false;
  const tapStepsOn = !!display.tapSteps;
  const pointerRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const swallowClickUntilRef = useRef(0);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!navigable || (!swipeOn && !tapStepsOn)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start || start.id !== e.pointerId || !navigable) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const along = vertical ? dy : dx;
    const across = vertical ? dx : dy;
    if (swipeOn && Math.abs(along) >= SWIPE_MIN_PX && Math.abs(along) > Math.abs(across)) {
      swallowClickUntilRef.current = Date.now() + 400;
      interact(along < 0 ? 1 : -1);
      return;
    }
    if (tapStepsOn && Math.abs(dx) < TAP_MAX_PX && Math.abs(dy) < TAP_MAX_PX) {
      const rect = e.currentTarget.getBoundingClientRect();
      const frac = vertical ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width;
      swallowClickUntilRef.current = Date.now() + 400;
      interact(frac < 0.5 ? -1 : 1);
    }
  };
  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < swallowClickUntilRef.current) { e.stopPropagation(); e.preventDefault(); }
  };

  // ----- Tap: open the record's link -----
  const linkPath = display.linkPath;
  const openRecordLink = useCallback((record: CollectionRecord) => {
    if (!linkPath) return;
    const url = readField(record, linkPath);
    if (typeof url === 'string' && /^https?:\/\//i.test(url.trim())) {
      window.open(url.trim(), '_blank', 'noopener,noreferrer');
    }
  }, [linkPath]);

  // ----- Frame -----
  const borderRadius = `${widget.borderRadiusTopLeft ?? 0}px ${widget.borderRadiusTopRight ?? 0}px ${widget.borderRadiusBottomRight ?? 0}px ${widget.borderRadiusBottomLeft ?? 0}px`;
  const frameStyle: React.CSSProperties = {
    position: 'absolute',
    left: `${widget.x}px`,
    top: `${widget.y}px`,
    width: `${widget.width}px`,
    height: `${widget.height}px`,
    zIndex: widget.zIndex || 'auto',
    opacity: widget.opacity ?? 1,
    transform: widget.rotation ? `rotate(${widget.rotation}deg)` : undefined,
    borderRadius,
    backgroundColor: widget.transparentBackground ? undefined : (widget.backgroundColor || undefined),
    borderStyle: widget.noBorder ? undefined : 'solid',
    borderWidth: widget.noBorder ? undefined : `${widget.borderWidth ?? (isEditing ? 1 : 0)}px`,
    borderColor: widget.noBorder ? undefined : (widget.borderColor || (isEditing ? 'hsl(var(--primary) / 0.5)' : 'transparent')),
    overflow: 'hidden',
    perspective: transition.startsWith('flip') ? '1000px' : undefined,
    touchAction: navigable && swipeOn ? (vertical ? 'pan-x' : 'pan-y') : undefined,
  };

  const renderCell = (inst: Instance, extraStyle?: React.CSSProperties, className?: string) => (
    <div
      key={inst.index}
      className={cn('relative overflow-hidden flex-shrink-0', linkPath && 'cursor-pointer', className)}
      style={{ width: cell.width, height: cell.height, ...extraStyle }}
      onClick={linkPath ? () => openRecordLink(inst.record) : undefined}
    >
      <GroupWidgetContainer
        widget={inst.cell}
        allWidgets={inst.all}
        isEditing={false}
        isDimmed={isDimmed}
        callService={callService}
        onUpdateWidgetConfig={onUpdateWidgetConfig}
        onResizeGroupAndChildren={onResizeGroupAndChildren}
        onInitiateNavigation={onInitiateNavigation}
        onMouseDownOnWidget={onMouseDownOnWidget}
        onMouseDown={noop}
        toggleWidgetVisibility={toggleWidgetVisibility}
        reorderWidgets={reorderWidgets}
        hiddenWidgetIds={hiddenWidgetIds}
        disableEditOverlay
      />
    </div>
  );

  // ----- Edit mode: the template itself, bound to the "Current record" -----
  if (isEditing) {
    const hasChildren = (widget.childWidgetIds?.length || 0) > 0;
    const fields = discoverFields(records, { maxRecords: 20 });
    const summary = describeCollection(extracted, records.length, fields.length);
    const cellDiffers = cell.width !== Math.round(widget.width) || cell.height !== Math.round(widget.height);
    // With no record to show, the template's bindings have nothing to read
    // (text parts would print "undefined"), so say why instead of drawing it.
    const noRecords = records.length === 0;
    // Ghost cells show where the other records of a slide / grid page land.
    const ghosts: Array<{ left: number; top: number }> = [];
    if (hasChildren && !noRecords && style === 'slide') {
      for (let i = 1; i < perPage; i++) ghosts.push(vertical ? { left: 0, top: i * (cell.height + gap) } : { left: i * (cell.width + gap), top: 0 });
    } else if (hasChildren && !noRecords && style === 'grid') {
      const g = gridShape(widget);
      for (let i = 1; i < g.columns * g.rows; i++) ghosts.push({ left: (i % g.columns) * (cell.width + gap), top: Math.floor(i / g.columns) * (cell.height + gap) });
    }
    return (
      <div
        className={cn('collection-widget group/widget', !hiddenWidgetIds.has(widget.id) && 'cursor-move', widget.noBorder ? '' : 'border-dashed')}
        style={frameStyle}
        onMouseDown={onMouseDown}
      >
        {hasChildren && noRecords ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center px-4 pointer-events-none">
            <Newspaper className="h-6 w-6 text-muted-foreground/60" />
            <p className="text-xs text-muted-foreground">{extracted.reason !== 'ok' ? summary : 'No records match the Records settings.'}</p>
          </div>
        ) : hasChildren ? (
          <GroupWidgetContainer
            widget={{ ...widget, type: 'group', x: 0, y: 0, width: cell.width, height: cell.height, transparentBackground: true, noBorder: true, conditionalStylingConfigs: undefined, animationType: undefined } as WidgetConfig}
            allWidgets={allWidgets}
            isEditing={true}
            isDimmed={isDimmed}
            callService={callService}
            onUpdateWidgetConfig={onUpdateWidgetConfig}
            onResizeGroupAndChildren={() => {}}
            onInitiateNavigation={onInitiateNavigation}
            onMouseDownOnWidget={onMouseDownOnWidget}
            onMouseDown={noop}
            toggleWidgetVisibility={toggleWidgetVisibility}
            reorderWidgets={reorderWidgets}
            hiddenWidgetIds={hiddenWidgetIds}
            disableEditOverlay
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center px-4 pointer-events-none">
            <Newspaper className="h-6 w-6 text-muted-foreground/60" />
            <p className="text-xs text-muted-foreground">Collection: open the template from the properties panel, or pick a starter layout, to design one record.</p>
          </div>
        )}
        {cellDiffers && hasChildren && !noRecords && (
          <div
            className="absolute pointer-events-none border border-dashed border-primary/60 rounded-sm"
            style={{ left: 0, top: 0, width: cell.width, height: cell.height }}
            title="One record cell"
          />
        )}
        {ghosts.map((g, i) => (
          <div
            key={i}
            className="absolute pointer-events-none border border-dashed border-muted-foreground/30 rounded-sm"
            style={{ left: g.left, top: g.top, width: cell.width, height: cell.height }}
          />
        ))}
        <div className="absolute top-1 left-1 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white pointer-events-none select-none">
          <Newspaper className="h-3 w-3" />
          <span>{style} · {summary}</span>
        </div>
      </div>
    );
  }

  // ----- Live mode -----
  const empty = instances.length === 0;
  const emptyText = display.emptyText;

  const gestureProps = stepped ? {
    onPointerDown,
    onPointerUp,
    onPointerCancel: () => { pointerRef.current = null; },
    onClickCapture,
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
  } : {};

  let body: React.ReactNode = null;
  if (empty) {
    body = emptyText ? (
      <div className="absolute inset-0 flex items-center justify-center text-center px-3 text-sm text-muted-foreground">{emptyText}</div>
    ) : null;
  } else if (style === 'ticker') {
    const dir = display.tickerDirection === 'right' ? 'scroll-right' : 'scroll-left';
    const speed = Math.max(5, display.tickerSpeed ?? DEFAULT_TICKER_SPEED);
    const total = instances.length * (cell.width + gap);
    const seconds = Math.max(1, total / speed);
    body = (
      <div className="absolute inset-0 overflow-hidden" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        <div
          className="flex items-center h-full"
          style={{
            width: 'max-content',
            columnGap: gap,
            animation: `${dir} ${seconds}s linear infinite`,
            animationPlayState: hovered && pauseOnHover ? 'paused' : 'running',
          }}
        >
          {instances.map(inst => renderCell(inst))}
          {instances.map(inst => renderCell(inst, undefined, 'collection-ticker-dup'))}
        </div>
      </div>
    );
  } else if (style === 'feed') {
    body = (
      <div className="absolute inset-0 overflow-hidden flex flex-col" style={{ rowGap: gap }}>
        {instances.map(inst => renderCell(inst))}
      </div>
    );
  } else if (style === 'slide') {
    const offset = Math.min(current, maxIndex) * ((vertical ? cell.height : cell.width) + gap);
    body = (
      <div className="absolute inset-0 overflow-hidden" {...gestureProps}>
        <div
          className={cn('flex', vertical ? 'flex-col' : 'flex-row')}
          style={{
            gap,
            width: vertical ? '100%' : 'max-content',
            height: vertical ? 'max-content' : '100%',
            transform: vertical ? `translateY(-${offset}px)` : `translateX(-${offset}px)`,
            transition: transitionMs > 0 ? `transform ${transitionMs}ms ease` : undefined,
            willChange: 'transform',
          }}
        >
          {instances.map(inst => renderCell(inst))}
        </div>
      </div>
    );
  } else {
    // rotate (pages of one) and grid (pages of columns × rows) swap faces.
    const pages = chunk(instances, perPage);
    const curIndex = Math.min(current, pages.length - 1);
    const cur = pages[curIndex];
    const prev = leaving !== null && leaving !== current ? pages[leaving] : undefined;
    // The page after this one is mounted early, hidden, so its pictures are
    // fetched before it slides in; otherwise an Image only starts loading
    // when its face appears and pops in after the text. Skipped while that
    // page is the one leaving (two pages), since it is still mounted then.
    const nextIndex = pages.length > 1 ? (curIndex + 1) % pages.length : null;
    const next = nextIndex !== null && nextIndex !== leaving ? pages[nextIndex] : undefined;
    const g = style === 'grid' ? gridShape(widget) : null;
    const renderPage = (items: Instance[], key: string, extra: React.CSSProperties) => (
      <div
        key={key}
        className="absolute inset-0"
        style={g ? { display: 'grid', gridTemplateColumns: `repeat(${g.columns}, ${cell.width}px)`, gridAutoRows: `${cell.height}px`, gap, alignContent: 'start', ...extra } : extra}
      >
        {items.map(inst => renderCell(inst, g ? undefined : { position: 'absolute', left: 0, top: 0 }))}
      </div>
    );
    // Faces are keyed by page, not by role: the page on show keeps its
    // mounted widgets when it becomes the one leaving, so an Image inside it
    // scrolls off with the text instead of remounting blank mid-handover.
    body = (
      <div className="absolute inset-0" {...gestureProps}>
        {prev && renderPage(prev, `page-${leaving}`, { pointerEvents: 'none', ...faceAnimation(transition, 'out', transitionMs) })}
        {cur && renderPage(cur, `page-${curIndex}`, prev ? faceAnimation(transition, 'in', transitionMs) : {})}
        {next && renderPage(next, `page-${nextIndex}`, { visibility: 'hidden', pointerEvents: 'none' })}
      </div>
    );
  }

  return (
    <div className="collection-widget group/widget" style={frameStyle}>
      {body}
    </div>
  );
};
