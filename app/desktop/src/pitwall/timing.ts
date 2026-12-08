import { classTone } from '../carMarks'
import type { FieldEntry, PitWall, SessionKind } from './pitWallData'

// The field, worked out for the timing, relative and track tiles: places gained, sector colours,
// gaps, the cars round ours and where the sectors are. Pure; the tiles only render it.

/** "2:04.9" (one decimal by default), "—" for no time. */
export function lapClock(seconds: number | null, decimals = 1): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '—'
  // Rounded first, so 59.96 reads 1:00.0 rather than 0:60.0.
  const scale = 10 ** decimals
  const rounded = Math.round(seconds * scale) / scale
  const minutes = Math.floor(rounded / 60)
  const shown = (rounded - minutes * 60).toFixed(decimals)
  return minutes > 0 ? `${minutes}:${shown.padStart(decimals + (decimals > 0 ? 3 : 2), '0')}` : shown
}

/** "5:12:40" or "12:40", "—" for no time. */
export function clockLeft(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

/** "+4.2", "−0.21": a signed difference with a real minus sign. */
export function signed(value: number, decimals = 1): string {
  const shown = Math.abs(value).toFixed(decimals)
  if (Number(shown) === 0) return (0).toFixed(decimals)
  return `${value < 0 ? '−' : '+'}${shown}`
}

/** A gap cell: "Leader", "+3 L" a lap or more down, else "+9.8". */
export function gapCell(seconds: number, laps: number, leader: boolean): string {
  if (leader) return 'Leader'
  if (laps > 0) return `+${laps} L`
  // LMU reports a negative interval for a car placed behind one sitting in the pits: no real gap.
  if (seconds < 0) return '—'
  return `+${seconds.toFixed(1)}`
}

/** The car's number from the game's entry name ("… #63"), else its slot id. */
export function carNumber(entry: Pick<FieldEntry, 'car' | 'id'>): string {
  const match = /#\s*(\d+)/.exec(entry.car)
  return match ? match[1] : String(entry.id)
}

/** The car's model without its number, as the bar shows it ("Porsche 963"). */
export const carName = (entry: Pick<FieldEntry, 'car'>): string => entry.car.replace(/\s*#\s*\d+.*$/, '').trim() || entry.car

/** Places gained since the start (positive) or lost; null outside a race or before it is known. */
export const placesGained = (entry: Pick<FieldEntry, 'startPlace' | 'place'>): number | null =>
  entry.startPlace === null || entry.place <= 0 ? null : entry.startPlace - entry.place

/** The first letter a tyre chip shows: S, M, H, W; null for no compound. */
export function compoundLetter(compound: string | null): string | null {
  if (!compound) return null
  return compound.trim().charAt(0).toUpperCase() || null
}

export type SectorMark = 'purple' | 'green' | null

/** Classes in the order of their best-placed car. */
export function classesOf(field: readonly FieldEntry[]): string[] {
  const ordered = [...field].filter((car) => car.carClass.length > 0).sort((a, b) => (a.place || 999) - (b.place || 999))
  return [...new Set(ordered.map((car) => car.carClass))]
}

/** How a class is named on the wall: its tag ("HYP"), from the first of its cars; the game's class when none says. */
export const classLabel = (field: readonly FieldEntry[], carClass: string): string =>
  field.find((car) => car.carClass === carClass)?.classTag || carClass

/**
 * The class bar's and dot's colour classes: the class's own colour (views/CarBadges.css), and under
 * it a shade by the class's place on the board (c0 the first, c1 the second, c2 any after) for a
 * class without a colour.
 */
export function classMark(field: readonly FieldEntry[], carClass: string): string {
  const shade = Math.min(2, Math.max(0, classesOf(field).indexOf(carClass)))
  return `c${shade} ${classTone(classLabel(field, carClass))}`
}

const EPSILON = 0.0005

/**
 * Each car's last-lap sectors against the best: purple when it is the best of that sector in its
 * class so far, green when it is the car's own best, else plain.
 */
export function sectorMarks(field: readonly FieldEntry[]): Map<number, readonly [SectorMark, SectorMark, SectorMark]> {
  const classBest = new Map<string, number[]>()
  for (const car of field) {
    const best = classBest.get(car.carClass) ?? [Infinity, Infinity, Infinity]
    for (let sector = 0; sector < 3; sector++) {
      for (const time of [car.bestSectors[sector], car.lastSectors[sector]]) {
        if (time !== null && time > 0 && time < best[sector]) best[sector] = time
      }
    }
    classBest.set(car.carClass, best)
  }
  const marks = new Map<number, readonly [SectorMark, SectorMark, SectorMark]>()
  for (const car of field) {
    const best = classBest.get(car.carClass) ?? [Infinity, Infinity, Infinity]
    const mark = (sector: 0 | 1 | 2): SectorMark => {
      const time = car.lastSectors[sector]
      if (time === null || time <= 0) return null
      if (time <= best[sector] + EPSILON) return 'purple'
      const own = car.bestSectors[sector]
      return own === null || time <= own + EPSILON ? 'green' : null
    }
    marks.set(car.id, [mark(0), mark(1), mark(2)])
  }
  return marks
}

/** The field in race order, optionally one class only. */
export const timingRows = (field: readonly FieldEntry[], carClass: string | null): FieldEntry[] =>
  [...field].filter((car) => carClass === null || car.carClass === carClass).sort((a, b) => (a.place || 999) - (b.place || 999))

export const playerOf = (field: readonly FieldEntry[]): FieldEntry | null => field.find((car) => car.isPlayer) ?? null

/** Out of the race: retired or disqualified. Such a car keeps its place in the timing but is off the road. */
export const isOut = (entry: Pick<FieldEntry, 'finishStatus'>): boolean => entry.finishStatus === 'Dnf' || entry.finishStatus === 'Disqualified'

/** The lap time the field's spread is measured in: our last lap, else our best, else the field's best. */
export function referenceLap(field: readonly FieldEntry[]): number | null {
  const player = playerOf(field)
  const candidates = [player?.lastLap, player?.bestLap, ...field.map((car) => car.bestLap)]
  for (const time of candidates) if (time !== null && time !== undefined && time > 0) return time
  return null
}

/** Laps left: whole laps of a lap race, else the clock over the reference lap; null when neither is known. */
export function lapsLeft(pitWall: Pick<PitWall, 'session' | 'field'>): number | null {
  const player = playerOf(pitWall.field)
  const { maxLaps, timeRemaining } = pitWall.session
  if (maxLaps > 0 && maxLaps < 10_000 && player) return Math.max(0, maxLaps - player.lapsCompleted)
  const lap = referenceLap(pitWall.field)
  if (timeRemaining !== null && lap !== null) return Math.max(0, timeRemaining / lap)
  return null
}

export type TimingSummary = { lap: string; position: string; timeLeft: string; lastLap: string; bestLap: string; overallBest: string }

/** The fastest lap among `cars`, and whose it is; null before anyone set one. */
export function fastestLap(cars: readonly FieldEntry[]): FieldEntry | null {
  return cars.filter((car) => car.bestLap !== null && car.bestLap > 0).sort((a, b) => (a.bestLap ?? 0) - (b.bestLap ?? 0))[0] ?? null
}

/**
 * The strip over the table: our lap of the race, position, time left, last, best and the best lap
 * of the cars shown (the whole field, or the class the tile is filtered to) with its driver.
 */
export function timingSummary(pitWall: Pick<PitWall, 'session' | 'field'>, carClass: string | null = null): TimingSummary {
  const player = playerOf(pitWall.field)
  const left = lapsLeft(pitWall)
  const lap = player ? player.lapsCompleted + 1 : null
  const fastest = fastestLap(timingRows(pitWall.field, carClass))
  const lapCount = lap === null ? '—' : left === null ? String(lap) : pitWall.session.maxLaps > 0 && pitWall.session.maxLaps < 10_000 ? `${lap} / ${pitWall.session.maxLaps}` : `${lap} / ≈${Math.round((player?.lapsCompleted ?? 0) + left)}`
  return {
    lap: lapCount,
    position: player && player.place > 0 ? `P${player.place} · class P${player.classPlace || player.place}` : '—',
    timeLeft: clockLeft(pitWall.session.timeRemaining),
    lastLap: lapClock(player?.lastLap ?? null, 3),
    bestLap: lapClock(player?.bestLap ?? null, 3),
    overallBest: fastest ? `${lapClock(fastest.bestLap, 3)} · ${fastest.driver}` : '—',
  }
}

export type LapMarks = { last: SectorMark; best: SectorMark }

/**
 * Each car's last and best lap against its class's best, as the sectors are marked: purple when it
 * is the class's best lap of the session, green (last lap only) when it is the car's own best.
 */
export function lapMarks(field: readonly FieldEntry[]): Map<number, LapMarks> {
  const classBest = new Map<string, number>()
  for (const car of field) {
    if (car.bestLap !== null && car.bestLap > 0 && car.bestLap < (classBest.get(car.carClass) ?? Infinity)) classBest.set(car.carClass, car.bestLap)
  }
  const marks = new Map<number, LapMarks>()
  for (const car of field) {
    const best = classBest.get(car.carClass) ?? Infinity
    const isBest = (time: number | null) => time !== null && time > 0 && time <= best + EPSILON
    const ownBest = car.lastLap !== null && car.bestLap !== null && car.lastLap > 0 && car.lastLap <= car.bestLap + EPSILON
    marks.set(car.id, { last: isBest(car.lastLap) ? 'purple' : ownBest ? 'green' : null, best: isBest(car.bestLap) ? 'purple' : null })
  }
  return marks
}

/** One sector's best of the session among the shown cars, and whose it is. */
export type SectorBest = { seconds: number; driver: string } | null

/** The best time of each sector among `cars` (best and last laps alike), with its driver: the strip over the table. */
export function sectorBests(cars: readonly FieldEntry[]): readonly [SectorBest, SectorBest, SectorBest] {
  const best = (sector: 0 | 1 | 2): SectorBest => {
    let found: SectorBest = null
    for (const car of cars) {
      for (const time of [car.bestSectors[sector], car.lastSectors[sector]]) {
        if (time !== null && time > 0 && (found === null || time < found.seconds)) found = { seconds: time, driver: car.driver }
      }
    }
    return found
  }
  return [best(0), best(1), best(2)]
}

/** A difference in best laps: "+0.512", "—" without a lap. */
const bestGap = (seconds: number | null): string => (seconds === null ? '—' : `+${seconds.toFixed(3)}`)

/**
 * A row's Gap and Int. A race reads the game's gaps on the road. Practice and qualifying rank by
 * best lap, where the game's road gaps mean nothing: there both are best-lap differences, to the
 * first car shown and to the car above.
 */
export function rowGaps(rows: readonly FieldEntry[], index: number, sessionType: SessionKind): { gap: string; interval: string } {
  const entry = rows[index]
  if (sessionType === 'Race') {
    return { gap: gapCell(entry.gapToLeader, entry.lapsToLeader, entry.place === 1), interval: entry.place === 1 ? '' : gapCell(entry.gapToNext, entry.lapsToNext, false) }
  }
  if (index === 0) return { gap: 'Leader', interval: '' }
  const behind = (other: FieldEntry | undefined): number | null =>
    other && entry.bestLap !== null && entry.bestLap > 0 && other.bestLap !== null && other.bestLap > 0 ? entry.bestLap - other.bestLap : null
  return { gap: bestGap(behind(rows[0])), interval: bestGap(behind(rows[index - 1])) }
}

export type RelativeRow = {
  entry: FieldEntry
  /** Seconds on the road: negative ahead of us, positive behind; 0 for ours. */
  seconds: number
  note: 'lap ahead' | 'lap down' | null
}

/**
 * The cars round ours on the road, nearest `each` ahead and behind, by lap fraction against the
 * reference lap. Cars in the pit lane or out of the race are left out. Ahead first, ours in the middle.
 */
export function relativeRows(field: readonly FieldEntry[], each = 3): RelativeRow[] {
  const player = playerOf(field)
  const lap = referenceLap(field)
  if (!player || lap === null) return []
  const progress = (car: FieldEntry) => car.lapsCompleted + car.lapFraction
  const others = field
    .filter((car) => !car.isPlayer && !car.inPit && !isOut(car))
    .map((car): RelativeRow => {
      let ahead = car.lapFraction - player.lapFraction
      if (ahead > 0.5) ahead -= 1
      if (ahead <= -0.5) ahead += 1
      const lead = progress(car) - progress(player)
      return { entry: car, seconds: -ahead * lap, note: lead > 0.5 ? 'lap ahead' : lead < -0.5 ? 'lap down' : null }
    })
  const ahead = others.filter((row) => row.seconds < 0).sort((a, b) => b.seconds - a.seconds).slice(0, each).reverse()
  const behind = others.filter((row) => row.seconds >= 0).sort((a, b) => a.seconds - b.seconds).slice(0, each)
  return [...ahead, { entry: player, seconds: 0, note: null }, ...behind]
}

/**
 * Where sectors 2 and 3 start, as lap fractions, from where the cars are: halfway between the
 * furthest car still in a sector and the nearest car already in the next. Null until every
 * sector has a car in it.
 */
/** Whether a car on track is in a sector under a local yellow (1–3 index `yellowSectors`). */
export const inYellow = (car: FieldEntry, yellowSectors: readonly [boolean, boolean, boolean]): boolean =>
  !car.inPit && !isOut(car) && car.sector >= 1 && car.sector <= 3 && yellowSectors[car.sector - 1]

export function sectorStarts(field: readonly FieldEntry[]): readonly [number, number] | null {
  const inSector = (sector: number) => field.filter((car) => car.sector === sector && !car.inPit).map((car) => car.lapFraction)
  const [one, two, three] = [inSector(1), inSector(2), inSector(3)]
  if (one.length === 0 || two.length === 0 || three.length === 0) return null
  const second = (Math.max(...one) + Math.min(...two)) / 2
  const third = (Math.max(...two) + Math.min(...three)) / 2
  return second > 0 && third > second && third < 1 ? [second, third] : null
}
