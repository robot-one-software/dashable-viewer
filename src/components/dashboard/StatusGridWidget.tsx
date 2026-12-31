'use client';

// Many entities' health at a glance. The widget is given a rule ("every Uptime
// Kuma monitor", "every connectivity sensor in this area") instead of a list, so
// what it shows grows and shrinks with Home Assistant. Each entity is graded
// (fine, warning, problem, maintenance, unknown) and drawn as a tile, a row, a
// count or a share of a bar; or all of them joined up as a tree, or set down
// on a map of the world.

import type React from 'react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity } from '@/types/home-assistant';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useWidgetConnectionId } from '@/hooks/useChartSeries';
import { useHaRegistry } from '@/hooks/useHaRegistry';
import {
  buildTiles, countLevels, fitTiles, hasStatusRules, headline, hexagonPoints, levelLabels, panelScale, selectStatusEntities, siblingFor, siblingsOf, sinceText,
  statusFilterOf, statusNeedsRegistry, valueText, STATUS_COLORS, type StatusLevel, type StatusShape, type StatusTile, fitNameSize,
} from '@/lib/statusGrid';
import { buildTree, deviceLinks, uplinkSensors } from '@/lib/statusTree';
import { homeOf, placeTiles, type StatusPlace } from '@/lib/statusMap';
import { StatusTreeView } from './StatusTreeView';
import { StatusMapView, type TappedPlace } from './StatusMapView';
import { VizFrame } from './VizFrame';

interface StatusGridWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const SAMPLE_LEVELS: StatusLevel[] = ['ok', 'ok', 'ok', 'bad', 'ok', 'ok', 'warn', 'ok', 'ok', 'ok', 'info', 'ok'];
const SAMPLE_NAMES = ['Web', 'Mail', 'DNS', 'Files', 'Backup', 'Router', 'Wiki', 'Media', 'Cloud', 'Git', 'Print', 'VPN'];
const SAMPLE_STATES: Record<StatusLevel, string> = { ok: 'Up', bad: 'Down', warn: 'Pending', info: 'Maintenance', off: 'Unknown' };
const SAMPLE_TILES: StatusTile[] = SAMPLE_LEVELS.map((level, i) => ({ entityId: `sample-${i}`, name: SAMPLE_NAMES[i], level, state: SAMPLE_STATES[level].toLowerCase(), stateText: SAMPLE_STATES[level], detail: level === 'bad' ? '' : `${30 + i * 7} ms` }));

/** The order levels are listed in: the good news first, as monitoring boards do. */
const LISTED: StatusLevel[] = ['ok', 'warn', 'bad', 'info', 'off'];
/** The order they are flagged in a header: what needs attention first. */
const FLAGGED: StatusLevel[] = ['bad', 'warn', 'info', 'ok', 'off'];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// What the sample tree and map are made of while nothing is chosen yet.
const SAMPLE_PARENTS: Record<string, string> = { 'sample-1': 'sample-0', 'sample-2': 'sample-0', 'sample-3': 'sample-1', 'sample-4': 'sample-1', 'sample-5': 'sample-1', 'sample-6': 'sample-2', 'sample-7': 'sample-2', 'sample-8': 'sample-6', 'sample-9': 'sample-6', 'sample-10': 'sample-2', 'sample-11': 'sample-1' };
const SAMPLE_PLACES: StatusPlace[] = [
  { id: 's1', name: 'Frankfurt', lat: 50.1, lon: 8.7, entities: ['sample-0', 'sample-1', 'sample-2', 'sample-3'] },
  { id: 's2', name: 'New York', lat: 40.7, lon: -74.0, entities: ['sample-4', 'sample-5', 'sample-6'] },
  { id: 's3', name: 'Singapore', lat: 1.35, lon: 103.8, entities: ['sample-7', 'sample-8'] },
  { id: 's4', name: 'São Paulo', lat: -23.6, lon: -46.6, entities: ['sample-9'] },
  { id: 's5', name: 'Sydney', lat: -33.9, lon: 151.2, entities: ['sample-10', 'sample-11'] },
];
const NO_PLACES: StatusPlace[] = [];

/** The links a tree was last seen with, kept in the browser: a switch that goes down stops saying what it is plugged into, and should stay where it was. */
function rememberedLinks(key: string): Record<string, string> {
  try { const saved = JSON.parse(window.localStorage.getItem(key) || '{}'); return saved && typeof saved === 'object' ? saved : {}; } catch { return {}; }
}

const StatusGridWidgetInner: React.FC<StatusGridWidgetProps> = ({ widget, isEditing, isDimmed, entities: primaryConnectionEntities, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails } = useHomeAssistant();

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId && entitiesByConnection.has(selectedConnId)) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  // ----- which entities -----
  const filterKey = JSON.stringify([widget.statusIntegration, widget.statusDomain, widget.statusDeviceClass, widget.statusMatch, widget.statusAreaId, widget.statusLabelId, widget.statusCanBe, widget.statusEntities, widget.statusExcludeEntities]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filter = useMemo(() => statusFilterOf(widget), [filterKey]);
  const ruled = hasStatusRules(filter);
  const configured = ruled || (filter.entities?.length ?? 0) > 0;
  const connectionId = useWidgetConnectionId(widget.haConnectionId);
  const entityCount = Object.keys(effectiveEntities).length;
  // The registry says which integration and device an entity belongs to. It is
  // read again when entities come or go, so a new monitor is recognised.
  const registry = useHaRegistry(connectionId, configured, ruled ? entityCount : undefined);
  const waiting = ruled && statusNeedsRegistry(filter) && !registry;

  const ids = useMemo(() => selectStatusEntities(filter, effectiveEntities, registry), [filter, effectiveEntities, registry]);
  const idsKey = ids.join('|');

  // ----- how each one is doing -----
  const detail = widget.statusDetail || 'none';
  const detailKey = widget.statusDetailKey || '';
  const siblings = useMemo(() => {
    if (detail !== 'sibling' || !detailKey) return undefined;
    const map: Record<string, string | null> = {};
    for (const id of idsKey ? idsKey.split('|') : []) map[id] = siblingFor(id, detailKey, effectiveEntities, registry);
    return map;
    // Looked up again when entities come or go, not on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, detail, detailKey, registry, entityCount]);

  const [selected, setSelected] = useState<string | null>(null);
  const [place, setPlace] = useState<TappedPlace | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const ticking = detail === 'since' || !!selected || !!place;
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [ticking]);

  const stateKey = ids.map(id => {
    const e = effectiveEntities[id];
    const sib = siblings?.[id];
    return e ? `${e.state}~${e.last_changed || ''}~${e.attributes?.friendly_name || ''}~${sib ? effectiveEntities[sib]?.state : ''}` : '-';
  }).join('|');
  const levelsKey = JSON.stringify(widget.statusLevels || null);
  const placeholder = !configured && isEditing;
  // "How long" changes with the clock; nothing else on a tile does.
  const clock = detail === 'since' ? now : 0;
  const tiles: StatusTile[] = useMemo(() => {
    if (placeholder) return SAMPLE_TILES;
    return buildTiles(ids, effectiveEntities, registry, {
      levels: widget.statusLevels, warnAt: widget.statusWarnAt, badAt: widget.statusBadAt, lowIsBad: widget.statusLowIsBad,
      detail, detailKey, siblings, sort: widget.statusSort || 'name', now,
    });
    // `ids` and the entities are stood for by their keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeholder, idsKey, stateKey, registry, levelsKey, widget.statusWarnAt, widget.statusBadAt, widget.statusLowIsBad, detail, detailKey, siblings, widget.statusSort, clock]);

  useEffect(() => { if (isEditing) { setSelected(null); setPlace(null); } }, [isEditing]);

  const counts = useMemo(() => countLevels(tiles), [tiles]);
  const labels = useMemo(() => levelLabels(tiles, placeholder ? ['up', 'down'] : filter.canBe), [tiles, placeholder, filter.canBe]);
  const problemsOnly = (widget.statusShow || 'all') === 'problems';
  const limit = typeof widget.statusLimit === 'number' && widget.statusLimit > 0 ? widget.statusLimit : undefined;
  const shown = useMemo(() => {
    const kept = problemsOnly ? tiles.filter(t => t.level !== 'ok') : tiles;
    return limit ? kept.slice(0, limit) : kept;
  }, [tiles, problemsOnly, limit]);

  // ----- look -----
  const layout = widget.statusLayout || 'grid';

  // ----- the tree: who hangs off whom -----
  const treeOn = layout === 'tree';
  const treeBy = widget.statusTreeBy || 'links';
  const treeClients = widget.statusTreeClients || 'none';
  const uplinks = useMemo(() => (treeOn && treeBy === 'links' ? uplinkSensors(registry) : []), [treeOn, treeBy, registry]);
  const uplinkKey = uplinks.map(id => effectiveEntities[id]?.state || '').join('|');
  const memoryKey = `dashable:status-tree:${widget.id}`;
  const links = useMemo(() => {
    if (!treeOn || treeBy !== 'links') return {};
    const now = deviceLinks(uplinks, effectiveEntities, registry);
    return typeof window === 'undefined' ? now : { ...rememberedLinks(memoryKey), ...now };
    // The uplink sensors are stood for by their states.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeOn, treeBy, uplinks, uplinkKey, registry, memoryKey]);
  useEffect(() => {
    if (!treeOn || isEditing || Object.keys(links).length === 0) return;
    try { window.localStorage.setItem(memoryKey, JSON.stringify(links)); } catch { /* nowhere to keep it: the tree still draws */ }
  }, [treeOn, isEditing, links, memoryKey]);
  // Which access point each wireless thing is on: looked at only when the tree needs it.
  const wirelessKey = useMemo(() => {
    if (!treeOn || treeBy !== 'links') return '';
    const ids = treeClients === 'none' ? shown.map(t => t.entityId) : Object.keys(effectiveEntities).filter(id => id.startsWith('device_tracker.'));
    return ids.map(id => { const ap = effectiveEntities[id]?.attributes?.ap_mac; return ap ? `${id}=${ap}=${effectiveEntities[id]?.state}` : ''; }).filter(Boolean).join('|');
  }, [treeOn, treeBy, treeClients, shown, effectiveEntities]);
  const areaNames = useMemo(() => Object.fromEntries((registry?.areas || []).map(a => [a.id, a.name])), [registry]);
  const tree = useMemo(() => {
    if (!treeOn) return null;
    if (placeholder) {
      const made = buildTree(shown, {}, { entityDevices: Object.fromEntries(shown.map(t => [t.entityId, t.entityId])) }, { links: SAMPLE_PARENTS });
      return made;
    }
    return buildTree(shown, effectiveEntities, registry, { by: treeBy, clients: treeClients, rootName: widget.statusTitle || undefined, links, areaNames });
    // The entities are stood for by the keys above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeOn, placeholder, shown, registry, treeBy, treeClients, widget.statusTitle, links, areaNames, wirelessKey]);

  // ----- the map: where each one is -----
  const mapOn = layout === 'map';
  const places = (widget.statusPlaces as StatusPlace[] | undefined) || NO_PLACES;
  const home = useMemo(() => (mapOn ? homeOf(effectiveEntities) : null), [mapOn, effectiveEntities['zone.home']]); // eslint-disable-line react-hooks/exhaustive-deps
  const positionsKey = mapOn ? shown.map(t => { const a = effectiveEntities[t.entityId]?.attributes; return a && a.latitude !== undefined ? `${a.latitude},${a.longitude}` : ''; }).join('|') : '';
  const placed = useMemo(() => {
    if (!mapOn) return null;
    if (placeholder) return placeTiles(shown, {}, SAMPLE_PLACES);
    return placeTiles(shown, effectiveEntities, places, { home, rest: widget.statusMapRest || 'home' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapOn, placeholder, shown, places, home, widget.statusMapRest, positionsKey]);

  // In the editor the map is drawn even with nothing on it; say why it is empty.
  const mapEmpty = mapOn && isEditing && !placeholder && !!placed && placed.unplaced.length > 0 && placed.groups.every(g => g.tiles.length === 0);

  // What a tap opened must still be there.
  useEffect(() => {
    if (selected && !tiles.some(t => t.entityId === selected) && !(tree && tree.nodes[selected])) setSelected(null);
  }, [selected, tiles, tree]);
  useEffect(() => { if (place && !mapOn) setPlace(null); }, [place, mapOn]);

  const shape: StatusShape = widget.statusShape || 'hexagon';
  const style = widget.statusStyle || 'filled';
  const labelMode = widget.statusLabel || 'name';
  const colors: Record<StatusLevel, string> = {
    ok: widget.statusOkColor || STATUS_COLORS.ok, warn: widget.statusWarnColor || STATUS_COLORS.warn, bad: widget.statusBadColor || STATUS_COLORS.bad,
    info: widget.statusInfoColor || STATUS_COLORS.info, off: widget.statusOffColor || STATUS_COLORS.off,
  };
  const textColor = widget.textColor || '#ffffff';
  const fs = Math.max(8, widget.fontSize || 13);
  const font: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: fs, fontWeight: widget.fontWeight || '600', color: textColor };
  const quiet: React.CSSProperties = { fontFamily: widget.fontFamily || 'Inter', fontSize: Math.max(8, fs - 2), fontWeight: 500, color: textColor, opacity: 0.6 };
  const pulse = !!widget.statusPulse && !isEditing;
  const dimOk = !!widget.statusDimOk;

  const width = Math.max(1, widget.width), height = Math.max(1, widget.height);
  const pad = widget.transparentBackground ? 2 : clamp(Math.min(width, height) * 0.06, 6, 14);
  const title = widget.statusTitle || '';
  const showHeader = (widget.statusShowHeader ?? false) && layout !== 'summary';
  const headerH = showHeader ? Math.round(fs * 1.5) + 8 : 0;
  const areaW = Math.max(1, width - pad * 2), areaH = Math.max(1, height - pad * 2 - headerH);

  // The counts in the header say what they count only when the title leaves room for the words.
  const flagged = FLAGGED.filter(level => counts[level] > 0);
  const chipWords = areaW - title.length * fs * 0.62 - 10 >= flagged.reduce((sum, level) => sum + 26 + String(counts[level]).length * fs * 0.62 + labels[level].length * (fs - 2) * 0.6, 0);

  const tap = (id: string) => (e: React.MouseEvent) => {
    if (isEditing || placeholder) return;
    e.stopPropagation();
    setPlace(null);
    setSelected(prev => (prev === id ? null : id));
  };
  const tapNode = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelected(prev => (prev === id ? null : id));
  }, []);
  const tapPlace = useCallback((tapped: TappedPlace, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelected(null);
    // One thing at the place: straight to it. More: the place's own list.
    if (tapped.entityIds.length === 1) { setPlace(null); setSelected(prev => (prev === tapped.entityIds[0] ? null : tapped.entityIds[0])); return; }
    setPlace(prev => (prev?.key === tapped.key ? null : tapped));
  }, []);
  const canBeKey = (placeholder ? ['up', 'down'] : filter.canBe || []).join(',');
  const placeSummary = useCallback((group: StatusTile[]) => headline(group, levelLabels(group, canBeKey ? canBeKey.split(',') : [])).text, [canBeKey]);

  const message = (text: string, good = false) => (
    <div className="flex h-full w-full items-center justify-center gap-1.5 text-center" style={{ ...quiet, fontSize: fs }}>
      {good && <Check size={fs + 2} color={colors.ok} strokeWidth={3} />}<span>{text}</span>
    </div>
  );

  // ----- the four layouts -----
  const renderGrid = () => {
    const fit = fitTiles(shown.length, areaW, areaH, shape, { gap: typeof widget.statusGap === 'number' ? widget.statusGap : undefined, maxSize: widget.statusMaxSize || 120 });
    const size = fit.size, th = fit.tileHeight;
    const ox = (areaW - fit.width) / 2, oy = (areaH - fit.height) / 2;
    const stroke = style === 'filled' ? clamp(size * 0.06, 0.5, 4) : style === 'outline' ? clamp(size * 0.07, 1.2, 4) : clamp(size * 0.04, 1, 2.5);
    const labelled = labelMode !== 'none' && size >= 40;
    const nameSize = clamp(size * 0.19, 8, fs);
    const lines = size >= 46 ? 2 : 1;
    const twoValues = labelMode === 'both' && size >= 60;
    const inner = shape === 'hexagon' ? 0.8 : shape === 'circle' ? 0.74 : 0.86;
    const tileText = style === 'filled' ? textColor : (widget.textColor || 'rgba(255,255,255,0.92)');

    const outline = (color: string, t: StatusTile, ring: boolean) => {
      // An outlined tile that needs attention gets a heavier line.
      const edge = style === 'outline' && (t.level === 'bad' || t.level === 'warn') ? stroke * 1.6 : stroke;
      const common = {
        fill: ring ? 'none' : color, fillOpacity: ring ? undefined : style === 'filled' ? 1 : style === 'soft' ? 0.22 : 0.08,
        stroke: ring ? '#ffffff' : color, strokeWidth: ring ? 2 : edge, strokeLinejoin: 'round' as const,
      };
      const beat = pulse && t.level === 'bad' && !ring ? <animate attributeName="opacity" values="1;0.35;1" dur="1.4s" repeatCount="indefinite" /> : null;
      const inset = (ring ? 2 : edge) / 2;
      if (shape === 'hexagon') return <polygon points={hexagonPoints(size, th, inset)} {...common}>{beat}</polygon>;
      if (shape === 'circle') return <circle cx={size / 2} cy={th / 2} r={Math.max(0.5, size / 2 - inset)} {...common}>{beat}</circle>;
      return <rect x={inset} y={inset} width={Math.max(1, size - inset * 2)} height={Math.max(1, th - inset * 2)} rx={size * 0.18} {...common}>{beat}</rect>;
    };

    return (
      <div className="relative" style={{ width: areaW, height: areaH }}>
        {shown.map((t, i) => {
          const at = fit.positions[i];
          const color = colors[t.level];
          const faint = dimOk && t.level === 'ok';
          const text = labelMode === 'detail' ? t.detail : t.name;
          const type = fitNameSize(text, nameSize, size * inner);
          return (
            <div
              key={t.entityId} role="button" aria-label={`${t.name}: ${t.stateText}`} title={`${t.name}: ${t.stateText}`} data-status-tile={t.entityId} data-level={t.level}
              onClick={tap(t.entityId)}
              className="absolute" style={{ left: ox + at.x, top: oy + at.y, width: size, height: th, cursor: isEditing || placeholder ? 'default' : 'pointer', opacity: placeholder ? 0.55 : faint ? 0.3 : 1 }}
            >
              <svg width={size} height={th} className="absolute left-0 top-0" style={{ overflow: 'visible' }} aria-hidden>
                {outline(color, t, false)}
                {selected === t.entityId && outline(color, t, true)}
              </svg>
              {labelled && text && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center" style={{ padding: `0 ${(size * (1 - inner)) / 2}px`, color: tileText, fontFamily: font.fontFamily, lineHeight: 1.15 }}>
                  <div style={{ fontSize: type.size, fontWeight: font.fontWeight, maxWidth: '100%', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: twoValues ? 1 : lines, WebkitBoxOrient: 'vertical', overflowWrap: type.tight ? 'anywhere' : 'normal' }}>{text}</div>
                  {twoValues && t.detail && <div style={{ fontSize: Math.max(7, nameSize * 0.82), fontWeight: 500, opacity: 0.85, maxWidth: '100%', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{t.detail}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderList = () => {
    const rowH = Math.round(fs * 2.1);
    return (
      <div className="flex h-full w-full flex-col overflow-y-auto" style={{ scrollbarWidth: 'none', gap: 2, opacity: placeholder ? 0.55 : 1 }}>
        {shown.map(t => (
          <div
            key={t.entityId} role="button" aria-label={`${t.name}: ${t.stateText}`} data-status-tile={t.entityId} data-level={t.level} onClick={tap(t.entityId)}
            className="flex shrink-0 items-center gap-2 rounded-md" style={{ height: rowH, padding: '0 4px', cursor: isEditing || placeholder ? 'default' : 'pointer', backgroundColor: selected === t.entityId ? 'rgba(255,255,255,0.08)' : undefined, opacity: dimOk && t.level === 'ok' ? 0.5 : 1 }}
          >
            <span className={pulse && t.level === 'bad' ? 'shrink-0 animate-pulse' : 'shrink-0'} style={{ width: Math.round(fs * 0.75), height: Math.round(fs * 0.75), borderRadius: '50%', backgroundColor: colors[t.level] }} />
            <span className="min-w-0 flex-1 truncate" style={font}>{t.name}</span>
            {t.detail && detail !== 'state' && <span className="shrink-0" style={{ ...quiet, fontVariantNumeric: 'tabular-nums' }}>{t.detail}</span>}
            <span className="shrink-0" style={{ ...quiet, opacity: 1, fontWeight: 600, color: colors[t.level] }}>{detail === 'state' && t.detail ? t.detail : t.stateText}</span>
          </div>
        ))}
      </div>
    );
  };

  const renderSummary = () => {
    const verdict = headline(tiles, labels);
    const showVerdict = widget.statusShowHeadline ?? true;
    const rows = LISTED.filter(level => level === 'ok' || level === 'bad' || counts[level] > 0);
    const big = clamp(Math.min(areaW / 7.5, areaH / (rows.length + 3.2)), 14, 40);
    const digits = String(tiles.length).length;
    return (
      <div className="flex h-full w-full flex-col justify-center" style={{ gap: Math.round(fs * 0.5), opacity: placeholder ? 0.55 : 1 }}>
        {title && <div className="truncate" style={{ ...quiet, fontSize: fs }}>{title}</div>}
        {showVerdict && <div className="truncate" data-status-headline={verdict.level} style={{ fontFamily: font.fontFamily, fontSize: big, fontWeight: 700, lineHeight: 1.1, color: verdict.level === 'ok' ? textColor : colors[verdict.level] }}>{verdict.text}</div>}
        <div className="flex flex-col" style={{ gap: Math.round(fs * 0.35), marginTop: showVerdict ? Math.round(fs * 0.3) : 0 }}>
          {rows.map(level => (
            <div key={level} className="flex items-center" data-status-count={level} style={{ gap: 8 }}>
              <span style={{ ...font, minWidth: `${digits + 0.5}ch`, textAlign: 'right', fontVariantNumeric: 'tabular-nums', opacity: counts[level] ? 1 : 0.5 }}>{counts[level]}</span>
              <span className="shrink-0" style={{ width: 4, height: Math.round(fs * 1.15), borderRadius: 2, backgroundColor: colors[level], opacity: counts[level] ? 1 : 0.45 }} />
              <span className="min-w-0 flex-1 truncate" style={{ ...font, fontWeight: 500, opacity: counts[level] ? 0.9 : 0.5 }}>{labels[level]}</span>
            </div>
          ))}
          <div className="flex items-center" style={{ gap: 8 }}>
            <span style={{ ...font, minWidth: `${digits + 0.5}ch`, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{tiles.length}</span>
            <span className="shrink-0" style={{ width: 4, height: Math.round(fs * 1.15), borderRadius: 2, backgroundColor: textColor, opacity: 0.85 }} />
            <span className="min-w-0 flex-1 truncate" style={{ ...font, fontWeight: 500, opacity: 0.9 }}>Total</span>
          </div>
        </div>
      </div>
    );
  };

  const renderBar = () => {
    const present = FLAGGED.filter(level => counts[level] > 0);
    const barH = clamp(areaH * 0.2, 6, 16);
    return (
      <div className="flex h-full w-full flex-col justify-center" style={{ gap: Math.round(fs * 0.6), opacity: placeholder ? 0.55 : 1 }}>
        <div className="flex w-full overflow-hidden" style={{ height: barH, borderRadius: barH / 2, gap: present.length > 1 ? 2 : 0, backgroundColor: tiles.length ? undefined : 'rgba(255,255,255,0.1)' }}>
          {LISTED.filter(level => counts[level] > 0).map(level => (
            <div key={level} data-status-share={level} className={pulse && level === 'bad' ? 'animate-pulse' : undefined} style={{ flexGrow: counts[level], flexBasis: 0, minWidth: 3, backgroundColor: colors[level] }} />
          ))}
        </div>
        <div className="flex flex-wrap items-center" style={{ columnGap: Math.round(fs * 1.1), rowGap: 2 }}>
          {LISTED.filter(level => level === 'ok' || level === 'bad' || counts[level] > 0).map(level => (
            <div key={level} className="flex items-center" data-status-count={level} style={{ gap: 5, opacity: counts[level] ? 1 : 0.5 }}>
              <span style={{ width: Math.round(fs * 0.6), height: Math.round(fs * 0.6), borderRadius: '50%', backgroundColor: colors[level] }} />
              <span style={{ ...font, fontWeight: 500, opacity: 0.8 }}>{labels[level]}</span>
              <span style={{ ...font, fontVariantNumeric: 'tabular-nums' }}>{counts[level]}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderTree = () => tree && (
    <StatusTreeView
      tree={tree} width={areaW} height={areaH} shape={widget.statusTreeShape || 'down'} nodeShape={widget.statusShape || 'hexagon'} nodeStyle={style} colors={colors}
      fontFamily={widget.fontFamily || 'Inter'} fontSize={fs} fontWeight={widget.fontWeight || '600'} textColor={textColor} labelMode={labelMode} maxSize={widget.statusMaxSize}
      showClientCount={treeClients === 'count'} selected={selected} onTap={tapNode} interactive={!isEditing && !placeholder} pulse={pulse} dimOk={dimOk} faded={placeholder}
    />
  );

  const renderMap = () => placed && (
    <StatusMapView
      groups={placed.groups} width={areaW} height={areaH} view={widget.statusMapView || 'world'} land={widget.statusMapStyle || 'dots'} links={!!widget.statusMapLinks} hubId={placeholder ? 's1' : places[0]?.id}
      colors={colors} fontFamily={widget.fontFamily || 'Inter'} fontSize={fs} fontWeight={widget.fontWeight || '600'} textColor={textColor} labelMode={labelMode} summary={placeSummary}
      selected={place?.key || null} onTap={tapPlace} interactive={!isEditing && !placeholder} showEmpty={isEditing && !placeholder} pulse={pulse} moving={!isEditing} faded={placeholder}
    />
  );

  // ----- the panel a tap opens -----
  const openNode = selected && tree ? tree.nodes[selected] : undefined;
  const open: StatusTile | undefined = selected
    ? tiles.find(t => t.entityId === selected) || (openNode?.kind === 'client' ? { entityId: selected, name: openNode.name, level: openNode.level, state: String(effectiveEntities[selected]?.state ?? ''), stateText: openNode.level === 'ok' ? 'Connected' : 'Away', detail: '' } : undefined)
    : undefined;
  const placeTilesNow = place ? tiles.filter(t => place.entityIds.includes(t.entityId)).sort((a, b) => FLAGGED.indexOf(a.level) - FLAGGED.indexOf(b.level) || a.name.localeCompare(b.name)) : [];
  const placeRows = Math.max(2, Math.min(6, Math.floor((height - 110) / 20)));
  const openEntity = open ? effectiveEntities[open.entityId] : undefined;
  const openSince = openEntity ? Date.parse(openEntity.last_changed || openEntity.last_updated || '') : NaN;
  const openMore = open ? siblingsOf(open.entityId, effectiveEntities, registry).map(s => ({ name: s.name, value: valueText(effectiveEntities[s.entityId], now) })).filter(s => s.value).slice(0, height < 220 ? 2 : 5) : [];
  // The panels' text follows the font size, within what the component has room for.
  const openScale = panelScale(fs, 1 + (isNaN(openSince) ? 0 : 1) + openMore.length, width, height);
  const placeScale = panelScale(fs, 1 + Math.min(placeTilesNow.length, placeRows) + (placeTilesNow.length > placeRows ? 1 : 0), width, height);
  const sized = (px: number, scale: number) => Math.round(px * scale * 10) / 10;

  let body: React.ReactNode;
  if (waiting) body = null;
  else if (!placeholder && configured && tiles.length === 0) body = message('Nothing matches yet');
  else if (!placeholder && !configured) body = null;
  else if ((layout === 'grid' || layout === 'list' || layout === 'tree') && problemsOnly && shown.length === 0) body = message(widget.statusEmptyText || 'All clear', true);
  else if (layout === 'map' && !placeholder && placed && placed.groups.every(g => g.tiles.length === 0) && !isEditing) body = message(placed.unplaced.length ? 'Nothing has a place yet' : widget.statusEmptyText || 'All clear', problemsOnly);
  else body = layout === 'list' ? renderList() : layout === 'summary' ? renderSummary() : layout === 'bar' ? renderBar() : layout === 'tree' ? renderTree() : layout === 'map' ? renderMap() : renderGrid();

  return (
    <VizFrame widget={widget} isEditing={isEditing} isDimmed={isDimmed} onMouseDown={onMouseDown}>
      <div
        className="relative flex h-full w-full flex-col" data-status-grid={layout} data-status-total={tiles.length}
        style={{ padding: pad, pointerEvents: isEditing ? 'none' : undefined }} onClick={() => { setSelected(null); setPlace(null); }}
      >
        {showHeader && (
          <div className="flex shrink-0 items-center" style={{ height: headerH, gap: 10, paddingBottom: 8 }}>
            <div className="min-w-0 flex-1 truncate" style={{ ...font, fontWeight: 500, opacity: 0.75 }}>{title}</div>
            {layout === 'bar'
              ? <div className="shrink-0" style={{ ...font, fontVariantNumeric: 'tabular-nums' }}>{tiles.length}</div>
              : flagged.map(level => (
                <div key={level} className="flex shrink-0 items-center" data-status-chip={level} style={{ gap: 4 }}>
                  <span style={{ width: Math.round(fs * 0.6), height: Math.round(fs * 0.6), borderRadius: '50%', backgroundColor: colors[level] }} />
                  <span style={{ ...font, fontVariantNumeric: 'tabular-nums' }}>{counts[level]}</span>
                  {chipWords && <span style={quiet}>{labels[level].toLowerCase()}</span>}
                </div>
              ))}
          </div>
        )}
        <div className="min-h-0 flex-1" style={{ width: areaW, height: areaH }}>{body}</div>
        {placeholder && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center" style={{ padding: 6 }}>
            <span className="rounded-full px-2.5 py-1" style={{ ...quiet, opacity: 1, fontSize: 11, backgroundColor: 'rgba(0,0,0,0.6)', color: '#ffffff' }}>Choose what to show in the settings</span>
          </div>
        )}
        {mapEmpty && !waiting && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center" style={{ padding: 6 }} data-status-hint="map">
            <span className="rounded-full px-2.5 py-1 text-center" style={{ ...quiet, opacity: 1, fontSize: 11, backgroundColor: 'rgba(0,0,0,0.6)', color: '#ffffff' }}>Nothing has a place yet. Add a place in the settings</span>
          </div>
        )}
        {place && placeTilesNow.length > 0 && (
          <div
            role="dialog" aria-label={place.name} data-status-place={place.key} onClick={e => { e.stopPropagation(); setPlace(null); }}
            className="absolute" style={{ left: 8, right: 8, bottom: 8, zIndex: 5, cursor: 'pointer', borderRadius: 12, padding: '10px 12px', backgroundColor: 'rgba(10,14,24,0.95)', border: '1px solid rgba(255,255,255,0.14)', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' }}
          >
            <div className="flex items-center" style={{ gap: 8 }}>
              <span className="min-w-0 flex-1 truncate" style={{ fontFamily: font.fontFamily, fontSize: sized(14, placeScale), fontWeight: 600, color: '#ffffff' }}>{place.name}</span>
              <span className="shrink-0" style={{ fontFamily: font.fontFamily, fontSize: sized(13, placeScale), fontWeight: 600, color: colors[headline(placeTilesNow, labels).level] }}>{placeSummary(placeTilesNow)}</span>
            </div>
            <div className="flex flex-col" style={{ marginTop: 6, gap: 3 }}>
              {placeTilesNow.slice(0, placeRows).map(t => (
                <div key={t.entityId} className="flex items-center" data-status-place-row={t.entityId} style={{ gap: 8, fontFamily: font.fontFamily, fontSize: sized(12, placeScale) }}>
                  <span className="shrink-0" style={{ width: sized(8, placeScale), height: sized(8, placeScale), borderRadius: '50%', backgroundColor: colors[t.level] }} />
                  <span className="min-w-0 flex-1 truncate" style={{ color: '#ffffff' }}>{t.name}</span>
                  <span className="shrink-0" style={{ color: colors[t.level], fontWeight: 600 }}>{t.stateText}</span>
                </div>
              ))}
              {placeTilesNow.length > placeRows && <div style={{ fontFamily: font.fontFamily, fontSize: sized(11, placeScale), color: 'rgba(255,255,255,0.55)', paddingLeft: sized(8, placeScale) + 8 }}>and {placeTilesNow.length - placeRows} more</div>}
            </div>
          </div>
        )}
        {open && (
          <div
            role="dialog" aria-label={open.name} data-status-panel={open.entityId} onClick={e => { e.stopPropagation(); setSelected(null); }}
            className="absolute" style={{ left: 8, right: 8, bottom: 8, zIndex: 5, cursor: 'pointer', borderRadius: 12, padding: '10px 12px', backgroundColor: 'rgba(10,14,24,0.95)', border: '1px solid rgba(255,255,255,0.14)', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' }}
          >
            <div className="flex items-center" style={{ gap: 8 }}>
              <span className="shrink-0" style={{ width: sized(10, openScale), height: sized(10, openScale), borderRadius: '50%', backgroundColor: colors[open.level] }} />
              <span className="min-w-0 flex-1 truncate" style={{ fontFamily: font.fontFamily, fontSize: sized(14, openScale), fontWeight: 600, color: '#ffffff' }}>{open.name}</span>
              <span className="shrink-0" style={{ fontFamily: font.fontFamily, fontSize: sized(13, openScale), fontWeight: 600, color: colors[open.level] }}>{open.stateText}</span>
            </div>
            {!isNaN(openSince) && <div style={{ fontFamily: font.fontFamily, fontSize: sized(12, openScale), color: 'rgba(255,255,255,0.6)', marginTop: 2, paddingLeft: sized(10, openScale) + 8 }}>{now - openSince < 45_000 ? 'Since just now' : `For ${sinceText(now - openSince)}`}</div>}
            {openMore.length > 0 && (
              <div className="flex flex-col" style={{ marginTop: 6, paddingLeft: sized(10, openScale) + 8, gap: 2 }}>
                {openMore.map(row => (
                  <div key={row.name} className="flex items-baseline" style={{ gap: 8, fontFamily: font.fontFamily, fontSize: sized(12, openScale) }}>
                    <span className="min-w-0 flex-1 truncate" style={{ color: 'rgba(255,255,255,0.6)' }}>{row.name}</span>
                    <span className="shrink-0" style={{ color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>{row.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </VizFrame>
  );
};

export const StatusGridWidget = memo(StatusGridWidgetInner);
