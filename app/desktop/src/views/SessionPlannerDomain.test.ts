import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  NO_PLAN_FILTERS,
  buildPlanSetTarget,
  choicesForGame,
  derivedPlanName,
  filterPlans,
  hasPlanFilters,
  planFilterChoices,
  sortPlans,
  togglePlanFilter,
  detectedRaceFormat,
  figureSource,
  groupPlans,
  nextSegment,
  parsePlan,
  planLapStats,
  positiveOrNull,
  practiceSummary,
  carForClass,
  carsInClass,
  circuitTiles,
  classGroups,
  minutesLabel,
  newPlanAnswers,
  newPlanInput,
  raceRulesLabel,
  stintNote,
  withDetectedLength,
  withKind,
  EMPTY_FIGURE,
  figureNote,
  figureText,
  figureValue,
  savedFigure,
  settledFigure,
  prefillFigure,
  prefillFigures,
  figurePlaceholder,
  storedFigure,
  typedFigure,
  readPlannerSettings,
  recentLapTimes,
  reserveNote,
  sessionState,
  startingRaceSkipsQualifying,
  stintsLabel,
  weekendTimeline,
} from './SessionPlannerDomain'
import type { PlanFigures } from './SessionPlannerDomain'
import type { PlanPickerCar, PlanPickerTrack, PlanTargetOption } from '../bridge'
import type { SessionPlan } from './SessionPlannerDomain'

function plan(overrides: Record<string, unknown> = {}): SessionPlan {
  const parsed = parsePlan({ id: 'plan-1', ...overrides })
  assert.ok(parsed)
  return parsed
}

const lap = (lapNumber: number, lapTimeSeconds: number, isValid = true) => ({ lapNumber, lapTimeSeconds, isValid })
const segment = (kind: 'Qualifying' | 'Race', laps: ReturnType<typeof lap>[] = []) => ({ id: `${kind}-seg`, kind, actualStart: '2026-10-01T18:00:00Z', laps })

test('a typed figure of 0 or nothing is no figure, and any decimals stand', () => {
  // Plans stored 0 for "not typed"; the host refuses 0, so the dialog never sends it.
  assert.equal(positiveOrNull(''), null)
  assert.equal(positiveOrNull('0'), null)
  assert.equal(positiveOrNull('-1'), null)
  assert.equal(positiveOrNull('3.52'), 3.52)
})

test('the next step is qualifying until one has run, when the plan includes it', () => {
  const fresh = plan({ qualifyingIncluded: true })
  assert.equal(nextSegment(fresh), 'Qualifying')
  assert.equal(startingRaceSkipsQualifying(fresh), true)

  const qualified = plan({ qualifyingIncluded: true, segments: [segment('Qualifying')] })
  assert.equal(nextSegment(qualified), 'Race')
  assert.equal(startingRaceSkipsQualifying(qualified), false)
})

test('a plan without qualifying goes straight to the race, with no skip to confirm', () => {
  const raceOnly = plan({ qualifyingIncluded: false })
  assert.equal(nextSegment(raceOnly), 'Race')
  assert.equal(startingRaceSkipsQualifying(raceOnly), false)
})

test('plans split into open and finished, keeping their order', () => {
  const plans = [
    plan({ id: 'a', status: 'Completed' }),
    plan({ id: 'b', status: 'Armed' }),
    plan({ id: 'c', status: 'Abandoned' }),
    plan({ id: 'd', status: 'Draft' }),
  ]
  const { open, finished } = groupPlans(plans)
  assert.deepEqual(open.map((item) => item.id), ['b', 'd'])
  assert.deepEqual(finished.map((item) => item.id), ['a', 'c'])
})

test('the list narrows by search and chips, and each chip counts what the other chips leave', () => {
  const plans = [
    plan({ id: 'spa', name: 'Spa 6h · Stint 2', car: 'Porsche 963', track: 'Spa', status: 'Armed', createdAt: '2026-10-03' }),
    plan({ id: 'monza', name: 'Monza sprint', car: 'Ferrari 499P', track: 'Monza', status: 'Draft', createdAt: '2026-09-25' }),
    plan({ id: 'lemans', name: 'Le Mans night test', car: 'Porsche 963', track: 'Le Mans', status: 'Completed', createdAt: '2026-09-20' }),
    plan({ id: 'blank', name: 'Untitled', status: 'Draft', createdAt: '2026-09-01' }),
  ]
  const ids = (list: readonly SessionPlan[]) => list.map((item) => item.id)

  // Every word must match the name, car or track.
  assert.deepEqual(ids(filterPlans(plans, { ...NO_PLAN_FILTERS, search: 'porsche spa' })), ['spa'])
  assert.deepEqual(ids(filterPlans(plans, { ...NO_PLAN_FILTERS, car: ['Porsche 963'] })), ['spa', 'lemans'])

  const porsche = togglePlanFilter(NO_PLAN_FILTERS, 'car', 'Porsche 963')
  assert.equal(hasPlanFilters(porsche), true)
  assert.deepEqual(planFilterChoices(plans, 'track', porsche), [
    { value: 'Le Mans', count: 1 },
    { value: 'Spa', count: 1 },
  ])
  // A plan without a car is offered under no car; statuses come in lifecycle order.
  assert.deepEqual(planFilterChoices(plans, 'car', NO_PLAN_FILTERS), [
    { value: 'Ferrari 499P', count: 1 },
    { value: 'Porsche 963', count: 2 },
  ])
  assert.deepEqual(planFilterChoices(plans, 'status', NO_PLAN_FILTERS).map((choice) => choice.value), ['Draft', 'Armed', 'Completed'])

  // A chosen value the other chips rule out stays at 0 so it can be unticked; ticking it again clears it.
  const ferrariAtSpa = togglePlanFilter(togglePlanFilter(NO_PLAN_FILTERS, 'car', 'Ferrari 499P'), 'track', 'Spa')
  assert.deepEqual(planFilterChoices(plans, 'track', ferrariAtSpa), [
    { value: 'Monza', count: 1 },
    { value: 'Spa', count: 0 },
  ])
  assert.equal(hasPlanFilters(togglePlanFilter(porsche, 'car', 'Porsche 963')), false)
})

test('plans sort newest first or by name, numbers in order', () => {
  const plans = [
    plan({ id: 'a', name: 'Stint 10', createdAt: '2026-10-01' }),
    plan({ id: 'b', name: 'Stint 2', createdAt: '2026-10-03' }),
    plan({ id: 'c', name: 'Qualifying', createdAt: '2026-10-02' }),
  ]
  assert.deepEqual(sortPlans(plans, 'newest').map((item) => item.id), ['b', 'c', 'a'])
  assert.deepEqual(sortPlans(plans, 'name').map((item) => item.id), ['c', 'b', 'a'])
})

test('the thumbnail strip holds the last valid laps, oldest first', () => {
  const recorded = plan({
    segments: [segment('Qualifying', [lap(1, 125), lap(2, 300, false), lap(3, 124)]), segment('Race', [lap(1, 126), lap(2, 127)])],
  })
  assert.deepEqual(recentLapTimes(recorded), [125, 124, 126, 127])
  assert.deepEqual(recentLapTimes(recorded, 2), [126, 127])
})

test('lap stats count every lap but take the best from valid laps only', () => {
  const recorded = plan({ segments: [segment('Race', [lap(1, 110, false), lap(2, 125), lap(3, 124.5)])] })
  assert.deepEqual(planLapStats(recorded), { laps: 3, bestLapSeconds: 124.5 })
  assert.deepEqual(planLapStats(plan()), { laps: 0, bestLapSeconds: null })
})

test('a recorded game offers only its own tracks and cars; anything else offers everything', () => {
  const choices = {
    prefill: { game: '', car: '', track: '' },
    games: ['iRacing', 'Le Mans Ultimate'],
    tracks: ['Monza', 'Road Atlanta'],
    cars: ['Mazda MX-5', 'Porsche 963'],
    byGame: [
      { game: 'Le Mans Ultimate', tracks: ['Monza'], cars: ['Porsche 963'] },
      { game: 'iRacing', tracks: ['Road Atlanta'], cars: ['Mazda MX-5'] },
    ],
  }
  assert.deepEqual(choicesForGame(choices, ' le mans ultimate '), { tracks: ['Monza'], cars: ['Porsche 963'] })
  assert.deepEqual(choicesForGame(choices, 'Automobilista 2'), { tracks: choices.tracks, cars: choices.cars })
  assert.deepEqual(choicesForGame(choices, ''), { tracks: choices.tracks, cars: choices.cars })
})

test('the timeline sits on the next session, on the live one while tracking, and at the finish when done', () => {
  assert.deepEqual(weekendTimeline(plan({ qualifyingIncluded: true, status: 'Armed' })), { stops: ['Practice', 'Qualifying', 'Race', 'Finish'], at: 1 })
  const live = plan({ status: 'Tracking', segments: [{ ...segment('Qualifying'), actualEnd: '2026-10-01T18:20:00Z' }, segment('Race')] })
  assert.equal(weekendTimeline(live).at, 2)
  assert.equal(sessionState(live, 'Qualifying'), 'done')
  assert.equal(sessionState(live, 'Race'), 'live')
  assert.deepEqual(weekendTimeline(plan({ qualifyingIncluded: false, status: 'Completed' })), { stops: ['Practice', 'Race', 'Finish'], at: 2 })
  assert.equal(sessionState(plan({ qualifyingIncluded: false }), 'Qualifying'), 'skipped')
  assert.equal(sessionState(plan({ qualifyingIncluded: true }), 'Race'), 'later')
})

const option = (statistic: PlanTargetOption['statistic'], lapTimeSeconds: number, startedAt: string, lapNumber: number): PlanTargetOption => ({
  scope: 'Practice',
  programType: null,
  statistic,
  lapTimeSeconds,
  sampleSize: 3,
  lapSessionId: `s-${startedAt}`,
  lapNumber,
  lapSessionStartedAt: startedAt,
  tierNote: 'time only',
})

test('practice reads the fastest and the clean pace from the statistics and lists laps oldest first', () => {
  const laps = [option('Custom', 124.9, '2026-11-12', 6), option('Custom', 125.4, '2026-11-10', 2), option('Custom', 127.2, '2026-11-12', 1)]
  const summary = practiceSummary([
    { scope: 'Practice', programType: null, label: 'Practice', sampleSize: 3, options: [option('Fastest', 124.9, '2026-11-12', 6), option('CleanPace', 125.4, '2026-11-10', 2)], laps },
  ])
  assert.deepEqual(summary, { laps: 3, best: 124.9, pace: 125.4, times: [125.4, 127.2, 124.9] })
  assert.equal(practiceSummary([]), null)
})

test('a specific-lap target names its lap; a statistic does not', () => {
  assert.deepEqual(buildPlanSetTarget('p', 'Race', option('Median', 125.4, 'x', 2)), { type: 'plan.setTarget', planId: 'p', kind: 'Race', scope: 'Practice', statistic: 'Median' })
  assert.deepEqual(buildPlanSetTarget('p', 'Race', option('Custom', 125.4, 'x', 2)), {
    type: 'plan.setTarget',
    planId: 'p',
    kind: 'Race',
    scope: 'Practice',
    statistic: 'Custom',
    lapSessionId: 's-x',
    lapNumber: 2,
  })
})

test('an unnamed plan is called after its track and car, as the host names it', () => {
  assert.equal(derivedPlanName('Spa-Francorchamps', 'Porsche 963'), 'Spa-Francorchamps – Porsche 963')
  assert.equal(derivedPlanName(' Spa ', ''), 'Spa')
  assert.equal(derivedPlanName('', 'Porsche 963'), 'Porsche 963')
  assert.equal(derivedPlanName('  ', ''), 'New Session Plan')
})

const spa = { game: 'LeMansUltimate', car: 'Hypercar Porsche', track: 'Circuit de Spa-Francorchamps' }

test('a new plan is the kind picked, its car and track, the length and rules set and only the figures the driver typed', () => {
  const answers = {
    ...newPlanAnswers('Daily', spa, 2),
    tankLimit: '70',
    energyPercent: 75,
    lapTime: { typed: null, history: { kind: 'median', value: 125.4, laps: 11 } } as const,
    fuelPerLap: { typed: '3.2', history: { kind: 'unknown' } } as const,
  }
  const daily = newPlanInput(answers)
  // A daily race starts on 30 minutes and is a quick plan; the lap time is still the laps' (null).
  assert.deepEqual(
    [daily.kind, daily.mode, daily.car, daily.track, daily.raceLengthFormat, daily.raceLengthValue, daily.fuelReserveLaps, daily.avgLapTimeSeconds, daily.fuelPerLapLiters, daily.tankLimitLiters, daily.virtualEnergyPercent],
    ['Daily', 'Quick', 'Hypercar Porsche', 'Circuit de Spa-Francorchamps', 'TimeBased', 30, 2, null, 3.2, 70, 75],
  )

  // No tank limit typed, the full charge: no rules sent.
  const open = newPlanInput({ ...answers, tankLimit: '', energyPercent: null })
  assert.deepEqual([open.tankLimitLiters, open.virtualEnergyPercent], [null, null])

  // A length left blank stays unset rather than becoming a zero-minute race.
  assert.equal(newPlanInput({ ...answers, raceLength: '' }).raceLengthFormat, 'Unknown')
})

test('picking a kind takes its usual length and keeps the car, track and figures; custom keeps the length', () => {
  const typed = { ...newPlanAnswers('Daily', spa, 1), fuelPerLap: { typed: '3.1', history: { kind: 'unknown' } } as const }

  const special = withKind(typed, 'Special')
  assert.deepEqual([special.kind, special.raceLengthFormat, special.raceLength, special.car, special.fuelPerLap.typed], ['Special', 'TimeBased', '360', 'Hypercar Porsche', '3.1'])
  assert.equal(newPlanInput(withKind(typed, 'Weekly')).mode, 'Planned')

  const laps = { ...typed, raceLengthFormat: 'LapBased' as const, raceLength: '24' }
  assert.deepEqual([withKind(laps, 'Custom').raceLengthFormat, withKind(laps, 'Custom').raceLength], ['LapBased', '24'])
  assert.equal(newPlanAnswers('Custom', spa, 1).raceLength, '')
})

const car = (name: string, classTag: string | null, laps = 0): PlanPickerCar => ({ name, marks: { car: name, classTag, make: null, country: null }, laps })

test('the class badges are the classes the cars are in, fastest first, with ELMS LMP2 under LMP2', () => {
  const cars = [car('LMGT3 Porsche', 'LMGT3', 40), car('LMP2 ELMS', 'LMP2 ELMS', 12), car('Hypercar Ferrari', 'HYP'), car('Unknown car', null)]

  assert.deepEqual(classGroups(cars), ['HYP', 'LMP2', 'LMGT3'])
  assert.deepEqual(carsInClass(cars, 'LMP2').map((entry) => entry.name), ['LMP2 ELMS', 'Unknown car'])
  assert.equal(carsInClass(cars, null).length, 4)
})

test('picking a class keeps a car it shows, else picks its own first car', () => {
  const cars = [car('Hypercar Porsche', 'HYP', 40), car('Unknown car', null), car('LMP2 ELMS', 'LMP2 ELMS'), car('Innovative Chevrolet', 'IC')]

  assert.equal(carForClass(cars, 'IC', 'Hypercar Porsche'), 'Innovative Chevrolet')
  assert.equal(carForClass(cars, 'LMP2', 'Hypercar Porsche'), 'LMP2 ELMS')
  assert.equal(carForClass(cars, 'HYP', 'Hypercar Porsche'), 'Hypercar Porsche')
  assert.equal(carForClass(cars, 'GTE', 'Hypercar Porsche'), 'Unknown car')
})

const track = (name: string, circuitId: string, layout: string, laps: number): PlanPickerTrack => ({ track: name, circuitId, circuit: circuitId, layout, country: null, laps })

test('track layouts are one tile per circuit carrying all their laps, in the order they came', () => {
  const tiles = circuitTiles([track('Spa', 'spa', 'Grand Prix', 10), track('Monza', 'monza', 'Grand Prix', 4), track('Spa Endurance', 'spa', 'Endurance', 2)])

  assert.deepEqual(
    tiles.map((tile) => [tile.circuitId, tile.laps, tile.layouts.map((layout) => layout.layout)]),
    [
      ['spa', 12, ['Grand Prix', 'Endurance']],
      ['monza', 4, ['Grand Prix']],
    ],
  )
})

test('a race the driver is already in starts the dialog on its length; a lap count makes it custom', () => {
  const daily = newPlanAnswers('Daily', spa, 1)

  assert.deepEqual([withDetectedLength(daily, { format: 'TimeBased', value: 20.2 }).kind, withDetectedLength(daily, { format: 'TimeBased', value: 20.2 }).raceLength], ['Daily', '20'])
  const laps = withDetectedLength(daily, { format: 'LapBased', value: 25 })
  assert.deepEqual([laps.kind, laps.raceLengthFormat, laps.raceLength], ['Custom', 'LapBased', '25'])
  assert.equal(withDetectedLength(daily, null), daily)
})

test('a plan says its race rules on the race card, or nothing when the race sets none', () => {
  assert.equal(raceRulesLabel({ tankLimitLiters: 70, virtualEnergyPercent: 75 }), '70 L tank · 75 % VE')
  assert.equal(raceRulesLabel({ tankLimitLiters: null, virtualEnergyPercent: 70 }), '70 % VE')
  assert.equal(raceRulesLabel({ tankLimitLiters: null, virtualEnergyPercent: null }), null)
})

test('race lengths and stints read as a driver says them', () => {
  assert.deepEqual([15, 90, 360, 1440].map(minutesLabel), ['15 min', '1 h 30', '6 h', '24 h'])
  assert.equal(stintNote({ lapsPerStint: 25, limitedBy: 'Fuel' }), '25 laps on a full tank')
  assert.equal(stintNote({ lapsPerStint: 18, limitedBy: 'Energy' }), 'Energy runs out first · 18 laps a stint')
})

test('laps fill a figure until the driver types into it', () => {
  // Rounded to what the field shows, and named under it.
  const filled = prefillFigure(EMPTY_FIGURE, 125.43219, 11, 3)
  assert.deepEqual(filled, { typed: null, history: { kind: 'median', value: 125.432, laps: 11 } })
  assert.equal(figureText(filled), '125.432')
  assert.equal(figureValue(filled), 125.432)
  // Shown, but not the driver's: it saves as null.
  assert.equal(savedFigure(filled), null)
  assert.equal(figureNote(filled), 'From your 11 laps')
  // The same answer again changes nothing; another car's laps replace it.
  assert.equal(prefillFigure(filled, 125.43219, 11, 3), filled)
  assert.deepEqual(prefillFigure(filled, 98.2, 4, 3).history, { kind: 'median', value: 98.2, laps: 4 })
  // A car without laps empties it and says nothing will stand in, rather than looking like a value.
  const none = prefillFigure(filled, null, 0, 3)
  assert.equal(figureText(none), '')
  assert.equal(figureValue(none), null)
  assert.equal(figureNote(none), 'None from your laps')
  assert.equal(figurePlaceholder(none), 'Not used')
  // Before any answer it is just empty: no claim either way.
  assert.equal(figureNote(EMPTY_FIGURE), null)

  // What the driver typed is theirs: never overwritten by the laps, and it carries no note.
  const typed = typedFigure(filled, '124.9')
  assert.equal(prefillFigure(typed, 98.2, 4, 3).typed, '124.9')
  assert.equal(savedFigure(typed), 124.9)
  assert.equal(figureValue(typed), 124.9)
  assert.equal(figureNote(typed), null)
  assert.equal(settledFigure(typed), typed)
  // A stored plan's figure is the driver's; a plan without one, or a legacy 0, follows its laps.
  assert.deepEqual(storedFigure(3.1), { typed: '3.1', history: { kind: 'unknown' } })
  assert.equal(storedFigure(null), EMPTY_FIGURE)
  assert.equal(storedFigure(0), EMPTY_FIGURE)
})

test('clearing a figure returns it to the laps', () => {
  const filled = prefillFigure(EMPTY_FIGURE, 125.4, 11, 3)
  for (const text of ['', '0']) {
    // While the driver is still in it: their text stays, but it saves nothing and says what stands in.
    const cleared = typedFigure(typedFigure(filled, '124.9'), text)
    assert.equal(figureText(cleared), text)
    assert.equal(figurePlaceholder(cleared), '125.4')
    assert.equal(savedFigure(cleared), null)
    assert.equal(figureValue(cleared), 125.4)
    assert.equal(figureNote(cleared), 'From your 11 laps')
    // Leaving it shows the laps' value again, and the next car's laps fill it as if never typed.
    const settled = settledFigure(cleared)
    assert.equal(settled.typed, null)
    assert.equal(figureText(settled), '125.4')
    assert.equal(figureText(prefillFigure(settled, 98.2, 4, 3)), '98.2')
  }

  // Without laps, a cleared field is honestly empty: nothing will be used.
  const bare = settledFigure(typedFigure(prefillFigure(EMPTY_FIGURE, null, 0, 3), ''))
  assert.equal(figureText(bare), '')
  assert.equal(figurePlaceholder(bare), 'Not used')
  assert.equal(figurePlaceholder(EMPTY_FIGURE), 'Optional')
  assert.equal(figureNote(bare), 'None from your laps')
})

test('the figures follow the dialog\'s car and track, even when the calculator refuses or fails', () => {
  const porsche = { game: 'Le Mans Ultimate', car: 'Hypercar Porsche', track: 'Spa' }
  const ferrari = { ...porsche, car: 'Hypercar Ferrari' }
  const history = (lapTimeSeconds: number | null, fuelPerLapLiters: number | null) => ({
    lapTimeSeconds,
    lapTimeLaps: lapTimeSeconds === null ? 0 : 11,
    fuelPerLapLiters,
    fuelLaps: fuelPerLapLiters === null ? 0 : 9,
    tankLiters: null,
  })
  const start: PlanFigures = { lapTime: EMPTY_FIGURE, fuelPerLap: typedFigure(EMPTY_FIGURE, '3.2'), historyFor: null }

  const filled = prefillFigures(start, porsche, history(125.4, 3.45))
  assert.equal(figureText(filled.lapTime), '125.4')
  assert.deepEqual(filled.historyFor, porsche)
  // The same answer again is the same object; a failed one for the same car keeps its laps.
  assert.equal(prefillFigures(filled, porsche, history(125.4, 3.45)), filled)
  assert.equal(prefillFigures(filled, porsche, null), filled)

  // A new car whose answer failed: the old car's median goes, rather than standing as this car's.
  const failed = prefillFigures(filled, ferrari, null)
  assert.equal(figureText(failed.lapTime), '')
  assert.equal(figureNote(failed.lapTime), null)
  assert.equal(failed.historyFor, null)
  // A refused answer still carries the new car's history, which replaces the old.
  const refused = prefillFigures(filled, ferrari, history(null, null))
  assert.equal(figureNote(refused.lapTime), 'None from your laps')
  assert.deepEqual(refused.historyFor, ferrari)
  // What the driver typed survives every one of them.
  for (const figures of [filled, failed, refused]) assert.equal(savedFigure(figures.fuelPerLap), 3.2)
})
test('planner settings fall back to the host defaults', () => {
  assert.deepEqual(readPlannerSettings({}), { fuelReserveLaps: 1, fuelHistorySource: 'AllValidLaps', warnOnRaceFormatMismatch: true })
  assert.deepEqual(
    readPlannerSettings({ sessionPlanner: { fuelReserveLaps: 3, fuelHistorySource: 'MatchingSessionType', warnOnRaceFormatMismatch: false } }),
    { fuelReserveLaps: 3, fuelHistorySource: 'MatchingSessionType', warnOnRaceFormatMismatch: false },
  )
  assert.equal(readPlannerSettings({ sessionPlanner: { fuelReserveLaps: -2 } }).fuelReserveLaps, 1)
})

test('stints read as runs of whole litres', () => {
  assert.equal(stintsLabel([88, 88, 88, 80.2]), '3 × 88 L, then 81 L')
  assert.equal(stintsLabel([48, 48]), '2 × 48 L')
  assert.equal(stintsLabel([72.5]), '73 L')
  assert.equal(figureSource({ source: 'History', value: 3.4, laps: 1 }), 'median of 1 lap')
  assert.equal(figureSource({ source: 'Plan', value: 3.4 }), 'from the plan')
  assert.deepEqual([0, 1, 2].map(reserveNote), ['no reserve', '+1 lap reserve', '+2 laps reserve'])
})

test('the race format the game reported comes from the race segment', () => {
  assert.equal(detectedRaceFormat(plan()), null)
  assert.equal(detectedRaceFormat(plan({ segments: [{ ...segment('Race'), detectedRaceFormat: 'LapBased' }] })), 'LapBased')
  assert.equal(detectedRaceFormat(plan({ segments: [{ ...segment('Race'), detectedRaceFormat: 'Unknown' }] })), null)
})
