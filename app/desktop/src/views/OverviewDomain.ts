import type { GameFolder, LiveLink } from '../bridge'
import type { CarMarks } from '../carMarks'
import { chartScaleDecimals, chartScaleFor } from './AnalysisDomain'
import type { CorpusSession, HistorySessionKind } from './AnalysisDomain'
import type { HudState } from './HudDomain'
import type { HomeDevice } from './HomeDomain'
import { isDone } from './SessionPlannerDomain'
import type { SessionPlan } from './SessionPlannerDomain'
import { kindName } from './SessionsDomain'

/**
 * The Overview, a dashboard: the time range, the quick navigation's facts, the four figures and the
 * charts, all from the sessions list the host already sends (`analysis.sessions`), plus the layout
 * of its widgets, which the driver changes and Reset returns to Sprint's. Pure: the view keeps the
 * layout in browser storage, as the lap workbook does, and passes in the clock.
 */

// ── Time range ───────────────────────────────────────────────────────────

export type RangeId = '7d' | '30d' | '90d' | '365d' | 'all'

export const RANGES: ReadonlyArray<{ id: RangeId; label: string; days: number | null }> = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: '365d', label: 'Last 12 months', days: 365 },
  { id: 'all', label: 'All time', days: null },
]

export const rangeLabel = (range: RangeId): string => RANGES.find((entry) => entry.id === range)?.label ?? 'All time'

/** "the 30 days before": what a figure's change is measured against; null for all time. */
const beforeLabel = (range: RangeId): string | null => {
  const days = RANGES.find((entry) => entry.id === range)?.days ?? null
  return days === null ? null : days === 365 ? 'the 12 months before' : `the ${days} days before`
}

/** The span a range covers, in local days: from the start of the first day (null: all time) to now. */
export type Period = { from: number | null; to: number }

const DAY = 86_400_000
const startOfDay = (ms: number): number => {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}
const addDays = (ms: number, days: number): number => {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}
const startOfWeek = (ms: number): number => addDays(startOfDay(ms), -((new Date(ms).getDay() + 6) % 7))
const startOfMonth = (ms: number): number => {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}
const addMonths = (ms: number, months: number): number => {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth() + months, 1).getTime()
}

export function periodOf(range: RangeId, now: number): Period {
  const days = RANGES.find((entry) => entry.id === range)?.days ?? null
  return { from: days === null ? null : addDays(startOfDay(now), -(days - 1)), to: now }
}

const startOf = (session: CorpusSession): number => Date.parse(session.startedAt)
const within = (period: Period) => (session: CorpusSession): boolean => {
  const at = startOf(session)
  return (period.from === null || at >= period.from) && at <= period.to
}

/** Your own sessions: everything but the laps friends shared. */
export const yourSessions = (sessions: readonly CorpusSession[]): CorpusSession[] => sessions.filter((session) => session.sharedFrom === null && session.origin !== 'Shared')
const friendSessions = (sessions: readonly CorpusSession[]): CorpusSession[] => sessions.filter((session) => session.sharedFrom !== null)

/** Car and track: what a lap time is measured against. */
const comboOf = (session: CorpusSession): string => `${session.context.game}|${session.context.trackCourse}|${session.context.carModel}`

// ── Formatting ───────────────────────────────────────────────────────────

/** "18 h 40 min", "40 min", "0 min". */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(Math.abs(seconds) / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

/** "+3 h 10 min", "−40 min", "the same". */
const formatDurationChange = (seconds: number): string => (Math.round(seconds / 60) === 0 ? 'the same' : `${seconds > 0 ? '+' : '−'}${formatDuration(seconds)}`)

/** "6 h 18" — a short duration for a bar's value. */
export function formatHours(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

const MONTH_DAY = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en', { month: 'short' })
const MONTH_YEAR = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric' })
const WEEKDAY = new Intl.DateTimeFormat('en', { weekday: 'short' })

/** "today", "yesterday" or "Dec 15", as a sentence says it. */
export function relativeDay(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : MONTH_DAY.format(at)
}

// ── Figures ──────────────────────────────────────────────────────────────

/** A figure: its value and the line under it. */
export type Figure = { value: string; note: string }

export type FigureId = 'time' | 'laps' | 'bests' | 'clean'

/**
 * The four figures over the range: time on track (against the period before), laps (and
 * sessions), personal bests (a session that beat every earlier best on its car and track) and
 * clean laps (the share counted by the run-pace rule).
 */
export function figuresOf(sessions: readonly CorpusSession[], range: RangeId, now: number): Record<FigureId, Figure> {
  const yours = yourSessions(sessions)
  const period = periodOf(range, now)
  const shown = yours.filter(within(period))
  const seconds = sum(shown, (session) => session.drivenSeconds)
  const laps = sum(shown, (session) => session.lapCount)
  const clean = sum(shown, (session) => session.cleanLaps)
  const before = beforeLabel(range)
  const days = RANGES.find((entry) => entry.id === range)?.days ?? null
  const earlier =
    period.from !== null && days !== null
      ? sum(
          yours.filter(within({ from: addDays(period.from, -days), to: period.from - 1 })),
          (session) => session.drivenSeconds,
        )
      : null
  const first = yours.reduce<number | null>((oldest, session) => (oldest === null || startOf(session) < oldest ? startOf(session) : oldest), null)
  const bests = personalBests(yours).filter(within(period))
  const last = bests[bests.length - 1] ?? null

  return {
    time: {
      value: formatDuration(seconds),
      note:
        before !== null && earlier !== null && seconds + earlier > 0
          ? `${formatDurationChange(seconds - earlier)} on ${before}`
          : first !== null
            ? `since ${MONTH_YEAR.format(first)}`
            : 'Drive and it adds up here',
    },
    laps: { value: String(laps), note: shown.length === 1 ? '1 session' : `${shown.length} sessions` },
    bests: {
      value: String(bests.length),
      note: last ? `last: ${last.circuitName || last.context.trackCourse}, ${relativeDay(startOf(last), now)}` : 'none beaten in this time',
    },
    clean: {
      value: laps === 0 ? '—' : `${Math.round((clean / laps) * 100)} %`,
      note: laps === 0 ? 'no laps in this time' : `${clean} of ${laps} laps`,
    },
  }
}

/** The sessions that beat every earlier best of yours on their car and track, oldest first. */
function personalBests(yours: readonly CorpusSession[]): CorpusSession[] {
  const best = new Map<string, number>()
  const beaten: CorpusSession[] = []
  for (const session of [...yours].sort((a, b) => startOf(a) - startOf(b))) {
    if (session.bestLapSeconds === null) continue
    const key = comboOf(session)
    const before = best.get(key)
    if (before !== undefined && session.bestLapSeconds < before) beaten.push(session)
    if (before === undefined || session.bestLapSeconds < before) best.set(key, session.bestLapSeconds)
  }
  return beaten
}

const sum = (sessions: readonly CorpusSession[], of: (session: CorpusSession) => number): number => sessions.reduce((total, session) => total + of(session), 0)

// ── Time on track, bar by bar ─────────────────────────────────────────────

export type TimeBucket = { from: number; label: string; seconds: number; sessions: number; current: boolean }

/** Time on track by day (a week), by week (up to half a year) or by month; empty with no sessions in all time. */
export type TimeBars = { unit: 'day' | 'week' | 'month'; buckets: TimeBucket[] }

export function timeBars(sessions: readonly CorpusSession[], range: RangeId, now: number): TimeBars {
  const yours = yourSessions(sessions)
  const period = periodOf(range, now)
  const first = yours.reduce<number | null>((oldest, session) => (oldest === null || startOf(session) < oldest ? startOf(session) : oldest), null)
  const from = period.from ?? (first === null ? null : startOfDay(first))
  if (from === null) return { unit: 'week', buckets: [] }
  const span = (startOfDay(now) - from) / DAY + 1
  const unit = span <= 14 ? 'day' : span <= 183 ? 'week' : 'month'
  const begin = unit === 'day' ? startOfDay(from) : unit === 'week' ? startOfWeek(from) : startOfMonth(from)
  const next = (ms: number) => (unit === 'day' ? addDays(ms, 1) : unit === 'week' ? addDays(ms, 7) : addMonths(ms, 1))
  const label = (ms: number) => (unit === 'day' ? WEEKDAY.format(ms) : unit === 'week' ? MONTH_DAY.format(ms) : new Date(ms).getMonth() === 0 ? MONTH_YEAR.format(ms) : MONTH.format(ms))

  const buckets: TimeBucket[] = []
  for (let start = begin; start <= now; start = next(start)) {
    const end = next(start)
    const inside = yours.filter((session) => startOf(session) >= Math.max(start, from) && startOf(session) < end && startOf(session) <= now)
    buckets.push({ from: start, label: label(start), seconds: sum(inside, (session) => session.drivenSeconds), sessions: inside.length, current: now >= start && now < end })
  }
  return { unit, buckets }
}

/** A chart's value axis: its top and its gridlines, each with its label. */
export type Axis = { min: number; max: number; ticks: Array<{ value: number; label: string }> }

/** The bars' axis from 0: whole hours, or minutes under an hour. */
export function durationAxis(maxSeconds: number): Axis {
  const minutes = maxSeconds < 3600
  const unit = minutes ? 60 : 3600
  const scale = chartScaleFor(0, Math.max(maxSeconds / unit, minutes ? 10 : 1), 2)
  const ticks: Axis['ticks'] = []
  for (let value = 0; value <= scale.max + 1e-9; value += scale.step) ticks.push({ value: value * unit, label: `${Number(value.toFixed(1))} ${minutes ? 'min' : 'h'}` })
  return { min: 0, max: scale.max * unit, ticks }
}

/** A lap-time axis over the times shown: "2:05.0" at each gridline. */
export function lapAxis(times: readonly number[]): Axis {
  const scale = chartScaleFor(Math.min(...times), Math.max(...times), 3)
  const decimals = chartScaleDecimals(scale.step)
  const label = (seconds: number) => {
    const whole = Math.floor(seconds / 60)
    const rest = (seconds - whole * 60).toFixed(decimals).padStart(decimals > 0 ? 3 + decimals : 2, '0')
    return `${whole}:${rest}`
  }
  const ticks: Axis['ticks'] = []
  for (let value = scale.min; value <= scale.max + 1e-9; value += scale.step) ticks.push({ value, label: label(value) })
  return { min: scale.min, max: scale.max, ticks }
}

// ── Your best per session at your most-driven car and track ───────────────

export type TrendPoint = { sessionId: string; startedAt: string; kind: HistorySessionKind; seconds: number }

export type BestTrend = {
  track: string
  country: string | null
  marks: CarMarks
  /** Your sessions there, oldest first, each with its best lap. */
  points: TrendPoint[]
  /** The fastest friend's best there, from any time. */
  friend: { who: string; seconds: number } | null
}

/** The car and track you spent the most time at in the range, your best each session there, and the fastest friend's. Null without a timed session. */
export function bestTrend(sessions: readonly CorpusSession[], range: RangeId, now: number): BestTrend | null {
  const shown = yourSessions(sessions).filter(within(periodOf(range, now))).filter((session) => session.bestLapSeconds !== null)
  const time = new Map<string, number>()
  for (const session of shown) time.set(comboOf(session), (time.get(comboOf(session)) ?? 0) + Math.max(session.drivenSeconds, 1))
  const top = [...time.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const here = shown.filter((session) => comboOf(session) === top).sort((a, b) => startOf(a) - startOf(b))
  const sample = here[0]
  if (!sample) return null
  return {
    track: sample.circuitName || sample.context.trackCourse,
    country: sample.country,
    marks: sample.marks,
    points: here.flatMap((session) => (session.bestLapSeconds === null ? [] : [{ sessionId: session.id, startedAt: session.startedAt, kind: session.kind, seconds: session.bestLapSeconds }])),
    friend: fastestFriend(sessions, comboOf(sample)),
  }
}

function fastestFriend(sessions: readonly CorpusSession[], combo: string): { who: string; seconds: number } | null {
  let fastest: { who: string; seconds: number } | null = null
  for (const session of friendSessions(sessions)) {
    if (comboOf(session) !== combo || session.bestLapSeconds === null || session.sharedFrom === null) continue
    if (fastest === null || session.bestLapSeconds < fastest.seconds) fastest = { who: session.sharedFrom, seconds: session.bestLapSeconds }
  }
  return fastest
}

/** "Nov 2": a session's day on the trend's axis and in its tips. */
export const trendDay = (iso: string): string => MONTH_DAY.format(Date.parse(iso))

/** "Oct 5": a day of the calendar. */
export const monthDay = (day: number): string => MONTH_DAY.format(day)

// ── Where you drive ──────────────────────────────────────────────────────

export type TrackTime = { circuitId: string; track: string; country: string | null; seconds: number; sessions: number }

/** Time on track per circuit in the range, longest first, at most `limit`. */
export function trackTimes(sessions: readonly CorpusSession[], range: RangeId, now: number, limit = 5): TrackTime[] {
  const tracks = new Map<string, TrackTime>()
  for (const session of yourSessions(sessions).filter(within(periodOf(range, now)))) {
    const id = session.circuitId || session.context.trackCourse
    const known = tracks.get(id) ?? { circuitId: id, track: session.circuitName || session.context.trackCourse, country: session.country, seconds: 0, sessions: 0 }
    tracks.set(id, { ...known, seconds: known.seconds + session.drivenSeconds, sessions: known.sessions + 1 })
  }
  return [...tracks.values()].sort((a, b) => b.seconds - a.seconds || b.sessions - a.sessions).slice(0, limit)
}

// ── Against your friends ─────────────────────────────────────────────────

export type FriendGap = { circuitId: string; track: string; country: string | null; car: string; yours: number; friend: string; friendSeconds: number; gap: number }

/**
 * Per circuit you drove in the range (in the car you drove most there): your best in the range
 * against the fastest friend's lap in that car there. Only where a friend has one; your most-driven
 * circuits first, at most `limit`.
 */
export function friendGaps(sessions: readonly CorpusSession[], range: RangeId, now: number, limit = 5): FriendGap[] {
  const shown = yourSessions(sessions).filter(within(periodOf(range, now)))
  const byCircuit = new Map<string, CorpusSession[]>()
  for (const session of shown) {
    const id = session.circuitId || session.context.trackCourse
    byCircuit.set(id, [...(byCircuit.get(id) ?? []), session])
  }
  const rows: Array<{ row: FriendGap; seconds: number }> = []
  for (const [circuitId, here] of byCircuit) {
    const time = new Map<string, number>()
    for (const session of here) time.set(comboOf(session), (time.get(comboOf(session)) ?? 0) + Math.max(session.drivenSeconds, 1))
    const combo = [...time.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    const inCar = here.filter((session) => comboOf(session) === combo && session.bestLapSeconds !== null)
    const yours = Math.min(...inCar.map((session) => session.bestLapSeconds ?? Infinity))
    const friend = combo === undefined ? null : fastestFriend(sessions, combo)
    const sample = inCar[0]
    if (!sample || friend === null || !Number.isFinite(yours)) continue
    rows.push({
      row: {
        circuitId,
        track: sample.circuitName || sample.context.trackCourse,
        country: sample.country,
        car: sample.marks.car || sample.context.carModel,
        yours,
        friend: friend.who,
        friendSeconds: friend.seconds,
        gap: yours - friend.seconds,
      },
      seconds: sum(here, (session) => session.drivenSeconds),
    })
  }
  return rows
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, limit)
    .map((entry) => entry.row)
}

// ── Days driven ──────────────────────────────────────────────────────────

/** A day of the calendar: how long you drove, as a level (0 none, 1 under 30 min, 2 under 90, 3 longer); null after today. */
export type DayCell = { day: number; seconds: number; sessions: number; level: 0 | 1 | 2 | 3 | null }

/** The days driven, a column a week (Monday on top): the range, at least twelve weeks and at most a year. */
export type DaysDriven = { weeks: number; cells: DayCell[]; driven: number; days: number }

export function daysDriven(sessions: readonly CorpusSession[], range: RangeId, now: number): DaysDriven {
  const yours = yourSessions(sessions)
  const period = periodOf(range, now)
  const first = yours.reduce<number | null>((oldest, session) => (oldest === null || startOf(session) < oldest ? startOf(session) : oldest), null)
  const from = period.from ?? first ?? startOfDay(now)
  const end = startOfWeek(now)
  const weeks = Math.min(53, Math.max(12, Math.round((end - startOfWeek(from)) / (7 * DAY)) + 1))
  const begin = addDays(end, -(weeks - 1) * 7)
  const today = startOfDay(now)
  const byDay = new Map<number, { seconds: number; sessions: number }>()
  for (const session of yours) {
    const day = startOfDay(startOf(session))
    const known = byDay.get(day) ?? { seconds: 0, sessions: 0 }
    byDay.set(day, { seconds: known.seconds + session.drivenSeconds, sessions: known.sessions + 1 })
  }
  const cells: DayCell[] = []
  for (let index = 0; index < weeks * 7; index++) {
    const day = addDays(begin, index)
    const { seconds, sessions: count } = byDay.get(day) ?? { seconds: 0, sessions: 0 }
    const level = day > today ? null : count === 0 ? 0 : seconds < 1800 ? 1 : seconds < 5400 ? 2 : 3
    cells.push({ day, seconds, sessions: count, level })
  }
  const past = cells.filter((cell) => cell.level !== null)
  return { weeks, cells, driven: past.filter((cell) => cell.sessions > 0).length, days: past.length }
}

/** "Mon, Dec 15": a calendar day as its tip names it. */
export const calendarDay = (day: number): string => `${WEEKDAY.format(day)}, ${MONTH_DAY.format(day)}`

/** Everything the figures and charts draw, on one clock. `anyEver`: you have driven at all (else a new driver). */
export type Dashboard = {
  figures: Record<FigureId, Figure>
  bars: TimeBars
  trend: BestTrend | null
  tracks: TrackTime[]
  friends: FriendGap[]
  days: DaysDriven
  anyEver: boolean
}

export function dashboardOf(sessions: readonly CorpusSession[], range: RangeId, now: number): Dashboard {
  return {
    figures: figuresOf(sessions, range, now),
    bars: timeBars(sessions, range, now),
    trend: bestTrend(sessions, range, now),
    tracks: trackTimes(sessions, range, now),
    friends: friendGaps(sessions, range, now),
    days: daysDriven(sessions, range, now),
    anyEver: yourSessions(sessions).length > 0,
  }
}

// ── Quick navigation ─────────────────────────────────────────────────────

export type QuickId = 'sessions' | 'lap' | 'fuel' | 'dashes' | 'setups' | 'engineer'

export type QuickFact = { id: QuickId; name: string; fact: string }

export type QuickInput = {
  sessions: readonly CorpusSession[]
  /** The session being recorded, by id; null out of the game. */
  recording: string | null
  hud: HudState
  plans: readonly SessionPlan[]
  devices: readonly HomeDevice[]
  dashCount: number
  game: GameFolder | null
  link: LiveLink
  now: number
}

/** The six features the Overview jumps to, each with what it holds now. */
export function quickFacts(input: QuickInput): QuickFact[] {
  const yours = yourSessions(input.sessions)
  const running = input.recording === null ? undefined : yours.find((session) => session.id === input.recording)
  const newest = [...yours].sort((a, b) => startOf(b) - startOf(a))[0]
  const where = (session: CorpusSession) => `${kindName(session.kind)} at ${session.circuitName || session.context.trackCourse}`
  const next = input.plans.find((plan) => !isDone(plan))
  const onWheel = input.devices.find((device) => device.connected && device.dashName !== null)
  const setups = input.game?.found ? input.game.setupCount : null

  return [
    { id: 'sessions', name: 'Sessions', fact: running ? `${where(running)} running` : newest ? `${where(newest)} · ${relativeDay(startOf(newest), input.now)}` : 'No sessions yet' },
    // The host names the lap with its time ("2:04.880 · Ada Brandt").
    { id: 'lap', name: 'Drive against a lap', fact: input.hud.target?.label ?? 'No lap picked' },
    { id: 'fuel', name: 'Fuel calculator', fact: next ? `${next.name} next` : 'Fuel and stints for a race' },
    {
      id: 'dashes',
      name: 'Dashes',
      fact: onWheel?.dashName ? `${onWheel.dashName} on ${onWheel.device.name}` : input.dashCount === 1 ? '1 dash' : `${input.dashCount} dashes`,
    },
    { id: 'setups', name: 'Setups', fact: setups === null ? 'No game folder' : setups === 0 ? 'No setups yet' : setups === 1 ? '1 in the game' : `${setups} in the game` },
    { id: 'engineer', name: 'Race engineer', fact: linkFact(input.link) },
  ]
}

function linkFact(link: LiveLink): string {
  switch (link.phase) {
    case 'Off':
    case 'Ended':
      return 'Not linked'
    case 'Preparing':
    case 'Inviting':
    case 'Joining':
    case 'Connecting':
      return 'Linking…'
    case 'Connected':
      return link.role === 'Engineer' ? 'Watching your driver' : 'Your engineer is watching'
    case 'Interrupted':
      return 'Link interrupted'
    case 'Failed':
      return 'Link failed'
  }
}

// ── The primary ──────────────────────────────────────────────────────────

/** Open the running session; out of the game, the last one; with none, nothing to open. */
export type OverviewPrimary = { kind: 'running'; sessionId: string } | { kind: 'last'; sessionId: string } | { kind: 'none' }

export function overviewPrimary(sessions: readonly CorpusSession[], recording: string | null): OverviewPrimary {
  const yours = yourSessions(sessions)
  if (recording !== null && yours.some((session) => session.id === recording)) return { kind: 'running', sessionId: recording }
  const newest = [...yours].sort((a, b) => startOf(b) - startOf(a))[0]
  return newest ? { kind: 'last', sessionId: newest.id } : { kind: 'none' }
}

// ── Widgets and the layout ───────────────────────────────────────────────

export type ChartId = 'weeks' | 'trend' | 'tracks' | 'friends' | 'days'

export type WidgetId = FigureId | ChartId

export const FIGURE_IDS: readonly FigureId[] = ['time', 'laps', 'bests', 'clean']
export const CHART_IDS: readonly ChartId[] = ['weeks', 'trend', 'tracks', 'friends', 'days']

export const WIDGET_TITLES: Record<WidgetId, string> = {
  time: 'Time on track',
  laps: 'Laps',
  bests: 'Personal bests',
  clean: 'Clean laps',
  weeks: 'Time on track',
  trend: 'Best lap',
  tracks: 'Where you drive',
  friends: 'Against your friends',
  days: 'Days driven',
}

export const isFigureId = (id: WidgetId): id is FigureId => FIGURE_IDS.some((figure) => figure === id)

/** The range and the widgets, in order: the figures in their row, the charts in the grid. */
export type OverviewLayout = { range: RangeId; figures: FigureId[]; charts: ChartId[] }

/** Sprint's layout: what the Overview ships with and Reset returns. */
export const SPRINT_OVERVIEW: OverviewLayout = { range: '30d', figures: [...FIGURE_IDS], charts: ['weeks', 'trend', 'tracks', 'friends'] }

/** Whether the widgets differ from Sprint's (the range is not layout). */
export const layoutChanged = (layout: OverviewLayout): boolean =>
  layout.figures.join() !== SPRINT_OVERVIEW.figures.join() || layout.charts.join() !== SPRINT_OVERVIEW.charts.join()

export const resetLayout = (layout: OverviewLayout): OverviewLayout => ({ ...SPRINT_OVERVIEW, range: layout.range })

export const onPage = (layout: OverviewLayout, id: WidgetId): boolean => (isFigureId(id) ? layout.figures.includes(id) : layout.charts.includes(id))

/** Adds a widget at the end of its row or grid, or takes it off. */
export function toggleWidget(layout: OverviewLayout, id: WidgetId): OverviewLayout {
  if (isFigureId(id)) return { ...layout, figures: layout.figures.includes(id) ? layout.figures.filter((figure) => figure !== id) : [...layout.figures, id] }
  return { ...layout, charts: layout.charts.includes(id) ? layout.charts.filter((chart) => chart !== id) : [...layout.charts, id] }
}

/** Puts `next` in `id`'s place (⋯ › Change to), when both are of a kind and `next` is not on the page yet. */
export function replaceWidget(layout: OverviewLayout, id: WidgetId, next: WidgetId): OverviewLayout {
  if (onPage(layout, next)) return layout
  if (isFigureId(id) && isFigureId(next)) return { ...layout, figures: layout.figures.map((figure) => (figure === id ? next : figure)) }
  if (!isFigureId(id) && !isFigureId(next)) return { ...layout, charts: layout.charts.map((chart) => (chart === id ? next : chart)) }
  return layout
}

/** Moves a widget one place along its row or grid (a grip's arrow keys). */
export function moveWidget(layout: OverviewLayout, id: WidgetId, step: -1 | 1): OverviewLayout {
  const list: readonly WidgetId[] = isFigureId(id) ? layout.figures : layout.charts
  const at = list.indexOf(id)
  const target = list[at + step]
  return at < 0 || target === undefined ? layout : moveWidgetTo(layout, id, target)
}

/** Moves a widget to where `target` is (a grip dropped on it); widgets of different kinds stay put. */
export function moveWidgetTo(layout: OverviewLayout, id: WidgetId, target: WidgetId): OverviewLayout {
  const move = <T extends WidgetId>(list: readonly T[], from: T, to: T): T[] => {
    const at = list.indexOf(to)
    if (from === to || at < 0 || !list.includes(from)) return [...list]
    const rest = list.filter((item) => item !== from)
    rest.splice(at, 0, from)
    return rest
  }
  if (isFigureId(id) && isFigureId(target)) return { ...layout, figures: move(layout.figures, id, target) }
  if (!isFigureId(id) && !isFigureId(target)) return { ...layout, charts: move(layout.charts, id, target) }
  return layout
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** The layout as storage holds it, or Sprint's where it holds nothing usable; unknown widgets and repeats drop out. */
export function parseOverviewLayout(value: unknown): OverviewLayout {
  if (!isRecord(value)) return SPRINT_OVERVIEW
  const range = RANGES.find((entry) => entry.id === value.range)?.id ?? SPRINT_OVERVIEW.range
  const pick = <T extends WidgetId>(stored: unknown, known: readonly T[], fallback: T[]): T[] =>
    Array.isArray(stored) ? [...new Set(stored.flatMap((item) => known.filter((id) => id === item)))] : fallback
  return { range, figures: pick(value.figures, FIGURE_IDS, SPRINT_OVERVIEW.figures), charts: pick(value.charts, CHART_IDS, SPRINT_OVERVIEW.charts) }
}
