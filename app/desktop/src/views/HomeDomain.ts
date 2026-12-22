import type { SprintState, TelemetryLinkState } from '../bridge'
import { describeDeviceStatus, deviceHasScreen, deviceImageKey, findScreen, parseCatalog, parseDevices, parseScreens, toRecordArray } from './DevicesDomain'
import type { Device, DeviceImageKey, ScreenStatusPresentation } from './DevicesDomain'
import { parseDashLayouts } from './DashesDomain'

/**
 * The rig as several pages show it: the game link (Help's Checks) and every screen device with its
 * live link (Help, the status bar, the Overview's Dashes fact).
 */

// ── Rig: the game link ───────────────────────────────────────────────────
// The status bar's game link already says the whole sentence ("Le Mans Ultimate · 60 Hz"); this
// splits it into a name and a short status word.

export type HomeGameTone = 'live' | 'attention' | 'idle' | 'fault'

export type HomeGame = { name: string; statusLabel: string; detail: string | null; tone: HomeGameTone }

const GAME_STATUS: Record<TelemetryLinkState, { label: string; tone: HomeGameTone }> = {
  Connected: { label: 'Live', tone: 'live' },
  Stale: { label: 'No fresh data', tone: 'attention' },
  Connecting: { label: 'Connecting', tone: 'attention' },
  WaitingForGame: { label: 'Not running', tone: 'idle' },
  Disconnected: { label: 'No telemetry source', tone: 'idle' },
  Unsupported: { label: 'Not supported here', tone: 'fault' },
  PermissionDenied: { label: 'No access', tone: 'fault' },
  Faulted: { label: 'Failed', tone: 'fault' },
}

export function homeGame(telemetry: SprintState['telemetry']): HomeGame {
  const { link, hz } = telemetry
  const status = GAME_STATUS[link.state]
  const rejected = link.state === 'Connected' && !link.lastFrameValid ? (link.invalidReason ?? 'Latest frame was rejected') : null
  return {
    name: link.sourceName || 'Game',
    statusLabel: status.label,
    detail: link.state === 'Connected' ? (rejected ?? `${Math.round(hz)} Hz`) : link.detail,
    tone: rejected ? 'attention' : status.tone,
  }
}

// ── Rig: screen devices ──────────────────────────────────────────────────
// Every saved, enabled, screen-capable device with its live hardware link, in the Devices page's
// words (`describeDeviceStatus`), so the Overview, Help, the status bar and Devices never disagree.
// "Connected" means the link is actually up right now, not merely saved. Connected devices sort
// first; otherwise the saved order is kept.

export type HomeDevice = {
  device: Device
  image: DeviceImageKey | null
  dashName: string | null
  connected: boolean
  status: ScreenStatusPresentation
}

/** The parts of the state the rig's devices come from. */
export type RigState = Pick<SprintState, 'devices' | 'screens' | 'catalog' | 'dashLayouts'>

export function homeDevices(sprint: RigState): HomeDevice[] {
  const dashes = parseDashLayouts(sprint.dashLayouts)
  const catalog = parseCatalog(toRecordArray(sprint.catalog))
  const screens = parseScreens(sprint.screens)
  const result: HomeDevice[] = []
  for (const device of parseDevices(sprint.devices)) {
    if (device.disabled || !deviceHasScreen(device)) continue
    const screen = findScreen(screens, device.id)
    result.push({
      device,
      image: deviceImageKey(device, catalog),
      dashName: dashes.find((layout) => layout.id === device.dashId)?.name ?? null,
      connected: screen?.hardware?.status.state === 'Connected',
      status: describeDeviceStatus(device, screen),
    })
  }

  return [...result.filter((entry) => entry.connected), ...result.filter((entry) => !entry.connected)]
}
