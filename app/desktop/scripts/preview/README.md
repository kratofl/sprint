# Desktop preview harness

Renders any desktop view without the app or the native host, light or dark, in
the brand look (Windows and Linux) or the macOS look, so a UI change can be
screenshotted and checked against `docs/design/DESIGN.md` and, for macOS, the
`macos-light.html` / `macos-dark.html` mockups. Works the same on Windows and
macOS.

Run everything from `app/desktop`. The commands are the same in PowerShell and sh;
`--out` takes an absolute path.

```sh
# 1. Build the renderer and write dist/preview.html
node scripts/preview/build-preview.mjs              # vite build + preview page
node scripts/preview/build-preview.mjs --skip-build # reuse the current dist/
node scripts/preview/build-preview.mjs --sample     # force the synthetic state

# 2. Screenshot a view (Electron, 1440×900 by default)
node scripts/preview/screenshot.mjs --view Devices --theme dark --out <abs>/devices-dark.png
node scripts/preview/screenshot.mjs --view Home --theme light --query "collapsed=1&palette=1" --out <abs>/home.png
node scripts/preview/screenshot.mjs --view Devices --theme dark --query "platform=mac" --out <abs>/devices-mac-dark.png

# Retake the README's and driver guide's screenshots (assets/screenshots/, dark and light) after a visible UI change.
# Runs the real app on the recordings first (capture-run.mjs, about five minutes; see State payloads)
node scripts/preview/readme-shots.mjs
```

You can also open `dist/preview.html?view=Settings&theme=dark` in a Chromium
browser launched with `--allow-file-access-from-files`.

## Design mockups

A mockup is three options, A, B and C, built from the app's own components, primitives and tokens
and shown where they will live: on their page inside the real app shell (sidebar, toolbar,
status bar; a `PageHeader`'s actions land in the toolbar as on a real page), or as one of the app's
windows. Never hand-written HTML with its own CSS: that drifts from the design system.

1. Write `src/mockups/<name>.tsx` (gitignored, type-checked with the app). It default-exports a
   `Mockup` (`src/mockup/mockup.ts`): `{ view: 'Analysis', variants: { A, B, C } }`, or
   `{ window: 'pitwall' | 'designer' | 'hud', variants }`. Each option is a component; compose the
   real views and components, and put CSS for a genuinely new shape next to it
   (`src/mockups/<name>.css`, scoped under one class, tokens only).
2. Shoot it: `node scripts/preview/mockup.mjs <name>` — builds the preview, screenshots A/B/C in
   dark and light into `.dev/mockups/<name>/`, and writes `sheet.html` comparing them. Options:
   `--size 1600,900` (the pit wall), `--query "platform=mac&click=..."` (the Mac look, open a
   dialog first), `--clip x,y,w,h` (the part that differs, also shown at full size),
   `--themes dark`, `--skip-build`, `--dist dist-<slug>`.
3. Read every PNG, then show the sheet: its contents as `html` to T3's `html_preview`, then
   `html_render`. Each picture fits the width; tapping one shows it at full size.

Once an option is picked, build it into the real view and delete the mockup file. Only the preview
build mounts mockups (`?mockup=<name>&variant=A`, built with `--mode preview`); every other build
drops them.

## Query parameters

| Parameter | Effect |
| --- | --- |
| `view=<AppView>` | `Home`, `SessionPlanner`, `OnTrack`, `Analysis`, `Setups`, `Dashes`, `Devices`, `RaceEngineer`, `Settings`, `Help` |
| `theme=light\|dark` | Forces a theme; omitted follows the OS |
| `units=Imperial` | The driver chose imperial units: Settings shows it, and every dash picture prints mph, °F, psi and gallons. Default: metric |
| `newerDash=1` | A dash file a newer Sprint wrote (`incompatibleDashes`): the Dashes page says which Sprint to update to |
| `logo=<AppLogo>` | Settings › Appearance › Logo: `Stable`, `Beta` or `Dev` puts that mark in the sidebar and the designer. Default: none picked, the build's own |
| `platform=mac\|windows` | The look Electron would pick on that OS; omitted is the brand look (`windows`), which Linux wears too |
| `screenState=<state>` | Every USB screen reports that state (`ScreenConnectionState`), e.g. `PermissionDenied` for a screen without the WinUSB driver or `DeviceBusy` |
| `collapsed=1` | The sidebar folded to a rail of icons (on macOS: hidden, the toolbar offers it back) |
| `palette=1` | Opens the command palette |
| `capture=1` | Draws the capture `build-preview.mjs --capture <file>` loaded (State payloads) instead of the sample: its state, lap traces and plan targets, with none of the sample's made-up laps, friends, setups or sessions |
| `version=<x.y.z>` | The version the status bar shows; `readme-shots.mjs` passes the latest release tag. Default: the sample's |
| `update=1` | Reports an available update (Settings dot + the toolbar's update button); also `downloading`, `installing`, `checking`, `idle`, `failed`, `unsupported` |
| `splash=1` | The launch splash window instead of the app (open it at `--size 440,300`) |
| `loading=1` | Nothing arrives: the state, the setups and lap traces stay pending, so every page shows its loading skeleton |
| `frame=none` | Drops the live telemetry frame; dash previews render their no-data state |
| `telemetry=unsupported` | The LMU source reports `Unsupported` with no frame, as on a Mac. The Overview's game card reads "Not supported here", the status bar's game link says so too, and Help's Checks give the reason |
| `import=offer` | The startup results scan finds four sessions, so the import prompt opens; otherwise every scan finds nothing new |
| `sprintWeb=1` | Turns the Sprint web feature flag on: the account row, the setup and the Sprint web group in Settings. Off by default, as the app ships. Any of `account`, `setup`, `servers`, `storage`, `live` or `discord` turns it on as well |
| `firstRun=1` / `firstRun=missing` | The first-run setup instead of the app, with Le Mans Ultimate found (`1`) or not (`missing`); with `platform=mac` it has no game or laps step. Its laps step finds the four sessions of `import=offer`. `click=.first-run .button.primary` goes on a step (repeat it), so three of them reach the laps step |
| `account=signed-in` | The desktop is signed in to Sprint; otherwise the account row reads "Sign in" |
| `setup=first-run` | Sprint web setup has not run yet, so it opens on its welcome step. Any password signs in except `wrong` |
| `servers=none` | The setup's network scan finds no server; otherwise it finds one at `192.168.1.20` |
| `storage=Both` / `storage=Remote` | Where data lives (default: this PC only). `Both` also reports a last upload in Settings |
| `live=<status>` | The live uplink's status in Settings: `Off`, `WaitingForGame`, `Connecting`, `Streaming`, `Reconnecting`. Default: `WaitingForGame` when signed in with `storage=Both`/`Remote`, otherwise `Off` |
| `link=<phase>` | The live link's phase on the Race engineer page: `Off`, `Preparing`, `Inviting`, `Joining`, `Connecting`, `Connected`, `Interrupted`, `Failed`, `Ended`. `linkRole=Engineer` shows the engineer's side where both exist (default: the driver's) |
| `listening=<deviceId>:<function>` | That button function waits for its wheel button, as after Assign, e.g. `listening=sample-usbd480:acknowledge` for an Ack row on Dashes > Settings (`click=.dashes-settings-open`) |
| `found=<id,id>` | The USB scan finds these catalog ids plugged in and not added yet, so Add device shows them under "Plugged in now", e.g. `found=bavarian-omega-v2-pro`. Default: nothing new |
| `discord=1` / `discord=fail` | The server offers Discord sign-in. "Continue with Discord" then waits for the browser until Cancel (`1`), or fails at once with a server error (`fail`) |
| `detect=partial` / `detect=none` | Session planner's Quick plan (`click=.command-bar .button.primary`): the game names the car and track but not the race length and there are no laps here (`partial`), or nothing is detected (`none`). Default: everything is, so Quick plan's calculator starts filled from the Spa laps (90 L tank). The calculator and the New plan sheet's figures (`click=.command-bar .button:nth-of-type(2)&click=.planner-steps li:nth-child(3) .planner-step`) are worked out over the payload's laps the way the host does |
| `training=on` / `training=arrange` / `training=none` | On track: training (`on`), the HUD up to arrange on the monitor (`arrange`), or no lap was ever recorded (`none`). Default: laps listed with two friends' laps, Ada's picked, HUD off; every lap with a line gets a made-up one, so `click=.ontrack-laps .list-row:nth-of-type(2)` opens a lap page and `click=.command-bar .button` opens compare. `chase=none` picks no lap. `fullscreen=1` adds the exclusive-fullscreen warning |
| `hud=<windowId>` | Mounts one training HUD window instead of the app: `delta`, `throttle`, `brake`, `speed`, `steering` or `gear`, with a braking zone ahead of the car, or `arrange` for the palette shown while arranging. `hudArranging=1` shows a window being arranged (edge, ×, grip). Screenshot it at its window size: `--size 240,92` for the delta, `--size 380,160` for a chart, `--size 520,56` for the palette |
| `setups=none` / `setups=unavailable` | Setups: an empty setup folder (`none`) or no game found (`unavailable`). Default: fifteen made-up setups over five cars (the ELMS and the WEC Oreca apart) and four circuits, Silverstone in two layouts; the Porsche 963 is picked, `click=.setups-group-head` opens its first circuit, `click=.class-lmp2-elms .browse-car` picks the ELMS Oreca; `click=.setups-row-open` opens Race v3 (three versions, `click=.setups-version:nth-child(2)` opens an older one; the oldest, `nth-child(3)`, has no original, so Export… is unavailable and says why), `click=.setups-tag-button` opens a setup's tag menu (a tag lands on the sample list), `click=.command-bar .button` opens compare, and on a setup's page `click=.command-bar .button:nth-child(2)` exports it (saved; `setupExport=refused` turns away the game's folder) |
| `analysis=list` | Analysis: the sessions list (seven sessions over four cars and tracks, with an imported race and a friend's shared lap); `analysis=many` fills it with years of racing instead (340 sessions over 20 cars in every class, 12 layouts of 9 circuits) for Recent, the classes and "Show more". Without it the sample opens a Spa practice session in three runs (out of the garage and back) with tyres and fuel per lap; run 1 carries "Race v3", run 2 was changed in the garage and not saved (Sprint's guess for its setup, a rear ARB and brake bias change from the car), run 3 a newer save of "Race v3"; every lap but lap 4 has a made-up line. `click=.analysis-lap-open` opens lap 1 on its own page (a made-up loop for the map, steering, gear and what the car got, car settings with TC, brake bias and ABS changed mid-lap, three of your notes (one marked from the wheel), and the car's own readings for the car card and its charts: `click=.analysis-car-corner.fl .analysis-car-value:nth-of-type(3)` puts the brake temperatures on the page, `drag=%5Baria-label%3D%22Engine%20%26%20fuel%22%5D%20.analysis-channel@520,70` carries RPM from the channel list over the Speed chart, `focus=.analysis-chart-stack@0.5` puts the charts' cursor mid-lap, `car=none` leaves the car's readings out, as on a lap recorded before they were kept), and adding `click=.analysis-lap-actions [aria-haspopup=menu]` opens Compare with… (then `click=.analysis-pick-row:last-of-type` compares with Ada's shared lap, which came with two notes and a migration change; the Quali laps carry no settings, like an older lap); on the lap page `click=.analysis-pin.note` opens a note's bubble (`.analysis-pin.note.other:last-of-type` one of Ada's) and `click=.analysis-chart-svg@0.62` opens the note editor at that place; `click=[role=radio]:nth-child(2)` with `analysis=list` shows Shared; `click=.command-bar .button` on the session opens Compare runs with its three runs (then `click=.command-bar [aria-haspopup=menu]&click=.menu-item` adds the quali's run), `click=.analysis-runs-toggle` takes run 1 off the Runs chart, `click=.analysis-run-setup.guess` opens the run setup picker with Sprint's guess on top (it opens upward near the window bottom); on Setups, Race v3 and Quali have made-up "On track" figures |
| `designer=<dashId>` | Mounts the dash designer window for that dash instead of the app, as Electron opens it from the Dashes page (`state.sample.json` has `default`, `sprint-race`, `hotlap`, …). Screenshot it at a window size, e.g. the default `1440,900`; `click=` works in it, e.g. `click=[role=tab][id$="-settings"]` (URL-encoded in the query) opens the Settings section; a widget on the canvas is selected with `press=` |
| `radio=none` / `radio=showing` | The engineer's radio on a linked page or the pit wall: nothing sent yet (`none`), or on the driver's side "Box now" on the wheel (`showing`). Default: three messages sent, the newest on the wheel, one not acknowledged |
| `pitwall=main` / `pitwall=page:<id>` / `pitwall=tile:<id>` | Mounts a pit wall window instead of the app, linked as the engineer to a made-up Spa race (twelve cars, our #63 third at lap 34, a car alongside on the radar) with the default layout: pages `race`, `car`, `traces`. Screenshot it at `--size 1600,900`. `click=.pw-tab:nth-child(2) [role=tab]` (URL-encoded) opens the Car page, `click=.pw-add-tile` shows the tray of tiles to add, `focus=[data-tile-id=race-track]` shows a tile's arrange tools, and `click=[data-tile-id=race-timing] .pw-tile-tools button:nth-child(2)` (URL-encoded) opens a tile's settings. `pitwallStack=1` stacks Relative, Radar and Damage behind Windows on the Race page, `pitwallAway=car` puts the Car page in its own window, `plan=none` shares no plan, `linkPeer=noFuel` is a driver whose Sprint takes the radio but not a fuel target (the Radio tile's fuel Send is off and says why) |
| `debug=1` | Mounts the dev debug window instead of the app (only the preview and dev builds have it), fed one made-up `/api/debug` message: mid-race at Spa with no lap limit, a wheel screen sending and a browser display nobody watches, an armed plan's targets, the live link up. Screenshot it at its window size, e.g. `--size 460,880` (two columns from `--size 760,880`). `onTop=1` turns Keep on top on, `fullscreen=1` adds the exclusive-fullscreen warning, `debugHost=none` is a Release host without the endpoint |
| `press=<css selector>` / `drag=<css selector>@<dx>,<dy>` | After the clicks, presses the pointer on the first match and lets go (`press=`: what selects a widget on the dash designer's canvas, e.g. `press=.designer-widget-overlay:nth-of-type(5)`), or presses it and moves that many pixels without letting go (`drag=`, after `press=`: a resize mid-drag, e.g. `drag=.designer-resize-handle:nth-of-type(6)@0,-60`). `dblclick=<css selector>` double-clicks between the two (a widget inside a group: a press selects the group) |
| `select=<css selector>=<value>` | Before the clicks, picks `<value>` in that native select as a user would (React sees the change). Repeat it for several. The dash designer's scope: `designer=default&select=select%5Baria-label%3D%22Class%22%5D%3DHypercar` picks the Hypercar class, where the sample's Driver Focus dash has a version (ABS removed, Fuel a wider battery bar that leaves Position no room) |
| `click=<css selector>` | After the view opens, clicks the first match (waits up to 2s for it). Repeat it to click several things in order, e.g. `click=.devices-tile&click=.command-bar .button.destructive` opens a device and then its remove dialog. A trailing `@<fraction>` clicks that far across the element instead, e.g. `click=.analysis-chart-svg@0.62` for a place along a chart. URL-encode the selector if it contains `&`, `#` or `+` |
| `focus=<css selector>` | After the clicks, focuses the first match and points at it (a `pointerover`), for what only focus or hover shows, e.g. a chart's tooltip. A trailing `@<fraction>` points that far across it, e.g. `focus=.analysis-chart-stack@0.5`. The hidden screenshot window never has focus, so focus events alone never fire there |
| `context=<css selector>` | After the clicks, right-clicks the first match (`@<fraction>` across, like `click=`), e.g. `designer=zoned-race&context=.designer-widget-overlay` opens the designer's widget menu |
| `clear=<css selector>` | After the clicks, empties that text box the way the driver deleting its text would (React sees the input). `blur=1` then leaves it, as tabbing away does, e.g. `click=.command-bar .button.primary&clear=.planner-quick-figures .field:first-child input&blur=1` empties Quick plan's lap time and leaves it |
| `key=<key>` | After the focus, presses that key (`KeyboardEvent.key`, URL-encoded: `%2B` for +) on whatever has focus; repeat it for several. With `focus=.analysis-chart-stack@0.5` on a lap page, `key=%2B&key=%2B&key=%2B` zooms the charts in around mid-lap (the map marks the stretch, Whole lap appears) and `key=ArrowRight` moves the crosshair |
| `lapFile=duplicate` / `lapFile=damaged` | What Import… → A shared lap file… opens (Analysis: `click=.command-bar [aria-haspopup=menu]&click=.menu-item`; On track: `click=.ontrack-laps .card-header .button`): Ada's lap at Spa, already in your laps (`duplicate`) or unreadable (`damaged`, an infobar instead of the dialog). Default: a new lap, so the dialog offers Add |

## How it works

- `preview-stub.js` defines `window.sprint` (the same surface `electron/preload.ts`
  exposes) from a static payload, before the app bundle loads. Commands are
  logged to the console and otherwise ignored; nothing updates live.
- Pages are opened through the app's own inputs (Alt+1…8, ⌘1…8 with
  `platform=mac`, or a click on the pane item for Settings/Help), so production
  code has no preview-only paths (design mockups aside, which only the preview build has). `palette=1` presses Ctrl+K or ⌘K the same way.
- `screenshot.mjs` starts Electron on `screenshot-electron.mjs`, which loads the
  page in a hidden offscreen window at `--size` with a device scale factor of 1,
  so the PNG is exactly that size. Electron gets a throwaway profile
  (`<dist>/electron-profile-<pid>`, deleted afterwards). Its process tree is
  stopped by its own PID after 60s, and swept after a normal exit, through
  `scripts/process-tree.mjs` — never by name.
- `screenshot.mjs` (like `dev.mjs`) drops `ELECTRON_RUN_AS_NODE` from Electron's
  environment; agent shells set it, and Electron would then start as plain Node.
- The preview has no window backdrop, so macOS vibrancy does not show: the sidebar
  draws its `--sidebar` token colour instead. The OS caption buttons are missing
  too; in Electron they sit at the right end of the toolbar.

## State payloads

- `state.sample.json` (committed): synthetic but realistic — LMU telemetry,
  two devices, the shipped "Driver Focus" dash plus six variants filed under every kind of category (built-in, your own, none), three session plans, lap history
  and an analysis selection. Enough to fill every view. Its `dashRefitLosses`
  (what each screen size would leave out of each dash; the host computes it, the stub
  refits nothing) is empty, because no sample dash loses a widget on any size. To see
  the "N widgets don't fit" warnings, put e.g. `{"default": {"portrait-480x800": 3}}` in.
- `state.local.json` (gitignored — it is your own data): a real `/api/state`
  capture. `build-preview.mjs` prefers it when present. Capture it with
  `node scripts/preview/capture-state.mjs [path/to/dotnet]` after
  `dotnet build app/Sprint.Desktop.Host/Sprint.Desktop.Host.csproj -nodeReuse:false`.
  The script starts the host with its own bearer token, reads one state, asks it
  to shut down and stops its process tree by PID if needed; run
  `dotnet build-server shutdown` afterwards.
- A run capture (`.dev/readme-capture/capture.json`, gitignored, rewritten each time): a real
  run's state, lap traces and plan targets, which `capture-run.mjs <out.json>` takes from an agent
  run on the recordings (`app/recordings`) mid-race; its header says what it sets up. The run reads
  setups and results from an empty stand-in folder, never the installed game's, and the replay's
  "Replay · <file>" source reads as Le Mans Ultimate. `readme-shots.mjs` draws the overview, plan,
  On track and Analysis shots from one; the device, dashes and pit wall stay on the sample (no
  wheel attached, no laps on Dashes, and a pit wall needs a second Sprint linked as the engineer).
