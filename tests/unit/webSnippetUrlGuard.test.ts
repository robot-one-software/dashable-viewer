// The Web Snippet widget must never put a javascript: URL into iframe.src.
// Inside the Home Assistant panel that iframe is a child of the HA frontend,
// so such a URL runs in the HA origin as whoever opened the panel.
// (hacs/default#9188, reported by @frenck.)
//
//   npm run test:unit
//
// Run with node's built-in runner + type stripping, so there is no new test
// framework in the tree. Playwright only claims *.spec.ts (see
// playwright.config.ts), so *.test.ts files here are node tests.
//
// MUTATION EVIDENCE. These tests are absence-assertions, so they are only worth
// having if they have been watched to fail. Disable the scheme check — in
// src/lib/webSnippetUrl.ts, make safeWebSnippetUrl return `parsed.href`
// unconditionally instead of checking SAFE_WEB_SNIPPET_PROTOCOLS — and exactly
// the three tests tagged [KILLED BY MUTANT] below fail: 10 tests, 7 pass, 3
// fail. Every proxy-construction test survives, which is the point of running
// it: those would have passed against the vulnerable code too, so they cannot
// stand in for the three above.
//
// The allowlist test below is tagged [SURVIVES MUTANT] deliberately. It reads
// the same constant the mutant leaves untouched, so it is documentation, not a
// guard — the kind of test that looks like coverage and measures nothing.
//
// Measured 18 Nov 2026; see POT-2982.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveWebSnippetSrc,
  safeWebSnippetUrl,
  setFrameSrc,
  UnsafeWebSnippetUrlError,
  WEB_SNIPPET_SANDBOX,
  SAFE_WEB_SNIPPET_PROTOCOLS,
} from '../../src/lib/webSnippetUrl.ts';

/** A stand-in for the iframe that records every write to .src. */
function recordingFrame() {
  const writes: string[] = [];
  return {
    writes,
    frame: {
      get src() {
        return writes.at(-1) ?? '';
      },
      set src(value: string) {
        writes.push(value);
      },
    },
  };
}

// [KILLED BY MUTANT] The headline case, on the one path that reaches
// iframe.src directly. `proxyType: 'none'` is the only setting where the
// configured URL is used unchanged — a test that only exercised a proxied
// widget would pass against the vulnerable code.
test('a javascript: URL never reaches iframe.src on the unproxied path', () => {
  const { frame, writes } = recordingFrame();

  // Step one of the production path: resolving the configured URL throws, so
  // the component shows its error instead of continuing to the assignment.
  assert.throws(
    () => setFrameSrc(frame, resolveWebSnippetSrc('javascript:alert(document.domain)', 'none')),
    UnsafeWebSnippetUrlError,
  );
  assert.deepEqual(writes, [], 'nothing may have been written to iframe.src');

  // Step two, independently: even a caller that skipped the resolve step
  // cannot get the URL into the frame.
  assert.equal(setFrameSrc(frame, 'javascript:alert(document.domain)'), false);
  assert.deepEqual(writes, [], 'the assignment-site guard must write nothing');
});

// [KILLED BY MUTANT]
test('every non-http(s) scheme is refused, however it is dressed up', () => {
  const blocked = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',            // the parser lower-cases the scheme
    '  javascript:alert(1)',          // leading whitespace is stripped first
    'javascript:alert(1)',      // so are leading control characters
    'java\tscript:alert(1)',          // and embedded tabs
    'java\nscript:alert(1)',          // and newlines
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'blob:https://example.com/0-0',
    'file:///etc/passwd',
    'about:blank',                    // only ever assigned as a literal
    'example.com/dashboard',          // relative: no scheme to check
    '//example.com/dashboard',        // protocol-relative
    '',
    'not a url at all',
  ];
  for (const raw of blocked) {
    assert.equal(safeWebSnippetUrl(raw), null, `${JSON.stringify(raw)} should be refused`);
  }
});

// [KILLED BY MUTANT] The scheme is checked before the proxy URL is built, so a
// proxied widget cannot smuggle one either. The proxy makes a javascript: URL
// inert rather than safe; refusing it is still the right answer.
test('a javascript: URL is refused for every proxy type, not just none', () => {
  for (const proxyType of ['none', 'web', 'media'] as const) {
    assert.throws(
      () => resolveWebSnippetSrc('javascript:alert(1)', proxyType, 'homeassistant.local'),
      UnsafeWebSnippetUrlError,
      `proxyType ${proxyType} should refuse a javascript: URL`,
    );
  }
});

// [SURVIVES MUTANT] — reads the constant it tests, so it documents the
// allowlist rather than guarding it. The three tests above are the guard.
test('http: and https: are the whole allowlist', () => {
  assert.deepEqual([...SAFE_WEB_SNIPPET_PROTOCOLS], ['http:', 'https:']);
  assert.equal(safeWebSnippetUrl('https://example.com/panel'), 'https://example.com/panel');
  assert.equal(safeWebSnippetUrl('http://10.0.0.9:8123/x'), 'http://10.0.0.9:8123/x');
});

// [SURVIVES MUTANT] from here down too: the behaviour the widget already had.

test('an unproxied http(s) URL still reaches iframe.src', () => {
  const { frame, writes } = recordingFrame();
  const src = resolveWebSnippetSrc('https://example.com/weather', 'none', 'homeassistant.local');
  assert.equal(setFrameSrc(frame, src), true);
  assert.deepEqual(writes, ['https://example.com/weather']);
});

test('a proxied widget off the Dashable origin points at the proxy origin', () => {
  assert.equal(
    resolveWebSnippetSrc('https://example.com/a b?x=1&y=2', 'web', 'homeassistant.local'),
    'https://my.dashable.app/api/proxy?url=https%3A%2F%2Fexample.com%2Fa%2520b%3Fx%3D1%26y%3D2',
  );
  assert.equal(
    resolveWebSnippetSrc('https://example.com/pic.png', 'media', 'homeassistant.local'),
    'https://my.dashable.app/api/image-proxy?url=https%3A%2F%2Fexample.com%2Fpic.png',
  );
});

test('a proxied widget on the Dashable origin uses a relative path', () => {
  for (const host of ['my.dashable.app', 'dashable.app']) {
    assert.equal(
      resolveWebSnippetSrc('https://example.com/x', 'web', host),
      '/api/proxy?url=https%3A%2F%2Fexample.com%2Fx',
    );
  }
  // ...and a lookalike host does not count as the Dashable origin.
  assert.equal(
    resolveWebSnippetSrc('https://example.com/x', 'web', 'notdashable.app'),
    'https://my.dashable.app/api/proxy?url=https%3A%2F%2Fexample.com%2Fx',
  );
});

test('the relative proxy path is still writable to a frame', () => {
  const { frame, writes } = recordingFrame();
  const src = resolveWebSnippetSrc('https://example.com/x', 'web', 'my.dashable.app');
  // There is no document in a node test, so the base is supplied explicitly;
  // in the browser setFrameSrc() falls back to window.location.href.
  assert.equal(setFrameSrc(frame, src, 'https://my.dashable.app/dashboard/1'), true);
  assert.deepEqual(writes, ['/api/proxy?url=https%3A%2F%2Fexample.com%2Fx']);
});

test('an unconfigured URL resolves to nothing rather than throwing', () => {
  for (const raw of [undefined, null, '', '   ']) {
    assert.equal(resolveWebSnippetSrc(raw, 'none', 'homeassistant.local'), '');
  }
});

test('the iframe sandbox does not pair allow-scripts with allow-same-origin', () => {
  const tokens = WEB_SNIPPET_SANDBOX.split(' ');
  assert.ok(tokens.includes('allow-scripts'), 'snippets need scripts to render');
  // The pair together is close to no sandbox at all, and a proxied snippet is
  // served same-origin with the page, so this absence is the load-bearing part.
  assert.ok(!tokens.includes('allow-same-origin'), 'allow-same-origin must stay out');
  for (const forbidden of ['allow-top-navigation', 'allow-modals', 'allow-popups', 'allow-downloads']) {
    assert.ok(!tokens.includes(forbidden), `${forbidden} must stay out`);
  }
});
