'use client';

// Interactive checklist for HA `todo` entities (shopping lists, chores).
// Items load via the todo.get_items service over WS (return_response works in
// both the cloud app and the HA panel); checking calls todo.update_item, the
// add box calls todo.add_item. The entity's state (= open-item count) drives
// refetches, so external edits (HA app, voice) appear within a state update.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, Plus, Check, Eraser } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useHaConnectionStore } from '@/stores/haConnectionStore';

interface TodoItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
  due?: string;
}

interface TodoListWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

export const TodoListWidget: React.FC<TodoListWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [newText, setNewText] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const effectiveEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const connId = widget.haConnectionId || activeConnectionDetails?.id;

  const fetchItems = useCallback(async () => {
    if (!widget.entityId || !connId) return;
    try {
      const resp: any = await useHaConnectionStore.getState().actions.sendMessageToInstance(connId, {
        type: 'call_service',
        domain: 'todo',
        service: 'get_items',
        target: { entity_id: widget.entityId },
        return_response: true,
      } as any);
      if (!resp?.success) return;
      const list = resp.result?.response?.[widget.entityId]?.items;
      if (Array.isArray(list)) {
        setItems(list.map((it: any) => ({ uid: it.uid, summary: it.summary, status: it.status, due: it.due })));
      }
    } catch { /* offline / unsupported — keep whatever we have */ }
  }, [widget.entityId, connId]);

  // Load on mount; the entity's state (open-item count) and last_updated
  // change on every list edit anywhere, so external changes pull fresh items.
  useEffect(() => {
    fetchItems();
    const iv = setInterval(fetchItems, 60000); // safety net
    return () => clearInterval(iv);
  }, [fetchItems, entity?.state, entity?.last_updated]);

  const mutate = useCallback(async (service: string, data?: Record<string, any>, uid?: string) => {
    if (!widget.entityId) return;
    if (uid) setBusyUid(uid);
    try {
      await callService(widget.haConnectionId || null, 'todo', service, data, { entity_id: widget.entityId });
    } catch (err) {
      console.error(`[TodoList] todo.${service} failed:`, err);
    } finally {
      setTimeout(() => { setBusyUid(null); fetchItems(); }, 350);
    }
  }, [widget.entityId, widget.haConnectionId, callService, fetchItems]);

  const toggleItem = (it: TodoItem) => {
    if (isEditing || busyUid) return;
    // Optimistic flip so the tap feels instant on tablets.
    setItems(prev => prev ? prev.map(p => p.uid === it.uid ? { ...p, status: it.status === 'completed' ? 'needs_action' : 'completed' } : p) : prev);
    mutate('update_item', { item: it.uid, status: it.status === 'completed' ? 'needs_action' : 'completed' }, it.uid);
  };

  const addItem = () => {
    const text = newText.trim();
    if (!text || isEditing) return;
    setNewText('');
    mutate('add_item', { item: text });
  };

  const open = (items || []).filter(i => i.status !== 'completed');
  const done = (items || []).filter(i => i.status === 'completed');
  const showCompleted = widget.todoShowCompleted !== false;
  const accent = widget.todoAccentColor || 'hsl(var(--primary))';

  const textStyle: React.CSSProperties = {
    fontFamily: widget.fontFamily || 'Inter',
    fontSize: `${widget.fontSize ?? 14}px`,
    fontWeight: widget.fontWeight || '400',
    color: widget.textColor || 'hsl(var(--foreground))',
  };

  const checkStyle = widget.todoCheckStyle || 'circle';

  const renderRow = (it: TodoItem) => {
    const completed = it.status === 'completed';
    // Chalkboard vibe: slightly irregular hand-drawn box + wavy cross-out.
    const boxShape: React.CSSProperties = checkStyle === 'chalk'
      ? { borderRadius: '255px 15px 225px 15px / 15px 225px 15px 255px', transform: 'rotate(-1.5deg)' }
      : { borderRadius: checkStyle === 'square' ? 4 : '50%' };
    const completedText: React.CSSProperties = completed
      ? (checkStyle === 'chalk' || checkStyle === 'none'
        ? { textDecorationLine: 'line-through', textDecorationStyle: 'wavy', textDecorationColor: accent, textDecorationThickness: 2, opacity: 0.5 }
        : {})
      : {};
    return (
      <button
        key={it.uid}
        type="button"
        className={cn('flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left', !isEditing && 'hover:bg-white/5')}
        onClick={() => toggleItem(it)}
        disabled={isEditing}
        style={{ opacity: busyUid === it.uid ? 0.5 : 1 }}
      >
        {checkStyle !== 'none' && (
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center border-2"
            style={{
              ...boxShape,
              borderColor: accent,
              backgroundColor: completed && checkStyle !== 'chalk' ? accent : 'transparent',
            }}
          >
            {completed && <Check size={12} strokeWidth={3} style={{ color: checkStyle === 'chalk' ? accent : 'hsl(var(--background))', transform: checkStyle === 'chalk' ? 'rotate(3deg) scale(1.25)' : undefined }} />}
          </span>
        )}
        <span
          className={cn('min-w-0 flex-1 truncate', completed && checkStyle !== 'chalk' && checkStyle !== 'none' && 'line-through opacity-45')}
          style={{ ...textStyle, ...completedText }}
        >
          {it.summary}
        </span>
        {it.due && !completed && (
          <span className="shrink-0 text-muted-foreground" style={{ fontSize: `${Math.max(9, (widget.fontSize ?? 14) - 4)}px` }}>{it.due.slice(0, 10)}</span>
        )}
      </button>
    );
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget overflow-hidden flex flex-col',
        // Editor draws what the live view / HA panel draw (WYSIWYG).
        widget.noBorder ? 'border-transparent' : 'border border-border',
        !widget.noBorder && !widget.transparentBackground && 'shadow-sm',
      )}
      style={{
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${widget.width}px`,
        height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg)`,
        backgroundColor: widget.transparentBackground ? 'transparent' : (widget.backgroundColor || 'hsl(var(--card))'),
        borderRadius: `${widget.borderRadiusTopLeft ?? 12}px ${widget.borderRadiusTopRight ?? 12}px ${widget.borderRadiusBottomRight ?? 12}px ${widget.borderRadiusBottomLeft ?? 12}px`,
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2">
        {!widget.entityId ? (
          <div className="flex h-full items-center justify-center text-xs text-destructive"><AlertTriangle size={13} className="mr-1 shrink-0" />Select a to-do entity</div>
        ) : items === null ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Loading list…</div>
        ) : open.length === 0 && (!showCompleted || done.length === 0) ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">All done 🎉</div>
        ) : (
          <>
            {open.map(renderRow)}
            {showCompleted && done.length > 0 && (
              <>
                <div className="mt-1.5 mb-0.5 flex items-center justify-between border-t border-border/40 pt-1.5">
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Completed · {done.length}</span>
                  {widget.todoShowClearCompleted !== false && !isEditing && (
                    <button type="button" className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground" onClick={() => mutate('remove_completed_items')}>
                      <Eraser size={10} /> Clear
                    </button>
                  )}
                </div>
                {done.map(renderRow)}
              </>
            )}
          </>
        )}
      </div>
      {widget.todoAllowAdd !== false && widget.entityId && (
        <div className="flex shrink-0 items-center gap-1.5 border-t border-border/40 px-2 py-1.5">
          <Plus size={14} className="shrink-0 opacity-60" style={{ color: accent }} />
          <input
            value={newText}
            onChange={e => setNewText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') addItem(); }}
            placeholder="Add item…"
            disabled={isEditing}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground/60"
            style={{ ...textStyle, pointerEvents: isEditing ? 'none' : 'auto' }}
          />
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
