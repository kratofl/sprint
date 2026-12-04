import type { RadioDelivery } from '../bridge'
import type { StatusTone } from '../shell/Status'
import { KIND_LABEL, type PitWall, type PitWallLayout } from './pitWallData'
import { lapClock } from './timing'

// The Radio and Windows tiles' sums: what the engineer can call, how a message is doing, the target
// lap and fuel steppers and what can go into a window of its own. Pure; the tiles only render it.

/** The calls the Radio tile offers with one press. The host takes any one-line text up to 48 characters. */
export const RADIO_CALLS = ['Box this lap', 'Box now', 'Stay out', 'Push', 'Save fuel', 'Lift and coast', 'Traffic behind', 'Yellow ahead'] as const

/** The host's limits (RadioRules). */
export const MAX_RADIO_TEXT = 48
const MIN_TARGET = 20
const MAX_TARGET = 3600
const MIN_FUEL = 0.1
const MAX_FUEL = 100

/** A message's state in a word, never colour alone. */
export const deliveryStatus = (delivery: RadioDelivery): { tone: StatusTone; label: string } => {
  switch (delivery) {
    case 'Sending':
      return { tone: 'neutral', label: 'Sending…' }
    case 'OnWheel':
      return { tone: 'info', label: 'On the wheel' }
    case 'Seen':
      return { tone: 'success', label: 'Seen' }
    case 'Unanswered':
      return { tone: 'warning', label: 'Not acknowledged' }
  }
}

/** The target lap message as the wheel shows it: "Target lap 2:04.5". */
export const targetText = (seconds: number): string => `Target lap ${lapClock(seconds)}`

/** The stepper's next value: a tenth at a time, kept to what the host takes. */
export const stepTarget = (seconds: number, tenths: number): number =>
  Math.min(MAX_TARGET, Math.max(MIN_TARGET, Math.round(seconds * 10 + tenths) / 10))

/** The fuel target message as the wheel shows it: "Target fuel 3.20 L/lap". */
export const fuelText = (liters: number): string => `Target fuel ${liters.toFixed(2)} L/lap`

/** The fuel stepper's next value: 0.05 L at a time, kept to what the host takes. */
export const stepFuel = (liters: number, steps: number): number => Math.min(MAX_FUEL, Math.max(MIN_FUEL, Math.round(liters * 20 + steps) / 20))

/** Why the fuel row cannot send to a driver whose Sprint would not put the figure on their dash; the host's own words. */
export const FUEL_NEEDS_UPDATE = 'The driver needs to update Sprint to get a fuel target on their dash.'

/**
 * What the fuel row's Send does: send the stepper's figure, or nothing, with the reason to show when
 * there is one (the driver's Sprint is too old for a fuel target; no figure yet needs no words, the
 * stepper shows —).
 */
export type FuelSend = { ok: true; liters: number } | { ok: false; reason: string | null }

export const fuelSend = (canSendFuel: boolean, liters: number | null): FuelSend =>
  !canSendFuel ? { ok: false, reason: FUEL_NEEDS_UPDATE } : liters === null ? { ok: false, reason: null } : { ok: true, liters }

/**
 * Where the fuel stepper starts: the shared plan's fuel per lap as the driver's dash aims at it
 * (typed, else their laps' median), else what the car burns now; null with neither.
 */
export const plannedFuel = (wall: PitWall | null): number | null => {
  if (!wall) return null
  const planned = wall.planFuel && wall.planFuel !== 'notSent' ? (wall.planFuel.fuelPerLap?.value ?? null) : null
  return planned ?? (wall.car.fuelPerLapLiters > 0 ? wall.car.fuelPerLapLiters : null)
}

/** "14:02" from the host's timestamp, on this PC's clock; empty when it does not read. */
export const sentClock = (iso: string): string => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
}

/** A page or a tile that can have a window of its own. */
export type WindowTarget = { kind: 'page' | 'tile'; id: string; name: string }

const tileName = (layers: readonly (keyof typeof KIND_LABEL)[]): string => layers.map((kind) => KIND_LABEL[kind]).join(' · ')

/** What is in a window of its own now, pages first. */
export const ownWindows = (layout: PitWallLayout): WindowTarget[] => [
  ...layout.pages.filter((page) => page.detached).map((page) => ({ kind: 'page' as const, id: page.id, name: page.name })),
  ...layout.pages.flatMap((page) =>
    page.tiles.filter((tile) => tile.detached).map((tile) => ({ kind: 'tile' as const, id: tile.id, name: `${tileName(tile.layers)} · ${page.name}` })),
  ),
]

/** What New window offers: every page still on the wall, and every tile still on its page. */
export const openable = (layout: PitWallLayout): { pages: WindowTarget[]; tiles: WindowTarget[] } => ({
  pages: layout.pages.filter((page) => !page.detached).map((page) => ({ kind: 'page', id: page.id, name: page.name })),
  tiles: layout.pages.flatMap((page) =>
    page.tiles.filter((tile) => !tile.detached).map((tile) => ({ kind: 'tile' as const, id: tile.id, name: `${tileName(tile.layers)} · ${page.name}` })),
  ),
})
