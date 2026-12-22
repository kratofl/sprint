import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  arrangePlans,
  energyFacts,
  planFilterProperties,
  planSteps,
  planWhere,
  stopsFacts,
  whereLabel,
  buildPlanSetTarget,
  figureSource,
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
  typedFigure,
  readGamePlace,
  readPlannerSettings,
  reserveNote,
  stintsLabel,
  planControl,
  activePlanControl,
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

test('an armed plan offers Not this one, a tracking one Finish, any other nothing', () => {
  const control = (subject: SessionPlan) => planControl(subject, [subject], null)
  assert.deepEqual(control(plan({ status: 'Armed' }))?.command, { type: 'plan.disarm', planId: 'plan-1' })
  assert.deepEqual(control(plan({ status: 'Tracking' }))?.command, { type: 'plan.stop', planId: 'plan-1' })
  assert.equal(control(plan({ status: 'Draft' })), null)
  assert.equal(control(plan({ status: 'Completed' })), null)
  // The menus act on whichever plan the game is following.
  assert.equal(activePlanControl([plan({ status: 'Draft' }), plan({ id: 'live', status: 'Tracking' })], null)?.label, 'Finish')
  assert.equal(activePlanControl([plan({ status: 'Completed' })], null), null)
})

test('a draft at the game’s car and track offers Follow this plan while no plan is active', () => {
  const place = readGamePlace({ lastSeenContext: { game: 'LMU', car: 'Hypercar Porsche', track: 'Spa' } }, true)
  const spa = plan({ status: 'Draft', game: 'LMU', car: 'Hypercar Porsche', track: 'Spa', createdAt: '2026-12-01T10:00:00Z' })
  assert.deepEqual(planControl(spa, [spa], place), { kind: 'follow', label: 'Follow this plan', title: 'The plan follows the game from now on, here at its car and track', command: { type: 'plan.arm', planId: 'plan-1' } })
  // Not while the game is elsewhere, not live, or another plan is active.
  assert.equal(planControl(spa, [spa], readGamePlace({ lastSeenContext: { game: 'LMU', car: 'Hypercar Porsche', track: 'Monza' } }, true)), null)
  assert.equal(planControl(spa, [spa], readGamePlace({ lastSeenContext: { game: 'LMU', car: 'Hypercar Porsche', track: 'Spa' } }, false)), null)
  assert.equal(planControl(spa, [spa, plan({ id: 'live', status: 'Armed' })], place), null)
  // The menus follow the newest draft there, the one the host would pick up.
  const newer = plan({ id: 'newer', status: 'Draft', car: 'Hypercar Porsche', track: 'Spa', createdAt: '2026-12-02T10:00:00Z' })
  assert.deepEqual(activePlanControl([spa, newer], place)?.command, { type: 'plan.arm', planId: 'newer' })
})

test('a typed figure of 0 or nothing is no figure, and any decimals stand', () => {
  // Plans stored 0 for "not typed"; the host refuses 0, so the dialog never sends it.
  assert.equal(positiveOrNull(''), null)
  assert.equal(positiveOrNull('0'), null)
  assert.equal(positiveOrNull('-1'), null)
  assert.equal(positiveOrNull('3.52'), 3.52)
})

test('lap stats count every lap but take the best from valid laps only', () => {
  const recorded = plan({ segments: [segment('Race', [lap(1, 110, false), lap(2, 125), lap(3, 124.5)])] })
  assert.deepEqual(planLapStats(recorded), { laps: 3, bestLapSeconds: 124.5 })
  assert.deepEqual(planLapStats(plan()), { laps: 0, bestLapSeconds: null })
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
    energyPerLap: null,
    energyLaps: 0,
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

test('the list runs Coming up then Done, newest first, or groups by race kind', () => {
  const plans = [
    plan({ id: 'old', status: 'Completed', kind: 'Weekly', createdAt: '2026-12-01', endedAt: '2026-12-06' }),
    plan({ id: 'daily', status: 'Armed', kind: 'Daily', createdAt: '2026-12-15' }),
    plan({ id: 'team', status: 'Draft', kind: 'Special', createdAt: '2026-12-10' }),
    plan({ id: 'imola', status: 'Completed', kind: 'Daily', createdAt: '2026-12-08', endedAt: '2026-12-09' }),
  ]
  const outline = (groups: ReturnType<typeof arrangePlans>) => groups.map((group) => [group.title, group.plans.map((item) => item.id)])
  assert.deepEqual(outline(arrangePlans(plans, { group: 'state', order: 'when' })), [
    ['Coming up', ['daily', 'team']],
    ['Done', ['imola', 'old']],
  ])
  assert.deepEqual(outline(arrangePlans(plans, { group: 'kind', order: 'when' })), [
    ['Daily', ['daily', 'imola']],
    ['Weekly', ['old']],
    ['Special event', ['team']],
  ])
  assert.deepEqual(outline(arrangePlans([], { group: 'none', order: 'when' })), [])
})

test('a plan filters by its race kind, class, car and track', () => {
  const daily = plan({ id: 'daily', kind: 'Daily', car: 'Porsche 963', track: 'Spa' })
  const properties = planFilterProperties({ daily: { car: 'Porsche 963', classTag: 'HYP', make: 'Porsche', country: 'BE' } })
  assert.deepEqual(
    properties.map((property) => [property.id, property.valuesOf(daily)]),
    [
      ['kind', ['Daily']],
      ['class', ['HYP']],
      ['car', ['Porsche 963']],
      ['track', ['Spa']],
    ],
  )
})

test('where a plan is: the game in its session, before any, or its result', () => {
  assert.deepEqual(planWhere(plan({ status: 'Armed' }), true), { kind: 'live', session: 'Practice' })
  assert.deepEqual(planWhere(plan({ status: 'Armed' }), false), { kind: 'ahead' })
  assert.deepEqual(planWhere(plan({ status: 'Tracking', segments: [segment('Race')] }), false), { kind: 'live', session: 'Race' })
  assert.equal(whereLabel(planWhere(plan({ status: 'Completed', segments: [segment('Race', [lap(1, 90), lap(2, 91)])] }), true)), 'Finished · 2 laps')
  assert.equal(whereLabel(planWhere(plan({ status: 'Draft' }), true)), 'Not driven yet')
})

test('the steps fill up to the session the game is in', () => {
  const states = (steps: ReturnType<typeof planSteps>) => steps.map((step) => `${step.session}:${step.state}`)
  const none = { Practice: 0, Qualifying: 0, Race: 0 }
  assert.deepEqual(states(planSteps(plan({ status: 'Armed', qualifyingIncluded: true }), true, none)), ['Practice:now', 'Qualifying:next', 'Race:then'])
  assert.deepEqual(states(planSteps(plan({ status: 'Draft', qualifyingIncluded: true }), true, none)), ['Practice:next', 'Qualifying:then', 'Race:then'])
  const racing = plan({ status: 'Tracking', segments: [{ ...segment('Qualifying'), actualEnd: '2026-10-01T18:20:00Z' }, segment('Race')] })
  assert.deepEqual(states(planSteps(racing, true, { Practice: 6, Qualifying: 3, Race: 1 })), ['Practice:done', 'Qualifying:done', 'Race:now'])
  assert.deepEqual(states(planSteps(plan({ status: 'Completed', qualifyingIncluded: false }), false, { Practice: 4, Qualifying: 0, Race: 12 })), ['Practice:done', 'Race:done'])
  // With the game away, Next is the session after the last one the plan reached.
  const qualified = plan({ status: 'Tracking', segments: [{ ...segment('Qualifying'), actualEnd: '2026-10-01T18:20:00Z' }] })
  assert.deepEqual(states(planSteps(qualified, false, { Practice: 3, Qualifying: 2, Race: 0 })), ['Practice:done', 'Qualifying:done', 'Race:next'])
})

test('a step the plan passed without a lap reads not driven, never done', () => {
  const states = (steps: ReturnType<typeof planSteps>) => steps.map((step) => `${step.session}:${step.state}`)
  // Made during qualifying: no practice was driven under this plan.
  const fromQualifying = plan({ status: 'Tracking', segments: [segment('Qualifying')] })
  assert.deepEqual(states(planSteps(fromQualifying, true, { Practice: 0, Qualifying: 2, Race: 0 })), ['Practice:skipped', 'Qualifying:now', 'Race:next'])
  // Finished before its race was driven.
  const finishedEarly = plan({ status: 'Completed', segments: [{ ...segment('Qualifying'), actualEnd: '2026-10-01T18:20:00Z' }] })
  assert.deepEqual(states(planSteps(finishedEarly, false, { Practice: 5, Qualifying: 4, Race: 0 })), ['Practice:done', 'Qualifying:done', 'Race:skipped'])
  // A race the plan's own segment recorded is driven, even with no session stamped with the plan.
  const older = plan({ status: 'Completed', qualifyingIncluded: false, segments: [segment('Race', [lap(1, 90)])] })
  assert.deepEqual(states(planSteps(older, false, { Practice: 0, Qualifying: 0, Race: 0 })), ['Practice:skipped', 'Race:done'])
})

test('energy shows only for a car that reports it: a lap’s share, laps on a full charge, the race with its spare', () => {
  const daily = plan({ virtualEnergyPercent: null })
  const fuel = { laps: 14, lapTime: null, fuelPerLap: null, reserveLaps: 1, totalLiters: null, tankLiters: null, stints: null, energyPerLap: { source: 'History' as const, value: 0.064, laps: 14 } }
  const facts = energyFacts(daily, fuel)
  assert.ok(facts)
  assert.equal(facts.perLap.toFixed(1), '6.4')
  assert.equal(facts.lapsOnFull.toFixed(1), '15.6')
  assert.equal(facts.race?.toFixed(0), '96')
  assert.equal(facts.allowed, 100)
  assert.equal(energyFacts(daily, { ...fuel, energyPerLap: null }), null)
})

test('the race’s stops come from its stints', () => {
  const fuel = (liters: number[]) => ({ laps: 40, lapTime: null, fuelPerLap: null, reserveLaps: 1, totalLiters: 100, tankLiters: 90, stints: { lapsPerStint: 26, liters, limitedBy: 'Fuel' as const }, energyPerLap: null })
  assert.deepEqual(stopsFacts(fuel([73])), { value: 'None', sub: 'one stint' })
  assert.deepEqual(stopsFacts(fuel([88, 88, 61])), { value: '2', sub: '3 stints · 26 laps each' })
  assert.equal(stopsFacts(null), null)
})
