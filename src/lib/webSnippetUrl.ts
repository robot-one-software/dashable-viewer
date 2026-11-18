// Scheme validation and sandboxing for the Web Snippet widget's iframe.
//
// A web snippet frames a URL typed into the dashboard editor. Inside the Home
// Assistant panel that iframe is a child of the HA frontend, so a
// `javascript:` URL written to iframe.src runs in the HA origin, as whoever
// opened the panel. Reported by @frenck reviewing
// robot-one-software/dashable-ha-panel for the HACS default catalogue
// (hacs/default#9188, 16 Nov 2026).
//
// There are two guards here, and both are deliberate:
//
//   resolveWebSnippetSrc() validates the configured URL before anything is
//     built from it, and throws, so the widget can say why it refused.
//   setFrameSrc() re-checks at the assignment site and writes nothing when the
//     check fails, so a caller that forgets the first guard still cannot put a
//     javascript: URL into a frame.
//
// Tested by tests/unit/webSnippetUrlGuard.test.ts.

// Dashable app origin that hosts the /api/proxy + /api/image-proxy routes.
// Used when the widget runs off-origin (e.g. inside the Home Assistant panel).
export const DASHABLE_PROXY_ORIGIN = 'https://my.dashable.app';

export const SAFE_WEB_SNIPPET_PROTOCOLS: readonly string[] = ['http:', 'https:'];

// Why each token is here, and why the absent ones matter more than the present
// ones. A snippet is an arbitrary third-party page, so this is the boundary
// between it and the Home Assistant frontend hosting it.
//
//   allow-scripts  most snippets are real pages that render nothing without
//                  JavaScript, so without this the widget is useless.
//   allow-forms    a framed search box or control page can submit. It grants
//                  nothing that a script could not already do.
//
// allow-same-origin is ABSENT, and that is what makes allow-scripts tolerable:
// the frame gets an opaque origin, so its scripts cannot reach the HA
// frontend's DOM, cookies or storage — nor the Dashable app's, which matters
// because a proxied snippet is served from my.dashable.app and so can be
// same-origin with the page. allow-scripts together with allow-same-origin is
// close to no sandbox at all; that pair is the combination to avoid.
//
// allow-top-navigation, allow-modals, allow-popups and allow-downloads are
// absent too: a wall-panel dashboard must not be navigated away from, blocked
// behind an alert(), or made to spawn windows by a page it merely displays.
//
// The cost, which is real: a snippet needing cookies or localStorage of its own
// (anything behind a login) will not work in an opaque origin.
export const WEB_SNIPPET_SANDBOX = 'allow-scripts allow-forms';

export class UnsafeWebSnippetUrlError extends Error {
  readonly url: string;

  constructor(url: string, message: string) {
    super(message);
    this.name = 'UnsafeWebSnippetUrlError';
    this.url = url;
  }
}

/**
 * The URL as the browser will see it, or null if it is not a usable http(s)
 * URL. `base` is supplied only where a relative URL is legitimate.
 */
export function safeWebSnippetUrl(raw: string, base?: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw, base);
  } catch {
    return null; // not a URL at all, or relative where no base was offered
  }
  // `protocol` is lower-cased by the parser, which has also already stripped
  // the obfuscations — leading spaces and control characters, and the tabs and
  // newlines in `java\tscript:` — so comparing it is sufficient.
  return SAFE_WEB_SNIPPET_PROTOCOLS.includes(parsed.protocol) ? parsed.href : null;
}

/**
 * Resolve a configured snippet URL to the value that may be written to
 * iframe.src. Returns '' when nothing is configured.
 *
 * @throws UnsafeWebSnippetUrlError when the URL is not http: or https:.
 */
export function resolveWebSnippetSrc(
  rawUrl: string | null | undefined,
  proxyType: 'web' | 'media' | 'none',
  hostname?: string,
): string {
  const raw = (rawUrl ?? '').trim();
  if (!raw) return '';

  // Validated before the proxy URL is built, so every proxy type is covered.
  // Only `proxyType: 'none'` reaches iframe.src directly, but a scheme this
  // widget will not frame is not one it should ask the proxy to fetch either.
  const safe = safeWebSnippetUrl(raw);
  if (safe === null) {
    throw new UnsafeWebSnippetUrlError(
      raw,
      'Blocked: a web snippet must be a full http:// or https:// address.',
    );
  }

  if (proxyType === 'none') return safe;

  const proxyPath = proxyType === 'web' ? '/api/proxy' : '/api/image-proxy';
  const query = `${proxyPath}?url=${encodeURIComponent(safe)}`;
  // The proxy routes only exist on the Dashable app server. In the cloud app
  // we're already on that origin, so a relative path works. Inside the Home
  // Assistant panel the page is served from the HA origin, where /api/proxy
  // 404s — point at the Dashable proxy origin instead (it's public and strips
  // X-Frame-Options so the framed content renders cross-origin).
  const host = hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const onDashableOrigin = /(^|\.)dashable\.app$/.test(host);
  return onDashableOrigin ? query : `${DASHABLE_PROXY_ORIGIN}${query}`;
}

/**
 * Write `src` to a frame, but only if it is an http(s) URL. Returns false and
 * writes nothing otherwise — the guard at the assignment site itself, so this
 * holds even for a caller that skipped resolveWebSnippetSrc().
 *
 * A relative src (the proxy path, when the page is already on the Dashable
 * origin) is resolved against the current document.
 */
export function setFrameSrc(frame: { src: string }, src: string, base?: string): boolean {
  const against = base ?? (typeof window !== 'undefined' ? window.location.href : undefined);
  if (safeWebSnippetUrl(src, against) === null) return false;
  frame.src = src;
  return true;
}
