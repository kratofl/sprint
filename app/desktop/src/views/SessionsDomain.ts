import type { CorpusSession, HistorySessionKind } from './AnalysisDomain'
import { sessionTitle } from './AnalysisSessions'
import type { PlanLaps, SessionPlan } from './SessionPlannerDomain'
import type { FilterProperty } from '../shell/listView'

/**
 * The Sessions list (docs/design/DESIGN.md → Sessions): what an entry is, which sessions a plan's
 * weekend holds, and the list's sums — the cars in the sidebar, the picked car's tracks with their
 * entries grouped Weekends, Race, Qualifying, Practice, the Filter's properties and Display's
 * choices. Pure; SessionsList.tsx renders what this returns.
 */

/**
 * One entry of the list. A plan's sessions are one entry, the weekend, and open together
 * (`sessions` oldest first); every other session of yours is its own entry. Shared laps are never
 * an entry: they have their own list.
 */
export type SessionEntry =
  | { kind: 'weekend'; key: string; planId: string; name: string; sessions: CorpusSession[] }
  | { kind: 'session'; key: string; session: CorpusSession }

const byStart = (a: CorpusSession, b: CorpusSession): number => a.startedAt.localeCompare(b.startedAt)
const time = (iso: string): number => Date.parse(iso)

/**
 * Your sessions as the list's entries, the newest first (a weekend by its newest session). A
 * weekend is the sessions the host stamped with one plan's id (`planId`, the plan active as their
 * laps were driven), named after the plan — but only while that plan exists and is past Draft
 * (armed, tracking, finished or stopped). A plan declined back to Draft or deleted owns nothing:
 * its sessions, like a session with no plan id, are each their own entry.
 */
export function sessionEntries(sessions: readonly CorpusSession[], plans: readonly SessionPlan[]): SessionEntry[] {
  const owners = new Map(plans.filter((plan) => plan.status !== 'Draft').map((plan) => [plan.id, plan]))
  const weekends = new Map<string, { plan: SessionPlan; held: CorpusSession[] }>()
  const entries: SessionEntry[] = []
  for (const session of sessions) {
    if (session.sharedFrom !== null) continue
    const owner = session.planId === null ? undefined : owners.get(session.planId)
    if (owner === undefined) {
      entries.push({ kind: 'session', key: `session:${session.id}`, session })
      continue
    }
    const weekend = weekends.get(owner.id) ?? { plan: owner, held: [] }
    weekend.held.push(session)
    weekends.set(owner.id, weekend)
  }
  for (const { plan, held } of weekends.values()) {
    entries.push({ kind: 'weekend', key: `plan:${plan.id}`, planId: plan.id, name: plan.name, sessions: held.sort(byStart) })
  }
  return entries.sort((a, b) => latestStart(b).localeCompare(latestStart(a)))
}

/** The newest session of a plan's weekend, which opens the weekend (Plans › Open weekend); null before it drove one. */
export function weekendSession(sessions: readonly CorpusSession[], plans: readonly SessionPlan[], planId: string): string | null {
  const weekend = sessionEntries(sessions, plans).find((entry) => entry.kind === 'weekend' && entry.planId === planId)
  return weekend ? (entrySessions(weekend).at(-1)?.id ?? null) : null
}

/**
 * The laps a plan's weekend drove in each of its sessions — the plan's own laps, counted as
 * Sessions shows its weekend. Warm-ups, test days and sessions of no known kind count as practice,
 * as in the list's groups. All 0 for a plan that owns no session.
 */
export function planLaps(sessions: readonly CorpusSession[], plans: readonly SessionPlan[], planId: string): PlanLaps {
  const laps: PlanLaps = { Practice: 0, Qualifying: 0, Race: 0 }
  const weekend = sessionEntries(sessions, plans).find((entry) => entry.kind === 'weekend' && entry.planId === planId)
  for (const session of weekend ? entrySessions(weekend) : []) {
    const step = session.kind === 'Qualifying' || session.kind === 'Race' ? session.kind : 'Practice'
    laps[step] += session.lapCount
  }
  return laps
}

/** The entry a session is in: its weekend, its own entry, or — a shared lap — an entry of its own made here. */
export function entryOf(entries: readonly SessionEntry[], session: CorpusSession): SessionEntry {
  return entries.find((entry) => entrySessions(entry).some((held) => held.id === session.id)) ?? { kind: 'session', key: `session:${session.id}`, session }
}

export const entrySessions = (entry: SessionEntry): readonly CorpusSession[] => (entry.kind === 'weekend' ? entry.sessions : [entry.session])

/** The entry's first session: its car, track and day. */
export const entryFirst = (entry: SessionEntry): CorpusSession => (entry.kind === 'weekend' ? entry.sessions[0] : entry.session)

const latestStart = (entry: SessionEntry): string => entrySessions(entry).reduce((latest, session) => (session.startedAt > latest ? session.startedAt : latest), '')

/** The entry's fastest lap time; null when none of its laps has one. */
export function entryBest(entry: SessionEntry): number | null {
  const times = entrySessions(entry)
    .map((session) => session.bestLapSeconds)
    .filter((seconds): seconds is number => seconds !== null && seconds > 0)
  return times.length > 0 ? Math.min(...times) : null
}

export const entryLaps = (entry: SessionEntry): number => entrySessions(entry).reduce((sum, session) => sum + session.lapCount, 0)

/** What an entry is called: the weekend's name, or a lone session's day and time ("Today · 20:02"). */
export const entryName = (entry: SessionEntry): string => (entry.kind === 'weekend' ? entry.name : sessionTitle(entry.session))

/** A session's kind in full: "Practice", "Qualifying", "Race", "Warm-up", "Test day", or "Session". */
export function kindName(kind: HistorySessionKind): string {
  switch (kind) {
    case 'Warmup':
      return 'Warm-up'
    case 'TestDay':
      return 'Test day'
    case 'Unknown':
      return 'Session'
    default:
      return kind
  }
}

/** A weekend's sessions as its row says them: "Practice · Qualifying · Race". */
export const weekendKinds = (entry: SessionEntry): string => entrySessions(entry).map((session) => kindName(session.kind)).join(' · ')

/** Whether the entry holds the session being recorded right now. */
export const entryRunning = (entry: SessionEntry, recording: string | null): boolean => recording !== null && entrySessions(entry).some((session) => session.id === recording)

// ── The sidebar: cars by class ────────────────────────────────────────────

/** One car you drove, and its entries newest first. */
export type EntryCar = { key: string; make: string | null; model: string; classTag: string; entries: SessionEntry[] }

const carKey = (session: CorpusSession): string => `${session.context.game}\u0000${session.context.carModel}`

/** Every car of the entries, the most recently driven first. */
export function entryCars(entries: readonly SessionEntry[]): EntryCar[] {
  const cars = new Map<string, EntryCar>()
  for (const entry of entries) {
    const first = entryFirst(entry)
    const key = carKey(first)
    const car = cars.get(key) ?? { key, make: first.make, model: first.context.carType || first.context.carModel || 'Unknown car', classTag: first.classTag, entries: [] }
    car.entries.push(entry)
    cars.set(key, car)
  }
  return [...cars.values()]
}

/** The entries the sidebar's search leaves: every word in the car, its class, the track or the weekend's name. */
export function searchEntries(entries: readonly SessionEntry[], query: string): SessionEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...entries]
  return entries.filter((entry) => {
    const first = entryFirst(entry)
    const { carModel, carType, trackCourse } = first.context
    const haystack = `${carModel} ${carType ?? ''} ${first.classTag} ${first.circuitName} ${first.layout} ${trackCourse} ${entry.kind === 'weekend' ? entry.name : ''}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

// ── The panel: tracks, then the entries by type ────────────────────────────

/** The groups under a track, in this order: the weekends, then the lone sessions by type. */
export type EntryGroupName = 'Weekends' | 'Race' | 'Qualifying' | 'Practice'

export const ENTRY_GROUPS: readonly EntryGroupName[] = ['Weekends', 'Race', 'Qualifying', 'Practice']

/** Where an entry sits under its track. Warm-ups, test days and sessions of no known kind go with practice. */
export function entryGroup(entry: SessionEntry): EntryGroupName {
  if (entry.kind === 'weekend') return 'Weekends'
  const kind = entry.session.kind
  return kind === 'Race' || kind === 'Qualifying' ? kind : 'Practice'
}

/** One track layout the car was driven on: its entries by group, your best there. */
export type EntryTrack = {
  key: string
  name: string
  /** The layout when the circuit has more than one in the list ("Endurance"); null otherwise. */
  layout: string | null
  country: string | null
  bestSeconds: number | null
  count: number
  groups: Array<{ name: EntryGroupName; entries: SessionEntry[] }>
}

/** How the panel orders entries within a group. */
export type EntryOrder = 'newest' | 'fastest'

/**
 * The car's entries by track layout (lap times never mix two layouts), the most recently driven
 * track first; under each, the groups that have entries, each ordered by `order`.
 */
export function entryTracks(entries: readonly SessionEntry[], order: EntryOrder): EntryTrack[] {
  const tracks = new Map<string, SessionEntry[]>()
  for (const entry of entries) {
    const key = entryFirst(entry).context.trackCourse
    tracks.set(key, [...(tracks.get(key) ?? []), entry])
  }
  const circuits = new Map<string, number>()
  for (const onTrack of tracks.values()) {
    const circuit = entryFirst(onTrack[0]).circuitId
    circuits.set(circuit, (circuits.get(circuit) ?? 0) + 1)
  }
  const sort = (list: SessionEntry[]): SessionEntry[] =>
    [...list].sort((a, b) => (order === 'fastest' ? (entryBest(a) ?? Infinity) - (entryBest(b) ?? Infinity) : 0) || latestStart(b).localeCompare(latestStart(a)))

  // `entries` comes newest first, so the tracks' first-seen order is most recently driven first.
  return [...tracks].map(([key, onTrack]) => {
    const first = entryFirst(onTrack[0])
    const bests = onTrack.map(entryBest).filter((seconds): seconds is number => seconds !== null)
    return {
      key,
      name: first.circuitName || key,
      layout: (circuits.get(first.circuitId) ?? 0) > 1 ? first.layout : null,
      country: first.country,
      bestSeconds: bests.length > 0 ? Math.min(...bests) : null,
      count: onTrack.length,
      groups: ENTRY_GROUPS.map((name) => ({ name, entries: sort(onTrack.filter((entry) => entryGroup(entry) === name)) })).filter((group) => group.entries.length > 0),
    }
  })
}

// ── Filter and Display ─────────────────────────────────────────────────────

const DAY_MS = 86_400_000

/** The Driven filter's ranges; an entry is in every range its newest session falls in. */
export const DRIVEN_RANGES: ReadonlyArray<{ label: string; days: number }> = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 12 months', days: 365 },
]

/** What the list filters by: the track, the type (as the groups name it) and when it was driven, counted back from `now`. */
export const entryFilters = (now: number): FilterProperty<SessionEntry>[] => [
  { id: 'track', label: 'Track', valuesOf: (entry) => [entryFirst(entry).circuitName].filter(Boolean) },
  { id: 'type', label: 'Type', valuesOf: (entry) => [entryGroup(entry) === 'Weekends' ? 'Weekend' : entryGroup(entry)] },
  { id: 'driven', label: 'Driven', valuesOf: (entry) => DRIVEN_RANGES.filter((range) => now - time(latestStart(entry)) <= range.days * DAY_MS).map((range) => range.label) },
]

/** What a row can show beside its name. */
export type EntryColumn = 'day' | 'laps' | 'best'

export type SessionsDisplay = { order: EntryOrder; shown: readonly EntryColumn[] }

export const ENTRY_ORDERS: ReadonlyArray<{ id: EntryOrder; label: string }> = [
  { id: 'newest', label: 'Newest first' },
  { id: 'fastest', label: 'Fastest first' },
]

export const ENTRY_COLUMNS: ReadonlyArray<{ id: EntryColumn; label: string }> = [
  { id: 'day', label: 'Day' },
  { id: 'laps', label: 'Laps' },
  { id: 'best', label: 'Best lap' },
]

export const SPRINT_SESSIONS_DISPLAY: SessionsDisplay = { order: 'newest', shown: ['day', 'laps', 'best'] }

/** "Wet · 40 %" past a trace of water on the line, else "Dry"; null when the session did not record it. */
export function weatherText(sessions: readonly CorpusSession[]): string | null {
  const known = sessions.map((session) => session.wetness).filter((wetness): wetness is number => wetness !== null)
  if (known.length === 0) return null
  const wettest = Math.max(...known)
  return wettest < 0.05 ? 'Dry' : `Wet · ${Math.round(wettest * 100)} %`
}
