import type { SprintCommand, SprintState } from '../bridge'
import type { CorpusLap } from './AnalysisDomain'
import type { HudReadingSet } from '../hud/hudModel'

/**
 * The training HUD as the main window sees it (docs/internals/live-compare.md): the lap it drives
 * against, whether it is up, being arranged or hidden by a fullscreen game, and how much track it
 * shows. Sessions picks the lap (Drive against this lap), Tools runs the HUD, and HUD settings…
 * (HudSettingsDialog.tsx) changes the range.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The lap the HUD drives against (`LiveCompareTarget`). */
export type CompareTarget = { sessionId: string; lapNumber: number; label: string; lapTimeSeconds: number }

/** `state.compare`, the parts the app shows. */
export type HudState = {
  target: CompareTarget | null
  /** Training: the HUD is up and driving against the target. */
  hudOpen: boolean
  /** The HUD windows are up and unlocked on the monitor, to be moved, sized, added or removed there. */
  arranging: boolean
  /** A game holds the screen in exclusive fullscreen, where no HUD window can show. */
  fullscreen: boolean
  /** How much track the HUD shows behind and ahead of the car, in metres (`compare.range`). */
  metersBehind: number
  metersAhead: number
}

/** The host's defaults (`LiveCompareSettings`), for a host that does not say. */
const DEFAULT_METERS_BEHIND = 200
const DEFAULT_METERS_AHEAD = 600

export const EMPTY_HUD_STATE: HudState = {
  target: null,
  hudOpen: false,
  arranging: false,
  fullscreen: false,
  metersBehind: DEFAULT_METERS_BEHIND,
  metersAhead: DEFAULT_METERS_AHEAD,
}

const positiveOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback)

function parseTarget(value: unknown): CompareTarget | null {
  if (!isRecord(value) || typeof value.sessionId !== 'string' || typeof value.lapNumber !== 'number') return null
  return {
    sessionId: value.sessionId,
    lapNumber: value.lapNumber,
    label: typeof value.label === 'string' ? value.label : `Lap ${value.lapNumber}`,
    lapTimeSeconds: typeof value.lapTimeSeconds === 'number' ? value.lapTimeSeconds : 0,
  }
}

/** Narrows `SprintState.compare` (present on the wire, undeclared on the bridge type) once, at this boundary. */
export function parseHudState(sprint: SprintState): HudState {
  const raw: unknown = sprint
  return hudStateOf(isRecord(raw) ? raw.compare : null)
}

/** `parseHudState` on the `compare` object itself. */
export function hudStateOf(compare: unknown): HudState {
  if (!isRecord(compare)) return EMPTY_HUD_STATE
  return {
    target: parseTarget(compare.target),
    hudOpen: compare.hudOpen === true,
    arranging: compare.arranging === true,
    fullscreen: compare.fullscreen === true,
    metersBehind: positiveOr(compare.metersBehind, DEFAULT_METERS_BEHIND),
    metersAhead: positiveOr(compare.metersAhead, DEFAULT_METERS_AHEAD),
  }
}

/** The HUD's state for the shell's menus: up, being arranged, and whether a lap to drive against is picked. */
export type CompareHud = { open: boolean; arranging: boolean; target: boolean }

export const compareHudOf = (hud: HudState): CompareHud => ({ open: hud.hudOpen, arranging: hud.arranging, target: hud.target !== null })

/** The HUD's range choices, in metres, inside the host's limits (`LiveCompareSettings.IsRange`). */
export const HUD_METERS_BEHIND = [100, 200, 300, 500] as const
export const HUD_METERS_AHEAD = [300, 400, 600, 800, 1000, 1500] as const

/** "600 m", "1.5 km": a range choice as the picker says it. */
export const formatRange = (meters: number): string => (meters >= 1000 ? `${Number((meters / 1000).toFixed(2))} km` : `${Math.round(meters)} m`)

export const buildHudRange = (metersBehind: number, metersAhead: number): SprintCommand => ({ type: 'compare.range', metersBehind, metersAhead })

/** The readings a HUD window can show, in the order the windows stack on a first open. */
export const HUD_CHART_ORDER = ['throttle', 'brake', 'speed', 'steering', 'gear'] as const

/** A HUD window's reading: the delta, or one of the charts. */
export type HudReadingId = 'delta' | (typeof HUD_CHART_ORDER)[number]

export const HUD_READING_LABELS: Record<HudReadingId, string> = {
  delta: 'Delta',
  throttle: 'Throttle',
  brake: 'Brake',
  speed: 'Speed',
  steering: 'Steering',
  gear: 'Gear',
}

/** How many readings are on. The arrange palette never lets the last one go: a HUD of nothing is refused. */
export const readingCount = (readings: HudReadingSet): number => readings.panelIds.length + (readings.showDelta ? 1 : 0)

/** Turns one reading on or off, keeping the charts in `HUD_CHART_ORDER` so the column reads the same every time. */
export function buildToggleReading(readings: HudReadingSet, id: HudReadingId): SprintCommand {
  if (id === 'delta') return { type: 'compare.readings', panelIds: readings.panelIds, showDelta: !readings.showDelta }
  const on = new Set(readings.panelIds)
  if (on.has(id)) on.delete(id)
  else on.add(id)
  return { type: 'compare.readings', panelIds: HUD_CHART_ORDER.filter((candidate) => on.has(candidate)), showDelta: readings.showDelta }
}

/** Drive against this lap: the HUD's target. */
export const buildSetTarget = (lap: CorpusLap): SprintCommand => ({ type: 'compare.target.set', sessionId: lap.sessionId, lapNumber: lap.lapNumber })
export const buildHudArrange = (arranging: boolean): SprintCommand => ({ type: 'compare.hud.arrange', arranging })
