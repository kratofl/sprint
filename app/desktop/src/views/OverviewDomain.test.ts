import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LiveLink } from '../bridge'
import type { CorpusSession } from './AnalysisDomain'
import { EMPTY_HUD_STATE } from './HudDomain'
import {
  SPRINT_OVERVIEW,
  bestTrend,
  daysDriven,
  durationAxis,
  figuresOf,
  friendGaps,
  lapAxis,
  layoutChanged,
  moveWidget,
  moveWidgetTo,
  overviewPrimary,
  parseOverviewLayout,
  quickFacts,
  replaceWidget,
  resetLayout,
  timeBars,
  toggleWidget,
  trackTimes,
} from './OverviewDomain'
import type { QuickInput } from './OverviewDomain'

// Monday, December 21 2026, 20:00 local time.
const NOW = new Date(2026, 11, 21, 20, 0).getTime()
const daysAgo = (days: number, hour = 19) => new Date(2026, 11, 21 - days, hour, 0).toISOString()

let next = 0
function session(at: string, extra: Partial<CorpusSession> = {}): CorpusSession {
  next += 1
  return {
    id: `s${next}`,
    context: { game: 'LMU', trackCourse: 'Spa', carModel: 'Hypercar Porsche', carType: 'Porsche 963', livery: null, trackLengthMeters: null, carClass: 'Hyper' },
    kind: 'Practice',
    origin: 'Recorded',
    startedAt: at,
    lapCount: 10,
    tracedLapCount: 10,
    bestLapSeconds: 126,
    sharedFrom: null,
    day: null,
    label: 'Practice',
    detail: '',
    hasChannels: true,
    runs: 1,
    circuitId: 'spa',
    circuitName: 'Spa-Francorchamps',
    layout: 'Grand Prix',
    country: 'BE',
    classTag: 'HYP',
    make: 'Porsche',
    marks: { car: 'Porsche 963', classTag: 'HYP', make: 'Porsche', country: 'BE' },
    wetness: null,
    drivenSeconds: 1800,
    cleanLaps: 8,
    planId: null,
    ...extra,
  }
}

const monza = { context: { game: 'LMU', trackCourse: 'Monza', carModel: 'Hypercar Porsche', carType: 'Porsche 963', livery: null, trackLengthMeters: null, carClass: 'Hyper' }, circuitId: 'monza', circuitName: 'Monza', country: 'IT' }
const ada = (seconds: number, extra: Partial<CorpusSession> = {}) => session(daysAgo(200), { origin: 'Shared', sharedFrom: 'Ada Brandt', bestLapSeconds: seconds, ...extra })

test('the figures add up your sessions in the range, against the period before, and leave friends out', () => {
  const sessions = [
    session(daysAgo(0), { bestLapSeconds: 125.5, drivenSeconds: 3600, lapCount: 20, cleanLaps: 17 }),
    session(daysAgo(10), { bestLapSeconds: 126, drivenSeconds: 1800 }),
    session(daysAgo(40), { bestLapSeconds: 127, drivenSeconds: 1200 }),
    ada(124),
  ]
  const figures = figuresOf(sessions, '30d', NOW)

  assert.equal(figures.time.value, '1 h 30 min')
  assert.equal(figures.time.note, '+1 h 10 min on the 30 days before')
  assert.deepEqual(figures.laps, { value: '30', note: '2 sessions' })
  // Both beat what came before them at Spa in the Porsche; Ada's faster lap is not yours.
  assert.deepEqual(figures.bests, { value: '2', note: 'last: Spa-Francorchamps, today' })
  assert.deepEqual(figures.clean, { value: '83 %', note: '25 of 30 laps' })
})

test('a new driver gets readable figures, never a blank', () => {
  const figures = figuresOf([], '30d', NOW)
  assert.equal(figures.time.value, '0 min')
  assert.equal(figures.laps.value, '0')
  assert.equal(figures.clean.value, '—')
  assert.equal(figuresOf([], 'all', NOW).time.note, 'Drive and it adds up here')
})

test('time on track is bars by day, week or month as the range grows, the current one marked', () => {
  const sessions = [session(daysAgo(0), { drivenSeconds: 3600 }), session(daysAgo(1), { drivenSeconds: 600 }), session(daysAgo(9), { drivenSeconds: 900 })]

  const week = timeBars(sessions, '7d', NOW)
  assert.equal(week.unit, 'day')
  assert.equal(week.buckets.length, 7)
  assert.deepEqual(week.buckets.slice(-2).map((bucket) => [bucket.label, bucket.seconds, bucket.current]), [['Sun', 600, false], ['Mon', 3600, true]])

  const month = timeBars(sessions, '30d', NOW)
  assert.equal(month.unit, 'week')
  // Weeks start on a Monday: today opens a week of its own.
  assert.deepEqual(month.buckets.slice(-3).map((bucket) => [bucket.label, bucket.seconds]), [['Dec 7', 900], ['Dec 14', 600], ['Dec 21', 3600]])

  assert.equal(timeBars(sessions, '365d', NOW).unit, 'month')
  assert.deepEqual(timeBars([], 'all', NOW).buckets, [])
})

test('the axes label hours, minutes under an hour, and lap times', () => {
  assert.deepEqual(durationAxis(6.1 * 3600).ticks.map((tick) => tick.label), ['0 h', '5 h', '10 h'])
  assert.deepEqual(durationAxis(40 * 60).ticks.map((tick) => tick.label), ['0 min', '20 min', '40 min'])
  assert.deepEqual(lapAxis([124.88, 127.91]).ticks.map((tick) => tick.label), ['2:04', '2:06', '2:08'])
  assert.deepEqual(lapAxis([125.2, 125.9]).ticks.map((tick) => tick.label), ['2:05.0', '2:05.5', '2:06.0'])
})

test('the best-lap trend follows your most-driven car and track, oldest first, against the fastest friend there', () => {
  const sessions = [
    session(daysAgo(20), { bestLapSeconds: 127.1 }),
    session(daysAgo(5), { bestLapSeconds: 126.2 }),
    session(daysAgo(3), { ...monza, bestLapSeconds: 97, drivenSeconds: 600 }),
    ada(124.88),
    ada(125.1, { sharedFrom: 'Jonas Weber' }),
  ]
  const trend = bestTrend(sessions, '30d', NOW)

  assert.equal(trend?.track, 'Spa-Francorchamps')
  assert.deepEqual(trend?.points.map((point) => point.seconds), [127.1, 126.2])
  assert.deepEqual(trend?.friend, { who: 'Ada Brandt', seconds: 124.88 })
  assert.equal(bestTrend([ada(124)], '30d', NOW), null)
})

test('where you drive sums the time per circuit, longest first', () => {
  const sessions = [session(daysAgo(1), { drivenSeconds: 1000 }), session(daysAgo(2), { ...monza, drivenSeconds: 3000 }), session(daysAgo(3), { drivenSeconds: 500 }), ada(120)]
  assert.deepEqual(
    trackTimes(sessions, '30d', NOW).map((track) => [track.track, track.seconds, track.sessions]),
    [
      ['Monza', 3000, 1],
      ['Spa-Francorchamps', 1500, 2],
    ],
  )
})

test('against your friends lists only circuits a friend drove in your car, with your best there', () => {
  const sessions = [
    session(daysAgo(1), { bestLapSeconds: 125.263 }),
    session(daysAgo(2), { bestLapSeconds: 125.9 }),
    session(daysAgo(2), { ...monza, bestLapSeconds: 97 }),
    ada(124.88),
    ada(130, { context: { ...session(daysAgo(0)).context, carModel: 'LMGT3 BMW' } }),
  ]
  const rows = friendGaps(sessions, '30d', NOW)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.track, 'Spa-Francorchamps')
  assert.equal(rows[0]?.friend, 'Ada Brandt')
  assert.equal(rows[0]?.yours, 125.263)
  assert.ok(Math.abs((rows[0]?.gap ?? 0) - 0.383) < 1e-9)
})

test('the calendar spans at least twelve weeks to today, levels by time driven', () => {
  const sessions = [session(daysAgo(0), { drivenSeconds: 6000 }), session(daysAgo(2), { drivenSeconds: 600 }), session(daysAgo(2, 21), { drivenSeconds: 1500 })]
  const days = daysDriven(sessions, '30d', NOW)

  assert.equal(days.weeks, 12)
  // Eleven full weeks and today, a Monday; the rest of this week is still to come.
  assert.equal(days.days, 11 * 7 + 1)
  assert.equal(days.driven, 2)
  const levels = days.cells.filter((cell) => cell.level !== null && cell.level > 0).map((cell) => cell.level)
  assert.deepEqual(levels, [2, 3])
  assert.equal(days.cells.filter((cell) => cell.level === null).length, 6)
  assert.equal(daysDriven([], '365d', NOW).weeks, 53)
})

test('the primary opens the running session, else your newest, else nothing', () => {
  const older = session(daysAgo(3))
  const newer = session(daysAgo(1))
  const shared = ada(120, { startedAt: daysAgo(0) })
  assert.deepEqual(overviewPrimary([older, newer, shared], older.id), { kind: 'running', sessionId: older.id })
  assert.deepEqual(overviewPrimary([older, newer, shared], null), { kind: 'last', sessionId: newer.id })
  assert.deepEqual(overviewPrimary([shared], null), { kind: 'none' })
})

test('the quick navigation says what each feature holds now', () => {
  const running = session(daysAgo(0))
  const off: LiveLink = { phase: 'Off' }
  const base: QuickInput = { sessions: [running], recording: null, hud: EMPTY_HUD_STATE, plans: [], devices: [], dashCount: 3, game: { folder: 'C:/LMU', chosen: true, found: true, setupCount: 12, resultsCount: 0 }, link: off, now: NOW }
  const facts = (input: Partial<QuickInput>) => Object.fromEntries(quickFacts({ ...base, ...input }).map((fact) => [fact.id, fact.fact]))

  assert.deepEqual(facts({}), {
    sessions: 'Practice at Spa-Francorchamps · today',
    lap: 'No lap picked',
    fuel: 'Fuel and stints for a race',
    dashes: '3 dashes',
    setups: '12 in the game',
    engineer: 'Not linked',
  })
  const driving = facts({ recording: running.id, hud: { ...EMPTY_HUD_STATE, target: { sessionId: 'x', lapNumber: 1, label: '2:04.880 · Ada Brandt', lapTimeSeconds: 124.88 } } })
  assert.equal(driving.sessions, 'Practice at Spa-Francorchamps running')
  assert.equal(driving.lap, '2:04.880 · Ada Brandt')
})

test('widgets move, change and come off within their kind, and Reset returns Sprint’s', () => {
  const moved = moveWidget(SPRINT_OVERVIEW, 'laps', -1)
  assert.deepEqual(moved.figures, ['laps', 'time', 'bests', 'clean'])
  assert.deepEqual(moveWidget(SPRINT_OVERVIEW, 'time', -1), SPRINT_OVERVIEW)
  assert.deepEqual(moveWidgetTo(SPRINT_OVERVIEW, 'friends', 'weeks').charts, ['friends', 'weeks', 'trend', 'tracks'])
  assert.deepEqual(moveWidgetTo(SPRINT_OVERVIEW, 'friends', 'time'), SPRINT_OVERVIEW)

  const changed = replaceWidget(SPRINT_OVERVIEW, 'tracks', 'days')
  assert.deepEqual(changed.charts, ['weeks', 'trend', 'days', 'friends'])
  assert.deepEqual(replaceWidget(SPRINT_OVERVIEW, 'tracks', 'weeks'), SPRINT_OVERVIEW, 'one already on the page stays where it is')

  const removed = toggleWidget({ ...SPRINT_OVERVIEW, range: '7d' }, 'bests')
  assert.deepEqual(removed.figures, ['time', 'laps', 'clean'])
  assert.ok(layoutChanged(removed))
  assert.deepEqual(toggleWidget(removed, 'bests').figures, ['time', 'laps', 'clean', 'bests'])
  assert.deepEqual(resetLayout(removed), { ...SPRINT_OVERVIEW, range: '7d' })
  assert.ok(!layoutChanged({ ...SPRINT_OVERVIEW, range: 'all' }), 'the range is not layout')
})

test('a stored layout is read back, unknown widgets and repeats dropped, else Sprint’s', () => {
  assert.deepEqual(parseOverviewLayout({ range: '90d', figures: ['clean', 'nope', 'clean'], charts: [] }), { range: '90d', figures: ['clean'], charts: [] })
  assert.deepEqual(parseOverviewLayout({ range: 'forever' }), SPRINT_OVERVIEW)
  assert.deepEqual(parseOverviewLayout(null), SPRINT_OVERVIEW)
})
