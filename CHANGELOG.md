# 0.18.0

Fixes from the last week of December 2026, so a dashboard drawn in the
panel matches the same dashboard in the current Dashable editor.

- **WebRTC Player.** The player reports the stream's real size once the
  picture arrives, and again if it changes, so a camera set to match its
  stream keeps the camera's shape. The stream is detached when live view
  ends, so no frozen frame is left behind.
- **Status Grid.** Tiles at their largest size are set out in a block shaped
  like the box, not stacked in the fewest columns. The details panel follows
  the font size, and the map says so when nothing has a place yet.
- **Collection.** A filter row that is still being filled in filters nothing,
  instead of hiding every record. With no matching records the collection
  shows a short message in place of an empty template.
- **Conditions.** A condition on the clock's time of day reads its value as a
  time, and Entity Value conditions can change the animation.
- **Flip Widget.** New flip widgets hide their other sides by default, so
  three or more views do not show through the front.
- Dependencies: nanoid 3.3.20, postcss 8.5.23.

# 0.17.0

Everything added to Dashable in December 2026, so dashboards built with the
new components and the Marketplace's ready-made cards draw in the panel.

- **New: Status Grid.** The health of many entities at a glance, filled by
  a rule rather than a list (every Uptime Kuma monitor, every UniFi device,
  any mix of integration, kind, device class, name, area or label). Drawn
  as a honeycomb, squares or circles, a list, counts, one stacked bar, a
  network tree read from the devices' uplinks, or markers on a map of the
  world. The land outline is Natural Earth 1:110m (public domain).
- **New: Speaker Group and Music Browser.** Tap rooms in and out of a
  player's group with a volume bar per room, and browse, search or queue a
  Music Assistant library.
- **New: Radial Gauge, Chart, Breakdown and Trend.** Radial Gauge takes
  over from Gauge and Radial Progress (six shapes, up to four rings, and a
  drag-to-set dial); Chart draws area, line, bars, step and timeline and
  reads long-term statistics on long ranges; Breakdown compares several
  entities as a donut, pie, bars, heatmap or dot grid; Trend is a one-line
  "change since". Linear Gauge gains a goal marker, a range band, a second
  value and past-100% behaviour. Gauges and charts on existing dashboards
  keep rendering.
- **Controls.** A Raise / Lower a Value tap action; the Slider sets
  thermostats, water heaters, humidifiers, fans, covers, a light's colour
  temperature and a track's position; the Select dropdown chooses a
  thermostat's mode, preset, fan or swing, a player's source or sound mode,
  a light's effect and more.
- **Values.** A track's live position, time remaining and progress, and a
  weather entity's daily and hourly forecast, can be read by path like any
  attribute.
- **Conditions.** A colour (background, text, border, a gauge's fill) can
  follow an entity's attribute, and a rule can be switched off.

# 0.16.0

- **New: Curator widget.** One [ha-curator](https://github.com/robot-one-software/ha-curator)
  feed sensor as a finished news block, with the card's five layouts
  (list, grid, feature, rotate, headlines), its sort, category filter,
  image position, aspect and fit, breaking and rank marks, relative or
  absolute times, and the card's status banners for a stale, paused or
  not-yet-refreshed feed. Dashable adds separate typography for headlines,
  summaries, metadata and the title, accent, chip and divider colours, a
  rotation interval with hover pause and dots, and conditional styling.
  Renders inside Groups and Flip faces like any other widget.

# 0.15.1

- **Fix: collection images flickered in the panel.** Every Home Assistant
  state change hands the panel a full state map, and the entity store
  replaced its record with it, dropping the collection record entities
  Dashable publishes itself for one render; widgets bound to a record
  cleared and redrew. The store now keeps those entities across a refresh,
  and an entity Home Assistant has not changed keeps its object, so widgets
  no longer re-render on unrelated state changes.

# 0.15.0

- **New: Collection widget.** Lays out the records of a JSON array (a feed
  sensor's attribute, a REST or template sensor, a Dashable list) with any
  widgets as the template, then rotates, slides or tickers through them, or
  shows them as a grid or feed. Each record publishes as a
  `collection:<id>:record` entity so the template's widgets bind to it like
  any other. Slide and grid styles, navigation arrows and dots, placeholders
  while a record is missing, and starter layouts. The next page is mounted
  hidden so its pictures are loaded before it slides in, and the outgoing
  page keeps its pictures as it leaves.
- **New: Image widget fallbacks.** A second source (a static URL or another
  entity attribute) is shown when the first has no picture or fails to load;
  a choice of what to show when neither has one (nothing, the last picture,
  or a placeholder); the opacity gradient gains direction, shape, start, end
  and end-opacity controls; and an image position for contain and cover.
- **New: your own Google Fonts.** A dashboard carries the fonts its widgets
  use from the account's font library (Settings → Fonts in the app), so a
  panel renders them without any setup here.
- **New: text style.** Italic, line height, letter spacing, case and
  decoration on Entity Value, Label, Button, Countdown, Announce, Historical
  Ticker and Entity Table, also as conditional overrides and in style
  templates. The built-in fonts load their true italic faces, and Montserrat
  now loads.
- **Fix: a condition's position override** edited on the app canvas is
  honoured as stored, and containers (groups, flip widgets, collections) are
  recognised wherever a widget's parent matters.

# 0.14.0

- **New: one conditional styling engine.** Rules can hold several clauses
  combined with all or any, each negatable, and a case rule applies exactly
  one branch (first match, with an optional otherwise). A clause can watch an
  entity's state, an attribute, its last changed or last updated time, or
  the clock (date-time, time of day, weekday, date, or a date in any year).
  New operators: between, in, within (today, this week, last month, the last
  7 days, ...). Values may be typed, a date-time, an expression relative to
  now ("now-10m", "start_of_week", "end_of_month-1d"), or another entity.
  Time windows wrap past midnight and date ranges past New Year, and
  time-sensitive rules re-evaluate on their own at the moment they can
  flip, so dwell times need no helper sensor.
- **Fix: conditions on every widget type.** Gauge, Radial Progress,
  Thermostat, Power Button, the clocks and the other widgets whose component
  never read their rules now honour hide and show, position, size, opacity,
  background, border and animation overrides. The Image widget now applies
  the opacity override to its frame. Old flat rules work unchanged.
- **Fix: scene lighting overrides turn lighting on.** A matched fixed-time
  or palette override now lights the widget while the condition holds even
  when its own scene lighting is off. The new "Replace all settings" mode
  carries a complete scene lighting config, so a case rule can give each
  weather state its own lighting.
- **New: Screen / TV light type on the Light Source.** The box is the panel:
  an optional lit face and a soft halo spilling from all four edges, with a
  shorter reach and the cool white a TV throws. A bound media player counts
  as lit while playing, paused or idle. Light effects add a TV flicker
  preset, an Amount slider that scales every preset, and Scene changes: a
  second colour the glow cuts to and drifts between, like a film changing
  scenes.
- **New: Last changed and Last updated in every value source**, so an
  Entity Value, Button or Image can show how long since a door opened or
  motion was seen. Prefix and suffix transforms and Entity Display read them
  too. Home Assistant resets both on restart for most entities.

# 0.13.3

- **New: Room lights in Scene Lighting.** With any source other than Light
  entity, add the room's real lamps as room lights: while the scene is dark,
  a lamp that is on lifts it in its own colour, as strong as it is bright,
  and by day the lamps change nothing. A Lift slider sets how far they take
  the dark away. A sun-driven room now goes dark at night and lights up
  again when its lamps come on.
- **New: several lights in the Light entity source.** The brightest sets the
  strength and their colours blend by brightness.
- **New: Soften all edges on the Visual Box edge fade.** One-direction and
  radial fades also fade every edge in by a share of the box, so the sides
  the fade leaves solid, and the corners a radial misses, dissolve too, even
  with the fade reaching beyond the box.
- **New: "Let widgets reach past the group".** A group can stop clipping its
  widgets, so light glows and edge-fade spill paint as they would ungrouped
  when widgets are grouped to move as one. Off by default.

# 0.13.2

- **Fix: Scene Lighting on the Image widget now works.** It used the picture
  as a CSS mask so only its opaque pixels were lit, and browsers refuse a
  cross-origin image there, so for pictures served by Home Assistant or
  cloud storage the lighting never rendered. The tint and key light are now
  an SVG filter on the picture's own pixels, which works from any origin,
  for chroma-keyed frames and for video, and still leaves the transparent
  surround alone. The look eases over the configured fade.
- **New: Edge Fade on the Visual Box.** The box, its effects and its Scene
  Lighting dissolve into the dashboard instead of ending at a hard edge: one
  direction towards any side or corner, radial with a movable centre, or
  each chosen edge by an adjustable width, with "solid until" and strength.
  "Reach beyond the box" paints the box larger than its bounds so the fade
  runs out past them and nothing square is left; the widget's own bounds
  still take taps and drags.

# 0.13.1

- **New: time values on Gauge, Linear Gauge and Radial Progress.** Under
  Data Source, "Interpret value as" reads the value as a length of time
  (`00:20:20`, a timer's `0:20:20`, `1200` with unit `s`, `15 min`) shown in a
  unit of your choice, or as the live time since or until a moment: a timer's
  `finishes_at`, an `input_datetime`, or the entity's last change. Value
  Source can now pick "Last changed" and "Last updated". Live modes tick on
  one shared interval that pauses while the tab is hidden.
- **New: a Time transform on Entity Value.** A duration, or the time since
  or until a moment, as compact text (`1h 20m`) or as a number in one unit.
- **Countdown rewritten.** Four sources: a fixed moment; a moment from an
  entity plus an offset ("turns off 5 minutes after it last changed"); a
  remaining time the entity already reports, counted down locally between
  updates; and the existing triggered mode. Count up or down, run only while
  the entity's state matches, and show units, a clock or compact text.
  Completion runs once, on the moment it is observed; a countdown that was
  already over when the page opened does not fire again. Existing countdowns
  keep their appearance and settings.
- **Fix: `last_changed` now reaches widgets.** The panel's entity adapter
  dropped it, so the 0.13.0 "State change only" auto-hide trigger behaved as
  "Any update". It now restarts only on a change of the state value.

- Built from app commit `19552b1a`. Every app commit since the `v0.13.0`
  export (`c5055bad`) is one of the changes above.

# 0.13.0

- **New: the Light Source widget.** A glow that follows a light entity: its
  colour and brightness come from the light, it spills onto neighbouring
  widgets, reflections land on the floor beneath it, and when the light turns
  off it fades out in the last colour it showed rather than snapping to grey.
  The apex can be cropped so a lamp sitting at the top of a tile does not glow
  past it.
- **New: Scene Lighting.** An ambient light for dashboard backgrounds and
  Visual Boxes, so a whole dashboard, or one panel of it, takes a tint from
  the scene.
- **New: Text flow on Entity Value and Label.** Wrap (as before) or keep the
  text on a single line, and choose what happens when it does not fit: clip,
  ellipsis, bounce (slide to the far end, pause, slide back) or marquee (a
  continuous loop with a gap). Single lines move sideways; wrapped text taller
  than its box moves upwards. Speed and pause are adjustable, nothing moves
  while the text fits, and `prefers-reduced-motion` falls back to clip.
  Dashboards that set none of this render exactly as before.
- **New: auto-hide on Groups.** A group can watch an entity, or one attribute
  of it (a media player's title, say), appear whenever that changes and hide
  itself again after a quiet period, with the same timeout and hide animations
  the Entity Value already had. Both gain a trigger choice: any update, or a
  state change only.

- Built from app commit `c5055bad`. Every app commit since the `v0.12.1`
  export (`4b8a7684`) is one of the features above or its follow-up fixes;
  no unrelated change rode along.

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
