# Sprint Agent Guide

This is the neutral, agent-facing entrypoint for the Sprint repository. Keep it
short, current, and tool-agnostic. Deeper material lives in `docs/` (index:
`docs/README.md`) or package-local READMEs instead of expanding this file.

## Scope

- Stay inside this repository. Do not read, write, execute, or otherwise operate
  outside the project folder unless the user explicitly asks. This includes the
  user's home directory, global tool caches, shell profiles, credential stores,
  browser profiles, and system configuration.
- Do not install tools, CLIs, language servers, or other system-wide software.
  Do not run `make setup` unless the user explicitly asks for full dependency
  restore.
- Only install project dependencies through the project's package managers when
  needed for the apps, such as `pnpm install` or `dotnet restore`.
- Prefer targeted fixes over broad refactors unless the task requires structural
  change.
- Work with existing user changes. Do not revert unrelated edits or deleted
  files unless the user explicitly requests it.

## Local Machine Safety

- Treat the developer machine as out of scope. Do not inspect user home
  directories, shell history, SSH keys, cloud credentials, password stores,
  browser profiles, desktop files, downloads, or other personal/system
  locations.
- Do not read or print environment variables wholesale. Only inspect a specific
  variable when it is directly required for the task.
- Do not modify global shell profiles, PATH, registry settings, services,
  scheduled tasks, startup entries, certificate stores, Docker daemon settings,
  Git global config, npm/pnpm global config, or system package manager state
  unless the user explicitly asks.
- Do not run commands that contact production systems, deploy, publish packages,
  rotate secrets, send emails/messages, charge money, or mutate external
  services unless the user explicitly asks and the target is confirmed.
- Do not run destructive filesystem commands outside this repository. Inside the
  repo, prefer targeted deletes and explain them first unless they are routine
  generated artifacts.
- Do not use recursive deletes, force flags, or cleanup commands against
  computed paths unless the resolved absolute path has been checked and is
  inside the repo.
- Do not start background daemons, local servers, watchers, or GUI applications
  without telling the user what will run and how it will be stopped.
- Clean up every process started by an agent before finishing or after a failed,
  timed-out, or interrupted command. This includes child and orphaned `dotnet`,
  `testhost`, Node, browser, shell/helper, local server, watcher, and GUI
  processes. Verify that no task-owned hosts remain; only stop processes that
  can be tied to this repository and the current task, never unrelated user
  processes. If the user explicitly asked to leave a process running, name it
  and provide the exact stop command in the handoff.
- Do not download or execute scripts from the internet, including install
  snippets such as `irm ... | iex`, `curl ... | sh`, or remote PowerShell,
  unless the user explicitly approves that exact source and purpose.
- Do not commit, push, create PRs, publish releases, or comment on GitHub unless
  the user asks or the task explicitly involves GitHub collaboration.
- If a command needs elevated privileges, network access, system locations, or
  credentials, ask first and state the concrete reason.

## Default Focus

- Prioritize work in `app/`, especially the desktop app.
- Only change `api/` or `web/` when the user asks, or when a shared contract
  requires corresponding consumer updates.
- When shared DTOs, shared TypeScript types, or shared tokens change,
  update affected consumers or call out the follow-up explicitly.

## Repo Layout

- `app/desktop/`: the desktop app — Electron main process + a Vite/React
  renderer. Owns windows, the frameless title bar and native-host lifetime. It
  never draws the wheel.
- `app/Sprint.Desktop.Host/`: headless .NET host the desktop app launches as a
  child process. Loopback HTTP with a per-launch bearer token; ships the presets;
  draws the wheel screens and serves browser displays.
- `app/Sprint.Desktop.Core/`: all native desktop logic — runtime persistence,
  telemetry engine, session planning, analysis, dash layout model, devices,
  hardware/USB, input, diagnostics, updates.
- `app/Sprint.Desktop.Api`, `app/Sprint.Contracts`, `app/Sprint.Games`: shared
  contracts and game adapters (see Source Of Truth).
- There is no native desktop UI. The Avalonia app and the Go/Wails app before it
  are both retired — do not reintroduce either.
- `api/`: .NET 10 (ASP.NET Core + HotChocolate) GraphQL API server. Persists to
  Postgres (relational) and InfluxDB (time-series telemetry).
- `web/`: Next.js frontend.
- `packages/types/`: shared TypeScript contracts.
- `packages/tokens/`: design tokens — `desktop.css` (desktop, the brand look on
  every OS) and `web.css` (web).
- `packages/dashboard/renderer/`: the dash renderer, a Rust crate. It draws every
  dash picture: natively in the host for USB screens, as WebAssembly for the
  editor, dash stills and browser displays.
- `packages/dashboard/`: the editor's side of the dash and `DashCanvas`, which
  draws through the WebAssembly build.

## Source Of Truth

- `app/Sprint.Desktop.Api`: telemetry data contracts (`TelemetryFrame`, `ITelemetrySource`).
- `app/Sprint.Contracts`: shared cloud DTOs (auth/invite/session/setup/layout) used by
  both the API server and the desktop client; references `Sprint.Desktop.Api`.
- `app/Sprint.Games`: game adapter implementations against the desktop contract.
- `packages/types`: shared TypeScript contracts (desktop-mirror telemetry types).
- `packages/tokens`: design tokens (`desktop.css`, `web.css`).
- `api/Sprint.Api/Data` (`SprintDbContext`) + `api/Sprint.Api/Services`: API
  persistence ownership (Postgres relational; InfluxDB time-series).
- `web/schema.graphql`: committed GraphQL schema; source for web codegen (`make schema`).
- `app/Sprint.Desktop.Core/DesktopRuntime.cs`: desktop preset loading and local persistence.
- `app/Sprint.Desktop.Core/RuntimeCoordinator.cs`: the command surface the desktop
  UI drives. Every user action is a validated command here; the host serves it.
- `app/Sprint.Desktop.Host/Program.cs`: the HTTP surface (`/api/state`,
  `/api/commands`, traces, logs). Self-update lives in Electron
  (`app/desktop/electron/updates.ts`).
- `app/desktop/src/bridge.ts`: the renderer's only data access. Narrows host
  JSON once; views never fetch.
- `packages/dashboard/renderer`: everything that decides dash pixels (bindings,
  formatting, widgets, chrome, alerts). `packages/dashboard` keeps only what the
  editor reads: widget type list, palette, alert types, grid math, groups.

## Platform

- Develop on Windows or macOS. The `Makefile` runs recipes through PowerShell on
  Windows and `sh` elsewhere, so a recipe is one line both shells accept;
  anything shell-specific goes into `scripts/make-tasks.mjs`.
- Write local automation as Node scripts (`.mjs`). Shell examples run in both
  shells or name the one they need.
- The product is Windows-only where it touches the game or hardware: LMU
  telemetry, USB screens, raw input, desktop capture, the HUD overlay and the
  installer and self-update. On macOS the host builds, tests and runs; telemetry and
  USB screens report `Unsupported`. See `docs/operations/development.md`.
- Building the host or the desktop app needs the Rust toolchain (rustup) with
  the `wasm32-unknown-unknown` target and the native target of the process the
  host builds as (`i686-pc-windows-msvc` under the x86 SDK below). See
  `docs/operations/development.md#rust-toolchain`.
- Do not set NuGet/dotnet caches to repo-local paths. Use the normal user-level caches.
- Windows only: if `dotnet` resolves to `C:\Program Files\dotnet\dotnet.exe` and
  reports no SDKs, use the installed x86 SDK at
  `C:\Program Files (x86)\dotnet\dotnet.exe` for desktop test/build commands.

## Commands

- Install JS deps: `pnpm install`
- List targets: `make help`
- Start API: `make dev-api`
- Start web: `make dev-web`
- Start desktop: `make dev-app` (Vite + Electron; Electron launches the native host)
- An agent's own run of the app, hidden and on fresh data: `make agent-app` (`DATA=<dir>` copies
  data in, `REPLAY=<recording>` replays telemetry); drive it with `app/desktop/scripts/cdp.mjs`, stop
  it with `node app/desktop/scripts/agent-app.mjs stop <run folder>`
- Smoke test the real app (CI runs it on Windows): `make smoke-app` — hidden run on a replayed
  race, every page on the rail, fails on any uncaught exception or console error
- Start the native host alone: `make dev-host` (no UI)
- Dev runs keep their data in the checkout's `app/desktop/.dev/data`, never the
  installed app's. Without the game, `make dev-data` fills it with the laps of every
  recording in `app/recordings`; `make reset-dev-data` wipes it; `make dev-sessions-to-app` lists the
  dev sessions the installed app lacks and copies them with `SESSION=<id>` or `SESSION=today`
- Record a driven session: `make dev-app RECORD=1` (every telemetry frame, one file per
  session, into `app/recordings`, committed through Git LFS, no real names). Run
  the app on one instead of the game, looping: `make dev-app REPLAY=<recording>`
  (Debug builds only)
- Build API: `make build-api`
- Build web: `make build-web`
- Build desktop: `make build-app`
- Test API and desktop: `make test`
- Test API only: `make test-api`
- Test desktop only: `make test-app`
- Build desktop solution: `dotnet build app/Sprint.Desktop.slnx`
- Build desktop solution with warnings as errors:
  `dotnet build app/Sprint.Desktop.slnx -warnaserror`
- Build API solution: `dotnet build api/Sprint.Api.slnx`
- Export GraphQL schema: `make schema`
- Type-check / test the desktop app: `pnpm --filter @sprint/desktop type-check`,
  `pnpm --filter @sprint/desktop test`
- Preview / screenshot a desktop view without the app or host (from `app/desktop`):
  `node scripts/preview/build-preview.mjs`, then
  `node scripts/preview/screenshot.mjs --view Devices --theme dark --out <abs.png>`
- Type-check / test the dashboard package: `pnpm --filter @sprint/dashboard type-check`,
  `pnpm --filter @sprint/dashboard test`
- The dash renderer crate, from `packages/dashboard/renderer`: `cargo test`,
  `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`; render a dash
  to a PNG with `cargo run --release --example render -- --dash <layout.json> <out.png>`
  (`--page <id>`, `--size 800x480`)
- Native host tests: `dotnet test app/Sprint.Desktop.Host/Tests/Sprint.Desktop.Host.Tests.csproj`
- Lint everything (API, desktop, `pnpm lint`): `make lint`
- Format: `make fmt`

Run the smallest relevant checks for your change set. Do not claim checks you
did not run.

`make lint-app` builds the desktop solution with warnings as errors, runs clippy
and rustfmt on the renderer crate and type-checks both desktop TypeScript
packages; `make test-app` runs the crate's tests with the others.

## Browser And Desktop Checks

- For frontend/browser testing and UI-flow debugging, use Playwright MCP.
- Do not claim desktop UI work is complete until you have looked at it rendered.
  The preview harness in `app/desktop/scripts/preview/` renders any view from a
  stubbed `window.sprint` (real or sample state), light or dark, with Windows' or
  (`platform=mac`) macOS's keys and traffic-light inset, and screenshots it with
  Electron (see its `README.md`).
- For dash rendering changes, render a preset with the crate's `--dash` example
  at the panel size, look at the PNG and check it against
  `docs/internals/dash-rendering.md`: layout, alignment, clip direction, weights
  and colour — not the telemetry values.
- Before calling desktop UI work done, run the `test-sprint-desktop` skill
  (`.agents/skills/test-sprint-desktop/`). Real-app traps are in
  `docs/operations/development.md`.
- Launching the full app (`make dev-app`) starts Electron, Vite and the .NET host.
  Say so before running it, and make sure every one of those processes is gone
  afterwards.

## Review

Agent review is cheap, but every round costs a commit, a re-check and usually
more code. Review should converge, not just find more.

- Before opening a PR, have the diff reviewed in a fresh context (a new agent,
  not the one that wrote it) for bugs and for simplification, and fix what holds
  up.
- For each finding, decide one thing: can it be ignored? Fix real defects; drop
  style-only and taste findings, and anything about code the change did not
  touch (note it instead).
- After the first round, review only the new diff. Never raise a finding again
  once it was fixed or dismissed with a reason.
- After three rounds, stop fixing and step back: the approach is likely wrong.
  Say so rather than starting a fourth.
- When an agent keeps making the same mistake, fix it at the source, in this
  order: the code (structure that makes the mistake hard), then a check (type,
  analyzer, lint, test), and only if both fail, a line here or in a skill.

## Module Boundaries

- `app/Sprint.Desktop.Api` owns shared desktop/game contracts: `TelemetryFrame`,
  `ITelemetrySource` and telemetry health/freshness. It must not reference UI
  or game-specific implementation.
- `app/Sprint.Games` owns game-specific paths, shared-memory names, binary
  layouts, parsers, and telemetry adapters. Le Mans Ultimate is implemented
  through parser, mapper, shared-memory provider, and `ITelemetrySource`.
- `app/Sprint.Desktop.Core` owns native behaviour and must not reference any UI
  framework. It has no Avalonia or SkiaSharp dependency; keep it that way.
- `app/Sprint.Desktop.Host` is an adapter: HTTP in, Core calls, JSON out. Input
  validation lives at this boundary and in `RuntimeCoordinator`; code inward of
  it assumes clean data.
- `app/desktop` owns presentation only. Views render state and raise intent via
  `send(command)`; they hold local UI state (selection, drafts, open dialogs) but
  no business rules, and they never fetch. State arrives from one subscription
  in `App.tsx`.
- `packages/dashboard/renderer` is host-independent and pure: explicit pixel
  geometry, no clock (time comes in as `now_ms`), no I/O, and no continuously
  repainting animation — its output is pushed to USB hardware. Its C ABI
  (`src/ffi.rs`) is the only way in, for the host and the WebAssembly glue alike.
  `packages/dashboard` draws only through that WebAssembly build.
- `app/Sprint.Desktop.Tests` owns behaviour tests at stable seams: contracts,
  runtime persistence, LMU parsing/mapping/source, telemetry engine, dash layout
  model, hardware fakes/RGB565, input binding, updates, session planning and
  analysis. `app/Sprint.Desktop.Host/Tests` covers the command surface and
  screen outputs.

## Architecture Notes

- The unified telemetry contract is the spine of the desktop app. Game-specific
  data is mapped into `Sprint.Desktop.Api`'s `TelemetryFrame` at the edge;
  downstream dash render, hardware, engineer, and UI consumers depend on that
  shared contract. Web surfaces use `packages/types`.
- Add a game by implementing a telemetry source in `app/Sprint.Games` against
  the `Sprint.Desktop.Api` contract and registering it in `GameProviders`.
- A new user-facing capability is usually three edits in this order: the Core
  behaviour, a validated `RuntimeCoordinator` command (or a focused host endpoint
  for large or async payloads), then the view that sends it. A button whose
  command the host does not handle is a bug, not a placeholder.
- The wheel frame path is telemetry → host → Rust renderer on the screen's
  publisher thread → RGB565 → USB. Nothing on it goes through Electron, HTTP or
  the app's state poll; no PNG/JPEG/base64; a busy consumer keeps only the latest
  frame. A browser display gets the same scene from the host and draws it with
  the WebAssembly build. The renderer reads the host's telemetry JSON, not the
  `@sprint/types` mirror; `packages/dashboard/renderer/tests/fixtures/host-frame.json`
  pins the names (see `docs/internals/dash-rendering.md`).
- Enums cross the wire as names. When a host enum gains a member, the matching
  TypeScript union in `app/desktop/src/bridge.ts` must gain it too.

## UI Rules

- `docs/design/DESIGN.md` is the product design system; its MUST/NEVER rules
  are binding. The wheel dash rules are in `docs/internals/dash-rendering.md`.
- The desktop app wears one look on every OS, the Sprint brand look on a tool's
  shell in three levels, all on the window's colour but the panel: a 32px menu strip
  across the top (`shell/MenuStrip.tsx`) with the Sprint mark over the rail, then File,
  Edit, View, Session, Tools and Help, the same on every page, and the OS window buttons
  (Windows' caption buttons at its right end, macOS's traffic lights at its left, in the
  mark's place); under it a 56px rail of page icons with their names as tooltips, in
  groups parted by space (`shell/nav.ts`, `shell/Rail.tsx`; Settings and Help at its
  foot); an area's own sidebar beside it where the area has one (Settings, Help, Devices,
  Dashes, Setups and Sessions; `hasExplorer` in `shell/nav.ts`, `shell/Explorer.tsx`); one rounded, hairline-edged panel with a 40px toolbar carrying
  the page's name and actions over the page, cards as rounded boxes one step lighter than
  the panel; a 24px
  status bar. The pro look (quiet, colourless chrome; 24px controls with a light fill, a hairline and a hard 1px
  edge below; docs/design/DESIGN.md),
  glass only on small floating layers, bundled Figtree;
  tokens `@sprint/tokens/desktop.css`. macOS's own menu bar keeps only its standard
  roles (`electron/appMenu.ts`).
- One command registry (`app/desktop/src/shell/commands.ts`, arranged into menus by
  `shell/menus.ts`) feeds the menu strip, the command palette and the shell's keys. A menu item exists only when something can run it; what does not
  apply right now is greyed, never hidden.
- Electron passes the OS as `?platform=mac|windows`; the renderer sets
  `<html data-platform>`. It changes only the shortcuts (⌘ for Ctrl, via
  `shell/shortcuts.ts`; ⌘H stays the system's Hide) and, on a Mac, the title bars'
  left inset for the traffic lights (the end of `app/desktop/src/styles.css`).
  Nothing else may differ by platform: the shell layout and every shape live in
  `app/desktop/src/styles.css`, and views stay platform-neutral.
- The web app uses its own design system (`docs/design/DESIGN.md` → Web app):
  `@sprint/tokens/web.css` mapped to Tailwind in `web/app/globals.css`, shadcn/ui
  primitives in `web/components/ui/` and the shared patterns in
  `web/components/app/` (`PageHeader`, `useToast`, sheets, `MetricStrip`,
  `DataTable`, charts). Pages compose those; the sign-in page and the light-trails
  backdrop keep their own look.
- Brand `#ff6a00` is
  `--brand-500`: the one primary button per view and progress. Where you are
  (current area, tab, row) is neutral, never orange. Text on it is the dark `--on-brand`, never white. Buttons never glow.
- Light **and** dark ship everywhere and follow the OS (`prefers-color-scheme`,
  or `data-theme` on `<html>`).
- Use only the token custom properties (`--window`, `--layer`, `--surface`,
  `--label*`, `--control-*`, `--brand-500`, …). Do not hardcode hex in
  `app/desktop` or `packages/dashboard`; a missing token goes into the token
  file (`desktop.css`) for both themes. The Electron main process cannot read CSS,
  so it repeats `--window`/`--toolbar`/`--label` (the window background,
  and Windows' caption buttons on the main window's strip or another window's
  toolbar) in `app/desktop/electron/windowChrome.ts`.
- Desktop views use the shared primitives in `app/desktop/src/styles.css`
  (`.button` + `primary`/`subtle`/`destructive`, `.card`, `.kpi`, `.infobar`,
  `.list-row`, `.menu-flyout`, `.segmented`, `.meter`, `.empty-state`,
  `.content-dialog`, …) and `PageHeader` from `app/desktop/src/shell/` instead
  of restyling their own.
- `packages/dashboard` is hardware output, not app UI; it keeps its own palette.
- Keep screens dense, scannable, keyboard-operable, and explicit about focus,
  hover, selected, disabled, loading, empty, and destructive states.
- A design mockup is always three options, A, B and C, in the real design
  system, shown where it will live. Desktop: build them as components in
  `app/desktop/src/mockups/` and shoot them with
  `node scripts/preview/mockup.mjs <name>`, which renders each option inside the
  real app shell (or its window) in light and dark and writes a sheet for
  `html_render` (`app/desktop/scripts/preview/README.md` → Design mockups). Web:
  `web/mockups/<name>.tsx` from `web/components/ui` and `web/components/app`, shot
  with `node scripts/mockup.mjs <name>` from `web/`, inside the real web shell,
  wide and at phone width (`web/mockups/README.md`). Never a hand-drawn look with
  its own CSS.

### Typography

`docs/design/DESIGN.md` is the authority here; this is a summary of it, not a
second opinion. If the two ever disagree, `docs/design/DESIGN.md` wins.

- Desktop UI is the bundled Figtree on every OS, the web's face
  (`--font-text`, `--font-display` in `desktop.css`; the font file is in
  `app/desktop/src/fonts/`). 13px/20px base, the toolbar title names the page
  (15px), 14px semibold card titles, 11px semibold column heads.
- Web UI is the bundled Figtree on every platform (`--font-sans` in
  `web/app/globals.css`); the sign-in page keeps its own stack.
- Inter (wheel labels) and Saira Semi Condensed (wheel numerics) are dash faces,
  **not** app UI faces. They are compiled into the renderer from
  `packages/dashboard/renderer/fonts/`; the desktop app does not declare them.
- Brand lettering is artwork, not a font choice.
- Continuously changing values use tabular figures (`.tabular`).
- Ratios measured from the dash faces are constants in the renderer
  (`text.rs`, `primitives.rs`); replacing a face file without re-measuring them
  silently moves value sizing, clipping and the "fit" squeeze.

## Docs

`docs/README.md` indexes everything. The repo is written by agents, so docs are
for agents first; human-facing docs are the root `README.md` and the driver
guide in `docs/drivers/`.

- `docs/internals/` — decisions and their reasons, cross-component constraints,
  and traps the source does not reveal. Start with `overview.md` and
  `glossary.md`; read the note for the area you are changing.
- `docs/operations/` — development/verification, diagnostics, release,
  deployment runbooks.
- `docs/design/` — the design system and the reference mockups.
- `docs/drivers/` — the driver guide: what each page does, for people using
  Sprint. The one place a feature tour belongs; keep it short and in step with
  the app.
- Package-local notes: `app/README.md`, `api/README.md`, and package
  `README.md` files when present.

Rules for writing them:

- Most changes need no doc change. Add to `docs/internals/` only what a
  maintainer would get wrong without it; link to source instead of copying it.
- No feature tours outside the driver guide, and no field lists, control-flow
  narration, file catalogs or PR summaries anywhere.
- When a decision changes, rewrite or remove the old text — never append a
  second account.
- No plans, specs, checklists or status trackers in the repo. Work in progress
  lives in GitHub issues; settled decisions move into `docs/internals/`.
- Moving or renaming a doc means updating every reference to it, including code
  comments.

This file is the single source of truth for agent instructions in this repo.
Tool-specific companion files such as `CLAUDE.md` exist only to point here and
must stay free of rules, commands, conventions, and status — a second copy of
the guidance drifts, and then the stale copy gets followed. Put new instructions
here instead. Retired agent-doc trees and Copilot wrappers are not present in
the current working tree. Do not add references to them unless those files are
restored.

## GitHub Collaboration

- When working on a GitHub issue, add useful progress notes to the issue
  comments.
- Comment implementation decisions, open questions, blockers, assumptions, or
  other context that would help the next human or agent continue the work.
- If there is an assigned or active PR for the same work, add relevant notes
  there as well when they matter for review or merge decisions.
- Keep comments high-signal. Do not spam routine status updates that add no
  durable value.
- Use `gh` CLI for GitHub issue and PR comments unless the user requests a
  different tool.
- Label every PR you open by what it means for a driver, because the release
  version is picked from these labels (`docs/operations/release.md#versions`).
  Use `type/breaking` when something a driver has stops working or has to be
  redone, such as settings or dashes not carried over, a file format older
  Sprints cannot read, or an older desktop that cannot talk to the new API. Use
  `type/feature` when a driver can do something they could not before. Fixes,
  polish, refactors, docs and dependency bumps stay unlabelled. Unsure whether
  it is a feature? It is if the release notes would announce it.
