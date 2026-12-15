// <dashable-panel> — Home Assistant custom panel hosting the Dashable widget
// engine. Registered via panel_custom with embed_iframe: true (see README).
// HA assigns `hass` on every state change; we forward it into the stores.

import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ViewerApp } from './ViewerApp';
import { applyHass, disposeHassBridge } from './hassAdapter';
import type { HassLike, PanelInfo } from './hass';
// Inlined at build time → the panel ships as ONE .js file (HACS-friendly).
import cssText from './viewer.css?inline';

// EXACT copy of the font link in src/app/layout.tsx — keep in sync, every
// built-in family a widget can select must load here too (v0.1 dropped
// Bitcount Prop Single, which is the digital-clock display font). Italic
// faces are included for the families that have them, so an Italic text
// style uses the real face. A user's own fonts arrive as dashboard.fonts.
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,300;0,400;0,500;0,700;1,300;1,400;1,500;1,700&family=Lato:ital,wght@0,300;0,400;0,700;1,300;1,400;1,700&family=Open+Sans:ital,wght@0,300..800;1,300..800&family=Inter:ital,opsz,wght@0,14..32,100..900;1,14..32,100..900&family=Montserrat:ital,wght@0,100..900;1,100..900&family=Source+Code+Pro:ital,wght@0,200..900;1,200..900&family=Comforter&family=Lacquer&family=Limelight&family=Notable&family=Orbitron:wght@400..900&family=Permanent+Marker&family=Monofett&family=Saira+Stencil+One&family=Syncopate:wght@400;700&family=Noto+Color+Emoji&family=Bitcount+Prop+Single:wght@100..900&display=swap';

const injectFonts = () => {
  if (document.querySelector('link[data-dashable-fonts]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  link.setAttribute('data-dashable-fonts', 'true');
  document.head.appendChild(link);
};

// HA's panel_custom loads only the JS module; styles are bundled into it and
// injected here (keeps the whole panel a single distributable file).
const injectStyles = () => {
  if (document.querySelector('style[data-dashable-styles]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-dashable-styles', 'true');
  style.textContent = cssText;
  document.head.appendChild(style);
};

class DashablePanel extends HTMLElement {
  private _hass?: HassLike;
  private _panel?: PanelInfo;
  private _root?: Root;
  private _container?: HTMLDivElement;
  private _hassEverSet = false;

  set hass(value: HassLike) {
    this._hass = value;
    if (value) {
      applyHass(value);
      if (!this._hassEverSet) {
        this._hassEverSet = true;
        this._render(); // first hass arrival flips hassReady
      }
    }
  }
  get hass(): HassLike | undefined { return this._hass; }

  set panel(value: PanelInfo) { this._panel = value; this._render(); }
  get panel(): PanelInfo | undefined { return this._panel; }

  // HA may also set these; accept silently.
  set narrow(_v: boolean) {}
  set route(_v: unknown) {}

  connectedCallback() {
    if (!this._container) {
      // The app's theme variables live under `.dark` — the web app sets this
      // on <html> in its layout. Without it the panel renders LIGHT-theme
      // colors (Bill's "font colour issues" in v0.1). This is our own iframe
      // (embed_iframe), so touching documentElement is safe.
      document.documentElement.classList.add('dark');
      injectStyles();
      injectFonts();
      this._container = document.createElement('div');
      this._container.style.cssText = 'width:100%;height:100vh;background:hsl(var(--background));color:hsl(var(--foreground));';
      this.appendChild(this._container);
      this._root = createRoot(this._container);
    }
    this._render();
  }

  disconnectedCallback() {
    disposeHassBridge();
    this._root?.unmount();
    this._root = undefined;
    this._container = undefined;
  }

  private _render() {
    if (!this._root) return;
    this._root.render(
      <React.StrictMode>
        <ViewerApp
          jsonUrl={this._panel?.config?.json_url}
          getHass={() => this._hass}
          hassReady={this._hassEverSet}
        />
      </React.StrictMode>,
    );
  }
}

if (!customElements.get('dashable-panel')) {
  customElements.define('dashable-panel', DashablePanel);
}
