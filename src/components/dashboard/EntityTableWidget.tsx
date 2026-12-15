'use client';

// Entity Table: a set of entities as compact sortable rows with configurable
// columns (name / state / attribute / last-changed / status dot). Rows come
// from an explicit list or a domain + name filter, so one widget covers
// "all batteries", "lights still on", per-host server stats, or cost sensors.
// Conditional row colors evaluate against each row's OWN entity.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { GripVertical, AlertTriangle, ChevronUp, ChevronDown, ChevronsUp, ChevronsDown } from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { getNestedValueFromPath, evaluateCondition } from './widget-properties/properties-constants';
import { pickTextStyle, textStyleCss } from '@/lib/textStyle';

interface EntityTableWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, any>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

const DEFAULT_COLUMNS: NonNullable<WidgetConfig['tableColumns']> = [
  { id: 'c-dot', kind: 'dot' },
  { id: 'c-name', kind: 'name' },
  { id: 'c-state', kind: 'state', align: 'right' },
];

// Status dot: rough semantic coloring by state keyword.
const ACTIVE_STATES = new Set(['on', 'home', 'open', 'playing', 'heat', 'cool', 'heating', 'cooling', 'unlocked', 'active', 'running', 'cleaning']);
const PROBLEM_STATES = new Set(['unavailable', 'unknown', 'problem', 'error']);

const dotColor = (state: string): string => {
  const s = state.toLowerCase();
  if (PROBLEM_STATES.has(s)) return '#ef4444';
  if (ACTIVE_STATES.has(s)) return '#22c55e';
  return 'rgba(148,163,184,0.55)';
};

const relTime = (iso: string | undefined): string => {
  if (!iso) return '';
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

type ColTransform = NonNullable<NonNullable<WidgetConfig['tableColumns']>[number]['transform']>;

// Display transform for a cell's text. Date-ish transforms parse the raw
// value (ISO timestamps like HA's last-triggered attributes render as
// "Jul 27, 2:18 PM" instead of the full RFC string); casing/rounding work on
// anything. Unparseable input passes through unchanged.
const applyTransform = (value: string, transform?: ColTransform): string => {
  if (!transform || transform === 'none' || value === '' || value === '—') return value;
  switch (transform) {
    case 'uppercase': return value.toUpperCase();
    case 'lowercase': return value.toLowerCase();
    case 'capitalize': return value.replace(/\b\p{L}/gu, ch => ch.toUpperCase());
    case 'date': case 'time': case 'datetime': case 'relative': {
      const d = new Date(value);
      if (isNaN(d.getTime())) return value;
      if (transform === 'relative') return relTime(value);
      if (transform === 'date') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      if (transform === 'time') return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    }
    case 'round0': case 'round1': case 'round2': {
      const n = parseFloat(value);
      if (isNaN(n)) return value;
      const digits = Number(transform.slice(5));
      // Keep any trailing unit ("23.456 °C" → "23.5 °C").
      const suffix = value.replace(/^[\s]*-?[\d.,]+/, '');
      return `${n.toFixed(digits)}${suffix}`;
    }
    default: return value;
  }
};

export const EntityTableWidget: React.FC<EntityTableWidgetProps> = ({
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

  const columns = (widget.tableColumns && widget.tableColumns.length > 0) ? widget.tableColumns : DEFAULT_COLUMNS;
  const hasRelTime = columns.some(c => c.kind === 'lastChanged' || c.transform === 'relative');

  // Keep "5m ago" style cells alive.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!hasRelTime) return;
    const iv = setInterval(() => setTick(t => t + 1), 30000);
    return () => clearInterval(iv);
  }, [hasRelTime]);

  const friendly = (ent: any): string => ent?.attributes?.friendly_name || ent?.id || '';

  const rows = useMemo(() => {
    let list: any[];
    if (widget.tableEntityIds && widget.tableEntityIds.length > 0) {
      list = widget.tableEntityIds.map(id => effectiveEntities[id]).filter(Boolean);
    } else {
      const domains = (widget.tableDomainFilter || '').split(',').map(d => d.trim().toLowerCase()).filter(Boolean);
      const needle = (widget.tableNameFilter || '').trim().toLowerCase();
      if (domains.length === 0 && !needle) return [];
      list = Object.values(effectiveEntities).filter((ent: any) => {
        if (domains.length && !domains.includes(ent.domain)) return false;
        if (needle && !ent.id.toLowerCase().includes(needle) && !friendly(ent).toLowerCase().includes(needle)) return false;
        return true;
      });
    }

    const dir = widget.tableSortDir === 'desc' ? -1 : 1;
    const by = widget.tableSortBy || 'name';
    list.sort((a: any, b: any) => {
      if (by === 'lastChanged') {
        return dir * (new Date(a.last_changed || 0).getTime() - new Date(b.last_changed || 0).getTime());
      }
      if (by === 'state') {
        const na = parseFloat(a.state), nb = parseFloat(b.state);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return dir * (na - nb);
        return dir * String(a.state).localeCompare(String(b.state));
      }
      return dir * friendly(a).localeCompare(friendly(b));
    });

    const max = widget.tableMaxRows;
    return max && max > 0 ? list.slice(0, max) : list;
  }, [effectiveEntities, widget.tableEntityIds, widget.tableDomainFilter, widget.tableNameFilter, widget.tableSortBy, widget.tableSortDir, widget.tableMaxRows]);

  const rowStyleFor = (ent: any): React.CSSProperties => {
    const out: React.CSSProperties = {};
    for (const cond of widget.tableRowConditions || []) {
      const val = getNestedValueFromPath(ent, cond.attributePath || 'state');
      if (evaluateCondition(val, cond.operator, cond.value)) {
        if (cond.textColor) out.color = cond.textColor;
        if (cond.backgroundColor) out.backgroundColor = cond.backgroundColor;
      }
    }
    return out;
  };

  const cellValue = (ent: any, col: (typeof columns)[number]): React.ReactNode => {
    switch (col.kind) {
      case 'dot':
        return <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dotColor(String(ent.state)) }} />;
      case 'name':
        return applyTransform(friendly(ent), col.transform);
      case 'state': {
        const unit = widget.tableShowUnit !== false ? (ent.attributes?.unit_of_measurement || '') : '';
        const state = applyTransform(String(ent.state), col.transform);
        return `${state}${unit ? ` ${unit}` : ''}`;
      }
      case 'attribute': {
        const path = col.attributePath ? (col.attributePath.startsWith('attributes.') ? col.attributePath : `attributes.${col.attributePath}`) : 'state';
        const v = getNestedValueFromPath(ent, path);
        return (v === null || v === undefined) ? '—' : applyTransform(String(v), col.transform);
      }
      case 'lastChanged':
        // Date-style transforms format the raw timestamp; default stays the
        // compact relative form.
        return (col.transform && col.transform !== 'none' && col.transform !== 'relative')
          ? applyTransform(String(ent.last_changed || ''), col.transform)
          : relTime(ent.last_changed);
      default:
        return '';
    }
  };

  const headerLabel = (col: (typeof columns)[number]): string => {
    if (col.label) return col.label;
    switch (col.kind) {
      case 'name': return 'Name';
      case 'state': return 'State';
      case 'attribute': return col.attributePath?.replace(/^attributes\./, '').replace(/_/g, ' ') || 'Attribute';
      case 'lastChanged': return 'Changed';
      default: return '';
    }
  };

  const handleRowClick = (ent: any) => {
    if (isEditing || widget.tableRowAction !== 'toggle') return;
    callService(widget.haConnectionId || null, 'homeassistant', 'toggle', undefined, { entity_id: ent.id })
      .catch(err => console.error('[EntityTable] toggle failed:', err));
  };

  const textStyle: React.CSSProperties = {
    fontFamily: widget.fontFamily || 'Inter',
    fontSize: `${widget.fontSize ?? 13}px`,
    fontWeight: widget.fontWeight || '400',
    color: widget.textColor || 'hsl(var(--foreground))',
    ...textStyleCss(pickTextStyle(widget)),
  };
  const padY = widget.tableRowPaddingY ?? 5;
  const gridTemplate = columns.map(c => c.width ? `${c.width}px` : (c.kind === 'dot' ? '18px' : (c.kind === 'name' ? 'minmax(0, 1fr)' : 'auto'))).join(' ');
  const alignFor = (c: (typeof columns)[number]) => c.align || (c.kind === 'state' || c.kind === 'lastChanged' ? 'right' : 'left');
  const noSource = !(widget.tableEntityIds?.length) && !(widget.tableDomainFilter || '').trim() && !(widget.tableNameFilter || '').trim();

  // Touch-panel scroll buttons: page up/down (and jump-to-ends in 'full').
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollButtons = widget.tableScrollButtons || 'none';
  const doScroll = (kind: 'up' | 'down' | 'top' | 'bottom') => {
    const el = scrollRef.current;
    if (!el) return;
    if (kind === 'top') el.scrollTo({ top: 0, behavior: 'smooth' });
    else if (kind === 'bottom') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    else el.scrollBy({ top: (kind === 'up' ? -1 : 1) * el.clientHeight * 0.85, behavior: 'smooth' });
  };
  const scrollBtnStyle: React.CSSProperties = {
    width: 30, height: 30, borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.35)',
    border: '1px solid rgba(255,255,255,0.12)',
    color: widget.textColor || 'hsl(var(--foreground))',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget overflow-hidden',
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
        borderRadius: `${widget.borderRadiusTopLeft ?? 10}px ${widget.borderRadiusTopRight ?? 10}px ${widget.borderRadiusBottomRight ?? 10}px ${widget.borderRadiusBottomLeft ?? 10}px`,
      }}
    >
      <div ref={scrollRef} className="h-full w-full overflow-y-auto px-2 py-1.5" style={{ ...textStyle, paddingRight: scrollButtons !== 'none' && (widget.tableScrollButtonPosition || 'right') === 'right' ? 40 : undefined, paddingLeft: scrollButtons !== 'none' && widget.tableScrollButtonPosition === 'left' ? 40 : undefined }}>
        {noSource ? (
          <div className="flex h-full items-center justify-center text-xs text-destructive"><AlertTriangle size={13} className="mr-1 shrink-0" />Configure rows (entities or a filter)</div>
        ) : rows.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">No matching entities</div>
        ) : (
          <>
            {widget.tableShowHeader !== false && (
              <div
                className="grid gap-x-2 border-b border-border/50 pb-1 mb-0.5 opacity-60"
                style={{ gridTemplateColumns: gridTemplate, fontSize: `${Math.max(9, (widget.fontSize ?? 13) - 2)}px`, fontWeight: 600 }}
              >
                {columns.map(c => <span key={c.id} className="truncate" style={{ textAlign: alignFor(c) }}>{headerLabel(c)}</span>)}
              </div>
            )}
            {rows.map((ent: any, i: number) => {
              const rowStyle = rowStyleFor(ent);
              return (
                <div
                  key={ent.id}
                  className={cn('grid items-center gap-x-2 rounded-sm', widget.tableRowAction === 'toggle' && !isEditing && 'cursor-pointer hover:bg-white/5')}
                  style={{
                    gridTemplateColumns: gridTemplate,
                    padding: `${padY}px 2px`,
                    ...(widget.tableZebra && i % 2 === 1 ? { backgroundColor: 'rgba(255,255,255,0.04)' } : {}),
                    ...rowStyle,
                  }}
                  onClick={() => handleRowClick(ent)}
                >
                  {columns.map(c => (
                    <span
                      key={c.id}
                      className="truncate"
                      style={{
                        textAlign: alignFor(c),
                        fontFamily: c.fontFamily || undefined,
                        fontSize: c.fontSize ? `${c.fontSize}px` : undefined,
                        fontWeight: c.fontWeight || undefined,
                        // Conditional row colors are alert semantics — they
                        // win over a column's own text color.
                        color: (rowStyle.color as string) || c.textColor || undefined,
                      }}
                    >
                      {cellValue(ent, c)}
                    </span>
                  ))}
                </div>
              );
            })}
          </>
        )}
      </div>
      {scrollButtons !== 'none' && (
        <div
          className="absolute top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5"
          style={{ [widget.tableScrollButtonPosition === 'left' ? 'left' : 'right']: 5 } as React.CSSProperties}
        >
          {scrollButtons === 'full' && <button type="button" style={scrollBtnStyle} onClick={() => doScroll('top')} aria-label="Scroll to top"><ChevronsUp size={16} /></button>}
          <button type="button" style={scrollBtnStyle} onClick={() => doScroll('up')} aria-label="Scroll up"><ChevronUp size={16} /></button>
          <button type="button" style={scrollBtnStyle} onClick={() => doScroll('down')} aria-label="Scroll down"><ChevronDown size={16} /></button>
          {scrollButtons === 'full' && <button type="button" style={scrollBtnStyle} onClick={() => doScroll('bottom')} aria-label="Scroll to bottom"><ChevronsDown size={16} /></button>}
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
