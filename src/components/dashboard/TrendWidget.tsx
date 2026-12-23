'use client';

import type React from 'react';
import { memo, useEffect, useMemo, useState } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useHaConnectionStore } from '@/stores/haConnectionStore';
import { useWidgetConnectionId } from '@/hooks/useChartSeries';
import { loadValueAt } from '@/lib/haHistory';
import { attributeOfPath, unitSuffix } from '@/lib/chartModel';
import { computeTrend, trendWording, TREND_PERIOD_MS, type TrendPeriod } from '@/lib/trend';
import { VizFrame } from './VizFrame';

interface TrendWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const TrendWidgetInner: React.FC<TrendWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const connectionId = useWidgetConnectionId(widget.haConnectionId);
  const connected = useHaConnectionStore(state => (connectionId ? !!state.activeConnections.get(connectionId)?.isConnected : false));
  const entity = widget.entityId ? effectiveEntities[widget.entityId] : null;
  const attribute = attributeOfPath(widget.valueAttributePath);
  const raw = entity ? (attribute ? entity.attributes?.[attribute] : entity.state) : null;
  const now = raw === null || raw === undefined || raw === '' || isNaN(Number(raw)) ? null : Number(raw);
  const period: TrendPeriod = widget.trendPeriod || '24h';

  // The value as it was one period ago. Asked again as time moves on.
  const [then, setThen] = useState<{ key: string; value: number | null } | null>(null);
  const key = `${connectionId}|${widget.entityId}|${attribute || ''}|${period}`;
  useEffect(() => {
    if (!connectionId || !connected || !widget.entityId) return;
    let alive = true;
    const run = () => {
      loadValueAt(connectionId, widget.entityId as string, Date.now() - TREND_PERIOD_MS[period], attribute)
        .then(value => { if (alive) setThen({ key, value }); })
        .catch(() => { if (alive) setThen({ key, value: null }); });
    };
    run();
    const timer = setInterval(run, Math.max(60_000, Math.min(15 * 60_000, TREND_PERIOD_MS[period] / 30)));
    return () => { alive = false; clearInterval(timer); };
  }, [connectionId, connected, widget.entityId, attribute, period, key]);
  const earlier = then && then.key === key ? then.value : null;

  const arrow = widget.trendArrow ?? true;
  const unit = widget.unitText ?? (attribute ? '' : entity?.attributes?.unit_of_measurement) ?? '';
  const options = {
    show: widget.trendShow, good: widget.trendGood, arrow,
    percentDecimals: widget.trendPercentDecimals, changeDecimals: widget.trendChangeDecimals,
    unitSuffix: unitSuffix(unit) || (unit ? ` ${unit}` : ''),
  };
  // No entity yet: the editor shows what a trend looks like.
  const placeholder = !widget.entityId && isEditing;
  const trend = placeholder ? computeTrend(101.2, 100, options) : computeTrend(now, earlier, options);

  const goodColor = widget.trendUpColor || '#34d399', badColor = widget.trendDownColor || '#f87171';
  const mutedColor = widget.textColor || 'hsl(var(--muted-foreground))';
  const good = widget.trendGood || 'up';
  const color = !trend || trend.tone === 'neutral' ? (good === 'neutral' && trend && trend.direction !== 'flat' ? 'hsl(var(--foreground))' : mutedColor)
    : trend.tone === 'good' ? goodColor : badColor;
  const fontSize = Math.max(6, widget.fontSize || 14);
  const wording = (widget.trendShowWording ?? true) ? (widget.trendWording ?? trendWording(period)) : '';
  const justify = widget.textAlign === 'center' ? 'center' : widget.textAlign === 'right' ? 'flex-end' : 'flex-start';

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown}>
      <div
        className="w-full h-full flex items-center whitespace-nowrap overflow-hidden"
        style={{ justifyContent: justify, fontFamily: widget.fontFamily || 'Inter', fontSize, lineHeight: 1.1, opacity: placeholder ? 0.5 : 1, padding: widget.transparentBackground ? 0 : '0 8px', gap: '0.35em' }}
      >
        {!trend ? (
          <span style={{ color: mutedColor, fontWeight: widget.fontWeight || '600' }}>{widget.entityId ? '—' : ''}</span>
        ) : (
          <>
            <span className="inline-flex items-center" style={{ color, fontWeight: widget.fontWeight || '600', gap: '0.3em', fontVariantNumeric: 'tabular-nums', transition: 'color 0.3s ease' }}>
              {arrow && trend.direction !== 'flat' && (
                <svg width={fontSize * 0.62} height={fontSize * 0.62} viewBox="0 0 10 10" aria-hidden style={{ transform: trend.direction === 'down' ? 'rotate(180deg)' : undefined, flex: 'none' }}>
                  <path d="M5 1 L9.4 8.8 H0.6 Z" fill="currentColor" stroke="currentColor" strokeWidth={0.8} strokeLinejoin="round" />
                </svg>
              )}
              <span>{trend.text}</span>
            </span>
            {wording && <span className="truncate" style={{ color: mutedColor, fontWeight: 400 }}>{wording}</span>}
          </>
        )}
      </div>
    </VizFrame>
  );
};

export const TrendWidget = memo(TrendWidgetInner);
export default TrendWidget;
