'use client';

// View-only canvas for the HA panel. Mirrors KioskCanvas but adds a
// per-widget error boundary (one broken widget must not blank the panel) and
// scale-to-fit for fixed-size dashboards. Widgets render through the SHARED
// WidgetRenderer — the same engine as the Dashable editor.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardConfig, WidgetConfig } from '@/types/dashboard';
import { useDashboardPagesStore } from '@/stores/dashboardPagesStore';
import { useMediaPairsStore } from '@/stores/mediaPairsStore';
import { VirtualDeviceEntitySync } from '@/components/dashboard/VirtualDeviceEntitySync';
import { CollectionEntitySync } from '@/components/dashboard/CollectionEntitySync';
import { WidgetRenderer } from '@/components/dashboard/WidgetRenderer';
import { ConditionalVisibilityManager } from '@/components/dashboard/ConditionalVisibilityManager';
import { ConditionalNavManager } from '@/components/dashboard/ConditionalNavManager';
import { useEntityStore } from '@/stores/entityStore';
import { VIEWER_CONNECTION_ID } from './hassAdapter';
import { BackgroundEffectLayer } from '@/components/dashboard/effects/BackgroundEffectLayer';
import { DashboardSceneLighting } from '@/components/dashboard/effects/SceneLightingLayer';
import { resolveBackgroundEffect } from '@/lib/resolveBackgroundEffect';

const NOOP = () => {};
const NOOP_ANY = (..._args: any[]) => {};
const EMPTY_SET = new Set<string>();

class WidgetErrorBoundary extends React.Component<{ widget: WidgetConfig; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn(`[dashable-viewer] Widget ${this.props.widget.type} (${this.props.widget.id}) crashed:`, err); }
  render() {
    if (!this.state.failed) return this.props.children;
    const w = this.props.widget;
    return (
      <div style={{ position: 'absolute', left: w.x, top: w.y, width: w.width, height: w.height, border: '1px dashed rgba(255,120,120,0.5)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,150,150,0.8)', fontSize: 11, padding: 4, textAlign: 'center' }}>
        {w.type} unavailable in HA viewer
      </div>
    );
  }
}

interface ViewerCanvasProps {
  dashboardConfig: DashboardConfig;
  callService: (connectionId: string | null, domain: string, service: string, serviceData?: Record<string, any>, target?: any) => Promise<any>;
  haBaseUrl: string | null;
  /** Handle widget navigation (e.g. buttons that switch to another dashboard). */
  onNavigate?: (href: string) => void;
}

export const ViewerCanvas: React.FC<ViewerCanvasProps> = ({ dashboardConfig, callService, haBaseUrl, onNavigate }) => {
  const { width, height, widgets, dashboardBackgroundColor } = dashboardConfig;
  // When an animated background effect is active, the canvas and its letterbox
  // must be transparent so the effect (rendered behind, panel-wide) shows.
  const hasEffect = !!(dashboardConfig.enableFloatingDotsEffect || dashboardConfig.enableModernGradientEffect || dashboardConfig.enableAnimatedGradientEffect);
  const canvasBg = hasEffect ? 'transparent' : (dashboardBackgroundColor || 'hsl(var(--background))');

  const entitiesByConnection = useEntityStore(s => s.entitiesByConnection);
  const entities = entitiesByConnection.get(VIEWER_CONNECTION_ID) || {};

  const topLevel = useMemo(() => widgets.filter(w => !w.groupId), [widgets]);

  // Horizontal pages: the canvas is a strip of pageCount screens; the viewport
  // (page-sized) clips it and go-to-page actions snap between pages.
  const pageCount = width != null && height != null ? Math.max(1, dashboardConfig.pageCount ?? 1) : 1;
  const currentPage = useDashboardPagesStore(s => s.currentPage);
  const configurePages = useDashboardPagesStore(s => s.configure);
  useEffect(() => { configurePages(pageCount); }, [pageCount, configurePages]);
  const configurePairs = useMediaPairsStore(s => s.configurePairs);
  useEffect(() => { configurePairs(dashboardConfig.mediaDevicePairs); }, [dashboardConfig.mediaDevicePairs, configurePairs]);
  useEffect(() => () => { useDashboardPagesStore.getState().reset(); }, [dashboardConfig.id]);

  // Scale fixed-size dashboards to fit the panel viewport.
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const isFixed = width != null && height != null;
  useEffect(() => {
    if (!isFixed || !hostRef.current) return;
    const el = hostRef.current;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && width && height) {
        setScale(Math.min(rect.width / width, rect.height / height));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFixed, width, height]);

  const canvas = (
    <div
      className="dashboard-canvas"
      style={{
        position: 'relative',
        width: isFixed ? `${width}px` : '100%',
        height: isFixed ? `${height}px` : '100%',
        backgroundColor: canvasBg,
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {/* Animated background effect: inside the canvas, above the solid
          background colour, behind every widget. */}
      <VirtualDeviceEntitySync />
      <CollectionEntitySync widgets={widgets} />
      <BackgroundEffectLayer config={resolveBackgroundEffect(dashboardConfig, entities)} uid="dashbg" />
      <DashboardSceneLighting config={dashboardConfig.sceneLighting} entities={entities} placement="behind" />
      {/* Headless: computes dashboard-level hide/transparency overrides into
          the store, which WidgetRenderer reads. Without it, only widget-level
          conditions work (not "hide everything except X"). */}
      <ConditionalVisibilityManager dashboardConfig={dashboardConfig} />
      {/* Conditional navigation: dashboard switches route through the panel's
          own onNavigate; page-target rules snap the springboard in place. */}
      <ConditionalNavManager dashboardConfig={dashboardConfig} routeDashboardId={dashboardConfig.id} onNavigate={onNavigate} />
      {(() => {
        const widgetLayer = topLevel.map(widget => (
          <WidgetErrorBoundary key={widget.id} widget={widget}>
            <WidgetRenderer
              widget={widget}
              isEditing={false}
              isDimmed={false}
              onMouseDown={NOOP}
              entities={entities}
              haBaseUrlProp={haBaseUrl}
              callService={callService}
              onInitiateNavigation={onNavigate || NOOP}
              onUpdateWidgetConfig={NOOP_ANY}
              allWidgets={widgets}
              onResizeGroupAndChildren={NOOP_ANY}
              onMouseDownOnWidget={NOOP_ANY}
              toggleWidgetVisibility={NOOP}
              reorderWidgets={NOOP_ANY}
              hiddenWidgetIds={EMPTY_SET}
            />
          </WidgetErrorBoundary>
        ));
        if (pageCount > 1 && width != null) {
          // Springboard strip: all pages stay mounted (camera streams keep
          // playing); go-to-page actions slide the strip.
          return (
            <div style={{
              position: 'absolute', top: 0, left: 0,
              width: `${width * pageCount}px`, height: '100%',
              transform: `translateX(${-currentPage * width}px)`,
              transition: 'transform 500ms cubic-bezier(0.34, 1.56, 0.64, 1)',
            }}>
              {widgetLayer}
            </div>
          );
        }
        return widgetLayer;
      })()}
      <DashboardSceneLighting config={dashboardConfig.sceneLighting} entities={entities} placement="over" />
      {widgets.length === 0 && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'hsl(var(--muted-foreground))' }}>
          This dashboard is empty.
        </div>
      )}
    </div>
  );

  // Letterbox areas around a scaled fixed-size dashboard take on the
  // DASHBOARD's own background color, so there's no hard seam between the
  // canvas and the surrounding panel (Bill: "white on black" in v0.1).
  const surround = hasEffect ? 'transparent' : (dashboardBackgroundColor || 'hsl(var(--background))');

  if (!isFixed) return <div ref={hostRef} style={{ width: '100%', height: '100%', backgroundColor: surround }}>{canvas}</div>;

  // Anchor scaled fixed-size dashboards to the TOP-LEFT (better for kiosks)
  // instead of centering. transformOrigin must match the anchor so the scaled
  // content sits flush in the corner; the unscaled box's overflow is clipped.
  return (
    <div ref={hostRef} style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', overflow: 'hidden', backgroundColor: surround }}>
      <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width, height, flexShrink: 0 }}>
        {canvas}
      </div>
    </div>
  );
};
