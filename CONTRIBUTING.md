# Contributing to Sprint

Thanks for your interest in contributing! This guide covers everything you need to get started.

## Development Setup

### Prerequisites

| Tool | Version |
|---|---|
| [.NET SDK](https://dotnet.microsoft.com/download) | 10.0.x (desktop app + API server) |
| [Node.js](https://nodejs.org) | ≥ 20 |
| [pnpm](https://pnpm.io) | ≥ 10 |
| [Rust](https://rustup.rs) | stable, with the `wasm32-unknown-unknown` target and the host's native target ([details](docs/operations/development.md#rust-toolchain)) |
| Make | any |
| [Docker](https://www.docker.com) | for the API stack only |

### Getting started

```bash
git clone https://github.com/kratofl/sprint.git
cd sprint
cp .env.example .env
pnpm install

# Run API server
make dev-api

# Run web app (separate terminal)
make dev-web

# Run all tests
make test
```

See the [README](README.md) for more options including Docker.

### Desktop app (.NET host + Electron/React UI)

The desktop app pairs a headless .NET 10 host (`app/Sprint.Desktop.slnx`) with an
Electron + React UI (`app/desktop`) — see [`app/README.md`](app/README.md) for the
full development guide (module boundaries, feature layout, testing seams, adding
a game).

```powershell
make dev-app        # run the app (Vite + Electron + native host)
make dev-host       # run only the native host (loopback HTTP, no UI)
make lint-app       # .NET with warnings as errors, clippy + rustfmt on the dash renderer, type-check the UI
make test-app       # native xunit, the dash renderer crate, dashboard/electron TS tests
make build-app      # publish the host + package the Electron app → app/build/bin
```

> **SDK note:** the .NET `10.0.301` SDK (pinned by `global.json`) is installed
> under the **x86** host on Windows. If a bare `dotnet` reports "no SDK found",
> invoke it explicitly: `& 'C:\Program Files (x86)\dotnet\dotnet.exe' …`.

## Code Style

### C# (API server + desktop app)
- Nullable + implicit usings are on; the build must be clean with `-warnaserror`
  (`make lint-api` / `make lint-app`)
- API server (`api/Sprint.Api`): keep game/wire specifics in the shared contracts
  (`app/Sprint.Contracts`), business logic in focused services, and resolvers thin
- Run `make fmt` before committing
- When the GraphQL schema changes, run `make schema` and `pnpm --filter @sprint/web
  codegen` and commit `web/schema.graphql` + `web/lib/gql/operations.ts`

### TypeScript / React
- No formatter is configured for TypeScript; match the file you're in
- The web app lints with ESLint (`pnpm lint`); the desktop packages type-check
  (`make lint-app`)

### C# (desktop-specific)
- Keep game-specific code in `Sprint.Games` and UI-free contracts in
  `Sprint.Desktop.Api` — the project references enforce these seams
- `Sprint.Desktop.Core` owns native behaviour and stays free of any UI framework;
  prefer pure, testable presenter/reducer seams there. Don't hardcode hex in
  `app/desktop` or `packages/dashboard` — use the `@sprint/tokens` custom
  properties

### General
- Comment only when the code isn't self-explanatory
- Prefer composition over inheritance
- Keep functions short and focused

## Commit Messages

Say what changes and why in a plain sentence, for a driver where it matters, not
a list of files. No type prefix; the PR number is appended on merge.

Examples:
- `Let engineers pick, hide and reorder the timing tile's columns`
- `Stop updates failing on old builds' deep install files`

## Branch Naming

```
feat/<short-description>
fix/<short-description>
docs/<short-description>
refactor/<short-description>
```

## Pull Requests

1. Fork the repo and create a branch from `main`
2. Make your changes, ensuring tests pass (`make test`)
3. Run lint and format (`make lint && make fmt`)
4. Write a clear PR description explaining what and why
5. Reference any related issues
6. Label it by what it means for a driver: `type/breaking` when something a
   driver has stops working or has to be redone, `type/feature` when a driver can
   do something new. Fixes, polish, refactors, docs and dependency bumps stay
   unlabelled. The release version is picked from these labels
   ([Versions](docs/operations/release.md#versions))

### PR Checklist

- [ ] Code compiles cleanly (`make build`; desktop: `make lint-app`)
- [ ] Tests pass (`make test`; desktop: `make test-app`)
- [ ] Linting passes (`make lint`)
- [ ] Code is formatted (`make fmt`)
- [ ] Labelled `type/feature` or `type/breaking` if it is one
- [ ] Docs only where needed: the [driver guide](docs/drivers/README.md) when
      what a page does changes, `docs/internals/` only for what a maintainer
      would get wrong without it ([docs/README.md](docs/README.md))

## Adding a New Game

See [`app/README.md`](app/README.md#adding-a-game-desktop) for the step-by-step guide. In short:

1. Implement `ITelemetrySource` (from `Sprint.Desktop.Api`) in `app/Sprint.Games`,
   mapping the game's shared memory / structs to `TelemetryFrame`
2. Implement `IGameProvider` and register it in `GameProviders`; return `null` from
   the optional `Results`/`Setups`/`Schedule` capabilities the game cannot support
3. `GameProviders.Default` picks up the first registered real game automatically
   — no other wiring is needed

## Questions?

Open an issue or start a discussion — we're happy to help.
