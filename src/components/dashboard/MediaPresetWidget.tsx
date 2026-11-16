

'use client';

import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import type { WidgetConfig, MediaPreset, MediaPresetButtonConfig } from '@/types/dashboard';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useEntityStore } from '@/stores/entityStore';
import { useHomeAssistant } from '@/hooks/useHomeAssistant';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { resolveMediaRef } from '@/lib/mediaDevicePairs';
import { useAuth } from '@/contexts/AuthContext';
import { GripVertical, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DEFAULT_ANIMATION_TYPE, DEFAULT_ANIMATION_DURATION, DEFAULT_ROTATION_SPEED } from './widget-properties/properties-constants';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/firebase';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  updateDoc,
  getDocs,
  where,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { v4 as uuidv4 } from 'uuid';

interface MediaPresetWidgetProps {
  widget: WidgetConfig;
  isEditing: boolean;
  isDimmed?: boolean;
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void;
}

const PRESET_HOLD_DURATION = 3000;
const SONOS_PREFIXES = ['aac://', 'hls-radio://', 'x-rincon-mp3radio://'];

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

const getFullArtworkUrl = (entityPicturePath: string | undefined, effectiveHttpHaBaseUrl: string | null): string | null => {
  if (!entityPicturePath) return null;
  if (entityPicturePath.startsWith('http://') || entityPicturePath.startsWith('https://')) return entityPicturePath;
  if (effectiveHttpHaBaseUrl && entityPicturePath.startsWith('/')) return `${effectiveHttpHaBaseUrl}${entityPicturePath}`;
  return null;
};

const stripSonosPrefix = (url: string): string => {
  for (const prefix of SONOS_PREFIXES) {
    if (url.startsWith(prefix)) {
      return url.substring(prefix.length);
    }
  }
  return url;
};

export const MediaPresetWidget: React.FC<MediaPresetWidgetProps> = ({ widget, isEditing, onMouseDown }) => {
  const { entitiesByConnection } = useEntityStore();
  const { activeConnectionDetails, definedHaConfigs, actions: haActions } = useHomeAssistant();
  const { callServiceOnInstance } = haActions;
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const { updateWidget } = useDashboardStore();

  const [presets, setPresets] = useState<MediaPreset[]>([]);
  const [isLoadingPresets, setIsLoadingPresets] = useState(true);
  const [editingPresetNames, setEditingPresetNames] = useState<Record<string, string>>({});
  const [editingArtworkUrls, setEditingArtworkUrls] = useState<Record<string, string>>({});
  const holdTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [isHolding, setIsHolding] = useState<number | null>(null);

  useEffect(() => {
    if (!currentUser) { setIsLoadingPresets(false); return; }
    try {
      const presetsColRef = collection(db, 'users', currentUser.uid, 'mediaPresets');
      const q = query(presetsColRef, orderBy('createdAt', 'desc'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedPresets = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as MediaPreset));
        setPresets(fetchedPresets);
        setIsLoadingPresets(false);
      }, () => setIsLoadingPresets(false));
      return () => unsubscribe();
    } catch {
      // No Firestore here (HA panel / offline) — the embedded preset copies in
      // buttonConfigs carry everything needed to play.
      setIsLoadingPresets(false);
      return;
    }
  }, [currentUser]);

  // Resolve a button's preset: live library first, embedded copy as fallback.
  const resolvePreset = (bc?: { presetId?: string; preset?: any }): MediaPreset | null => {
    if (!bc?.presetId && !bc?.preset) return null;
    const lib = bc.presetId ? presets.find(p => p.id === bc.presetId) : undefined;
    if (lib) return lib;
    return bc.preset ? ({ id: bc.presetId || 'embedded', createdAt: null as any, ...bc.preset } as MediaPreset) : null;
  };

  // Auto-heal: while the live library is available (web app), keep each
  // button's embedded copy in sync so panels/offline always have fresh data.
  useEffect(() => {
    if (isLoadingPresets || presets.length === 0) return;
    const configs = widget.buttonConfigs || [];
    let changed = false;
    const next = configs.map(bc => {
      if (!bc?.presetId) return bc;
      const lib = presets.find(p => p.id === bc.presetId);
      if (!lib) return bc;
      const snapshot = {
        name: lib.name,
        media_content_id: lib.media_content_id,
        media_content_type: lib.media_content_type,
        media_title: lib.media_title ?? null,
        media_artist: lib.media_artist ?? null,
        media_album_name: lib.media_album_name ?? null,
        entity_picture: lib.entity_picture ?? null,
      };
      if (JSON.stringify(bc.preset ?? null) === JSON.stringify(snapshot)) return bc;
      changed = true;
      return { ...bc, preset: snapshot };
    });
    if (changed) updateWidget(widget.id, { buttonConfigs: next });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presets, isLoadingPresets, widget.buttonConfigs, widget.id]);

  const mediaPairs = useMediaPairsStore(s => s.pairs);
  const { entity, httpHaBaseUrl, maTargetId } = useMemo(() => {
    const connId = widget.haConnectionId || activeConnectionDetails?.id;
    const config = connId ? definedHaConfigs.find(c => c.id === connId) : (definedHaConfigs.find(c => c.isPrimary) || definedHaConfigs[0]);
    const baseUrl = getHttpBaseUrl(config?.url);
    const entities = connId ? (entitiesByConnection.get(connId) || {}) : {};
    // A `pair:<id>` virtual device resolves to its active entity; presets then
    // play to the live speaker (idle pairs prefer the Music Assistant side).
    const ent = resolveMediaRef(widget.entityId, entities, mediaPairs)?.entity ?? null;
    // For a virtual device we know the Music Assistant side explicitly — MA
    // favorites must play there (an idle MA player doesn't advertise its MA
    // attributes, so we can't sniff for them). Falls back to the entity itself.
    const ref = widget.entityId;
    const pair = ref && ref.startsWith('pair:') ? mediaPairs.find(p => p.id === ref.slice(5)) : undefined;
    return { entity: ent, httpHaBaseUrl: baseUrl, maTargetId: pair?.maEntityId ?? null };
  }, [widget.haConnectionId, widget.entityId, activeConnectionDetails, definedHaConfigs, entitiesByConnection, mediaPairs]);

  const currentMediaContentId = entity?.attributes?.media_content_id;

  const handlePointerDown = (buttonIndex: number) => {
    if (isEditing) return;
    setIsHolding(buttonIndex);
    holdTimeoutRef.current = setTimeout(() => {
      savePreset(buttonIndex);
      setIsHolding(null);
    }, PRESET_HOLD_DURATION);
  };

  const handlePointerUp = (buttonIndex: number) => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (isHolding !== null) {
      playPreset(buttonIndex);
    }
    setIsHolding(null);
  };

  const savePreset = async (buttonIndex: number) => {
    if (!currentUser || !entity || !entity.attributes) {
      toast({ title: "Error", description: "Cannot save preset. Player or user not available.", variant: "destructive" });
      return;
    }

    const { media_content_id, media_content_type, media_title, media_artist, media_album_name, entity_picture } = entity.attributes;

    if (!media_content_id || !media_content_type) {
      toast({ title: "Cannot Save", description: "Current media does not have savable content info.", variant: "destructive" });
      return;
    }

    const presetName = media_title || `Preset ${new Date().toLocaleString()}`;

    // If saving from a sonos player, we keep the prefix. Otherwise, we strip it.
    const urlToSave = (widget.mediaPlayerType === 'sonos')
      ? media_content_id
      : stripSonosPrefix(media_content_id);

    const presetData = {
      name: presetName,
      media_content_id: urlToSave,
      media_content_type,
      media_title: media_title || null,
      media_artist: media_artist || null,
      media_album_name: media_album_name || null,
      entity_picture: entity_picture || null,
    };

    try {
      const presetsColRef = collection(db, 'users', currentUser.uid, 'mediaPresets');
      // Check if a preset with this exact media_content_id already exists to avoid duplicates
      const q = where("media_content_id", "==", urlToSave);
      const existingSnapshot = await getDocs(query(presetsColRef, q));

      let savedPresetId: string;

      if (!existingSnapshot.empty) {
        // Update existing preset if found
        const existingDoc = existingSnapshot.docs[0];
        savedPresetId = existingDoc.id;
        const presetDocRef = doc(db, 'users', currentUser.uid, 'mediaPresets', savedPresetId);
        await updateDoc(presetDocRef, { ...presetData, updatedAt: serverTimestamp() });
        toast({ title: "Preset Updated!", description: `"${presetName}" has been updated.` });
      } else {
        // Create new preset if not found
        savedPresetId = uuidv4();
        const presetDocRef = doc(db, 'users', currentUser.uid, 'mediaPresets', savedPresetId);
        await setDoc(presetDocRef, { id: savedPresetId, ...presetData, createdAt: serverTimestamp() });
        toast({ title: "Preset Saved!", description: `"${presetName}" has been saved.` });
      }

      // Assign the (new or existing) preset ID to the button
      const newButtonConfigs = [...(widget.buttonConfigs || [])];
      while (newButtonConfigs.length <= buttonIndex) {
        newButtonConfigs.push({});
      }
      newButtonConfigs[buttonIndex] = { ...newButtonConfigs[buttonIndex], presetId: savedPresetId, preset: presetData };
      updateWidget(widget.id, { buttonConfigs: newButtonConfigs });
      toast({ title: "Preset Assigned", description: `Assigned "${presetName}" to button ${buttonIndex + 1}.` });

    } catch (error) {
      console.error("Error saving/updating preset:", error);
      toast({ title: "Error", description: `Failed to save preset: ${(error as Error).message}`, variant: "destructive" });
    }
  };

  const playPreset = async (buttonIndex: number) => {
    const buttonConfig = widget.buttonConfigs?.[buttonIndex];
    // A virtual device may have no live entity yet (idle/unavailable) but still
    // has a known MA target we can start playback on.
    if (!entity && !maTargetId) return;

    const presetToPlay = resolvePreset(buttonConfig);
    if (!presetToPlay) return;

    let urlToPlay = presetToPlay.media_content_id;

    // Music Assistant favorites use library:// / provider:// URIs — these only
    // resolve through Music Assistant, and only on a player that MA actually
    // controls. Non-MA players raise a confusing "not implemented" error, so
    // detect MA-ness up front and guide the user instead.
    if (/^(library|spotify|tidal|qobuz|deezer|ytmusic|apple_music|builtin|filesystem_local|filesystem_smb|plex|jellyfin|radiobrowser|tunein):\/\//i.test(urlToPlay)) {
      // Prefer a virtual device's known MA side; otherwise sniff the selected
      // entity's attributes for MA-ness.
      const a = entity?.attributes || {};
      const entityIsMa = a.active_queue !== undefined || a.mass_player_id !== undefined || a.mass_player_type !== undefined;
      const maTarget = maTargetId || (entityIsMa ? entity?.id : null);
      if (!maTarget) {
        toast({
          title: 'Music Assistant player needed',
          description: `"${presetToPlay.name}" is a Music Assistant favorite. Point this widget at a Music Assistant player (often named with a "2"/"3" suffix) or a virtual device that includes one.`,
          variant: 'destructive',
        });
        return;
      }
      callServiceOnInstance(
        widget.haConnectionId || null,
        'music_assistant',
        'play_media',
        { media_id: urlToPlay, media_type: presetToPlay.media_content_type },
        { entity_id: maTarget }
      );
      return;
    }

    const isSonosPlayer = widget.mediaPlayerType === 'sonos';
    // For non-Sonos players, strip any prefix. For Sonos, play as is.
    if (!isSonosPlayer) {
      urlToPlay = stripSonosPrefix(urlToPlay);
    }

    const mediaTarget = entity?.id || maTargetId;
    if (!mediaTarget) return;
    callServiceOnInstance(
      widget.haConnectionId || null,
      'media_player',
      'play_media',
      { media_content_id: urlToPlay, media_content_type: presetToPlay.media_content_type },
      { entity_id: mediaTarget }
    );
  };

  const numButtons = widget.numButtons || 6;
  const buttonGap = widget.buttonGap ?? 8;
  const buttonHeight = widget.buttonHeight || 50;
  const buttonAlignment = widget.buttonAlignment || 'left';

  // Animation Logic
  const animationType = widget.animationType ?? DEFAULT_ANIMATION_TYPE;
  const animationDuration = widget.animationDuration ?? DEFAULT_ANIMATION_DURATION;
  const animationRotationSpeed = widget.animationRotationSpeed ?? DEFAULT_ROTATION_SPEED;

  const animationClasses = cn(
    animationType === 'fade' && 'animate-fade-in-out',
    animationType === 'rotate' && 'animate-spin-continuous',
    animationType === 'rotate-reverse' && 'animate-spin-continuous-reverse',
    animationType === 'shimmer' && 'animate-shimmer',
    animationType === 'glitch' && 'animate-glitch',
    animationType === 'bass' && 'animate-bass',
    (animationType as string) === 'pulse' && 'animate-pulse',
    (animationType as string) === 'bounce' && 'animate-bounce',
  );

  const animationStyles: React.CSSProperties = {
    '--animation-duration': `${animationDuration}s`,
    '--animation-rotation-speed': `${animationRotationSpeed}s`,
  } as React.CSSProperties & Record<string, string>;

  const alignmentClass = {
    left: 'justify-start',
    center: 'justify-center',
    right: 'justify-end',
  }[buttonAlignment];

  return (
    <div
      onMouseDown={isEditing ? onMouseDown : undefined}
      className="absolute group/widget"
      style={{
        left: widget.x,
        top: widget.y,
        width: widget.width,
        height: widget.height,
        transform: `rotate(${widget.rotation || 0}deg) scaleX(${widget.flipHorizontal ? -1 : 1}) scaleY(${widget.flipVertical ? -1 : 1})`,
      }}
    >
      <div className={cn("w-full h-full", animationClasses)} style={animationStyles}>
        <div
          className={cn(
            "w-full h-full p-2 flex flex-wrap",
            alignmentClass
          )}
          style={{ gap: `${buttonGap}px` }}
        >
          {Array.from({ length: numButtons }).map((_, index) => {
            const buttonConfig = widget.buttonConfigs?.[index];
            const preset = resolvePreset(buttonConfig);

            const showArtwork = buttonConfig?.showArtwork ?? false;
            const showButtonText = buttonConfig?.showButtonText ?? true;
            const artworkUrl = showArtwork ? getFullArtworkUrl(preset?.entity_picture, httpHaBaseUrl) : null;
            const buttonName = showButtonText ? (buttonConfig?.customName || preset?.name || `Button ${index + 1}`) : '';

            const isPlaying = preset?.media_content_id && stripSonosPrefix(preset.media_content_id) === stripSonosPrefix(currentMediaContentId || '');
            const artworkPosition = buttonConfig?.artworkPosition || 'background';
            const isArtworkOnly = showArtwork && !showButtonText;
            const hasSideArtwork = artworkPosition !== 'background' && artworkUrl && !isArtworkOnly;

            const borderRadiusStyle = {
              borderRadius: `${buttonConfig?.borderRadiusTopLeft ?? widget.buttonMasterBorderRadiusTopLeft ?? 6}px ${buttonConfig?.borderRadiusTopRight ?? widget.buttonMasterBorderRadiusTopRight ?? 6}px ${buttonConfig?.borderRadiusBottomRight ?? widget.buttonMasterBorderRadiusBottomRight ?? 6}px ${buttonConfig?.borderRadiusBottomLeft ?? widget.buttonMasterBorderRadiusBottomLeft ?? 6}px`,
            };

            return (
              <div
                key={index}
                className={cn(
                  "flex items-center"
                )}
                style={{
                  height: `${buttonHeight}px`,
                  flexBasis: isArtworkOnly ? `${buttonHeight}px` : `calc(${(100 / (widget.buttonsPerLine || numButtons))}% - ${buttonGap}px)`,
                  maxWidth: widget.buttonMaxWidth ? `${widget.buttonMaxWidth}px` : undefined,
                }}
              >
                <Button
                  onPointerDown={() => handlePointerDown(index)}
                  onPointerUp={() => handlePointerUp(index)}
                  onPointerLeave={() => handlePointerUp(index)}
                  onContextMenu={(e) => e.preventDefault()}
                  className={cn(
                    "relative overflow-hidden text-center flex items-center transition-all h-full w-full",
                    isPlaying && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                    artworkPosition === 'right' && 'flex-row-reverse',
                    artworkPosition !== 'background' && 'justify-start gap-0 p-0'
                  )}
                  style={{
                    backgroundColor: buttonConfig?.backgroundColor || undefined,
                    backgroundImage: artworkPosition === 'background' && artworkUrl ? `url(${artworkUrl})` : 'none',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    fontFamily: buttonConfig?.fontFamily || 'Inter',
                    fontSize: `${buttonConfig?.fontSize || 12}px`,
                    fontWeight: buttonConfig?.fontWeight || '500',
                    color: buttonConfig?.textColor || '#FFFFFF',
                    ...borderRadiusStyle,
                  }}
                >
                  {/* Readability scrim over background artwork — only needed when text sits on top. */}
                  {artworkPosition === 'background' && artworkUrl && showButtonText && (
                    <div className="absolute inset-0 bg-black transition-opacity duration-300 opacity-40 hover:opacity-20" style={borderRadiusStyle} />
                  )}

                  {/* Artwork tile: side strip (left/right), or full-button when artwork-only in a
                      side layout. In 'background' position the button's own CSS background already
                      shows the art — rendering this too doubled the image. */}
                  {artworkUrl && artworkPosition !== 'background' && (
                    <div
                      className={cn(
                        "bg-cover bg-center flex-shrink-0 h-full",
                        isArtworkOnly ? 'w-full' : 'w-12',
                      )}
                      style={{
                        backgroundImage: `url(${artworkUrl})`,
                        borderTopLeftRadius: artworkPosition === 'right' ? 0 : borderRadiusStyle.borderRadius,
                        borderBottomLeftRadius: artworkPosition === 'right' ? 0 : borderRadiusStyle.borderRadius,
                        borderTopRightRadius: artworkPosition === 'left' ? 0 : borderRadiusStyle.borderRadius,
                        borderBottomRightRadius: artworkPosition === 'left' ? 0 : borderRadiusStyle.borderRadius,
                      }}
                    />
                  )}

                  {showButtonText && (
                    <span className={cn(
                      "relative z-10 flex-grow",
                      buttonConfig?.textAlign === 'left' && 'text-left',
                      buttonConfig?.textAlign === 'center' && 'text-center',
                      buttonConfig?.textAlign === 'right' && 'text-right',
                      hasSideArtwork && 'px-2'
                    )}>
                      {buttonName}
                    </span>
                  )}

                  {isHolding === index && (
                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center z-20" style={borderRadiusStyle}>
                      <Download className="h-1/3 w-1/3 text-white animate-pulse" />
                    </div>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      </div>
      {isEditing && (
        <div className="absolute top-1 right-1 p-0.5 text-primary opacity-0 group-hover/widget:opacity-100 z-30 cursor-grab transition-opacity duration-150" title="Drag widget">
          <GripVertical size={14} />
        </div>
      )}
    </div>
  );
};

export default MediaPresetWidget;
