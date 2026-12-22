import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CorpusLap, CorpusSession } from './AnalysisDomain'
import { bestOpenable, friendsBest, paceChart, sectorsText, sessionCards, tyreDropOf } from './SessionsPace'

function session(id: string, kind: CorpusSession['kind']): CorpusSession {
  return {
    id,
    context: { game: 'LMU', trackCourse: 'Spa', carModel: 'Hypercar Porsche', carType: 'Porsche 963', livery: null, trackLengthMeters: null, carClass: 'Hyper' },
    kind,
    origin: 'Recorded',
    startedAt: '2026-12-12T15:00:00Z',
    lapCount: 0,
    tracedLapCount: 0,
    bestLapSeconds: null,
    sharedFrom: null,
    day: null,
    label: kind,
    detail: '',
    hasChannels: true,
    runs: 0,
    circuitId: 'spa',
    circuitName: 'Spa',
    layout: 'Spa',
    country: 'BE',
    classTag: 'HYP',
    make: 'Porsche',
    marks: { car: 'Porsche 963', classTag: 'HYP', make: 'Porsche', country: 'BE' },
    wetness: null,
    drivenSeconds: 0,
    cleanLaps: 0,
    planId: null,
  }
}

function lap(sessionId: string, lapNumber: number, lapTimeSeconds: number, outing: number, pitLane: boolean | null, extra: Partial<CorpusLap> = {}): CorpusLap {
  return {
    sessionId,
    lapNumber,
    label: `Lap ${lapNumber}`,
    detail: '',
    lapTimeSeconds,
    tier: 'FullTrace',
    context: session(sessionId, 'Practice').context,
    sessionStartedAt: null,
    sharedFrom: null,
    traceId: `${sessionId}/${lapNumber}`,
    hasChannels: true,
    unavailableReason: null,
    outing,
    frontCompound: null,
    rearCompound: null,
    fuelUsedLiters: null,
    completedAt: null,
    pitLane,
    sectors: [],
    notes: [],
    ...extra,
  }
}

const practice = session('p', 'Practice')
const quali = session('q', 'Qualifying')
const race = session('r', 'Race')

// Practice: two runs; each leaves the garage (an out-lap) and run 1 comes back in.
const practiceLaps = [
  lap('p', 1, 133.9, 1, true),
  lap('p', 2, 125.9, 1, false),
  lap('p', 3, 125.6, 1, false),
  lap('p', 4, 138.2, 1, true),
  lap('p', 5, 134.0, 2, null),
  lap('p', 6, 125.5, 2, null),
  lap('p', 7, 125.8, 2, null),
]
// Qualifying: an out-lap, two flying laps.
const qualiLaps = [lap('q', 1, 133.0, 1, true), lap('q', 2, 125.3, 1, false), lap('q', 3, 125.45, 1, false)]
// The race: a slow standing start, a stop on lap 5 (in) and 6 (out) of one outing.
const raceLaps = [
  lap('r', 1, 131.5, 1, false),
  lap('r', 2, 126.0, 1, false),
  lap('r', 3, 126.1, 1, false),
  lap('r', 4, 126.2, 1, false),
  lap('r', 5, 139.0, 1, true),
  lap('r', 6, 134.0, 1, true),
  lap('r', 7, 125.9, 1, false),
  lap('r', 8, 126.0, 1, false),
  lap('r', 9, 126.1, 1, false),
]
const all = [...raceLaps, ...qualiLaps, ...practiceLaps]

test('every lap is a dot in the order driven, the sessions as bands side by side', () => {
  const chart = paceChart([practice, quali, race], all, null)
  assert.ok(chart)
  assert.deepEqual(chart.bands.map((band) => [band.title, band.detail, band.dots.length]), [
    ['Practice', '2 runs', 7],
    ['Qualifying', '1 run', 3],
    ['Race', '1 run', 9],
  ])
  const xs = chart.bands.flatMap((band) => band.dots.map((dot) => dot.x))
  assert.deepEqual(xs, [...xs].sort((a, b) => a - b))
  assert.ok(chart.bands[0].to < chart.bands[1].from)
})

test('out-, in- and pit laps, the race start and laps far off the pace sit on the floor; faster is higher', () => {
  const chart = paceChart([practice, quali, race], all, null)
  assert.ok(chart)
  const offs = (index: number) => chart.bands[index].dots.map((dot) => dot.off)
  assert.deepEqual(offs(0), ['Out', null, null, 'In', 'Out', null, null])
  assert.deepEqual(offs(2), ['Start', null, null, null, 'Pit', 'Pit', null, null, null])
  const [p] = chart.bands
  assert.equal(p.dots[0].y, 1)
  assert.ok(p.dots[5].y < p.dots[2].y, 'the faster lap 6 is higher than lap 3')
})

test('clean laps are joined; a line breaks at every off lap and every new run', () => {
  const chart = paceChart([practice, race], all, null)
  assert.ok(chart)
  assert.deepEqual(chart.bands[0].lines.map((line) => line.map((dot) => dot.lap.lapNumber)), [[2, 3], [6, 7]])
  assert.deepEqual(chart.bands[1].lines.map((line) => line.map((dot) => dot.lap.lapNumber)), [[2, 3, 4], [7, 8, 9]])
})

test('a race’s first lap is its start, not an out-lap, and a missing lap breaks the line', () => {
  const laps = [lap('r', 1, 126.5, 1, null), lap('r', 2, 126.0, 1, null), lap('r', 3, 126.1, 1, null), lap('r', 6, 126.2, 1, null), lap('r', 7, 126.3, 1, null)]
  const chart = paceChart([race], laps, null)
  assert.ok(chart)
  assert.deepEqual(chart.bands[0].dots.map((dot) => dot.off), ['Start', null, null, null, null])
  assert.deepEqual(chart.bands[0].lines.map((line) => line.map((dot) => dot.lap.lapNumber)), [[2, 3], [6, 7]])
})

test('a ring marks each run’s best clean lap', () => {
  const chart = paceChart([practice], practiceLaps, null)
  assert.ok(chart)
  assert.deepEqual(chart.bands[0].dots.filter((dot) => dot.runBest).map((dot) => dot.lap.lapNumber), [3, 6])
})

test('the friend’s best is the dashed line, and the plot reaches down to it', () => {
  const ada = lap('ada', 1, 124.4, 0, null, { sharedFrom: 'Ada Brandt' })
  const reference = friendsBest([...all, ada])
  assert.equal(reference, ada)
  const chart = paceChart([practice], practiceLaps, reference)
  assert.ok(chart)
  assert.ok(chart.reference)
  assert.equal(chart.reference.who, 'Ada Brandt')
  assert.ok(chart.reference.y >= 0 && chart.reference.y < chart.bands[0].dots[5].y)
})

test('a session that does not know its runs is one band without a run count, its first lap not an out-lap', () => {
  const imported = [lap('p', 1, 126, 0, null), lap('p', 2, 125.5, 0, null)]
  const chart = paceChart([practice], imported, null)
  assert.ok(chart)
  assert.equal(chart.bands[0].detail, '')
  assert.deepEqual(chart.bands[0].dots.map((dot) => dot.off), [null, null])
})

test('nothing timed is no chart', () => {
  assert.equal(paceChart([practice], [], null), null)
})

test('a card per session: practice its spread, qualifying against the practice best, the race its tyre drop', () => {
  const chart = paceChart([practice, quali, race], all, null)
  assert.ok(chart)
  const cards = sessionCards(chart)
  assert.deepEqual(cards.map((card) => [card.title, card.line, card.best?.lapNumber]), [
    ['Practice', '7 laps · 2 runs', 6],
    ['Qualifying', '3 laps · 1 run', 2],
    ['Race', '9 laps · 1 run', 7],
  ])
  assert.equal(cards[0].figure, '±0.16 s spread')
  assert.equal(cards[1].figure, '0.200 s under your practice best')
  assert.equal(cards[2].figure, '+0.100 s a lap tyre drop')
})

test('the tyre drop is the slope over each stint of three clean laps or more', () => {
  const chart = paceChart([race], raceLaps, null)
  assert.ok(chart)
  assert.ok(Math.abs((tyreDropOf(chart.bands[0]) ?? 0) - 0.1) < 1e-9)
})

test('Open best lap opens your fastest lap with a line; a sector list reads S1, S2, S3', () => {
  const timeOnly = lap('q', 9, 124.0, 1, false, { hasChannels: false })
  assert.equal(bestOpenable([...all, timeOnly])?.lapNumber, 2)
  const ada = lap('ada', 4, 120.0, 0, null, { sharedFrom: 'Ada Brandt' })
  assert.equal(bestOpenable([...all, ada])?.lapNumber, 2, 'yours first, however fast a friend was')
  assert.equal(bestOpenable([ada]), ada, 'an entry of shared laps opens the fastest of them')
  assert.equal(sectorsText(lap('p', 1, 125, 1, false, { sectors: [40.1, 35.2, 49.7] })), 'S1 40.100 · S2 35.200 · S3 49.700')
  assert.equal(sectorsText(lap('p', 1, 125, 1, false)), null)
})
