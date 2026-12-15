'use client';

import { PANEL_BUNDLE_VERSION } from './version';
import { useDashboardStore } from '@/stores/dashboardStore';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DashboardConfig } from '@/types/dashboard';
import { unsealDashboard } from '@/lib/dashboardSeal';
import { googleFontsHref, isBuiltInFont, syncFontStylesheet } from '@/lib/userFonts';
import { applyImageCache } from './imageCache';
import { ViewerCanvas } from './ViewerCanvas';
import { ViewerBackground } from './ViewerBackground';
import { makeCallService, hassBaseUrl, VIEWER_CONNECTION_ID } from './hassAdapter';
import type { HassLike } from './hass';
import { RefreshCw, ChevronDown, Loader2, Pencil, Plus, Timer, MoreVertical } from 'lucide-react';

const DEFAULT_JSON_URL = '/local/dashable/dashboard.json';
// Dashable web editor (production) — opened by the toolbar's Edit button.
const EDITOR_URL = 'https://my.dashable.app';
const LAST_DASHBOARD_KEY = 'dashablePanelLastDashboardId';
const AUTO_UPDATE_KEY = 'dashablePanelAutoUpdate';
// Cycle order for the toolbar button: off → check on load → every 5m/15m/1h.
const AUTO_UPDATE_MODES = ['off', 'load', '300', '900', '3600'] as const;
const AUTO_UPDATE_LABELS: Record<string, string> = { off: 'Off', load: 'On load', '300': '5m', '900': '15m', '3600': '1h' };

// Every connection reference in an export points at the author's Dashable
// connection ids; inside HA there is exactly one instance, so strip them all
// and let everything resolve to the seeded local connection. 'connectionId'
// is the connection-monitor widget's field — left in place it points at a
// connection that doesn't exist here, so the monitor showed a broken
// "select a connection" state instead of the local HA connection.
const stripConnectionIds = (node: any): any => {
  if (Array.isArray(node)) return node.map(stripConnectionIds);
  if (node && typeof node === 'object') {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === 'haConnectionId' || key === 'connectionId') continue;
      out[key] = stripConnectionIds(value);
    }
    return out;
  }
  return node;
};

/** Accept the Dashable export wrapper or a raw DashboardConfig. */
const toDashboard = (data: any): DashboardConfig => {
  const dashboard = data && typeof data === 'object' && 'dashboard' in data && data.dashboard ? data.dashboard : data;
  if (!dashboard || !Array.isArray(dashboard.widgets)) {
    throw new Error('Not a Dashable dashboard (missing widgets).');
  }
  return stripConnectionIds(dashboard) as DashboardConfig;
};

interface DashMeta { id: string; name: string; updatedAt?: number | null }

interface ViewerAppProps {
  jsonUrl?: string;
  getHass: () => HassLike | undefined;
  hassReady: boolean;
}

export const ViewerApp: React.FC<ViewerAppProps> = ({ jsonUrl, getHass, hassReady }) => {
  const hass = getHass();
  const callService = useMemo(() => makeCallService(getHass), [getHass]);
  const haBaseUrl = hass ? hassBaseUrl(hass) : null;

  // Integration mode = the Dashable HA integration is installed (its websocket
  // commands answer). Otherwise fall back to the static json_url file.
  const [mode, setMode] = useState<'detecting' | 'integration' | 'file'>('detecting');
  const [list, setList] = useState<DashMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardConfig | null>(null);
  // Fonts beyond the built-ins travel with the dashboard (dashboard.fonts,
  // set at sync time from the owner's library); load them from Google Fonts.
  const dashboardFonts = dashboard?.fonts;
  useEffect(() => {
    syncFontStylesheet(googleFontsHref((dashboardFonts ?? []).filter(f => !isBuiltInFont(f.family))));
  }, [dashboardFonts]);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  // Auto-update: silently re-sync from Dashable and hot-reload the shown
  // dashboard when its updatedAt changed. Per-device (localStorage).
  const [autoUpdate, setAutoUpdate] = useState<string>(() => {
    try { return localStorage.getItem(AUTO_UPDATE_KEY) || 'off'; } catch { return 'off'; }
  });
  const selectedIdRef = React.useRef<string | null>(null);
  const loadedUpdatedAtRef = React.useRef<number | null | undefined>(undefined);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);

  // Auto-hiding toolbar: full-screen dashboards shouldn't show a bar. It hides
  // after a few seconds and reappears when you tap the top edge (or open the
  // picker). A small grabber peeks so it's discoverable.
  const [toolbarVisible, setToolbarVisible] = useState(true);
  // Kiosk lock: when the shown dashboard locks the panel toolbar, the bar and
  // its grabber stay hidden until an "Unlock kiosk controls" action (keypad)
  // arms the unlock. Re-locks automatically when the unlock expires.
  const kioskUnlockedUntil = useDashboardStore(s => (s as any).kioskUnlockedUntil as number | null);
  const [, setLockTick] = useState(0);
  const toolbarLockConfigured = !!(dashboard as any)?.kioskLockPanelToolbar;
  const toolbarLocked = toolbarLockConfigured && !(kioskUnlockedUntil && Date.now() < kioskUnlockedUntil);
  useEffect(() => {
    if (!toolbarLockConfigured || !kioskUnlockedUntil) return;
    const iv = setInterval(() => setLockTick(t => t + 1), 1000); // re-lock on expiry
    return () => clearInterval(iv);
  }, [toolbarLockConfigured, kioskUnlockedUntil]);
  useEffect(() => {
    if (toolbarLocked) setToolbarVisible(false);
  }, [toolbarLocked]);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const scheduleHide = useCallback((delay = 3500) => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => { setToolbarVisible(false); setMenuOpen(false); }, delay);
  }, []);
  const revealToolbar = useCallback(() => { if (toolbarLocked) return; setToolbarVisible(true); scheduleHide(); }, [scheduleHide, toolbarLocked]);
  useEffect(() => {
    if (mode === 'integration') scheduleHide(4000);
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [mode, scheduleHide]);

  const wsList = useCallback(async (): Promise<DashMeta[] | null> => {
    const h = getHass();
    if (!h?.callWS) return null;
    try {
      const res = await h.callWS<{ dashboards: DashMeta[] }>({ type: 'dashable/list' });
      return res?.dashboards ?? [];
    } catch {
      return null; // integration not installed → file mode
    }
  }, [getHass]);

  const loadFromIntegration = useCallback(async (id: string, refreshImages = false) => {
    const h = getHass();
    if (!h?.callWS) return;
    try {
      const res = await h.callWS<{ sealed: string }>({ type: 'dashable/get', dashboard_id: id });
      if (!res?.sealed) throw new Error('That dashboard is empty. Try Sync.');
      const config = toDashboard(await unsealDashboard(res.sealed));
      // Mirror internet images through the integration's offline cache and
      // point the config at the local copies (fail-soft: unchanged on error).
      setDashboard(await applyImageCache(config, h, refreshImages));
      setError(null);
      try { localStorage.setItem(LAST_DASHBOARD_KEY, id); } catch { /* ignore */ }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [getHass]);

  const loadFromFile = useCallback(async (url: string) => {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
      const text = await res.text();
      // File may be sealed (.dshb) or plain JSON — unseal handles both.
      const data = text.trimStart().startsWith('{') ? JSON.parse(text) : await unsealDashboard(text);
      setDashboard(toDashboard(data));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  // Detect mode once hass is ready.
  useEffect(() => {
    if (!hassReady) return;
    let cancelled = false;
    (async () => {
      const dashboards = await wsList();
      if (cancelled) return;
      if (dashboards) {
        setMode('integration');
        setList(dashboards);
        if (dashboards.length === 0) { setError('No dashboards synced yet. Press Sync.'); return; }
        const saved = (() => { try { return localStorage.getItem(LAST_DASHBOARD_KEY); } catch { return null; } })();
        const initial = dashboards.find(d => d.id === saved)?.id ?? dashboards[0].id;
        setSelectedId(initial);
        loadedUpdatedAtRef.current = dashboards.find(d => d.id === initial)?.updatedAt;
        loadFromIntegration(initial);
      } else {
        setMode('file');
        loadFromFile(jsonUrl || DEFAULT_JSON_URL);
      }
    })();
    return () => { cancelled = true; };
  }, [hassReady, wsList, loadFromIntegration, loadFromFile, jsonUrl]);

  const handleSync = useCallback(async () => {
    const h = getHass();
    if (!h?.callWS) return;
    setSyncing(true);
    try {
      await h.callWS({ type: 'dashable/sync' });
      const dashboards = (await wsList()) || [];
      setList(dashboards);
      if (dashboards.length > 0) {
        const keep = dashboards.find(d => d.id === selectedId)?.id ?? dashboards[0].id;
        setSelectedId(keep);
        loadedUpdatedAtRef.current = dashboards.find(d => d.id === keep)?.updatedAt;
        // Explicit Sync also refreshes cached images (picks up upstream changes).
        await loadFromIntegration(keep, true);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [getHass, wsList, selectedId, loadFromIntegration]);

  // Background auto-update: sync, then hot-reload ONLY if the shown
  // dashboard's updatedAt changed (a reload remounts widgets/streams, so we
  // never do it for nothing). Offline failures are silent — the stored copy
  // keeps working, which is the whole point of the panel.
  const autoRefresh = useCallback(async () => {
    const h = getHass();
    if (!h?.callWS) return;
    try {
      await h.callWS({ type: 'dashable/sync' });
      const dashboards = (await wsList()) || [];
      if (dashboards.length === 0) return;
      setList(dashboards);
      const cur = dashboards.find(d => d.id === selectedIdRef.current);
      if (cur && cur.updatedAt != null && cur.updatedAt !== loadedUpdatedAtRef.current) {
        loadedUpdatedAtRef.current = cur.updatedAt;
        await loadFromIntegration(cur.id);
      }
    } catch { /* offline — keep the stored copy */ }
  }, [getHass, wsList, loadFromIntegration]);

  useEffect(() => {
    if (mode !== 'integration' || autoUpdate === 'off') return;
    // Every enabled mode checks shortly after load (let startup settle first)…
    const t = setTimeout(autoRefresh, 8000);
    // …and interval modes keep checking.
    const secs = parseInt(autoUpdate, 10);
    const iv = Number.isFinite(secs) && secs > 0 ? setInterval(autoRefresh, secs * 1000) : null;
    return () => { clearTimeout(t); if (iv) clearInterval(iv); };
  }, [mode, autoUpdate, autoRefresh]);

  const cycleAutoUpdate = () => {
    const idx = AUTO_UPDATE_MODES.indexOf(autoUpdate as (typeof AUTO_UPDATE_MODES)[number]);
    const next = AUTO_UPDATE_MODES[(idx + 1) % AUTO_UPDATE_MODES.length];
    setAutoUpdate(next);
    try { localStorage.setItem(AUTO_UPDATE_KEY, next); } catch { /* ignore */ }
  };

  const selectDashboard = (id: string) => {
    setPickerOpen(false);
    setMenuOpen(false);
    setSelectedId(id);
    setDashboard(null);
    loadedUpdatedAtRef.current = list.find(d => d.id === id)?.updatedAt;
    loadFromIntegration(id);
    scheduleHide();
  };

  // "New for this screen": create a dashboard sized to this panel directly
  // through the integration's sync token — no Dashable login needed on the
  // device. The dialog asks only for a name; size is measured automatically.
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSize, setCreateSize] = useState<{ w: number; h: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdName, setCreatedName] = useState<string | null>(null);

  const openCreateDialog = () => {
    const el = rootRef.current;
    const w = Math.round(el?.clientWidth || window.innerWidth);
    const h = Math.round(el?.clientHeight || window.innerHeight);
    setCreateSize({ w, h });
    setCreateName(`New Dashboard (${w}x${h})`);
    setCreateError(null);
    setCreatedName(null);
    setCreateOpen(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
  };

  const handleCreate = async () => {
    const h = getHass();
    if (!h?.callWS || !createSize || !createName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await h.callWS<{ id: string; name: string }>({
        type: 'dashable/create',
        name: createName.trim(),
        width: createSize.w,
        height: createSize.h,
      });
      // The integration re-synced after creating — refresh the picker and show
      // the new (empty) dashboard so the confirmation is self-evident.
      const dashboards = (await wsList()) || [];
      setList(dashboards);
      if (res?.id && dashboards.some(d => d.id === res.id)) {
        setSelectedId(res.id);
        setDashboard(null);
        loadFromIntegration(res.id);
      }
      setCreatedName(res?.name || createName.trim());
    } catch (err: any) {
      const msg = err?.message || err?.code || 'Creation failed.';
      setCreateError(/unknown command|not found/i.test(String(msg))
        ? 'The Dashable integration needs an update (v0.6.0+) — update it in HACS and restart Home Assistant.'
        : String(msg));
    } finally {
      setCreating(false);
    }
  };

  const createDialog = createOpen && (
    <div style={{ position: 'absolute', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)' }} onClick={() => !creating && setCreateOpen(false)}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'hsl(var(--background))', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, padding: 20, width: 'min(92vw, 380px)', boxShadow: '0 12px 40px rgba(0,0,0,0.6)', color: 'hsl(var(--foreground))' }}>
        {createdName ? (
          <>
            <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>Dashboard created</p>
            <p style={{ fontSize: 13, opacity: 0.8, lineHeight: 1.5, marginBottom: 16 }}>
              “{createdName}” has been created in Dashable, sized {createSize?.w}×{createSize?.h} for this screen.
              Open <strong>my.dashable.app</strong> on your computer to design it, then press Sync here to see your changes.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { try { window.open(EDITOR_URL, '_blank', 'noopener'); } catch { /* blocked */ } }} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'hsl(var(--foreground))', borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: 'pointer' }}>Open editor</button>
              <button onClick={() => setCreateOpen(false)} style={{ background: 'hsl(var(--primary, 217 91% 60%))', border: 'none', color: '#fff', borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: 'pointer' }}>Done</button>
            </div>
          </>
        ) : (
          <>
            <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>New dashboard for this screen</p>
            <p style={{ fontSize: 12, opacity: 0.7, marginBottom: 12 }}>Will be created in your Dashable account at exactly {createSize?.w}×{createSize?.h}.</p>
            <input
              value={createName}
              onChange={e => setCreateName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreate(); }}
              placeholder="Dashboard name"
              autoFocus
              disabled={creating}
              style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: 'hsl(var(--foreground))', borderRadius: 8, padding: '9px 12px', fontSize: 14, marginBottom: 12, outline: 'none' }}
            />
            {createError && <p style={{ fontSize: 12, color: '#f87171', marginBottom: 12, lineHeight: 1.4 }}>{createError}</p>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setCreateOpen(false)} disabled={creating} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: 'hsl(var(--foreground))', borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: 'pointer' }}>Cancel</button>
              <button onClick={handleCreate} disabled={creating || !createName.trim()} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'hsl(var(--primary, 217 91% 60%))', border: 'none', color: '#fff', borderRadius: 8, padding: '7px 14px', fontSize: 13, cursor: creating ? 'default' : 'pointer', opacity: creating || !createName.trim() ? 0.6 : 1 }}>
                {creating && <Loader2 size={13} className="spin" />} Create
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  // Widgets navigate by emitting "/dashboard/<id>" (dashboard ids match the
  // synced ids). In the panel that means switching the shown dashboard, not a
  // browser navigation. External http(s) links open in a new tab.
  const handleNavigate = useCallback((href: string) => {
    if (!href) return;
    const path = href.split('?')[0].split('#')[0];
    const match = /\/dashboard\/([^/?#]+)/.exec(path);
    if (match) {
      const id = match[1];
      if (mode === 'integration') { selectDashboard(id); return; }
      return; // file mode has no other dashboards to switch to
    }
    if (/^https?:\/\//i.test(href)) {
      try { window.open(href, '_blank', 'noopener'); } catch { /* blocked */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, list]);

  const selectedName = list.find(d => d.id === selectedId)?.name;

  // --- Integration toolbar (picker + sync) ---
  const toolbar = mode === 'integration' && (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,0.08)', background: 'hsl(var(--background))', position: 'relative', zIndex: 20 }}>
      <div style={{ position: 'relative' }}>
        <button
          onClick={() => { setPickerOpen(o => !o); if (hideTimer.current) clearTimeout(hideTimer.current); }}
          style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'hsl(var(--foreground))', borderRadius: 8, padding: '5px 10px', fontSize: 13, cursor: 'pointer', maxWidth: 'calc(100vw - 90px)' }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedName || 'Select dashboard'}</span> <ChevronDown size={14} style={{ flexShrink: 0 }} />
        </button>
        {pickerOpen && (
          <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, background: 'hsl(var(--popover, var(--background)))', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, minWidth: 220, maxHeight: 320, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
            {list.map(d => (
              <button
                key={d.id}
                onClick={() => selectDashboard(d.id)}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', fontSize: 13, background: d.id === selectedId ? 'rgba(255,255,255,0.08)' : 'transparent', color: 'hsl(var(--foreground))', border: 'none', cursor: 'pointer' }}
              >{d.name}</button>
            ))}
          </div>
        )}
      </div>
      {/* Mobile-first: everything except the picker lives behind one menu
          button, so the bar is two targets total — no wrapped rows, no
          mis-taps while grabbing HA's pull-down. */}
      <div style={{ position: 'relative', marginLeft: 'auto' }}>
        <button
          onClick={() => { setMenuOpen(o => !o); setPickerOpen(false); if (hideTimer.current) clearTimeout(hideTimer.current); }}
          aria-label="Panel menu"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: menuOpen ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'hsl(var(--foreground))', borderRadius: 8, padding: '5px 9px', cursor: 'pointer' }}
        >
          <MoreVertical size={16} />
        </button>
        {menuOpen && (
          <div style={{ position: 'absolute', top: '100%', right: 0, marginTop: 4, background: 'hsl(var(--popover, var(--background)))', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, minWidth: 210, boxShadow: '0 8px 24px rgba(0,0,0,0.5)', overflow: 'hidden', zIndex: 30 }}>
            <button onClick={() => { setMenuOpen(false); handleSync(); }} disabled={syncing} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' as const, padding: '10px 14px', fontSize: 13, background: 'transparent', color: 'hsl(var(--foreground))', border: 'none', cursor: 'pointer', opacity: syncing ? 0.6 : 1 }}>
              {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} Sync now
            </button>
            <button onClick={cycleAutoUpdate} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' as const, padding: '10px 14px', fontSize: 13, background: 'transparent', color: 'hsl(var(--foreground))', border: 'none', cursor: 'pointer' }}>
              <Timer size={15} /> Auto-update: {AUTO_UPDATE_LABELS[autoUpdate] || 'Off'}
            </button>
            <button onClick={() => { setMenuOpen(false); try { window.open(EDITOR_URL, '_blank', 'noopener'); } catch { /* blocked */ } }} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' as const, padding: '10px 14px', fontSize: 13, background: 'transparent', color: 'hsl(var(--foreground))', border: 'none', cursor: 'pointer' }}>
              <Pencil size={15} /> Edit in Dashable
            </button>
            <button onClick={() => { setMenuOpen(false); openCreateDialog(); }} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' as const, padding: '10px 14px', fontSize: 13, background: 'transparent', color: 'hsl(var(--foreground))', border: 'none', cursor: 'pointer' }}>
              <Plus size={15} /> New for this screen
            </button>
            <div style={{ padding: '7px 14px', fontSize: 10, opacity: 0.45, borderTop: '1px solid rgba(255,255,255,0.08)', color: 'hsl(var(--foreground))' }}>
              Dashable panel v{PANEL_BUNDLE_VERSION}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const body = (() => {
    if (error) {
      return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, color: 'hsl(var(--muted-foreground))', textAlign: 'center', padding: 24 }}>
          <div>
            <p style={{ fontWeight: 600, marginBottom: 8, color: 'hsl(var(--foreground))' }}>Could not load dashboard</p>
            <p style={{ fontSize: 13 }}>{error}</p>
            {mode === 'file' && (
              <p style={{ fontSize: 12, marginTop: 12, opacity: 0.7 }}>
                Install the Dashable integration and add a sync token, or place an exported dashboard at
                <code> {jsonUrl || DEFAULT_JSON_URL}</code>.
              </p>
            )}
          </div>
        </div>
      );
    }
    if (!dashboard || !hassReady || mode === 'detecting') {
      return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, color: 'hsl(var(--muted-foreground))' }}>
          Loading dashboard…
        </div>
      );
    }
    return <ViewerCanvas dashboardConfig={dashboard} callService={callService} haBaseUrl={haBaseUrl} onNavigate={handleNavigate} />;
  })();

  return (
    <div
      ref={rootRef}
      // Any tap while the toolbar is showing restarts its hide countdown —
      // touch devices never fire mouseleave, so the timer must be
      // activity-based, not hover-based, or one toolbar tap pins it open.
      onPointerDownCapture={() => { if (toolbarVisible && !toolbarLocked && mode === 'integration' && !createOpen) scheduleHide(); }}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
    >
      {/* Animated background effect fills the whole panel behind the
          (transparent) dashboard canvas. */}
      {dashboard && <ViewerBackground config={dashboard} />}
      {/* Dashboard fills the whole panel; the toolbar overlays so hiding it
          doesn't reflow the dashboard. */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 1 }}>{body}</div>

      {mode === 'integration' && (
        <>
          {/* Tap/hover strip at the very top reveals the hidden toolbar. */}
          {!toolbarVisible && !toolbarLocked && (
            <div
              onPointerDown={revealToolbar}
              onMouseEnter={revealToolbar}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 22, zIndex: 40, cursor: 'pointer' }}
            />
          )}
          {/* Grabber peek so the hidden bar is discoverable. */}
          {!toolbarVisible && !toolbarLocked && (
            <div style={{ position: 'absolute', top: 3, left: '50%', transform: 'translateX(-50%)', width: 44, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.28)', zIndex: 39, pointerEvents: 'none' }} />
          )}
          {/* The toolbar itself, sliding in/out from the top. */}
          <div
            // Hover-pause is for REAL mice only: touch taps synthesize
            // mouseenter but never mouseleave, so the old handlers cancelled
            // the hide timer forever on the first toolbar tap on a tablet.
            onPointerEnter={(e) => { if (e.pointerType === 'mouse' && hideTimer.current) clearTimeout(hideTimer.current); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse' && !pickerOpen && !menuOpen) scheduleHide(); }}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 41, transform: toolbarVisible ? 'translateY(0)' : 'translateY(-100%)', transition: 'transform 0.25s ease', pointerEvents: toolbarVisible ? 'auto' : 'none' }}
          >
            {toolbar}
          </div>
          {createDialog}
        </>
      )}
    </div>
  );
};

export { VIEWER_CONNECTION_ID };
