---
name: test-sprint-desktop
description: Use when verifying a desktop UI change, before calling desktop work done, or before a release — walks every view and state through the preview harness, then once through real Electron.
---

## Test the Sprint desktop app

Two passes. The preview harness is fast and covers layout and states; it stubs `window.sprint`, so it
cannot catch a broken bridge, preload or host command. Run the real-Electron pass at least once for
any change that sends a command or touches `electron/`, `bridge.ts` or the host.

How to run each: `app/desktop/scripts/preview/README.md` and `docs/operations/development.md`.
Read every screenshot you take. Rules to check against: `docs/design/DESIGN.md`.

### 1. Preview pass (every touched view, light and dark)

For each view you changed — `Home`, `SessionPlanner`, `Analysis`, `Dashes`, `Devices`, `Setups`,
`RaceEngineer`, `Settings`, `Help` — screenshot:

- light and dark;
- the view's actions in the toolbar, and at a narrow `--size` (e.g. `900,700`) their fallback row
  at the top of the content;
- one look on every OS: a shell change also gets a `platform=mac` shot, which must match the
  Windows one except for ⌘ in the shortcuts and the strip's left inset (the room for the traffic
  lights);
- the empty state (`frame=none`, and a state with no records) and the populated state;
- every dialog the view opens (`click=` the trigger), including destructive confirms;
- keyboard: Tab order reaches every control with a visible focus ring; Esc closes dialogs.

Check: at most one primary button per view; status is dot + word; no redundant caption under the
toolbar; tokens only, no hardcoded hex; tabular figures on changing numbers; empty
states explain what to do next instead of showing a blank list.

### 2. Real Electron pass

Use your own hidden run: `make agent-app` (fresh data; `DATA=<copy>` without `devices.json` for real
data, `REPLAY=<recording>` for live telemetry), driven with `app/desktop/scripts/cdp.mjs`
(`shot`, `click`, `type`, `key`, `eval`, `wait`), stopped with `agent-app.mjs stop <run folder>`
(`docs/operations/development.md`). A replay is not a real-game pass. Check:

- (visible `make dev-app` only, the hidden run has no OS chrome) the window opens with the 32px menu
  strip and the OS window buttons in it — Windows: the caption buttons at its right end, in the
  strip's colour; macOS: the traffic lights at its left end, centred in it and clear of the mark, at
  every zoom — and a press on a menu's top item picks it rather than dragging the window; telemetry
  status shows the real link state, never fake live data (on macOS that is `Unsupported`);
- every page on the rail and Alt+1…7 (⌘1…7) opens its view; Ctrl+K (⌘K) opens the
  command palette; Alt+Left (⌘[) goes back;
- each action you touched round-trips: send it, then confirm `/api/state` changed and the view shows
  it — create/edit/delete a plan, arm and stop it; create, edit and delete a dash; add, disable and
  remove a device; duplicate a setup template and edit it;
- destructive actions confirm first; reversible deletes offer undo;
- Settings and device fields survive a restart of the app.

### 3. Release pass (packaged build)

After `make build-app`, launch `app/build/bin/win-unpacked/Sprint.exe` (`mac-<arch>/Sprint.app` on
macOS), or run the installer beside it (`sprint-<version>-setup.exe`): the same shell renders with
data (the bundled host started), the host's `presets/` shipped and Settings shows the stamped version.
The dash renderer shipped too: the Dashes page draws its dashes, and a browser display added on
Devices shows its dash at its address (a wheel screen with red and black stripes, or a display
reading `Faulted`, means the renderer library is missing).

### Report

Say which passes ran, on which OS, and which did not. A preview-only pass is not a real-app check; a
real-app pass on one OS does not cover the other's chrome; a fake screen driver is not a
physical-screen check. Stop every process you started, by PID.
