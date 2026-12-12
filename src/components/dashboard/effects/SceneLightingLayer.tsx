'use client';

// Renders a SceneLightingConfig as two pointer-events-none layers over its
// parent: a multiply TINT (darkens and colours what is beneath) and a screen
// KEY LIGHT (a soft glow where the sun is). Used by the three dashboard
// canvases (behind widgets or over everything) and by the Visual Box, clipped
// to the box's shape. Colour and opacity ease over the configured fade, so a
// sun update or a minute tick never steps.

import React, { useEffect, useMemo, useState } from 'react';
import type { DisplayEntity } from '@/types/home-assistant';
import {
  resolveSceneLook, sceneLightIds, combineLights, effectiveSceneConfig, sceneTransitionMs, SCENE_LIGHTING_DEFAULTS,
  type SceneLightingConfig, type SceneLightingOverride, type SceneLook,
} from '@/lib/sceneLighting';
import { entityBrightnessPct, entityIsOn, entityLightColor } from '@/lib/lightColor';

interface SceneLightingLayerProps {
  config?: SceneLightingConfig | null;
  entities: Record<string, DisplayEntity>;
  isEditing?: boolean;
  override?: SceneLightingOverride;
  /** Extra style for the wrapper: clipPath / borderRadius for a shaped box, zIndex for the dashboard. */
  style?: React.CSSProperties;
}

/** Re-render once a minute while the look depends on the clock. */
const useMinuteTick = (active: boolean): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
};

/** The look a config resolves to right now, re-resolved on the minute while it depends on the clock. */
export function useSceneLook(
  baseConfig: SceneLightingConfig | null | undefined,
  entities: Record<string, DisplayEntity>,
  isEditing = false,
  override?: SceneLightingOverride,
): SceneLook | null {
  // A conditional override may turn lighting on, adjust it or replace it: read
  // the entities the effective config names, not the widget's own.
  const config = useMemo(() => effectiveSceneConfig(baseConfig, override), [baseConfig, override]);
  const source = config?.source ?? SCENE_LIGHTING_DEFAULTS.source;
  const enabled = !!config?.enabled;
  // The sun source also uses the clock until sun.sun arrives.
  const now = useMinuteTick(enabled && (source === 'time' || source === 'sun'));

  const sunEntity = enabled && source === 'sun' ? entities[config?.sunEntityId || SCENE_LIGHTING_DEFAULTS.sunEntityId] : undefined;
  const boundEntity = enabled && config?.entityId && source === 'entity' ? entities[config.entityId] : undefined;
  // The light source's own light and any room lights: re-read when any of them updates.
  const lightIds = enabled ? sceneLightIds(config) : [];
  const lightEntities = lightIds.map(id => entities[id]);
  const lightKey = lightIds.map((id, i) => { const e = lightEntities[i]; return e ? `${id}:${e.state}:${e.last_updated ?? ''}` : `${id}:-`; }).join('|');

  const look: SceneLook | null = useMemo(() => {
    if (!enabled || !config) return null;
    const light = lightIds.length > 0
      ? combineLights(lightEntities.map(e => ({ on: !!e && entityIsOn(e), color: entityLightColor(e), brightnessPct: entityBrightnessPct(e) })))
      : undefined;
    const scoped: Record<string, DisplayEntity> = {};
    if (sunEntity) scoped[config.sunEntityId || SCENE_LIGHTING_DEFAULTS.sunEntityId] = sunEntity;
    if (boundEntity && config.entityId) scoped[config.entityId] = boundEntity;
    return resolveSceneLook(config, scoped, { now, isEditing, light });
    // Only the entities this layer reads should re-resolve it (lightKey stands for the lights).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, config, source, sunEntity, boundEntity, lightKey, now, isEditing]);
  return look;
}

export const SceneLightingLayer: React.FC<SceneLightingLayerProps> = ({ config, entities, isEditing = false, override, style }) => {
  const look = useSceneLook(config, entities, isEditing, override);
  if (!look) return null;
  const ms = sceneTransitionMs(config, override);
  const transition = `background-color ${ms}ms ease, opacity ${ms}ms ease`;

  return (
    <div
      aria-hidden
      data-scene-lighting=""
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', ...style }}
    >
      <div
        style={{
          position: 'absolute', inset: 0,
          backgroundColor: look.tintColor,
          opacity: look.tintOpacity,
          mixBlendMode: 'multiply',
          transition,
        }}
      />
      {look.keyOpacity > 0 && (
        <div
          style={{
            position: 'absolute', inset: 0,
            backgroundImage: `radial-gradient(circle at ${look.keyX * 100}% ${look.keyY * 100}%, ${look.keyColor} 0%, rgba(0,0,0,0) ${look.keyRadius}%)`,
            opacity: look.keyOpacity,
            mixBlendMode: 'screen',
            transition,
          }}
        />
      )}
    </div>
  );
};

export default SceneLightingLayer;

/**
 * The dashboard-level lighting, one line per canvas: renders only when the
 * dashboard's config is enabled AND placed where this call sits. 'behind'
 * goes right after the background effect (z 0, before the widgets); 'over'
 * goes after the widgets at the configured layer height (35 while editing,
 * under the editor's own z-40 selection chrome).
 */
export const DashboardSceneLighting: React.FC<{
  config?: SceneLightingConfig | null;
  entities: Record<string, DisplayEntity>;
  isEditing?: boolean;
  placement: 'behind' | 'over';
}> = ({ config, entities, isEditing = false, placement }) => {
  if (!config?.enabled) return null;
  if ((config.placement ?? SCENE_LIGHTING_DEFAULTS.placement) !== placement) return null;
  const zIndex = placement === 'behind' ? 0 : (isEditing ? 35 : (config.overZIndex ?? SCENE_LIGHTING_DEFAULTS.overZIndex));
  return <SceneLightingLayer config={config} entities={entities} isEditing={isEditing} style={{ zIndex }} />;
};
