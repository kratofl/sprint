# Architecture

Sprint reads live telemetry from a sim on the driver's PC, renders a dash onto USB wheel screens,
and keeps planning, analysis and setups locally. A cloud API and web app hold shared data. Module
ownership is in [`AGENTS.md`](../../AGENTS.md#module-boundaries); this page records why the pieces
are split the way they are.

```
Sim (LMU shared memory)
  -> Sprint.Games adapter -> TelemetryFrame (Sprint.Desktop.Api)
  -> Sprint.Desktop.Core (telemetry engine, planner, recorder, devices, USB)
  -> Sprint.Desktop.Host  (loopback HTTP, bearer token; draws the wheel with the Rust dash renderer)
  <-> app/desktop         (Electron main + React renderer)
  -> api/ (GraphQL, Postgres + InfluxDB) <-> web/ (Next.js)
```

## The telemetry contract is the spine

Game-specific data is mapped into `TelemetryFrame` at the edge (`app/Sprint.Games`). Everything
downstream — dash, hardware, planner, recorder, engineer, UI — depends only on that contract, so a new
game is one `IGameProvider` and nothing else changes. Provider capabilities (`Results`, `Setups`,
`Schedule`) are optional; `null` means "this game cannot", and the UI hides the entry point rather than
offering an action whose only answer is "unsupported". The contract is mirrored in `packages/types`;
a change to one is a change to both.

Things that describe a plan rather than a car (targets, planned fuel) do not go on the frame. See
[session-planner.md](session-planner.md#target-delivery-to-the-wheel).

Dev recordings (`make dev-app RECORD=1`, `app/Sprint.Games/Recording`) store the mapped frame, so whatever is
not on the frame when a recording is made is gone from it for good. The other cars (`TelemetryFrame.Field`)
come from scoring, which LMU updates ~5 times a second against ~60 frames: the source hands out the same
list until scoring changes, and a recording writes it only on the frames where it changed — `null` on
disk means "unchanged", and `TelemetryRecordingReader` puts the last field back on every frame. Read
recordings through it, not line by line.

## Native host, web UI

There is no native UI. All behaviour lives in `Sprint.Desktop.Core`, which references no UI framework.
`Sprint.Desktop.Host` is a thin adapter: validated JSON in, Core calls, JSON out. The Avalonia client and
the Go/Wails app before it are retired; do not reintroduce either.

- Electron launches the host with a random bearer token. The host binds `127.0.0.1:0` and prints one
  `{ "type": "ready", port }` line on stdout — which is why the host never echoes logs to stdout.
- The token stays in the main process. Renderer windows are sandboxed with context isolation and talk
  to the host only through the preload bridge.
- Every user action is a validated command in `RuntimeCoordinator` (`POST /api/commands`); large or
  async payloads get a focused endpoint. A button whose command the host does not handle is a bug.
- The renderer reads state from one subscription in `App.tsx` via `bridge.ts`, which narrows host JSON
  once. Views render and raise intent; they never fetch.
- Enums cross the wire as names. A new host enum member needs the matching union member in `bridge.ts`.
- All assets and fonts ship locally; the app works offline.

## One look on every OS

The desktop wears the Sprint brand look, the web app's system, on Windows, Linux and macOS alike,
so the desktop and the web read as one product. Windows and Linux used to wear Windows Fluent, and
macOS its own native look with SF, vibrancy and the menus in the menu bar; both were dropped,
because they made Sprint look like an OS utility rather than the product, and two looks doubled
every shell and primitive change. The main process passes `?platform=mac|windows`; the renderer
reads it once and sets `<html data-platform>`, and it changes only two things: ⌘ in place of Ctrl
in the keys (`shell/shortcuts.ts`; ⌘H stays the system's Hide), and on a Mac a left inset in each
window's title bar for the traffic lights (the end of `styles.css`).

- The main process cannot read CSS, so `windowChrome.ts` repeats the colours it paints natively:
  `--window`, `--label` and the surface under the Windows caption buttons (`--window` for the main
  window's strip and the designer's title bar, `--toolbar` for the other windows). Change a token there too. `main.ts` sizes each
  window's caption buttons, or places its traffic lights, to its title bar (`TitleBand`: the
  strip's 32px for the main window, 48px toolbars, the pit wall's 32px).
- The traffic lights are placed in `main.ts` (`trafficLightPosition`) against renderer geometry:
  14px buttons centred on the title bar, from x = 16 to 76. The Mac insets at the end of
  `styles.css` clear them: the strip's brand cell (84px, the mark hidden), the designer's 80px rail, the debug and pit wall bars. Change one side, change the other.
- The menus come from one command registry in the renderer (`shell/commands.ts`, arranged by
  `shell/menus.ts`), drawn by the strip on every OS; the palette and the shell's keys (App.tsx's one
  keydown handler) run the same commands. macOS's own menu bar keeps only the standard roles
  ([`electron/appMenu.ts`](../../app/desktop/electron/appMenu.ts)), for Quit, Hide, Close Window and
  the text-editing keys, and claims none of the app's keys.
- Page actions reach the toolbar through one seam: `TitleBar` hands up a slot and a function
  that measures the toolbar's room on the spot, `App` provides both as `ToolbarActionsContext`, and
  `PageHeader` portals its CommandBar into the slot
  ([`shell/toolbarActions.ts`](../../app/desktop/src/shell/toolbarActions.ts)). Whether the actions
  fit is the pure rule in [`shell/actionsPlacement.ts`](../../app/desktop/src/shell/actionsPlacement.ts)
  (with hysteresis, so a window at the boundary does not bounce them). Room and
  width are read together before paint on every render and whenever the bar resizes; a stored
  width goes stale after navigation or a label change. The content fallback row is drawn with the
  same toolbar-item styles (`.toolbar-items`), so its width there is its toolbar width.
  The toolbar restyles actions by structure, so views keep writing the plain CommandBar: a
  `.button.subtle` with a leading icon turns icon-only (the shell sets its tooltip from the label
  and appends a view's own `title`), and nothing is reordered (Tab order is the visual order). A
  subtle button without an icon, a hand-made toolbar or a per-platform branch in a view breaks
  that. Once portalled, the CommandBar is no longer inside the view's DOM, so view CSS scoped to the
  view does not reach it.
- The Mac scroll edge is CSS only: `.content` names its scroll timeline, `.app` hoists it with
  `timeline-scope`, and the toolbar's `::before` (a sibling of the content) fades in on it — no
  scroll listener, and nothing animates while nothing scrolls. The content spans both grid rows and
  starts below the toolbar by padding (`scroll-padding-top` keeps focused items clear of it).
  Without scroll-driven animation support the bar is always shown.
- macOS labels the Dock tile with the name in the running bundle, and `app.setName()` cannot change
  it. `make dev-app` therefore runs from `app/desktop/.dev/Sprint.app`, an APFS clone of the npm
  Electron.app with a patched `Info.plist` and the Sprint icon
  ([`scripts/dev.mjs`](../../app/desktop/scripts/dev.mjs)). Its executable keeps the name
  `Electron`, which keeps `app.isPackaged` false (dev behaviour, no updater).
- The Mac icons are generated, committed artwork:
  [`scripts/icons/make-mac-icon.mjs`](../../app/desktop/scripts/icons/make-mac-icon.mjs) renders
  `resources/icon-mac.png` (the dev `app.dock.setIcon`, shown unmasked) and `resources/icon.icns`,
  both already shaped to Apple's icon grid (824px body on 1024), because macOS 26+ shrinks a legacy
  `.icns` that does not fit that shape into a grey tile. A proper Icon Composer `resources/icon.icon`
  needs `actool`; packager compiles it automatically when the file exists.

## The frame path

telemetry → host → Rust dash renderer on the screen's publisher thread → RGB565 → USB.

Every dash picture comes from one renderer, the Rust crate in
[`packages/dashboard/renderer`](../../packages/dashboard/renderer): the host calls it natively for
the wheel ([`NativeDashFrameSource`](../../app/Sprint.Desktop.Host/NativeDashFrameSource.cs)), and
the editor, the dash stills and browser displays run the same code compiled to WebAssembly. What
the editor shows is what the wheel shows, and the host's build compiles both forms
(`scripts/build-dash-renderer.mjs`), which is why building needs the Rust toolchain.

- The wheel never leaves the host process: no Electron, no HTTP, no state poll on the path. It
  used to be painted by offscreen Chromium in Electron. Fed from the app's state poll, it ran at
  ~5 fps and 1–2 s behind; in a process of its own it still cost a Chromium per screen and two
  HTTP hops per frame. Nothing the app does may slow the wheel again.
- The renderer runs on the screen's own `ScreenPublisher` thread, the only thread that calls
  it. It redraws only for a new telemetry frame, a new scene, a turn of the wheel's multi-dial, or
  while the last picture depends on time (an alert banner or the dial popup, a held lap-timer
  result); otherwise the publisher sees an unchanged frame and does not resend it. No PNG, JPEG or base64; a busy consumer keeps only the latest frame.
- The slow part of the **scene** (layout, driver name and number, plan targets) is built once per
  change on the reconcile loop (`DashSceneContent`, and `DashMultiDial` for a wheel's dial names
  and colours); the page, the idle flag and where the dial stands are read per frame, so a
  wheel-button page change or a dial turn shows within a frame. A browser display reads the same
  scene ([browser-displays.md](browser-displays.md)).
- A render failure never leaves a frozen picture: the screen shows red and black stripes
  (`ScreenFailurePattern`) and reads `Faulted` with the renderer's reason
  ([diagnostics](../operations/diagnostics.md#wheel-screens)).

Rear-view output captures a desktop region natively and never touches the renderer. Details:
[screen-protocols.md](screen-protocols.md), [dash-rendering.md](dash-rendering.md).

## Local data

Everything the desktop owns lives under `%AppData%\Sprint` (`~/.config/Sprint` on macOS; or
`SPRINT_DESKTOP_DATA_ROOT`): settings,
dashes, devices, setups, session plans, the lap-history corpus, lap traces, diagnostics. Stores write
one file per record where a corrupt file must not cost the rest. Persisted enums use names. Data from
the retired clients is not migrated.

A newer Sprint's files meet an older one after a rollback or a shared lap. So every file Sprint writes
either carries a version its reader checks (binary: lap traces, `.sprintlap`, recordings) or keeps
the fields it does not know (`[JsonExtensionData]` on JSON models), and a breaking change bumps the
version. A single-file store that cannot read its file sets it aside (`AtomicFile.SetAside`) before
falling back to defaults, so its next save does not overwrite what a newer build wrote.

## Cloud

`api/` is .NET 10 + HotChocolate GraphQL over Postgres (relational) and InfluxDB (live telemetry time
series); shared DTOs live in `app/Sprint.Contracts`. The desktop's cloud traffic is sign-in and sync
(`SprintCloudClient`), the live telemetry stream while syncing, plus GitHub release checks and
update downloads. Sign-in, live and engineer access: [live-telemetry.md](live-telemetry.md). Deployment: [operations/deployment.md](../operations/deployment.md).
