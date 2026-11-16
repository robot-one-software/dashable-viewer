# Dashable viewer

This is the source of the dashboard viewer that
[Dashable for Home Assistant](https://github.com/robot-one-software/dashable-ha-panel)
ships as `custom_components/dashable/frontend/dashable-panel.js`. It renders
dashboards built in [Dashable](https://dashable.app) inside Home Assistant as
a sidebar panel, talking only to the local Home Assistant websocket.

The viewer is the same widget engine the Dashable web app uses. The app's own
integrations (Firebase, accounts, the Next.js runtime, text-to-speech) are
swapped for inert stubs at build time, and the build fails if any Firebase
module reaches the bundle.

## How the shipped bundle is traced to this repository

- Every tag `vX.Y.Z` here has a GitHub release carrying the built
  `dashable-panel.js` and its SHA-256, produced by the [Build workflow](.github/workflows/build.yml),
  which builds twice and fails if the two outputs differ.
- The panel repository pins one tag in its `viewer-source.json`. Its release
  workflow checks this repository out at that tag, rebuilds, and refuses to
  publish if the rebuilt file does not match the committed bundle byte for byte.
- `SOURCE.json` records the commit of the Dashable app repository each export
  came from. That repository is private; the commit is recorded so a panel
  release can be traced all the way back.

## Build

Node 22 or newer.

```bash
npm ci
npm run build        # → viewer/dist/dashable-panel.js
npm run build:map    # the same, plus a sourcemap
npm run typecheck
```

`viewer/dev/index.html` is a small static harness that loads the built bundle
with the sample `viewer/dev/dashboard.json`, for working on the viewer without
a Home Assistant instance.

## Layout

| Path | What it is |
|---|---|
| `viewer/src/main.tsx` | Entry: defines the `<dashable-panel>` custom element Home Assistant mounts. |
| `viewer/src/hass.ts`, `hassAdapter.ts` | Bridges the `hass` object Home Assistant hands a panel to the app's connection store. |
| `viewer/src/stubs/` | Inert replacements for the app-only modules, wired in `viewer/vite.config.ts`. |
| `src/components/dashboard/` | The widget renderers, shared with the web app. |
| `src/stores/`, `src/lib/`, `src/hooks/`, `src/types/` | The state, helpers and types those renderers need. |
| `src/app/globals.css`, `tailwind.config.ts` | The stylesheet and Tailwind theme the widgets are styled with. |

## How this repository is produced

The files under `src/` and `viewer/` are exported from the Dashable app
repository by a script that walks every import from the viewer entry (value
imports, type-only imports and stylesheets) and copies exactly those files,
with their paths unchanged so the `@` alias resolves the same way. The
`package.json` is generated at the same time, with each package the closure
imports pinned to the version the app was built with.

Because the files are mirrored, pull requests here cannot be merged directly;
a change has to land in the app and flow back with the next export. Bug
reports and suggestions are welcome on the
[panel repository's issue tracker](https://github.com/robot-one-software/dashable-ha-panel/issues).

## License

[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

"Dashable" and the Dashable logos are trademarks of Robot One Software and are
not covered by the license; see [NOTICE](NOTICE). Robot One Software, as the
copyright holder, also uses this code in the Dashable web and iOS apps under
its own terms.

Home Assistant is a trademark of the Open Home Foundation.
