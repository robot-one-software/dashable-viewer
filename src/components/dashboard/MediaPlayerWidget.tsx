
'use client';

import type React from 'react';
import { useState, useEffect, useRef, useMemo } from 'react';
import type { WidgetConfig } from '@/types/dashboard';
import type { DisplayEntity, HACallServiceMessage } from '@/types/home-assistant';
import { cn } from '@/lib/utils';
import { Slider as ShadcnSlider } from '@/components/ui/slider';
import { FastAverageColor } from 'fast-average-color';
import {
  GripVertical, Music,
  Play, Pause, SkipForward, SkipBack, Volume2, VolumeX, Square as StopIcon, Speaker as SpeakerIcon,
  Shuffle, Repeat
} from 'lucide-react';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveActivePlayer } from '@/lib/mediaDevicePairs';

const SUPPORT_PAUSE = 1;
const SUPPORT_SEEK = 2;
const SUPPORT_VOLUME_SET = 4;
const SUPPORT_VOLUME_MUTE = 8;
const SUPPORT_PREVIOUS_TRACK = 16;
const SUPPORT_NEXT_TRACK = 32;
const SUPPORT_STOP = 4096;
const SUPPORT_PLAY = 16384;
const SUPPORT_SHUFFLE_SET = 32768;
const SUPPORT_REPEAT_SET = 262144;

interface MediaPlayerWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  entities: Record<string, DisplayEntity>;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: HACallServiceMessage['target']) => Promise<any>;
  haBaseUrlProp: string | null;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const MIN_PREVIEW_HEIGHT_EDIT_MODE = 150;

const DEFAULT_ARTWORK_BACKGROUND_ENABLED = true;
const DEFAULT_SHOW_CONTROLS = true;
const DEFAULT_SHOW_PROGRESS_BAR = true;
const DEFAULT_SHOW_VOLUME_CONTROL = true;
const DEFAULT_ARTWORK_SIZE_PX = 80;
const DEFAULT_MEDIA_FONT_FAMILY = 'Inter';
const DEFAULT_MEDIA_TITLE_FONT_SIZE_PX = 14;
const DEFAULT_MEDIA_ARTIST_FONT_SIZE_PX = 12;
const DEFAULT_MEDIA_ALBUM_FONT_SIZE_PX = 12;
const DEFAULT_MEDIA_STATE_FONT_SIZE_PX = 10;

function getHttpBaseUrl(wsOrHttpUrl: string | null | undefined): string | null {
  if (!wsOrHttpUrl) return null;
  if (wsOrHttpUrl.startsWith('http://') || wsOrHttpUrl.startsWith('https://')) {
    if (wsOrHttpUrl.endsWith('/api/websocket')) {
      return wsOrHttpUrl.substring(0, wsOrHttpUrl.length - '/api/websocket'.length);
    }
    return wsOrHttpUrl;
  }
  let httpUrl = wsOrHttpUrl.replace(/^ws(s?):\/\//, 'http$1://');
  if (httpUrl.endsWith('/api/websocket')) {
    httpUrl = httpUrl.substring(0, httpUrl.length - '/api/websocket'.length);
  }
  return httpUrl;
}

const getImageUrl = (entityPicturePath: string | undefined, effectiveHttpHaBaseUrl: string | null): string | null => {
  if (!entityPicturePath) return null;
  if (entityPicturePath.startsWith('http://') || entityPicturePath.startsWith('https://')) {
    return entityPicturePath;
  }
  if (effectiveHttpHaBaseUrl && entityPicturePath.startsWith('/')) {
    return `${effectiveHttpHaBaseUrl}${entityPicturePath}`;
  }
  return null;
};

function formatTime(totalSeconds: number | undefined): string {
  if (totalSeconds === undefined || isNaN(totalSeconds) || totalSeconds < 0) return '--:--';
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

// Deterministic pseudo-random bar heights for the waveform look (stable per widget).
const waveformHeights = (count: number, seed: number): number[] => {
  const out: number[] = [];
  let s = seed || 1;
  for (let i = 0; i < count; i++) {
    s = (s * 9301 + 49297) % 233280;
    out.push(0.25 + (s / 233280) * 0.75); // 0.25–1.0
  }
  return out;
};

export const MediaPlayerWidget: React.FC<MediaPlayerWidgetProps> = ({
  widget,
  isEditing,
  isDimmed,
  entities: primaryConnectionEntities,
  callService,
  haBaseUrlProp: primaryHaBaseUrlProp,
  onMouseDown,
}) => {
  const [artworkError, setArtworkError] = useState(false);
  const [artworkRetry, setArtworkRetry] = useState(0);
  const artworkRetryTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [currentVolume, setCurrentVolume] = useState<number>(0);
  const [isVolumeDragging, setIsVolumeDragging] = useState(false);
  const [dynamicCardStyle, setDynamicCardStyle] = useState<{ backgroundImage?: string; color?: string; textShadow?: string } | null>(null);
  const [nowTick, setNowTick] = useState(() => 0);

  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails, definedHaConfigs } = useHomeAssistant();

  const style = widget.mediaPlayerStyle || 'classic';

  const effectiveEntities = useMemo(() => {
    const selectedConnId = widget.haConnectionId || activeConnectionDetails?.id;
    if (selectedConnId) return entitiesByConnection.get(selectedConnId) || {};
    return primaryConnectionEntities || {};
  }, [widget.haConnectionId, activeConnectionDetails, entitiesByConnection, primaryConnectionEntities]);

  const effectiveHttpHaBaseUrl = useMemo(() => {
    if (widget.haConnectionId) {
      const specificConfig = definedHaConfigs.find(c => c.id === widget.haConnectionId);
      return getHttpBaseUrl(specificConfig?.url);
    }
    return getHttpBaseUrl(primaryHaBaseUrlProp || activeConnectionDetails?.url);
  }, [widget.haConnectionId, definedHaConfigs, primaryHaBaseUrlProp, activeConnectionDetails]);

  // A "pair:<id>" target resolves to whichever of the virtual device's two
  // entities is actually playing (native for Siri, MA for Dashable-started),
  // so display + transport controls both follow the live source.
  const mediaPairs = useMediaPairsStore(s => s.pairs);
  const { entity, pairSource } = useMemo(() => {
    const ref = widget.entityId;
    if (ref && ref.startsWith('pair:')) {
      const pair = mediaPairs.find(p => p.id === ref.slice(5));
      if (!pair) return { entity: null as DisplayEntity | null, pairSource: null as 'ma' | 'native' | null };
      const resolved = resolveActivePlayer(pair, effectiveEntities);
      return { entity: (resolved?.entity ?? null) as DisplayEntity | null, pairSource: resolved?.source ?? null };
    }
    return { entity: (ref ? effectiveEntities[ref] : null) as DisplayEntity | null, pairSource: null as 'ma' | 'native' | null };
  }, [widget.entityId, effectiveEntities, mediaPairs]);
  // Prefer entity_picture_local: HA's own proxied, signed `/api/media_player_proxy/…`
  // path. Music Assistant sets entity_picture to the raw art URL — often its
  // add-on server (http://…:8095, blocked as mixed content on an https dashboard)
  // or an external CDN (CORS) — so the plain entity_picture frequently won't load.
  const entityPicturePath = entity?.attributes?.entity_picture_local || entity?.attributes?.entity_picture;
  const artworkUrl = useMemo(() => getImageUrl(entityPicturePath, effectiveHttpHaBaseUrl), [entityPicturePath, effectiveHttpHaBaseUrl]);
  const isPlaying = entity?.state === 'playing';

  useEffect(() => { setArtworkError(false); setArtworkRetry(0); }, [artworkUrl]);
  useEffect(() => () => { if (artworkRetryTimerRef.current) clearTimeout(artworkRetryTimerRef.current); }, []);

  // Tick once a second while playing so the progress bar / waveform advances
  // smoothly between HA state pushes (using media_position_updated_at).
  useEffect(() => {
    if (!isPlaying) return;
    const t = setInterval(() => setNowTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [isPlaying]);

  const handleArtworkLoadError = () => {
    if (artworkRetry < 3) {
      if (artworkRetryTimerRef.current) clearTimeout(artworkRetryTimerRef.current);
      artworkRetryTimerRef.current = setTimeout(() => {
        artworkRetryTimerRef.current = null;
        setArtworkRetry(r => r + 1);
      }, 4000);
    } else {
      setArtworkError(true);
    }
  };
  const artworkSrc = artworkUrl && artworkRetry > 0
    ? `${artworkUrl}${artworkUrl.includes('?') ? '&' : '?'}artRetry=${artworkRetry}`
    : artworkUrl;

  useEffect(() => {
    if (entity?.attributes && typeof entity.attributes.volume_level === 'number' && !isVolumeDragging) {
      setCurrentVolume(entity.attributes.volume_level * 100);
    }
  }, [entity, isVolumeDragging]);

  // Derive the dominant-colour gradient (used by the 'classic' card background).
  useEffect(() => {
    const bgEnabled = widget.artworkBackgroundEnabled ?? DEFAULT_ARTWORK_BACKGROUND_ENABLED;
    if (style === 'fullbleed' || style === 'waveform' || !artworkUrl || artworkError || !bgEnabled || widget.transparentBackground || widget.mediaGlassEnabled) {
      setDynamicCardStyle(null);
      return;
    }
    const fac = new FastAverageColor();
    fac.getColorAsync(artworkUrl, { algorithm: 'dominant' })
      .then(colorResult1 => {
        if (!colorResult1) { setDynamicCardStyle(null); return; }
        const color1Rgba = colorResult1.rgba;
        const color2Rgb = colorResult1.value.slice(0, 3).map(v => Math.floor(v * 0.6));
        const color2Rgba = `rgba(${color2Rgb[0]}, ${color2Rgb[1]}, ${color2Rgb[2]}, 0.7)`;
        setDynamicCardStyle({
          backgroundImage: `radial-gradient(circle at center, ${color1Rgba} 0%, ${color2Rgba} 100%)`,
          color: colorResult1.isDark ? 'white' : 'black',
          textShadow: colorResult1.isDark ? '0 0 3px rgba(0,0,0,0.7), 0 0 5px rgba(0,0,0,0.5)' : '0 0 3px rgba(255,255,255,0.8), 0 0 5px rgba(255,255,255,0.6)',
        });
      })
      .catch(() => setDynamicCardStyle(null));
    return () => { fac.destroy(); };
  }, [artworkUrl, widget.id, artworkError, widget.artworkBackgroundEnabled, widget.transparentBackground, widget.mediaGlassEnabled, style]);

  const callMediaPlayerService = (service: string, serviceData?: Record<string, any>) => {
    if (!entity || isEditing) return;
    callService(widget.haConnectionId || null, 'media_player', service, serviceData, { entity_id: entity.id })
      .catch(err => console.error(`Error calling ${service}:`, err));
  };

  const handlePlayPause = () => {
    if (!entity) return;
    const sf = entity.attributes?.supported_features || 0;
    if (entity.state === 'playing' && (sf & SUPPORT_PAUSE)) callMediaPlayerService('media_pause');
    else if ((entity.state === 'paused' || entity.state === 'idle' || entity.state === 'off') && (sf & SUPPORT_PLAY)) callMediaPlayerService('media_play');
    else if (sf & SUPPORT_PLAY) callMediaPlayerService('media_play_pause');
  };
  const handleStop = () => callMediaPlayerService('media_stop');
  const handlePrevious = () => callMediaPlayerService('media_previous_track');
  const handleNext = () => callMediaPlayerService('media_next_track');
  const handleMuteToggle = () => { if (entity) callMediaPlayerService('volume_mute', { is_volume_muted: !entity.attributes?.is_volume_muted }); };
  const handleShuffle = () => { if (entity) callMediaPlayerService('shuffle_set', { shuffle: !entity.attributes?.shuffle }); };
  const handleRepeat = () => {
    if (!entity) return;
    const order: Record<string, string> = { off: 'all', all: 'one', one: 'off' };
    callMediaPlayerService('repeat_set', { repeat: order[entity.attributes?.repeat || 'off'] || 'all' });
  };
  const handleVolumeChange = (value: number[]) => setCurrentVolume(value[0]);
  const handleVolumeChangeCommit = (value: number[]) => { setIsVolumeDragging(false); callMediaPlayerService('volume_set', { volume_level: value[0] / 100 }); };

  if (!widget || typeof widget.id === 'undefined') return null;

  // --- Card background (per style) ---
  const bgEnabled = widget.artworkBackgroundEnabled ?? DEFAULT_ARTWORK_BACKGROUND_ENABLED;
  const glassStyle: React.CSSProperties = {
    backgroundColor: 'rgba(30, 30, 34, 0.35)',
    backdropFilter: 'blur(10px) saturate(130%)',
    WebkitBackdropFilter: 'blur(10px) saturate(130%)',
    border: widget.noBorder ? 'none' : '1px solid rgba(255,255,255,0.14)',
    color: 'hsl(var(--card-foreground))',
    borderRadius: 'inherit',
  };
  let cardStyle: React.CSSProperties = { borderRadius: 'inherit' };
  if (widget.transparentBackground) {
    cardStyle = { backgroundColor: 'transparent', color: 'hsl(var(--foreground))', borderRadius: 'inherit' };
  } else if (widget.mediaGlassEnabled) {
    cardStyle = glassStyle;
  } else if (style === 'classic' && dynamicCardStyle && bgEnabled) {
    cardStyle = { ...dynamicCardStyle, borderRadius: 'inherit' };
  } else {
    cardStyle = glassStyle;
  }
  const onImageBg = style === 'fullbleed' || (!!cardStyle.backgroundImage && bgEnabled && !widget.transparentBackground);

  // --- Shared per-line text style (family / size / weight / colour all honoured) ---
  const cfg = widget as unknown as Record<string, any>;
  const lineStyle = (prefix: string, defaultSize: number): React.CSSProperties => ({
    fontFamily: cfg[`${prefix}FontFamily`] || DEFAULT_MEDIA_FONT_FAMILY,
    fontSize: `${cfg[`${prefix}FontSize`] ?? defaultSize}px`,
    fontWeight: cfg[`${prefix}FontWeight`] || undefined,
    color: cfg[`${prefix}Color`] || undefined,
  });

  const attrs = entity?.attributes || {};
  const media_title = attrs.media_title;
  const media_artist = attrs.media_artist;
  const albumName = attrs.media_album_name || attrs.media_album;
  const playerState = entity?.state;
  const sf = attrs.supported_features || 0;
  const can = {
    play: !!(sf & SUPPORT_PLAY), pause: !!(sf & SUPPORT_PAUSE), stop: !!(sf & SUPPORT_STOP),
    prev: !!(sf & SUPPORT_PREVIOUS_TRACK), next: !!(sf & SUPPORT_NEXT_TRACK),
    mute: !!(sf & SUPPORT_VOLUME_MUTE), volume: !!(sf & SUPPORT_VOLUME_SET),
    shuffle: !!(sf & SUPPORT_SHUFFLE_SET), repeat: !!(sf & SUPPORT_REPEAT_SET), seek: !!(sf & SUPPORT_SEEK),
  };

  // Live elapsed: advance from media_position using media_position_updated_at while playing.
  const duration = typeof attrs.media_duration === 'number' ? attrs.media_duration : 0;
  const basePosition = typeof attrs.media_position === 'number' ? attrs.media_position : 0;
  let elapsed = basePosition;
  if (isPlaying && attrs.media_position_updated_at) {
    const updatedAt = Date.parse(attrs.media_position_updated_at);
    if (!isNaN(updatedAt)) {
      // nowTick keeps this recomputing each second.
      elapsed = basePosition + Math.max(0, (Date.now() - updatedAt) / 1000);
    }
  }
  void nowTick;
  elapsed = duration > 0 ? Math.min(elapsed, duration) : elapsed;
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (elapsed / duration) * 100)) : 0;

  const showControls = widget.showControls ?? DEFAULT_SHOW_CONTROLS;
  const showProgress = (widget.showProgressBar ?? DEFAULT_SHOW_PROGRESS_BAR) && duration > 0;
  const showVolume = widget.showVolumeControl ?? DEFAULT_SHOW_VOLUME_CONTROL;
  // Controls-only mode: hide artwork and/or track text entirely.
  const showArt = widget.showMediaArtwork ?? true;
  const showInfo = widget.showMediaInfo ?? true;
  const artworkSize = widget.artworkSize || DEFAULT_ARTWORK_SIZE_PX;

  const seekTo = (fraction: number) => {
    if (!can.seek || duration <= 0) return;
    callMediaPlayerService('media_seek', { seek_position: Math.round(Math.max(0, Math.min(1, fraction)) * duration) });
  };

  // --- Reusable UI pieces ---
  const artImg = (className: string, sizePx?: number) => !showArt ? null : (
    artworkUrl && !artworkError ? (
      <img
        src={artworkSrc || undefined}
        alt={media_title || 'Album art'}
        className={cn('object-cover', className)}
        style={sizePx ? { width: sizePx, height: sizePx } : undefined}
        onError={handleArtworkLoadError}
        crossOrigin="anonymous"
      />
    ) : (
      <div className={cn('bg-black/20 flex items-center justify-center text-current/60', className)} style={sizePx ? { width: sizePx, height: sizePx } : undefined}>
        <Music className="w-1/2 h-1/2 opacity-50" />
      </div>
    )
  );

  const iconBtnClass = 'inline-flex items-center justify-center rounded-full disabled:opacity-40 transition-colors hover:bg-white/10';
  const transport = (opts?: { size?: 'sm' | 'md' | 'lg'; showShuffleRepeat?: boolean }) => {
    const s = opts?.size || 'md';
    const main = s === 'lg' ? 'h-11 w-11' : s === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
    const side = s === 'lg' ? 'h-9 w-9' : s === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
    const mainIcon = s === 'lg' ? 26 : s === 'sm' ? 18 : 22;
    const sideIcon = s === 'lg' ? 20 : s === 'sm' ? 15 : 18;
    return (
      <div className="flex items-center justify-center gap-1.5">
        {opts?.showShuffleRepeat && can.shuffle && (
          <button className={cn(iconBtnClass, side, attrs.shuffle && 'text-primary')} onClick={handleShuffle} disabled={isEditing || isDimmed} title="Shuffle"><Shuffle size={sideIcon} /></button>
        )}
        {can.prev && <button className={cn(iconBtnClass, side)} onClick={handlePrevious} disabled={isEditing || isDimmed} title="Previous"><SkipBack size={sideIcon} /></button>}
        {can.play && playerState !== 'playing' && <button className={cn(iconBtnClass, main)} onClick={handlePlayPause} disabled={isEditing || isDimmed} title="Play"><Play size={mainIcon} /></button>}
        {can.pause && playerState === 'playing' && <button className={cn(iconBtnClass, main)} onClick={handlePlayPause} disabled={isEditing || isDimmed} title="Pause"><Pause size={mainIcon} /></button>}
        {can.stop && !(can.play && can.pause && playerState === 'playing') && (
          <button className={cn(iconBtnClass, main)} onClick={handleStop} disabled={isEditing || isDimmed} title="Stop"><StopIcon size={mainIcon} /></button>
        )}
        {can.next && <button className={cn(iconBtnClass, side)} onClick={handleNext} disabled={isEditing || isDimmed} title="Next"><SkipForward size={sideIcon} /></button>}
        {opts?.showShuffleRepeat && can.repeat && (
          <button className={cn(iconBtnClass, side, attrs.repeat && attrs.repeat !== 'off' && 'text-primary')} onClick={handleRepeat} disabled={isEditing || isDimmed} title={`Repeat: ${attrs.repeat || 'off'}`}><Repeat size={sideIcon} /></button>
        )}
      </div>
    );
  };

  const progressBar = (
    <div className="w-full">
      <div
        className={cn('relative w-full h-1.5 rounded-full overflow-hidden', can.seek && !isEditing && 'cursor-pointer')}
        style={{ backgroundColor: onImageBg ? 'rgba(255,255,255,0.25)' : 'hsl(var(--secondary))' }}
        onClick={(e) => { if (!isEditing) { const r = e.currentTarget.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width); } }}
      >
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${progressPct}%`, backgroundColor: onImageBg ? 'rgba(255,255,255,0.85)' : 'hsl(var(--primary))' }} />
      </div>
      <div className="flex justify-between text-[11px] opacity-80 mt-1 tabular-nums">
        <span>{formatTime(elapsed)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );

  const waveform = (() => {
    const bars = waveformHeights(48, (media_title || '').length * 7 + 3);
    const playedIdx = Math.floor((progressPct / 100) * bars.length);
    return (
      <div className="w-full">
        <div
          className={cn('flex items-end gap-[2px] h-9', can.seek && !isEditing && 'cursor-pointer')}
          onClick={(e) => { if (!isEditing) { const r = e.currentTarget.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width); } }}
        >
          {bars.map((h, i) => (
            <div key={i} className="flex-1 rounded-full" style={{
              height: `${h * 100}%`,
              backgroundColor: i <= playedIdx
                ? (onImageBg ? 'rgba(255,255,255,0.9)' : 'hsl(var(--primary))')
                : (onImageBg ? 'rgba(255,255,255,0.28)' : 'hsl(var(--muted-foreground) / 0.4)'),
            }} />
          ))}
        </div>
        <div className="flex justify-between text-[11px] opacity-80 mt-1 tabular-nums">
          <span>{formatTime(elapsed)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    );
  })();

  const volumeRow = (showVolume && (can.volume || can.mute)) ? (
    <div className="flex items-center gap-2 w-full">
      {can.mute && (
        <button className={cn(iconBtnClass, 'h-7 w-7')} onClick={handleMuteToggle} disabled={isEditing || isDimmed} title="Mute">
          {attrs.is_volume_muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      )}
      {can.volume && (
        <ShadcnSlider value={[currentVolume]} onValueChange={handleVolumeChange} onPointerDown={() => setIsVolumeDragging(true)} onValueCommit={handleVolumeChangeCommit} max={100} step={1} className={cn('flex-grow', (isEditing || isDimmed) && 'opacity-50')} disabled={isEditing || isDimmed} />
      )}
    </div>
  ) : null;

  // --- Empty / no-entity state ---
  const renderContent = () => {
    if (!entity) {
      return (
        <div className={cn('w-full h-full flex flex-col items-center justify-center', isDimmed && 'opacity-50')}>
          <SpeakerIcon className="w-1/3 h-1/3 opacity-50 mb-2" />
          <p className="text-sm text-center">{isEditing ? (widget.entityId ? 'Entity not found' : 'Select Media Player') : 'No Media Player'}</p>
        </div>
      );
    }

    const titleEl = showInfo ? <p className="font-semibold truncate" title={media_title} style={lineStyle('mediaTitle', DEFAULT_MEDIA_TITLE_FONT_SIZE_PX)}>{media_title || 'Unknown Title'}</p> : null;
    const artistEl = showInfo ? <p className="opacity-80 truncate" title={media_artist} style={lineStyle('mediaArtist', DEFAULT_MEDIA_ARTIST_FONT_SIZE_PX)}>{media_artist || 'Unknown Artist'}</p> : null;
    const albumEl = showInfo && albumName ? <p className="opacity-70 truncate" title={albumName} style={lineStyle('mediaAlbum', DEFAULT_MEDIA_ALBUM_FONT_SIZE_PX)}>{albumName}</p> : null;
    const stateEl = showInfo ? (
      <p className="uppercase font-medium mt-0.5" style={{ ...lineStyle('mediaState', DEFAULT_MEDIA_STATE_FONT_SIZE_PX), color: cfg.mediaStateColor || (onImageBg ? 'inherit' : 'hsl(var(--accent))') }}>
        {playerState || 'Unknown'}
        {pairSource && <span className="ml-1.5 opacity-60 normal-case font-normal">· {pairSource === 'ma' ? 'Music Assistant' : 'native'}</span>}
      </p>
    ) : null;

    // ---- CONTROLS-ONLY STRIP ----
    // With artwork AND track info hidden, skip the style layouts entirely: no
    // header row, minimal padding — the widget shrinks to a ~50px transport
    // bar (progress/volume stack in if enabled and there's room).
    if (!showArt && !showInfo) {
      const compact = widget.height < 70;
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-2 py-1">
          {showProgress && <div className="w-full flex-shrink-0">{progressBar}</div>}
          {showControls && transport({ size: compact ? 'sm' : 'md', showShuffleRepeat: !compact })}
          {volumeRow && <div className="w-full flex-shrink-0">{volumeRow}</div>}
        </div>
      );
    }

    // ---- SPINNING RECORD ----
    if (style === 'spinning') {
      const disc = Math.min(artworkSize * 1.4, 160);
      return (
        <div className="w-full h-full flex items-center gap-4 p-4">
          {showArt && (
            <div className="relative flex-shrink-0" style={{ width: disc, height: disc }}>
              <div className={cn('w-full h-full rounded-full overflow-hidden shadow-lg ring-1 ring-black/10', isPlaying && 'animate-spin-continuous')} style={{ ['--animation-rotation-speed' as any]: '6s' }}>
                {artImg('w-full h-full rounded-full')}
              </div>
              {/* record spindle */}
              <div className="absolute inset-0 m-auto rounded-full bg-background/90 ring-1 ring-black/20" style={{ width: disc * 0.12, height: disc * 0.12 }} />
            </div>
          )}
          <div className="flex flex-col min-w-0 flex-grow gap-0.5">
            {titleEl}{artistEl}{stateEl}
            {showProgress && <div className="mt-2">{progressBar}</div>}
            {showControls && <div className="mt-2">{transport({ size: 'md' })}</div>}
          </div>
        </div>
      );
    }

    // ---- WAVEFORM ----
    if (style === 'waveform') {
      return (
        <div className="w-full h-full flex flex-col p-4 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {artImg('rounded-lg flex-shrink-0 shadow', artworkSize)}
            <div className="min-w-0 flex-grow">{titleEl}{artistEl}</div>
          </div>
          {showProgress && waveform}
          {showControls && <div className="mt-auto">{transport({ size: 'md', showShuffleRepeat: true })}</div>}
          {volumeRow}
        </div>
      );
    }

    // ---- FULL-BLEED ART ----
    if (style === 'fullbleed') {
      return (
        <div className="relative w-full h-full">
          {showArt && artworkUrl && !artworkError ? (
            <img src={artworkSrc || undefined} alt="" className="absolute inset-0 w-full h-full object-cover" onError={handleArtworkLoadError} crossOrigin="anonymous" />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-zinc-700 to-zinc-900" />
          )}
          {/* readability scrim + optional glass */}
          <div className="absolute inset-0" style={widget.mediaGlassEnabled
            ? { backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)', background: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.25) 55%, rgba(0,0,0,0.35) 100%)' }
            : { background: 'linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.1) 55%, rgba(0,0,0,0.35) 100%)' }} />
          <div className="absolute inset-x-0 bottom-0 p-4 flex flex-col gap-1 text-white" style={{ textShadow: '0 1px 4px rgba(0,0,0,0.6)' }}>
            {titleEl}{artistEl}{albumEl}
            {showProgress && <div className="mt-2">{progressBar}</div>}
            {showControls && <div className="mt-2">{transport({ size: 'md', showShuffleRepeat: true })}</div>}
          </div>
        </div>
      );
    }

    // ---- CLASSIC ----
    return (
      <div className="w-full h-full flex flex-col">
        <div className="flex flex-shrink-0 items-stretch">
          {artImg('flex-shrink-0', artworkSize)}
          <div className="flex flex-col justify-center overflow-hidden flex-grow p-3 pr-2">
            {titleEl}{artistEl}{albumEl}{stateEl}
          </div>
        </div>
        <div className="flex-grow flex flex-col justify-between p-3 pt-2">
          {showProgress && <div className="mb-2 flex-shrink-0">{progressBar}</div>}
          {showControls && <div className="my-1 flex-shrink-0">{transport({ size: 'md' })}</div>}
          {volumeRow && <div className="mt-auto pt-1 flex-shrink-0">{volumeRow}</div>}
        </div>
        {isEditing && !isDimmed && <p className="text-xs opacity-80 text-center px-3 pb-2 flex-shrink-0">Controls are interactive in Live mode.</p>}
      </div>
    );
  };

  const widgetContainerStyles: React.CSSProperties = {
    left: `${widget.x}px`, top: `${widget.y}px`, width: `${widget.width}px`, height: `${widget.height}px`,
    // Controls-only widgets are meant to be tiny strips — don't force the
    // 150px edit-mode preview height on them.
    minHeight: isEditing && (showArt || showInfo) ? `${MIN_PREVIEW_HEIGHT_EDIT_MODE}px` : undefined,
    transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
  };

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className={cn(
        'absolute group/widget',
        widget.noBorder ? 'border-transparent' : (isEditing && !isDimmed ? 'border-dashed border-primary' : 'border-transparent')
      )}
      style={widgetContainerStyles}
    >
      <div className={cn('relative w-full h-full overflow-hidden rounded-lg', isDimmed && 'opacity-50')} style={cardStyle}>
        {renderContent()}
      </div>
      {isEditing && !isDimmed && (<div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget"><GripVertical size={14} /></div>)}
    </div>
  );
};
