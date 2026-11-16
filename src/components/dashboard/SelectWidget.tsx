'use client';

// Dropdown control for `select` / `input_select` entities (HVAC modes, scene
// pickers, source selection, mode helpers). Options come from the entity's
// `options` attribute; picking one calls <domain>.select_option. A native
// <select> is used deliberately — it's touch-reliable in the HA panel WebView.

import React, { useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';

interface SelectWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

export const SelectWidget: React.FC<SelectWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  onMouseDown,
  callService,
}) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    return connId ? entitiesByConnection.get(connId) || {} : {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection]);

  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const options: string[] = Array.isArray(entity?.attributes?.options) ? entity.attributes.options : [];
  const current = entity ? String(entity.state) : '';

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (isEditing || !widget.entityId || !entity) return;
    const option = e.target.value;
    callService(widget.haConnectionId || null, entity.domain, 'select_option', { option }, { entity_id: widget.entityId })
      .catch(err => console.error('[SelectWidget] select_option failed:', err));
  };

  const textStyle: React.CSSProperties = {
    fontFamily: widget.fontFamily || 'Inter',
    fontSize: `${widget.fontSize ?? 14}px`,
    fontWeight: widget.fontWeight || '500',
    color: widget.textColor || 'hsl(var(--foreground))',
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget flex flex-col justify-center gap-1 p-2',
        isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent',
      )}
      style={{
        left: `${widget.x}px`,
        top: `${widget.y}px`,
        width: `${widget.width}px`,
        height: `${widget.height}px`,
        transform: `rotate(${widget.rotation || 0}deg)`,
        backgroundColor: widget.transparentBackground ? 'transparent' : (widget.backgroundColor || 'transparent'),
        borderRadius: `${widget.borderRadiusTopLeft ?? 8}px ${widget.borderRadiusTopRight ?? 8}px ${widget.borderRadiusBottomRight ?? 8}px ${widget.borderRadiusBottomLeft ?? 8}px`,
      }}
    >
      {widget.selectShowLabel !== false && entity && (
        <span className="truncate opacity-70" style={{ ...textStyle, fontSize: `${Math.max(10, (widget.fontSize ?? 14) - 3)}px` }}>
          {entity.attributes?.friendly_name || widget.entityId}
        </span>
      )}
      {!widget.entityId ? (
        <div className="flex items-center text-xs text-destructive"><AlertTriangle size={13} className="mr-1 shrink-0" />Select an entity</div>
      ) : !entity ? (
        <div className="text-xs text-muted-foreground truncate">{widget.entityId} unavailable</div>
      ) : options.length === 0 ? (
        <div className="text-xs text-muted-foreground">Entity has no options (use a select/input_select)</div>
      ) : (
        <select
          value={options.includes(current) ? current : ''}
          onChange={handleChange}
          disabled={isEditing}
          className="w-full cursor-pointer appearance-none rounded-md border border-border/60 bg-background/40 px-2 py-1.5 outline-none focus:border-primary"
          style={{ ...textStyle, pointerEvents: isEditing ? 'none' : 'auto' }}
        >
          {!options.includes(current) && <option value="" disabled>{current || '—'}</option>}
          {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      )}
      {isEditing && !isDimmed && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};
