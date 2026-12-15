'use client';

// Stage widget: a designated region whose occupants are picked at render time
// from a roster of member GROUPS via rules + priority. Nothing is ever written
// to member configs (the legacy placeholder's downfall) — members are simply
// projected into the stage's slots, scaled to fit.
//
// Slot layouts ('auto'):
//   1 active  → full stage
//   2 active  → split along the longer axis
//   3 active  → hero (left/top half) + two stacked in the other half
//   4+ active → 2x2 grid (top four by priority)

import React, { useMemo } from 'react';
import { isContainerWidgetType } from '@/lib/containerTypes';
import type { WidgetConfig, StageMember, StageMemberRule } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { Copy, GripVertical, Layers, Lock } from 'lucide-react';
import { useDashboardStore } from '@/stores/dashboardStore';
import { GroupWidgetContainer } from './GroupWidgetContainer';
import { getNestedValueFromPath, evaluateCondition } from './widget-properties/properties-constants';

interface StageWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  allWidgets: WidgetConfig[];
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  onUpdateWidgetConfig: (widgetId: string, updates: Partial<WidgetConfig>) => void;
  onInitiateNavigation: (href: string) => void;
  onMouseDownOnWidget: (event: React.MouseEvent<HTMLDivElement>, widgetId: string) => void;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  toggleWidgetVisibility: (widgetId: string) => void;
  reorderWidgets: (draggedId: string, targetId: string) => void;
  hiddenWidgetIds: Set<string>;
}

interface Slot {
  x: number; y: number; width: number; height: number;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'top' | 'middle' | 'bottom';
}

const ruleMatches = (rule: StageMemberRule, entities: Record<string, DisplayEntity>): boolean => {
  if (!rule.entityId) return false;
  const entity = entities[rule.entityId];
  if (!entity) return false;
  const actual = getNestedValueFromPath(entity, rule.attributePath || 'state');
  return evaluateCondition(actual, rule.operator || 'eq', rule.value);
};

/** Resolve the roster: which members are active, at what effective priority. */
export const resolveStageMembers = (
  members: StageMember[],
  entities: Record<string, DisplayEntity>,
): Array<{ member: StageMember; effectivePriority: number }> => {
  const active: Array<{ member: StageMember; effectivePriority: number }> = [];
  for (const member of members) {
    const rules = member.rules || [];
    const requires = rules.filter(r => (r.kind || 'require') === 'require');
    const boosts = rules.filter(r => r.kind === 'boost');
    if (requires.length && !requires.every(r => ruleMatches(r, entities))) continue;
    let priority = member.priority ?? 0;
    for (const b of boosts) if (ruleMatches(b, entities)) priority += b.boost ?? 10;
    // Effective priority must be ABOVE zero to take the stage. Base 0 plus a
    // boost = "only staged while the boost fires" (motion-cam choreography).
    if (priority <= 0) continue;
    active.push({ member, effectivePriority: priority });
  }
  return active.sort((a, b) => b.effectivePriority - a.effectivePriority);
};

const customSlots = (stage: WidgetConfig): Slot[] =>
  (stage.stageSlots || []).map(s => ({
    x: s.x, y: s.y, width: s.width, height: s.height,
    hAlign: s.hAlign, vAlign: s.vAlign,
  }));

/** Which member widget ids are CURRENTLY occupying stage slots (used by the
 * canvases so "show when offstage" members hide at home only while staged). */
export const resolveStageOccupants = (
  stage: WidgetConfig,
  entities: Record<string, DisplayEntity>,
): Set<string> => {
  const active = resolveStageMembers(stage.stageMembers || [], entities);
  const slots = stage.stageLayout === 'custom'
    ? customSlots(stage)
    : computeSlots(stage.stageLayout || 'auto', active.length, stage.width, stage.height, stage.stageGap ?? 8);
  return new Set(active.slice(0, slots.length).map(a => a.member.groupId));
};

const computeSlots = (
  layout: WidgetConfig['stageLayout'],
  count: number,
  w: number,
  h: number,
  gap: number,
): Slot[] => {
  const halfW = (w - gap) / 2;
  const halfH = (h - gap) / 2;
  const splitH = (): Slot[] => [
    { x: 0, y: 0, width: halfW, height: h },
    { x: halfW + gap, y: 0, width: halfW, height: h },
  ];
  const splitV = (): Slot[] => [
    { x: 0, y: 0, width: w, height: halfH },
    { x: 0, y: halfH + gap, width: w, height: halfH },
  ];
  const grid = (): Slot[] => [
    { x: 0, y: 0, width: halfW, height: halfH },
    { x: halfW + gap, y: 0, width: halfW, height: halfH },
    { x: 0, y: halfH + gap, width: halfW, height: halfH },
    { x: halfW + gap, y: halfH + gap, width: halfW, height: halfH },
  ];
  const hero3 = (): Slot[] => (w >= h
    ? [
      { x: 0, y: 0, width: halfW, height: h },
      { x: halfW + gap, y: 0, width: halfW, height: halfH },
      { x: halfW + gap, y: halfH + gap, width: halfW, height: halfH },
    ]
    : [
      { x: 0, y: 0, width: w, height: halfH },
      { x: 0, y: halfH + gap, width: halfW, height: halfH },
      { x: halfW + gap, y: halfH + gap, width: halfW, height: halfH },
    ]);

  // Hero layout: the top-priority member gets the big slot at ANY count, so
  // priority boosts visibly promote a member. 2 → 62/38 split; 3+ → hero plus
  // a stacked sidebar of up to 3.
  const heroAny = (n: number): Slot[] => {
    if (n <= 1) return [{ x: 0, y: 0, width: w, height: h }];
    const heroShare = 0.62;
    if (n === 2) {
      if (w >= h) {
        const hw = (w - gap) * heroShare;
        return [
          { x: 0, y: 0, width: hw, height: h },
          { x: hw + gap, y: 0, width: w - gap - hw, height: h },
        ];
      }
      const hh = (h - gap) * heroShare;
      return [
        { x: 0, y: 0, width: w, height: hh },
        { x: 0, y: hh + gap, width: w, height: h - gap - hh },
      ];
    }
    const sideCount = Math.min(3, n - 1);
    if (w >= h) {
      const hw = (w - gap) * heroShare;
      const sideW = w - gap - hw;
      const sideH = (h - gap * (sideCount - 1)) / sideCount;
      return [
        { x: 0, y: 0, width: hw, height: h },
        ...Array.from({ length: sideCount }, (_, i) => ({ x: hw + gap, y: i * (sideH + gap), width: sideW, height: sideH })),
      ];
    }
    const hh = (h - gap) * heroShare;
    const sideH = h - gap - hh;
    const sideW = (w - gap * (sideCount - 1)) / sideCount;
    return [
      { x: 0, y: 0, width: w, height: hh },
      ...Array.from({ length: sideCount }, (_, i) => ({ x: i * (sideW + gap), y: hh + gap, width: sideW, height: sideH })),
    ];
  };

  switch (layout) {
    case 'single': return [{ x: 0, y: 0, width: w, height: h }];
    case 'split-h': return splitH();
    case 'split-v': return splitV();
    case 'grid': return grid();
    case 'hero': return heroAny(count);
    case 'auto':
    default:
      if (count <= 1) return [{ x: 0, y: 0, width: w, height: h }];
      if (count === 2) return w >= h ? splitH() : splitV();
      if (count === 3) return hero3();
      return grid();
  }
};

export const StageWidget: React.FC<StageWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  entities,
  allWidgets,
  callService,
  onUpdateWidgetConfig,
  onInitiateNavigation,
  onMouseDownOnWidget,
  onMouseDown,
  toggleWidgetVisibility,
  reorderWidgets,
  hiddenWidgetIds,
}) => {
  const { selectedWidgetIds } = useDashboardStore();
  const stagePreview = useDashboardStore(s => s.stagePreview);
  const members = widget.stageMembers || [];

  // Edit-mode slot drag/resize (custom layouts).
  const [slotDrag, setSlotDrag] = React.useState<null | {
    slotId: string; mode: 'move' | 'resize';
    startX: number; startY: number;
    orig: { x: number; y: number; width: number; height: number };
    ratio: number; lock: boolean;
  }>(null);
  React.useEffect(() => {
    if (!slotDrag) return;
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - slotDrag.startX;
      const dy = e.clientY - slotDrag.startY;
      const stageSlots = (widget.stageSlots || []).map(s => {
        if (s.id !== slotDrag.slotId) return s;
        if (slotDrag.mode === 'move') {
          return { ...s, x: Math.round(slotDrag.orig.x + dx), y: Math.round(slotDrag.orig.y + dy) };
        }
        const w = Math.max(40, slotDrag.orig.width + dx);
        let h = Math.max(30, slotDrag.orig.height + dy);
        if (slotDrag.lock && slotDrag.ratio > 0) h = w / slotDrag.ratio;
        return { ...s, width: Math.round(w), height: Math.round(h) };
      });
      onUpdateWidgetConfig(widget.id, { stageSlots });
    };
    const onUp = () => setSlotDrag(null);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotDrag, widget.id, widget.stageSlots]);
  const gap = widget.stageGap ?? 8;
  const transitionMs = widget.stageTransitionMs ?? 300;

  const activeMembers = useMemo(() => resolveStageMembers(members, entities), [members, entities]);

  // Editor-only simulation: members forced on stage from the properties panel
  // (eye toggle) so custom layouts can be previewed without real rule matches.
  const previewActive = isEditing && stagePreview.stageId === widget.id && stagePreview.memberIds.length > 0;
  const previewMembers = useMemo(() => {
    if (!previewActive) return [];
    return stagePreview.memberIds
      .map(id => members.find(m => m.id === id))
      .filter((m): m is StageMember => !!m)
      .map((member, i) => ({ member, effectivePriority: 1000 - i }));
  }, [previewActive, stagePreview.memberIds, members]);

  const displayMembers = previewActive ? previewMembers : activeMembers;

  const slots = widget.stageLayout === 'custom'
    ? customSlots(widget)
    : computeSlots(
      widget.stageLayout || 'auto',
      displayMembers.length,
      widget.width,
      widget.height,
      gap,
    );
  const occupants = displayMembers.slice(0, slots.length);

  const showDragHandle = isEditing && !isDimmed && (!widget.groupId || !selectedWidgetIds.includes(widget.groupId));

  const renderOccupant = (entry: { member: StageMember; effectivePriority: number }, slot: Slot) => {
    const memberWidget = allWidgets.find(w => w.id === entry.member.groupId);
    if (!memberWidget || !memberWidget.width || !memberWidget.height) return null;
    // Individual (non-group) members render through a synthetic single-child
    // group, so every widget type reuses the group container's render switch.
    const isGroupish = isContainerWidgetType(memberWidget.type);
    const group = isGroupish
      ? memberWidget
      : ({
        id: `stage-solo-${memberWidget.id}`,
        type: 'group',
        x: 0, y: 0,
        width: memberWidget.width,
        height: memberWidget.height,
        childWidgetIds: [memberWidget.id],
        transparentBackground: true,
        noBorder: true,
      } as WidgetConfig);
    const widgetsForRender = isGroupish
      ? allWidgets
      : allWidgets.map(w => (w.id === memberWidget.id ? { ...w, groupId: group.id, x: 0, y: 0 } : w));
    // 'fit' letterboxes (whole widget visible, top-aligned so mixed aspect
    // ratios share a clean top edge); 'fill' covers the slot for uniform tiles.
    const fitMode = widget.stageMemberFit || 'fit';
    const scale = fitMode === 'fill'
      ? Math.max(slot.width / group.width, slot.height / group.height)
      : Math.min(slot.width / group.width, slot.height / group.height);
    const scaledW = group.width * scale;
    const scaledH = group.height * scale;
    return (
      <div
        key={entry.member.id}
        className="absolute overflow-hidden animate-in fade-in"
        style={{
          left: slot.x, top: slot.y, width: slot.width, height: slot.height,
          animationDuration: `${transitionMs}ms`,
        }}
      >
        <div
          className="absolute"
          style={{
            left: slot.hAlign === 'left' ? 0 : slot.hAlign === 'right' ? slot.width - scaledW : (slot.width - scaledW) / 2,
            top: slot.vAlign === 'top' ? 0
              : slot.vAlign === 'bottom' ? slot.height - scaledH
                : slot.vAlign === 'middle' ? (slot.height - scaledH) / 2
                  : fitMode === 'fill' ? (slot.height - scaledH) / 2 : 0,
            width: group.width,
            height: group.height,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          <GroupWidgetContainer
            widget={{ ...group, x: 0, y: 0 }}
            allWidgets={widgetsForRender}
            isEditing={false}
            onUpdateWidgetConfig={onUpdateWidgetConfig}
            onResizeGroupAndChildren={() => { /* stage never resizes members */ }}
            onInitiateNavigation={onInitiateNavigation}
            onMouseDownOnWidget={onMouseDownOnWidget}
            onMouseDown={() => { /* interactions belong to child widgets */ }}
            toggleWidgetVisibility={toggleWidgetVisibility}
            reorderWidgets={reorderWidgets}
            hiddenWidgetIds={hiddenWidgetIds}
            disableEditOverlay={true}
            callService={callService}
          />
        </div>
      </div>
    );
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget widget-transition',
        isEditing && 'border-2 border-dashed border-primary/40 bg-primary/5',
        isEditing && isDimmed && 'opacity-50',
      )}
      style={{
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${widget.width}px`,
        height: `${widget.height}px`,
        zIndex: widget.zIndex,
      }}
      title={isEditing ? `Stage: ${widget.customDisplayName || widget.id}` : undefined}
    >
      {isEditing && previewActive && (
        <>
          {occupants.map((entry, i) => renderOccupant(entry, slots[i]))}
          <span className="absolute top-1 left-1 z-30 text-[10px] font-bold uppercase tracking-wide text-amber-950 bg-amber-400/90 rounded px-1.5 py-0.5 pointer-events-none">
            Preview
          </span>
        </>
      )}
      {isEditing && widget.stageLayout === 'custom' && (widget.stageSlots || []).map((s, i) => (
        <div
          key={s.id}
          className="absolute border border-dashed border-primary/60 rounded-md group/slot cursor-move z-20 hover:bg-primary/10"
          style={{ left: s.x, top: s.y, width: s.width, height: s.height }}
          onMouseDown={e => {
            e.stopPropagation();
            e.preventDefault();
            setSlotDrag({
              slotId: s.id, mode: 'move',
              startX: e.clientX, startY: e.clientY,
              orig: { x: s.x, y: s.y, width: s.width, height: s.height },
              ratio: s.height > 0 ? s.width / s.height : 1,
              lock: !!s.lockAspect,
            });
          }}
          title={`Slot ${i + 1} — drag to move`}
        >
          <span className="absolute top-1 left-1 text-[11px] font-bold text-primary/80 bg-primary/15 rounded px-1.5 py-0.5 pointer-events-none flex items-center gap-1">
            {i + 1}{s.lockAspect && <Lock size={9} />}
          </span>
          <button
            className="absolute top-1 right-1 p-1 rounded bg-primary/15 text-primary/80 opacity-0 group-hover/slot:opacity-100 hover:bg-primary/30 transition-opacity"
            title="Duplicate slot"
            onMouseDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              const stageSlots = [...(widget.stageSlots || [])];
              const idx = stageSlots.findIndex(x => x.id === s.id);
              stageSlots.splice(idx + 1, 0, {
                ...s,
                id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                x: Math.min(Math.round(s.x + 24), Math.max(0, widget.width - s.width)),
                y: Math.min(Math.round(s.y + 24), Math.max(0, widget.height - s.height)),
              });
              onUpdateWidgetConfig(widget.id, { stageSlots });
            }}
          >
            <Copy size={11} />
          </button>
          <div
            className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-sm bg-primary/70 border border-background cursor-nwse-resize opacity-0 group-hover/slot:opacity-100 transition-opacity"
            title={s.lockAspect ? 'Resize (aspect locked)' : 'Resize'}
            onMouseDown={e => {
              e.stopPropagation();
              e.preventDefault();
              setSlotDrag({
                slotId: s.id, mode: 'resize',
                startX: e.clientX, startY: e.clientY,
                orig: { x: s.x, y: s.y, width: s.width, height: s.height },
                ratio: s.height > 0 ? s.width / s.height : 1,
                lock: !!s.lockAspect,
              });
            }}
          />
        </div>
      ))}
      {isEditing && !previewActive ? (
        <div className="w-full h-full flex flex-col items-center justify-center text-primary/70 pointer-events-none p-2">
          <Layers className="w-1/4 h-1/4 opacity-40" />
          <p className="text-xs font-semibold mt-1 truncate max-w-full">{widget.customDisplayName || 'Stage'}</p>
          <p className="text-[10px] opacity-70 text-center">
            {members.length} member{members.length === 1 ? '' : 's'} · {activeMembers.length} active now
          </p>
          {occupants.length > 0 && (
            <p className="text-[10px] opacity-60 truncate max-w-full">
              showing: {occupants.map(o => {
                const w = allWidgets.find(x => x.id === o.member.groupId) as any;
                return w?.customDisplayName
                  || (w?.entityId ? entities[w.entityId]?.attributes?.friendly_name : null)
                  || w?.type?.replace(/-widget$/, '')
                  || o.member.groupId;
              }).join(', ')}
            </p>
          )}
        </div>
      ) : !isEditing ? (
        occupants.map((entry, i) => renderOccupant(entry, slots[i]))
      ) : null}
      {showDragHandle && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default StageWidget;
