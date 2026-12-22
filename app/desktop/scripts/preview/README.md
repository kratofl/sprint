# Desktop preview harness

Renders any desktop view without the app or the native host, light or dark, so a
UI change can be screenshotted and checked against `docs/design/DESIGN.md`. The
look is the same on every OS; `platform=mac` shows a Mac's keys (⌘) and the room
the title bars leave for its traffic lights. Works the same on Windows and macOS.

Run everything from `app/desktop`. The commands are the same in PowerShell and sh;
`--out` takes an absolute path.

```sh
# 1. Build the renderer and write dist/preview.html
node scripts/preview/build-preview.mjs              # vite build + preview page
node scripts/preview/build-preview.mjs --skip-build # reuse the current dist/
node scripts/preview/build-preview.mjs --sample     # force the synthetic state

# 2. Screenshot a view (Electron, 1440×900 by default)
node scripts/preview/screenshot.mjs --view Devices --theme dark --out <abs>/devices-dark.png
node scripts/preview/screenshot.mjs --view Home --theme light --query "palette=1" --out <abs>/home.png
node scripts/preview/screenshot.mjs --view Devices --theme dark --query "platform=mac" --out <abs>/devices-mac-dark.png

# Retake the README's and driver guide's screenshots (assets/screenshots/, dark and light) after a visible UI change.
# Runs the real app on the recordings first (capture-run.mjs, about five minutes; see State payloads)
node scripts/preview/readme-shots.mjs
```

You can also open `dist/preview.html?view=Settings&theme=dark` in a Chromium
browser launched with `--allow-file-access-from-files`.

## Design mockups

A mockup is three options, A, B and C, built from the app's own components, primitives and tokens
and shown where they will live: on their page inside the real app shell (rail, toolbar,
status bar; a `PageHeader`'s actions land in the toolbar as on a real page), or as one of the app's
windows. Never hand-written HTML with its own CSS: that drifts from the design system.

1. Write `src/mockups/<name>.tsx` (gitignored, type-checked with the app). It default-exports a
   `Mockup` (`src/mockup/mockup.ts`): `{ view: 'Analysis', variants: { A, B, C } }`, or
   `{ window: 'pitwall' | 'designer' | 'hud', variants }`. Each option is a component; compose the
   real views and components, and put CSS for a genuinely new shape next to it
   (`src/mockups/<name>.css`, scoped under one class, tokens only).
2. Shoot it: `node scripts/preview/mockup.mjs <name>` — builds the preview, screenshots A/B/C in
   dark and light into `.dev/mockups/<name>/`, and writes `sheet.html` comparing them. Options:
   `--size 1600,900` (the pit wall), `--query "platform=mac&click=..."` (a Mac's keys and
   inset, open a dialog first), `--clip x,y,w,h` (the part that differs, also shown at full size),
   `--themes dark`, `--skip-build`, `--dist dist-<slug>`.
3. Read every PNG, then show the sheet: its contents as `html` to T3's `html_preview`, then
   `html_render`. Each picture fits the width; tapping one shows it at full size.

Once an option is picked, build it into the real view and delete the mockup file. Only the preview
build mounts mockups (`?mockup=<name>&variant=A`, built with `--mode preview`); every other build
drops them.

## Query parameters

| Parameter | Effect |
| --- | --- |
| `view=<AppView>` | `Home`, `SessionPlanner`, `Analysis`, `Setups`, `Dashes`, `Devices`, `RaceEngineer`, `Settings`, `Help` |
| `theme=light\|dark` | Forces a theme; omitted follows the OS |
| `units=Imperial` | The driver chose imperial units: Settings shows it, and every dash picture prints mph, °F, psi and gallons. Default: metric |
| `newerDash=1` | A dash file a newer Sprint wrote (`incompatibleDashes`): the Dashes page says which Sprint to update to |
| `logo=<AppLogo>` | Settings › Appearance › Logo: `Stable`, `Beta` or `Dev` puts that mark in the menu strip and the designer. Default: none picked, the build's own |
| `platform=mac\|windows` | The OS Electron would pass: `mac` gives ⌘ shortcuts and the title bars' left inset for the traffic lights, nothing else; omitted is `windows`, which Linux gets too |
| `screenState=<state>` | Every USB screen reports that state (`ScreenConnectionState`), e.g. `PermissionDenied` for a screen without the WinUSB driver or `DeviceBusy` |
| `palette=1` | Opens the command palette |
| `capture=1` | Draws the capture `build-preview.mjs --capture <file>` loaded (State payloads) instead of the sample: its state, lap traces and plan targets, with none of the sample's made-up laps, friends, setups or sessions |
| `version=<x.y.z>` | The version the status bar shows; `readme-shots.mjs` passes the latest release tag. Default: the sample's |
| `update=1` | Reports an available update (Settings dot + the toolbar's update button); also `downloading`, `installing`, `checking`, `idle`, `failed`, `unsupported` |
| `splash=1` | The launch splash window instead of the app (open it at `--size 440,300`) |
| `loading=1` | Nothing arrives: the state, the setups and lap traces stay pending, so every page shows its loading skeleton |
| `frame=none` | Drops the live telemetry frame; dash previews render their no-data state |
| `telemetry=unsupported` | The LMU source reports `Unsupported` with no frame, as on a Mac. The status bar's game link says "Not supported here", and Help's Checks give the reason |
| `overview=new` | The Overview of a driver with no sessions and no plans: every widget's empty state, and Import the game's results as the primary. Default (`view=Home`): 22 sessions of yours over the last 12 weeks (Spa most, the newest today) and friends' bests at four of their tracks, so every figure and chart draws; `recording=ov-0` makes today's the running session. `click=.overview-figure .overview-more` opens a widget's ⋯, `click=.overview-range` the time range, `click=.command-bar .button.tool:not(.overview-range)` turns Edit page on, `focus=.overview-bar-slot:last-child` and `focus=.overview-dot.last` show a tip |
| `import=offer` | The startup results scan finds four sessions, so the import prompt opens; otherwise every scan finds nothing new |
| `sprintWeb=1` | Turns the Sprint web feature flag on: the account row, the setup and the Sprint web group in Settings. Off by default, as the app ships. Any of `account`, `setup`, `servers`, `storage`, `live` or `discord` turns it on as well |
| `firstRun=1` / `firstRun=missing` | The first-run setup instead of the app, with Le Mans Ultimate found (`1`) or not (`missing`); with `platform=mac` it has no game or laps step. Its laps step finds the four sessions of `import=offer`. `click=.first-run .button.primary` goes on a step (repeat it), so three of them reach the laps step |
| `account=signed-in` | The desktop is signed in to Sprint; otherwise the account row reads "Sign in" |
| `setup=first-run` | Sprint web setup has not run yet, so it opens on its welcome step. Any password signs in except `wrong` |
| `servers=none` | The setup's network scan finds no server; otherwise it finds one at `192.168.1.20` |
| `storage=Both` / `storage=Remote` | Where data lives (default: this PC only). `Both` also reports a last upload in Settings |
| `live=<status>` | The live uplink's status in Settings: `Off`, `WaitingForGame`, `Connecting`, `Streaming`, `Reconnecting`. Default: `WaitingForGame` when signed in with `storage=Both`/`Remote`, otherwise `Off` |
| `link=<phase>` | The live link's phase on the Race engineer page: `Off`, `Preparing`, `Inviting`, `Joining`, `Connecting`, `Connected`, `Interrupted`, `Failed`, `Ended`. `linkRole=Engineer` shows the engineer's side where both exist (default: the driver's) |
| `listening=<deviceId>:<function>` | That button function waits for its wheel button, as after Assign, e.g. `listening=sample-usbd480:acknowledge` for an Ack row on Dash settings (`click=.dashes-settings-open`) |
| `devices=off` / `devices=none` | Devices: the wheel is turned off, so its page offers Turn on (`off`), or nothing is added yet, the empty state with Add device (`none`) |
| `found=<id,id>` | The USB scan finds these catalog ids plugged in and not added yet, so Add device shows them under "Plugged in now", e.g. `found=bavarian-omega-v2-pro`. Default: nothing new |
| `discord=1` / `discord=fail` | The server offers Discord sign-in. "Continue with Discord" then waits for the browser until Cancel (`1`), or fails at once with a server error (`fail`) |
| `detect=partial` / `detect=none` | Plans' New plan (`click=.command-bar .button.primary`): the game names the car and track but not the race length and there are no laps here (`partial`), or nothing is detected (`none`). Default: everything is, so the dialog starts filled from the Spa laps (90 L tank). The sample's plans: a daily at Spa the game is in (its practice now, virtual energy; picked first, `click=.property-panel-foot .button` opens it), the 6 hours at Spa coming up, a weekly at Monza in an Oreca (no virtual energy: `dblclick=.flat-rows .planner-row:nth-of-type(3)` opens it) and the Le Mans test done. The daily is armed (Not this one shows); `planState=tracking` puts its race on instead, three laps in (Finish shows); `planState=declined` puts it back to draft with the game still at its car and track (Follow this plan shows, in Session › Plan too); `planState=finished` has it finished after qualifying, its race never driven. `click=[aria-keyshortcuts=F]` opens Filter, `click=[aria-keyshortcuts=D]` Display (URL-encoded) |
| `training=on` / `training=arrange` / `training=none` | The HUD: driving against Ada's shared lap (`on`, Tools › HUD while driving ticked), up to arrange on the monitor (`arrange`), or no lap picked (`none`, HUD while driving greyed). Default: Ada's lap picked, HUD off. Tools › HUD settings… shows the lap and the range (from the palette: `palette=1&click=[id="command-compare.settings"]`, URL-encoded). `fullscreen=1` has a game in exclusive fullscreen: the dialog's warning, and a toast while the HUD is on |
| `hud=<windowId>` | Mounts one training HUD window instead of the app: `delta`, `throttle`, `brake`, `speed`, `steering` or `gear`, with a braking zone ahead of the car, or `arrange` for the palette shown while arranging. `hudArranging=1` shows a window being arranged (edge, ×, grip). Screenshot it at its window size: `--size 240,92` for the delta, `--size 380,160` for a chart, `--size 520,56` for the palette |
| `setups=none` / `setups=unavailable` | Setups: an empty setup folder (`none`) or no game found (`unavailable`). Default: fifteen made-up setups over five cars (the ELMS and the WEC Oreca apart) with their laps; the Porsche 963 is picked with Race v3 (three versions; the oldest has no original, so its Export… says why). `click=.setups-track-row.selected .setups-pill.add` opens the new-variant menu; `focus=.setups-track-row.selected .setups-pill.on&key=Delete` deletes the picked setup (the Undo bar); `click=.explorer-head button` opens the import review of a made-up zip (one file asks for a track, a readme is skipped as no setup); `click=.property-panel-foot .button` opens the setup, then `click=[aria-label="Raise Anti-roll bar rear"]` changes a value, `type=.setup-find input=ride` finds one and `click=.setup-version:nth-child(2)` opens an older version. Tags, saves, new variants, imports, deletes and Undo land on the sample list. `setupExport=refused` turns an export into the game's folder away; `setupSaved=since` has the game save the opened setup a second after it opens, so a change made before then is refused ("Saved in the game since") |
| `analysis=list` / `analysis=lone` | Sessions. Default: the Spa weekend's page, the plan "Spa 6 Hours prep" (`plan-spa-weekend`, done on Sep 28) holding its practice (three runs, out of the garage and back; run 1 on "Race v3", run 2 changed in the garage and not saved, run 3 a newer save), qualifying (out and in laps) and race (a standing start and a stop after lap 7); every lap but practice lap 4 has a made-up line and its sectors, Ada's shared lap is the dashed reference. `focus=.pace-dot:nth-of-type(9)` shows a lap's tip (the hover), `click=.pace-session-card:nth-of-type(1)` focuses the chart on the practice (its run sheet appears: `click=.analysis-runs-toggle` takes run 1 off its chart, `click=.analysis-run-setup.guess` opens the run setup picker with Sprint's guess on top, and `click=.command-bar .button` opens Compare runs with its three runs; `click=.command-bar [aria-haspopup=menu]&click=.menu-item` then adds another run). `click=.analysis-lap-open` opens practice lap 1 in the lap detail, on its Summary page against your best here (quali lap 3): a made-up loop for the map, steering, gear and what the car got, car settings with TC, brake bias and ABS changed mid-lap, three of your notes (one marked from the wheel), and the car's own readings (`car=none` leaves them out). Every lap with a line has its own made-up trace. `click=.lap-page-tabs%20%5Brole%3Dtab%5D:nth-child(2)` shows the Driving page with the car card (`click=.analysis-car-corner.fl .analysis-car-value:nth-of-type(3)` puts the brake temperatures on the page); `click=.command-bar%20button.tool:not(%5Baria-haspopup%5D)` turns Edit page on, where `drag=%5Baria-label%3D%22Engine%20%26%20fuel%22%5D%20.analysis-channel@570,370` carries RPM from the channel list over the Driving page's Speed chart; `focus=.analysis-chart-stack@0.5` puts the charts' cursor mid-lap. `click=.lap-add-anchor%20.button` opens + Lap, and `click=.lap-add-list%20%3E%20div:nth-child(2)%20.lap-add-row` then adds its second row, Ada's lap (it came with two notes and a migration change; the quali laps carry no settings, like an older lap); opening + Lap again and adding `nth-child(3)` makes a set of three. `click=.lap-set-lap:nth-of-type(2)` opens the second lap's list, and `click=.menu-head%20%2B%20.menu-item` then removes it, leaving the lap alone. On the lap page `click=.analysis-pin.note` opens a note's bubble (`.analysis-pin.note.other:last-of-type` one of Ada's) and `click=.analysis-chart-svg@0.62` opens the note editor at that place. `analysis=list` shows the list with the Porsche picked, which holds only the Spa weekend (picked); the Ferrari, the Oreca and the BMW, each with one lone session, sit by class in the sidebar: `click=.sessions-class%20%2B%20.sessions-class%20%2B%20.sessions-class%20.explorer-row` picks the BMW (GT3), `click=.explorer-foot .explorer-row` shows Shared with you (Ada's lap). `analysis=lone` opens the GT3 practice at Spa, a lone session's page (one run of twelve laps). `analysis=many` fills the list with years of racing instead (340 sessions over 20 cars in every class, 12 layouts of 9 circuits). `recording=<sessionId>` is the session being recorded ("Still running"), e.g. `recording=sample-spa-race`. On Setups, Race v3 and Quali have made-up "On track" figures |
| `designer=<dashId>` | Mounts the dash designer window for that dash instead of the app, as Electron opens it from the Dashes page (`state.sample.json` has `default`, `sprint-race`, `hotlap`, …). Screenshot it at a window size, e.g. the default `1440,900`; `click=` works in it, e.g. `click=[role=tab][id$="-settings"]` (URL-encoded in the query) opens the Settings section, `click=.designer-scope-pick:nth-of-type(3)` opens the scope's Class list and `click=[role=menuitemradio]:nth-child(2)` then picks Hypercar, where the sample's Driver Focus dash (`default`) has a version (ABS removed, Fuel a wider battery bar that leaves Position no room); `click=.pw-tab.selected%20.pw-tab-tool` opens the shown page tab's ⋯ menu; a widget on the canvas is selected with `press=` |
| `radio=none` / `radio=showing` | The engineer's radio on a linked page or the pit wall: nothing sent yet (`none`), or on the driver's side "Box now" on the wheel (`showing`). Default: three messages sent, the newest on the wheel, one not acknowledged |
| `pitwall=main` / `pitwall=page:<id>` / `pitwall=tile:<id>` | Mounts a pit wall window instead of the app, linked as the engineer to a made-up Spa race (twelve cars, our #63 third at lap 34, a car alongside on the radar) with the default layout: pages `race`, `car`, `traces`. Screenshot it at `--size 1600,900`. `click=.pw-tab:nth-child(2) [role=tab]` (URL-encoded) opens the Car page, `click=.pw-add-tile` shows the tray of tiles to add, `focus=[data-tile-id=race-track]` shows a tile's arrange tools, and `click=[data-tile-id=race-timing] .pw-tile-tools button:nth-child(2)` (URL-encoded) opens a tile's settings. `pitwallStack=1` stacks Relative, Radar and Damage behind Windows on the Race page, `pitwallAway=car` puts the Car page in its own window, `plan=none` shares no plan, `linkPeer=noFuel` is a driver whose Sprint takes the radio but not a fuel target (the Radio tile's fuel Send is off and says why) |
| `debug=1` | Mounts the dev debug window instead of the app (only the preview and dev builds have it), fed one made-up `/api/debug` message: mid-race at Spa with no lap limit, a wheel screen sending and a browser display nobody watches, an armed plan's targets, the live link up. Screenshot it at its window size, e.g. `--size 460,880` (two columns from `--size 760,880`). `onTop=1` turns Keep on top on, `fullscreen=1` adds the exclusive-fullscreen warning, `debugHost=none` is a Release host without the endpoint |
| `press=<css selector>` / `drag=<css selector>@<dx>,<dy>` | After the clicks, presses the pointer on the first match and lets go (`press=`: what selects a widget on the dash designer's canvas, e.g. `press=.designer-widget-overlay:nth-of-type(5)`), or presses it and moves that many pixels without letting go (`drag=`, after `press=`: a resize mid-drag, e.g. `drag=.designer-resize-handle:nth-of-type(6)@0,-60`). `dblclick=<css selector>` double-clicks between the two (a widget inside a group: a press selects the group) |
| `select=<css selector>=<value>` | Before the clicks, picks `<value>` in that native select as a user would (React sees the change). Repeat it for several. What the dash designer's canvas shows (outside Outline): `select=select%5Baria-label%3D%22Dash%20shows%22%5D%3Dpit` |
| `click=<css selector>` | After the view opens, clicks the first match (waits up to 2s for it). Repeat it to click several things in order, e.g. `click=.devices-side-row:nth-of-type(2)&click=.command-bar .button.destructive` picks the second device and then opens its remove dialog. A trailing `@<fraction>` clicks that far across the element instead, e.g. `click=.analysis-chart-svg@0.62` for a place along a chart. URL-encode the selector if it contains `&`, `#` or `+` |
| `focus=<css selector>` | After the clicks, focuses the first match and points at it (a `pointerover`), for what only focus or hover shows, e.g. a chart's tooltip. A trailing `@<fraction>` points that far across it, e.g. `focus=.analysis-chart-stack@0.5`. The hidden screenshot window never has focus, so focus events alone never fire there |
| `context=<css selector>` | After the clicks, right-clicks the first match (`@<fraction>` across, like `click=`), e.g. `designer=zoned-race&context=.designer-widget-overlay` opens the designer's widget menu |
| `type=<css selector>=<text>` | After the clicks, types that text into that text box as the driver would (React sees the input), e.g. `type=.explorer-search%20input=delta` searches Settings. Repeat it for several |
| `clear=<css selector>` | After the clicks, empties that text box the way the driver deleting its text would (React sees the input). `blur=1` then leaves it, as tabbing away does, e.g. `click=.command-bar .button.primary&clear=.planner-quick-figures .field:first-child input&blur=1` empties New plan's lap time and leaves it |
| `key=<key>` | After the focus, presses that key (`KeyboardEvent.key`, URL-encoded: `%2B` for +) on whatever has focus; repeat it for several. With `focus=.analysis-chart-stack@0.5` on a lap page, `key=%2B&key=%2B&key=%2B` zooms the charts in around mid-lap (the map marks the stretch, Whole lap appears) and `key=ArrowRight` moves the crosshair |
| `lapFile=duplicate` / `lapFile=damaged` | What File › Import a friend's lap… opens (Sessions with `analysis=list`: `click=.explorer-foot .explorer-row&click=.command-bar .button`): Ada's lap at Spa, already in your laps (`duplicate`) or unreadable (`damaged`, an infobar instead of the dialog). Default: a new lap, so the dialog offers Add |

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
- The OS window buttons are missing: in Electron, Windows' caption buttons sit at
  the right end of the menu strip (another window's toolbar), macOS's traffic
  lights in the left inset `platform=mac` leaves for them.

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
  "Replay · <file>" source reads as Le Mans Ultimate. `readme-shots.mjs` draws the overview, plan
  and Sessions shots from one; the device, dashes and pit wall stay on the sample (no
  wheel attached, no laps on Dashes, and a pit wall needs a second Sprint linked as the engineer).
