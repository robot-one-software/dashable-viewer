# 0.11.1

- **Security: a web snippet can no longer run script in the page that hosts
  the panel.** The Web Snippet widget put its configured `url` and
  `preloadUrl` into `iframe.src` without checking the scheme, and the iframe
  had no `sandbox` attribute. A `javascript:` URL therefore ran inside the
  Home Assistant frontend, as whoever opened the panel. Both URLs are now
  parsed with `new URL()` and refused unless the protocol is exactly `http:`
  or `https:`, and a refusal is shown in the widget rather than passed over in
  silence. Reported by [@frenck](https://github.com/frenck) in the HACS
  default-catalogue review of
  [dashable-ha-panel](https://github.com/robot-one-software/dashable-ha-panel)
  ([hacs/default#9188](https://github.com/hacs/default/pull/9188)) — thank you.

  The iframe now carries `sandbox="allow-scripts allow-forms"`.
  `allow-same-origin` is deliberately not in that list: without it the frame
  gets an opaque origin, so a snippet's scripts cannot reach the Home
  Assistant frontend's DOM, cookies or storage. `allow-top-navigation`,
  `allow-modals`, `allow-popups` and `allow-downloads` are absent too, so a
  page the dashboard merely displays cannot navigate the panel away, block it
  behind an `alert()`, or spawn windows.

  Two consequences for existing dashboards, both deliberate:

  - A snippet URL written without a scheme (`example.com/x`) or as a
    protocol-relative URL (`//example.com/x`) is now refused instead of being
    resolved against the page. In the Home Assistant panel those never
    worked; now the widget says so.
  - A snippet that needs cookies or local storage of its own — anything
    behind a login — will not work inside an opaque origin.

- The repository now runs its own tests: `npm test`, on node's built-in test
  runner, so there is no test framework or extra dependency in the tree. The
  ten tests covering the URL guard above are included, and the Build workflow
  runs them on every push. They are mutation-checked: disabling the scheme
  check fails exactly the three that assert a `javascript:` URL is refused,
  and leaves every proxy-construction test passing.

# 0.11.0

First public export of the viewer source. See
[SOURCE.json](SOURCE.json) for the Dashable app commit each export comes from,
and the [Build workflow](.github/workflows/build.yml) for how the panel bundle
is produced from it.
