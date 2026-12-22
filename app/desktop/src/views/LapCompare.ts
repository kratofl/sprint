import type { CorpusLap } from './AnalysisDomain'
import { lapKeyOf, sameLap } from './LapKey'
import type { LapKey } from './LapKey'

/**
 * The lap detail's compare set (docs/design/DESIGN.md → Sessions): the lap shown, then up to four
 * more laps with this car on this track, every one of them in every chart. Opening a lap compares
 * it with your best here (unless it is your best) until the driver changes the set: + Lap, a lap's
 * own list, Shift+click on the weekend's pace chart, or Remove. Each picked lap keeps one colour
 * on both pages, so a picked lap that is opened keeps its slot. Pure: the view keeps the choice.
 */

/** How many laps the set holds besides the shown one; each has its own line colour (`LAP_TONES`). */
export const MAX_COMPARED = 4

/** The line colours of the set in order: the shown lap in the label colour, then blue, purple, green, yellow. */
export const LAP_TONES = ['neutral', 'lap1', 'lap2', 'lap3', 'lap4'] as const
export type LapTone = (typeof LAP_TONES)[number]

/** Sprint's default (your best here), or the laps the driver put in the set, oldest first. */
export type CompareChoice = { kind: 'best' } | { kind: 'laps'; laps: LapKey[] }

export const COMPARE_BEST: CompareChoice = { kind: 'best' }

/** Your fastest lap with a line here; `drawable` is fastest first. */
const yourBest = (drawable: readonly CorpusLap[]): CorpusLap | null => drawable.find((candidate) => candidate.sharedFrom === null) ?? null

/** The laps the set compares `shown` with, in their colour order; a lap no longer here drops out. */
export function comparedLaps(choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[]): CorpusLap[] {
  if (choice.kind === 'best') {
    const best = yourBest(drawable)
    return best && !sameLap(best, shown) ? [best] : []
  }
  return choice.laps
    .filter((key) => !sameLap(key, shown))
    .flatMap((key) => drawable.filter((candidate) => sameLap(candidate, key)))
    .slice(0, MAX_COMPARED)
}

/**
 * The laps the set holds, a slot each: the driver's picks in order (the shown lap keeps its slot
 * when it is one of them), or under Sprint's default your best. A pick no longer here drops out.
 * A lap's slot is its colour on every page (`compareTone`).
 */
function slots(choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[]): LapKey[] {
  if (choice.kind === 'best') return comparedLaps(choice, shown, drawable).map(lapKeyOf)
  return choice.laps.filter((key) => sameLap(key, shown) || drawable.some((candidate) => sameLap(candidate, key)))
}

/** The line colour of a lap of the set, by its slot: the same on the weekend's pace chart as on the lap page. */
export function compareTone(choice: CompareChoice, lap: LapKey): LapTone {
  const slot = choice.kind === 'laps' ? choice.laps.findIndex((key) => sameLap(key, lap)) : 0
  return LAP_TONES[Math.min(Math.max(slot, 0), MAX_COMPARED - 1) + 1]
}

/** Whether + Lap can add another lap: the set holds `MAX_COMPARED` picks at most, the shown lap among them when it is one. */
export const canAddToCompare = (choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[]): boolean => slots(choice, shown, drawable).length < MAX_COMPARED

/** Adds a lap to the set (at the end); one already in it, the shown one, or past the last slot changes nothing. */
export function addToCompare(choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[], lap: CorpusLap): CompareChoice {
  const held = slots(choice, shown, drawable)
  if (sameLap(lap, shown) || held.some((key) => sameLap(key, lap)) || held.length >= MAX_COMPARED) return choice
  return { kind: 'laps', laps: [...held, lapKeyOf(lap)] }
}

/** Takes a lap out of the set; the rest keep their order and move up a colour. */
export function removeFromCompare(choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[], lap: LapKey): CompareChoice {
  return { kind: 'laps', laps: slots(choice, shown, drawable).filter((key) => !sameLap(key, lap)) }
}

/** Puts `lap` where `replaced` was in the set, keeping its colour; a lap already in the set only leaves its old place. */
export function replaceInCompare(choice: CompareChoice, shown: CorpusLap, drawable: readonly CorpusLap[], replaced: LapKey, lap: CorpusLap): CompareChoice {
  if (sameLap(lap, shown)) return removeFromCompare(choice, shown, drawable, replaced)
  const held = slots(choice, shown, drawable).filter((key) => !sameLap(key, lap) || sameLap(key, replaced))
  return { kind: 'laps', laps: held.map((key) => (sameLap(key, replaced) ? lapKeyOf(lap) : key)) }
}

/**
 * Shift+click on the weekend's pace chart: the lap joins the set (or leaves it). The set the
 * weekend page rings is only what the driver picked, so Sprint's default starts it empty.
 */
export function toggleCompare(choice: CompareChoice, lap: CorpusLap): CompareChoice {
  const picked = pickedLaps(choice)
  if (picked.some((key) => sameLap(key, lap))) return { kind: 'laps', laps: picked.filter((key) => !sameLap(key, lap)) }
  return picked.length >= MAX_COMPARED ? choice : { kind: 'laps', laps: [...picked, lapKeyOf(lap)] }
}

/** The laps the driver put in the set, in order; none under Sprint's default. */
export const pickedLaps = (choice: CompareChoice): LapKey[] => (choice.kind === 'laps' ? choice.laps : [])

/** The colour the weekend's pace chart rings a picked lap in (`compareTone`); null for a lap not picked. */
export const pickedTone = (choice: CompareChoice, lap: LapKey): LapTone | null => (pickedLaps(choice).some((key) => sameLap(key, lap)) ? compareTone(choice, lap) : null)

/** Where the lap detail steps: the lap before or after (by number) among the session's laps with a line, or its fastest. */
export type LapStep = 'before' | 'after' | 'fastest'

/** The lap a step leads to from `shown`; null where there is none, or it is the shown lap itself. */
export function lapStep(sessionLaps: readonly CorpusLap[], shown: CorpusLap, step: LapStep): CorpusLap | null {
  const lined = sessionLaps.filter((lap) => lap.hasChannels && lap.sessionId === shown.sessionId)
  if (step === 'fastest') {
    const fastest = lined.reduce<CorpusLap | null>((best, lap) => (best === null || lap.lapTimeSeconds < best.lapTimeSeconds ? lap : best), null)
    return fastest && !sameLap(fastest, shown) ? fastest : null
  }
  const ordered = [...lined].sort((a, b) => a.lapNumber - b.lapNumber)
  const found = step === 'before' ? ordered.filter((lap) => lap.lapNumber < shown.lapNumber).at(-1) : ordered.find((lap) => lap.lapNumber > shown.lapNumber)
  return found ?? null
}

/** The + Lap list's groups, in order. */
export type AddLapGroup = 'suggested' | 'weekend' | 'earlier' | 'friends'

export const ADD_LAP_GROUP_TITLES: Record<AddLapGroup, string> = {
  suggested: 'Suggested',
  weekend: 'This weekend',
  earlier: 'Earlier at this track',
  friends: 'Friends',
}

/** A lap the + Lap list offers: who drove it, what and when it was, how it stands against the shown lap. */
export type AddLapRow = {
  lap: CorpusLap
  group: AddLapGroup
  /** "You", or the friend who shared it. */
  who: string
  /** "Your best here", "Fastest friend", or the session and lap: "Qualifying · Lap 2". */
  what: string
  /** The day, and for a suggestion the session and lap. */
  when: string
  /** Seconds against the shown lap, + slower. */
  gap: number
  inSet: boolean
}

/** How many laps a group lists before a search narrows it. */
export const ADD_LAP_GROUP_SIZE = 6

/**
 * The + Lap list: every lap with a line with this car here but the shown one, in groups —
 * Suggested (your best here, the fastest friend), This weekend (the entry's other laps), Earlier
 * at this track, Friends — fastest first, each lap once. `query` narrows by who, what and when
 * (each word anywhere); without one each group lists its fastest few. `describe` names a lap's
 * session ("Qualifying") and day, which the view reads from the sessions.
 */
export function addLapRows(input: {
  shown: CorpusLap
  compared: readonly CorpusLap[]
  drawable: readonly CorpusLap[]
  /** The sessions of the entry the shown lap belongs to (a weekend's, or the one session). */
  entrySessionIds: ReadonlySet<string>
  describe: (lap: CorpusLap) => { session: string; day: string }
  query: string
}): AddLapRow[] {
  const { shown, compared, drawable, entrySessionIds, describe } = input
  const inSet = (lap: CorpusLap) => compared.some((candidate) => sameLap(candidate, lap))
  const candidates = drawable.filter((lap) => !sameLap(lap, shown))
  const row = (lap: CorpusLap, group: AddLapGroup, what?: string): AddLapRow => {
    const { session, day } = describe(lap)
    const named = lap.sharedFrom ? `${lap.sharedFrom} · Lap ${lap.lapNumber}` : `${session} · Lap ${lap.lapNumber}`
    return {
      lap,
      group,
      who: lap.sharedFrom ?? 'You',
      what: what ?? named,
      when: what ? `${named} · ${day}` : day,
      gap: lap.lapTimeSeconds - shown.lapTimeSeconds,
      inSet: inSet(lap),
    }
  }

  const best = candidates.find((lap) => lap.sharedFrom === null)
  const friend = candidates.find((lap) => lap.sharedFrom !== null)
  const suggested = [best ? row(best, 'suggested', 'Your best here') : null, friend ? row(friend, 'suggested', 'Fastest friend') : null].filter((value): value is AddLapRow => value !== null)
  const taken = (lap: CorpusLap) => suggested.some((suggestion) => sameLap(suggestion.lap, lap))
  const rest = candidates.filter((lap) => !taken(lap))
  const mine = rest.filter((lap) => lap.sharedFrom === null)
  const all = [
    ...suggested,
    ...mine.filter((lap) => entrySessionIds.has(lap.sessionId)).map((lap) => row(lap, 'weekend')),
    ...mine.filter((lap) => !entrySessionIds.has(lap.sessionId)).map((lap) => row(lap, 'earlier')),
    ...rest.filter((lap) => lap.sharedFrom !== null).map((lap) => row(lap, 'friends')),
  ]

  const words = input.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length > 0) {
    return all.filter((candidate) => {
      const text = `${candidate.who} ${candidate.what} ${candidate.when}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }
  const counts = new Map<AddLapGroup, number>()
  return all.filter((candidate) => {
    const count = counts.get(candidate.group) ?? 0
    counts.set(candidate.group, count + 1)
    return count < ADD_LAP_GROUP_SIZE
  })
}
