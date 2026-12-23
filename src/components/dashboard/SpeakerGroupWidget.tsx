'use client';

// Which rooms play along. One main player holds the music; every other speaker
// can be tapped in or out of its group (media_player.join / unjoin), given its
// own volume, and, with Music Assistant, handed the music outright.

import type React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Check, Volume2 } from 'lucide-react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import {
  isSpeakerIn, joinRequest, speakerList, transferRequest, unjoinRequest, volumeOf, volumeRequest, type MaServiceRequest,
} from '@/lib/musicAssistant';
import { VizFrame } from './VizFrame';

interface SpeakerGroupWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
}

/** How long a tap is believed before the player has to agree with it. */
const SETTLE_MS = 6000;
const SAMPLE_ROOMS = ['Living room', 'Kitchen', 'Bedroom'];

interface VolumeBarProps { value: number; color: string; track: string; disabled: boolean; onChange: (level: number) => void; label: string }

/** A bar to drag. It follows the finger and sends the level as it goes, then once more on release. */
const VolumeBar: React.FC<VolumeBarProps> = ({ value, color, track, disabled, onChange, label }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const holdUntil = useRef(0);
  const lastSent = useRef(0);
  const shown = drag ?? value;

  // After a release the bar keeps the level it was left at for a moment, so it
  // does not jump back while the speaker catches up.
  useEffect(() => {
    if (drag === null || holdUntil.current === 0) return;
    const wait = holdUntil.current - Date.now();
    const timer = setTimeout(() => { holdUntil.current = 0; setDrag(null); }, Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [drag, value]);

  const levelAt = (clientX: number): number => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || box.width === 0) return shown;
    return Math.max(0, Math.min(1, (clientX - box.left) / box.width));
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    holdUntil.current = 0;
    setDrag(levelAt(e.clientX));
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || drag === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const level = levelAt(e.clientX);
    setDrag(level);
    if (Date.now() - lastSent.current > 250) { lastSent.current = Date.now(); onChange(level); }
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || drag === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const level = levelAt(e.clientX);
    holdUntil.current = Date.now() + 1500;
    lastSent.current = Date.now();
    setDrag(level);
    onChange(level);
  };

  return (
    <div
      ref={ref} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown * 100)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { holdUntil.current = 0; setDrag(null); }}
      className="relative h-[22px] w-full"
      style={{ touchAction: 'none', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1 }}
    >
      <div className="absolute left-0 right-0 top-1/2 h-[8px] -translate-y-1/2 overflow-hidden rounded-full" style={{ backgroundColor: track }}>
        <div className="h-full rounded-full" style={{ width: `${shown * 100}%`, backgroundColor: color }} />
      </div>
      <div className="absolute top-1/2 h-[16px] w-[16px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" style={{ left: `${Math.max(4, Math.min(96, shown * 100))}%` }} />
    </div>
  );
};

const SpeakerGroupWidgetInner: React.FC<SpeakerGroupWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown, callService }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const mainId = widget.entityId;
  const main = mainId ? effectiveEntities[mainId] : undefined;
  const layout = widget.speakerLayout || 'rows';
  const showMain = widget.speakerShowMain ?? true;
  const showVolume = (widget.speakerShowVolume ?? true) && layout === 'rows';
  const showAll = widget.speakerShowAll ?? true;
  const showTransfer = (widget.speakerShowTransfer ?? false) && layout === 'rows';
  const accent = widget.speakerActiveColor || '#a78bfa';
  const track = widget.speakerTrackColor || 'rgba(255,255,255,0.14)';
  const textColor = widget.textColor || '#ffffff';
  const fontSize = widget.fontSize ?? 14;
  const speakers = useMemo(() => speakerList(mainId, widget.speakerEntities, showMain), [mainId, widget.speakerEntities, showMain]);
  const others = useMemo(() => speakers.filter(id => id !== mainId), [speakers, mainId]);
  const placeholder = isEditing && (!mainId || others.length === 0);

  // What a tap asked for, kept until the player reports the same or the wait runs out.
  const [pending, setPending] = useState<Record<string, { want: boolean; until: number }>>({});
  const memberKey = (Array.isArray(main?.attributes?.group_members) ? main.attributes.group_members : []).join('|');
  useEffect(() => {
    setPending(prev => {
      const next: typeof prev = {};
      let changed = false;
      for (const [id, p] of Object.entries(prev)) {
        const actual = !!mainId && isSpeakerIn(mainId, main, id);
        if (actual === p.want || Date.now() > p.until) changed = true; else next[id] = p;
      }
      return changed ? next : prev;
    });
    // Runs when the group changes; `main` is read for its members only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberKey, mainId]);
  useEffect(() => {
    const ids = Object.keys(pending);
    if (ids.length === 0) return;
    const soonest = Math.min(...ids.map(id => pending[id].until));
    const timer = setTimeout(() => setPending(prev => Object.fromEntries(Object.entries(prev).filter(([, p]) => Date.now() <= p.until))), Math.max(50, soonest - Date.now() + 20));
    return () => clearTimeout(timer);
  }, [pending]);

  const isIn = useCallback((id: string): boolean => {
    if (id === mainId) return true;
    const p = pending[id];
    if (p) return p.want;
    return !!mainId && isSpeakerIn(mainId, main, id);
  }, [mainId, main, pending]);

  const run = useCallback((request: MaServiceRequest) => {
    callService(widget.haConnectionId || null, request.domain, request.service, request.serviceData, request.target)
      .catch((err: unknown) => { console.error(`[SpeakerGroup] ${request.domain}.${request.service} failed:`, err); });
  }, [callService, widget.haConnectionId]);

  const want = (ids: string[], value: boolean) => setPending(prev => ({ ...prev, ...Object.fromEntries(ids.map(id => [id, { want: value, until: Date.now() + SETTLE_MS }])) }));
  const usable = (id: string) => { const e = effectiveEntities[id]; return !!e && e.state !== 'unavailable'; };

  const toggle = (id: string) => {
    if (isEditing || !mainId || id === mainId || !usable(id)) return;
    const next = !isIn(id);
    want([id], next);
    run(next ? joinRequest(mainId, [id]) : unjoinRequest(id));
  };
  const all = () => {
    if (isEditing || !mainId) return;
    const add = others.filter(id => usable(id) && !isIn(id));
    if (add.length === 0) return;
    want(add, true);
    run(joinRequest(mainId, add));
  };
  const none = () => {
    if (isEditing || !mainId) return;
    const drop = others.filter(id => usable(id) && isIn(id));
    if (drop.length === 0) return;
    want(drop, false);
    drop.forEach(id => run(unjoinRequest(id)));
  };
  const moveHere = (id: string) => {
    if (isEditing || !mainId || id === mainId || !usable(id)) return;
    run(transferRequest(mainId, id));
  };

  const rows = placeholder
    ? SAMPLE_ROOMS.map((name, i) => ({ id: `sample-${i}`, name, isMain: i === 0, inGroup: i < 2, playing: i < 2, volume: [0.5, 0.3, 0.15][i], usable: true }))
    : speakers.map(id => {
      const entity = effectiveEntities[id];
      const inGroup = isIn(id);
      return {
        id, name: (entity?.attributes?.friendly_name as string | undefined) || id.split('.')[1]?.replace(/_/g, ' ') || id,
        isMain: id === mainId, inGroup, playing: inGroup && main?.state === 'playing', volume: volumeOf(entity), usable: usable(id),
      };
    });
  const inCount = rows.filter(r => r.inGroup).length;

  const font: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: `${fontSize}px`, fontWeight: widget.fontWeight || '600', color: textColor };
  const small: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: `${Math.max(10, fontSize - 3)}px`, fontWeight: 500, color: textColor, opacity: 0.6 };

  const pill = (label: string, onClick: () => void, active: boolean) => (
    <button
      type="button" onClick={onClick} disabled={isEditing}
      className="rounded-full px-3 py-1" style={{ ...small, opacity: 1, color: active ? '#111827' : textColor, backgroundColor: active ? accent : track, fontWeight: 600 }}
    >{label}</button>
  );

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown}>
      <div className="flex h-full w-full flex-col" style={{ padding: 14, gap: 10, pointerEvents: isEditing ? 'none' : undefined }}>
        {(widget.speakerTitle || showAll) && (
          <div className="flex shrink-0 items-center gap-2">
            <div className="min-w-0 flex-1 truncate" style={{ ...font, opacity: 0.72, fontWeight: 500 }}>{widget.speakerTitle || ''}</div>
            {showAll && pill('All', all, others.length > 0 && inCount === rows.length)}
            {showAll && pill('None', none, inCount <= (showMain ? 1 : 0))}
          </div>
        )}
        {layout === 'chips' ? (
          <div className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
            {rows.map(row => (
              <button
                key={row.id} type="button" onClick={() => toggle(row.id)} disabled={isEditing || !row.usable} aria-pressed={row.inGroup} data-speaker={row.id}
                className="flex items-center gap-2 rounded-full py-2 pl-2.5 pr-3.5 transition-colors"
                style={{ ...font, backgroundColor: row.inGroup ? accent : track, color: row.inGroup ? '#111827' : textColor, opacity: row.usable ? 1 : 0.4 }}
              >
                <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full" style={{ backgroundColor: row.inGroup ? 'rgba(17,24,39,0.85)' : 'transparent', border: row.inGroup ? 'none' : `2px solid ${textColor}`, opacity: row.inGroup ? 1 : 0.5 }}>
                  {row.inGroup && <Check size={12} strokeWidth={3} color={accent} />}
                </span>
                <span className="truncate">{row.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" style={{ gap: showVolume ? 12 : 8, scrollbarWidth: 'none' }}>
            {rows.map(row => (
              <div key={row.id} className="shrink-0" style={{ opacity: row.usable ? 1 : 0.4 }}>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button" onClick={() => toggle(row.id)} disabled={isEditing || row.isMain || !row.usable} aria-pressed={row.inGroup} aria-label={row.name} data-speaker={row.id}
                    className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full transition-colors"
                    style={{ backgroundColor: row.inGroup ? accent : 'transparent', border: row.inGroup ? 'none' : `2px solid ${track}` }}
                  >
                    {row.inGroup && <Check size={15} strokeWidth={3} color="#111827" />}
                  </button>
                  <button type="button" onClick={() => toggle(row.id)} disabled={isEditing || row.isMain || !row.usable} className="min-w-0 flex-1 truncate text-left" style={font} tabIndex={-1}>
                    {row.name}
                  </button>
                  {row.playing && <Volume2 size={Math.round(fontSize * 1.05)} color={accent} className="shrink-0" aria-label="Playing" />}
                  {row.isMain && <span className="shrink-0" style={small}>Main</span>}
                  {showTransfer && !row.isMain && (
                    <button type="button" onClick={() => moveHere(row.id)} disabled={isEditing || !row.usable} title="Move the music here" aria-label={`Move the music to ${row.name}`} data-transfer={row.id}
                      className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: track }}>
                      <ArrowRightLeft size={13} color={textColor} />
                    </button>
                  )}
                </div>
                {showVolume && (
                  <div className="mt-1 pl-[36px]" data-volume={row.id}>
                    <VolumeBar
                      value={row.volume ?? 0} color={row.inGroup ? accent : 'rgba(255,255,255,0.4)'} track={track} label={`${row.name} volume`}
                      disabled={isEditing || !row.usable || row.volume === null}
                      onChange={level => run(volumeRequest(row.id, level))}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </VizFrame>
  );
};

export const SpeakerGroupWidget = memo(SpeakerGroupWidgetInner);
