<div align="center">
  <img src="assets/dev/sprint-ico.svg" alt="Sprint" width="120" />
  <h1>Sprint</h1>
  <p>Sim racing telemetry — live data on your wheel, a plan for every race, your laps to compare.</p>
</div>

Sprint is a desktop app for sim racers. It reads live telemetry from the game, renders a dash you
design onto the USB screen in your wheel, plans race weekends against your own lap history, and
compares laps trace by trace, yours or ones a friend sent as a lap file. A cloud API and web app
hold your sessions and let a race engineer follow along.

Supported game: **Le Mans Ultimate**. Supported screens: **VoCore M-PRO** and **USBD480 NX** over
WinUSB.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/dashes-dark.png" />
  <img src="assets/screenshots/dashes-light.png" alt="The Dashes page: dashes filed by category, each shown as it draws on the wheel" />
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/analysis-dark.png" />
  <img src="assets/screenshots/analysis-light.png" alt="A race lap compared with the fastest qualifying lap: time gained, speed, pedals and the line on the track" />
</picture>

What every page does, from race plans to the pit wall: the [driver guide](docs/drivers/README.md).

## Installing

Windows 10/11: download `sprint-<version>-setup.exe` from the
[latest release](https://github.com/kratofl/sprint/releases) and run it. It installs for your user
without an admin prompt and keeps itself up to date; turn that off under Settings → Updates. The
installer is not code-signed yet, so Windows may warn first (More info → Run anyway).

USB screens need the WinUSB driver: [setting up a USB screen](docs/drivers/README.md#setting-up-a-usb-screen).

## Building from source

It also builds and runs on macOS for development, without game telemetry or USB screens.
Requirements:

| Tool | Version |
| --- | --- |
| [.NET SDK](https://dotnet.microsoft.com/download) | 10.0.x |
| [Node.js](https://nodejs.org) | ≥ 20 |
| [pnpm](https://pnpm.io) | ≥ 10 |
| [Rust](https://rustup.rs) | stable, with the `wasm32-unknown-unknown` target and the host's native target ([details](docs/operations/development.md#rust-toolchain)) |
| Make | any |
| [Docker](https://www.docker.com) | for the API stack only |

```sh
pnpm install
make dev-app        # desktop app: Vite + Electron + native host
make build-app      # packaged app -> app/build/bin/
```

The API and web app run with `cp .env.example .env; make docker-up` (web on `:3000`, GraphQL on
`:8080/graphql`). `make help` lists every target.

## Repository

| Path | What |
| --- | --- |
| `app/` | Desktop app: .NET 10 native host + Electron/React UI |
| `api/` | .NET 10 GraphQL API (Postgres + InfluxDB) |
| `web/` | Next.js web app |
| `packages/` | Shared TypeScript types, design tokens, the dash renderer |
| `docs/` | Driver guide, architecture notes, runbooks, design system — [index](docs/README.md) |

This repository is written by coding agents; [`AGENTS.md`](AGENTS.md) is where they start.

## License

[GPL-3.0](LICENSE)
