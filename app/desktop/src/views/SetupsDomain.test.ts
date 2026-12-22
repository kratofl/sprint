import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  againstVariants,
  atTop,
  cellView,
  draftBase,
  draftStale,
  draftSummary,
  draftLine,
  draftValues,
  findValues,
  groupSetups,
  highestStep,
  importClashes,
  importPicks,
  missingVariants,
  parseSetupLibrary,
  readingKey,
  searchSetups,
  setupDifferences,
  setupsForSession,
  sheetBlocks,
  sheetSections,
  stepCell,
  stepName,
  versionLine,
} from './SetupsDomain'
import type { SetupImportReview, SetupItem, SetupReading } from './SetupsDomain'

const reading = (group: string, label: string, display: string, step: number | null, tab: SetupReading['tab'] = 'Suspension'): SetupReading => ({
  section: group.toUpperCase(),
  key: label,
  tab,
  group,
  label,
  display,
  step,
})

test("an axle's two sides read as one value, or as both when they differ", () => {
  const blocks = sheetBlocks(
    [
      reading('Front', 'Anti-roll bar', 'P1', 1),
      reading('Front left', 'Camber', '-1.0 deg', 30),
      reading('Front right', 'Camber', '-1.0 deg', 30),
      reading('Rear left', 'Camber', '-1.0 deg', 20),
      reading('Rear right', 'Camber', '-1.2 deg', 18),
      reading('Front left', 'Slow bump', '7', 6, 'Dampers'),
    ],
    'Suspension',
  )

  assert.deepEqual(
    blocks.map((block) => [block.title, block.rows.map((row) => [row.label, row.display, row.sides])]),
    [
      ['Front', [['Anti-roll bar', 'P1', null], ['Camber', '-1.0 deg', null]]],
      ['Rear', [['Camber', '-1.0 deg · -1.2 deg', ['-1.0 deg', '-1.2 deg']]]],
    ],
  )
})

const item = (id: string, car: string, trackName: string, savedAt: string, extra: Partial<SetupItem> = {}): SetupItem => ({
  id,
  name: id,
  track: trackName,
  trackName,
  circuitId: trackName.toLowerCase(),
  circuitName: trackName,
  layout: trackName,
  car,
  carName: car,
  carClass: 'Hypercar',
  season: null,
  savedAt,
  versions: 1,
  category: null,
  conditions: null,
  style: null,
  version: null,
  taggedByDriver: false,
  classTag: 'HYP',
  make: null,
  country: null,
  ...extra,
})

const setups = [
  item('race-v3', 'Porsche 963', 'Spa', '2026-10-30T19:12:00Z', { category: 'Race', conditions: 'Dry', style: 'Esport' }),
  item('quali', 'Porsche 963', 'Spa', '2026-10-28T20:05:00Z', { category: 'Quali' }),
  item('low-drag', 'Porsche 963', 'Monza', '2026-10-31T10:00:00Z'),
  item('ba-499', 'Ferrari 499P', 'Le Mans', '2026-10-05T09:00:00Z', { category: 'Race', conditions: 'Wet' }),
]

test("a run's setup list puts the session's car first even when the game names it with team and number", () => {
  const found = searchSetups(setups, '', '#6 Porsche 963 Penske')
  assert.deepEqual(found.map((setup) => setup.id), ['low-drag', 'race-v3', 'quali', 'ba-499'])
  assert.deepEqual(searchSetups(setups, 'ferrari', null).map((setup) => setup.id), ['ba-499'])
})

test("a run's setups are only the session's car at its circuit, any layout, whatever the search", () => {
  const lmp2 = [
    item('daytona-elms', 'Oreca 07', 'Daytona', '2026-11-20T10:00:00Z', { carName: 'LMP2 ELMS' }),
    item('daytona-wec', 'Oreca 07', 'Daytona', '2026-11-21T10:00:00Z', { carName: 'LMP2 WEC' }),
    item('daytona-short', 'Oreca 07', 'Daytona Short', '2026-11-19T10:00:00Z', { carName: 'LMP2 ELMS', circuitId: 'daytona' }),
    item('sebring-elms', 'Oreca 07', 'Sebring', '2026-11-22T10:00:00Z', { carName: 'LMP2 ELMS' }),
  ]
  const forSession = setupsForSession(lmp2, 'LMP2 ELMS', 'daytona')
  assert.deepEqual(forSession.map((setup) => setup.id), ['daytona-elms', 'daytona-short'])
  assert.deepEqual(searchSetups(forSession, 'sebring', null), [], 'a search never brings in another track')
})

test('setup differences keep only what any setup holds differently, and a run without one has no say', () => {
  const v3 = [reading('Rear', 'Anti-roll bar', 'P4', 4), reading('Rear', 'Ride height', '62 mm', 6), reading('Front', 'Camber', '-1.0 deg', 30)]
  const v4 = [reading('Rear', 'Anti-roll bar', 'P3', 3), reading('Rear', 'Ride height', '62 mm', 6), reading('Front', 'Camber', '-1.0 deg', 30)]
  const blocks = setupDifferences([v3, null, v4])
  assert.deepEqual(blocks, [{ title: 'Suspension · Rear', rows: [{ label: 'Anti-roll bar', values: ['P4', null, 'P3'] }] }])
  assert.deepEqual(setupDifferences([v3, null]), [])
  assert.deepEqual(setupDifferences([v3, v3]), [])
})

test('a car lists Race, then Quali, then Not sorted, a row per track with its variants as pills', () => {
  const porsche = [
    ...setups.slice(0, 3),
    item('spa-safe', 'Porsche 963', 'Spa', '2026-10-29T19:12:00Z', { category: 'Race', conditions: 'Dry', style: 'Safe' }),
    item('spa-v2', 'Porsche 963', 'Spa', '2026-10-20T19:12:00Z', { category: 'Race', conditions: 'Dry', style: 'Esport', version: '2' }),
  ]
  const groups = groupSetups(porsche, 'newest')
  assert.deepEqual(
    groups.map((group) => [group.title, group.count, group.rows.map((row) => [row.trackName, row.pills.map((pill) => pill.label)])]),
    [
      ['Race setups', 3, [['Spa', ['Dry · Esport · race-v3', 'Dry · Esport v2', 'Dry · Safe']]]],
      ['Quali setups', 1, [['Spa', ['quali']]]],
      ['Not sorted', 1, [['Monza', ['low-drag']]]],
    ],
  )
  const spa = groups[0].rows[0]
  assert.deepEqual(missingVariants(spa), [
    { conditions: 'Wet', style: 'Esport' },
    { conditions: 'Wet', style: 'Safe' },
  ])
})

test('the picked setup drives against the other variants of its track by their bests', () => {
  const field = [setups[0], item('spa-safe', 'Porsche 963', 'Spa', '2026-10-29T19:12:00Z', { category: 'Race', conditions: 'Dry', style: 'Safe' })]
  const row = groupSetups(field, 'newest')[0].rows[0]
  const driven = new Map([
    ['race-v3', { laps: 42, sessions: 3, bestLapSeconds: 125.1, medianLapSeconds: 125.9 }],
    ['spa-safe', { laps: 9, sessions: 1, bestLapSeconds: 125.39, medianLapSeconds: null }],
  ])
  assert.deepEqual(
    againstVariants(row, field[0], driven).map((other) => [other.label, other.laps, other.bestGap]),
    [['Dry · Safe', 9, '−0.290 s']],
  )
})

test("the list's figures arrive per setup beside the setups", () => {
  const library = parseSetupLibrary({ available: true, folder: 'x', setups: [], driven: { 'file-a': { laps: 4, sessions: 1, bestLapSeconds: 100.5, medianLapSeconds: null } } })
  assert.equal(library.kind === 'ready' ? library.driven.get('file-a')?.laps : null, 4)
})

const sheet = [
  reading('Front left', 'Camber', '-1.0 deg', 30),
  reading('Front right', 'Camber', '-1.0 deg', 30),
  reading('Rear', 'Ride height', '62 mm', 6),
  reading('Engine', 'Brake migration', '2.0%', 4, 'Power'),
]

test('the page runs every value down one sheet: axle settings by side, the rest in titled blocks', () => {
  const sections = sheetSections(sheet)
  assert.deepEqual(
    sections.map((section) => [section.title, section.blocks.map((block) => [block.title, block.rows.map((row) => (row.kind === 'axle' ? [row.label, row.front?.readings.length ?? 0, row.rear?.readings.length ?? 0] : [row.label]))])]),
    [
      ['Power', [['Engine', [['Brake migration']]]]],
      ['Suspension', [[null, [['Camber', 2, 0], ['Ride height', 0, 1]]]]],
    ],
  )
  assert.deepEqual(findValues(sections, 'ride').flatMap((section) => section.blocks.flatMap((block) => block.rows.map((row) => row.label))), ['Ride height'])
  assert.equal(findValues(sections, 'power').length, 1, 'a section name finds all of it')
})

test('a step reads as a setup for the car named it, else from the nearest named step', () => {
  const known = [{ step: 2, display: 'P3' }, { step: 6, display: 'P7' }]
  assert.equal(stepName(known, 6), 'P7')
  assert.equal(stepName(known, 3), 'P3 + 1')
  assert.equal(stepName(known, 4), 'P3 + 2')
  assert.equal(stepName(known, 0), 'P3 − 2')
  assert.equal(stepName([], 5), '5')
})

test("a stepper moves an axle's corners together, says what it was, and leaves the draft when back", () => {
  const sections = sheetSections(sheet)
  const camber = sections[1].blocks[0].rows[0]
  assert.ok(camber.kind === 'axle' && camber.front)
  const cell = camber.front
  const steps = [{ step: 29, display: '-1.1 deg' }, { step: 30, display: '-1.0 deg' }]
  const known = new Map([[readingKey(sheet[0]), steps], [readingKey(sheet[1]), steps.slice(1)]])

  const draft = stepCell(new Map(), cell, -1, known)
  assert.deepEqual(cellView(cell, draft, known), { display: '-1.1 deg · -1.0 deg − 1', was: '-1.0 deg', changed: true, steppable: true })
  assert.deepEqual(draftSummary(sections, draft), { count: 1, tabs: new Set(['Suspension']) })
  assert.deepEqual(draftValues(sheet, draft, known), [
    { section: 'FRONT LEFT', key: 'Camber', step: 29, display: '-1.1 deg' },
    { section: 'FRONT RIGHT', key: 'Camber', step: 29, display: '-1.0 deg − 1' },
  ])
  assert.equal(draftLine(sheet, stepCell(new Map(), cell, 1, new Map()), new Map()), 'Camber front -1.0 deg → 31', 'the two corners changed alike read as one')
  assert.equal(stepCell(draft, cell, 1, known).size, 0)
})

test('a step goes at most one past the highest step a setup for the car was saved at', () => {
  const cell = { readings: [reading('Front left', 'Camber', '-1.0 deg', 30)] }
  const known = new Map([[readingKey(cell.readings[0]), [{ step: 26, display: '-1.4 deg' }, { step: 30, display: '-1.0 deg' }]]])
  assert.equal(highestStep(30, known.get(readingKey(cell.readings[0])) ?? []), 31)
  assert.equal(highestStep(40, [{ step: 30, display: '-1.0 deg' }]), 40, 'never below where it is')
  assert.equal(highestStep(5, []), 6, 'with nothing named, one past where it is')

  const once = stepCell(new Map(), cell, 1, known)
  assert.equal(once.get(readingKey(cell.readings[0])), 31)
  assert.ok(atTop(cell, once, known))
  assert.deepEqual(stepCell(once, cell, 1, known), once, 'no further')
  assert.ok(!atTop(cell, new Map(), known))
})

test("a draft stays on the version it was started on, and says when the game saved since", () => {
  const empty = new Map<string, number>()
  const changed = new Map([['k', 3]])
  assert.equal(draftBase(empty, 'v1', 'v2'), 'v2', 'an empty draft starts on what is shown')
  assert.equal(draftBase(changed, 'v1', 'v2'), 'v1', 'a draft with changes keeps its version')
  assert.ok(draftStale(changed, 'v1', 'v2'))
  assert.ok(!draftStale(changed, 'v2', 'v2'))
  assert.ok(!draftStale(empty, 'v1', 'v2'))
})

test('a version says what it changed, the first few and how many more', () => {
  const change = { label: 'Rear wing', group: 'Rear', from: 'P7', to: 'P6' }
  assert.equal(versionLine({ id: 'a', savedAt: '', isCurrent: true, bySprint: true, changes: [change], changeCount: 4 }), 'Rear wing rear P7 → P6 and 3 more')
  assert.equal(versionLine({ id: 'b', savedAt: '', isCurrent: false, bySprint: false, changes: [], changeCount: null }), 'First save')
})

test('an import adds only the files given a track', () => {
  const file = (key: string, track: string | null) => ({ key, fileName: key, source: null, car: null, track, category: null, conditions: null, style: null, replacesAt: [] })
  const review: SetupImportReview = { id: 'r', files: [file('a', 'Spa'), file('b', null)], tracks: [], skipped: [] }
  assert.deepEqual(importPicks(review, { a: 'Spa', b: null }), [{ key: 'a', track: 'Spa' }])
  assert.deepEqual(importPicks(review, { a: 'Spa', b: 'Monza' }).length, 2)
})

test('a second file of one name for one track is left out and flagged', () => {
  const file = (key: string, fileName: string) => ({ key, fileName, source: null, car: null, track: 'Spa', category: null, conditions: null, style: null, replacesAt: [] })
  const review: SetupImportReview = { id: 'r', files: [file('a', 'Race.svm'), file('b', 'race.svm'), file('c', 'Quali.svm')], tracks: [], skipped: [] }
  assert.deepEqual(importPicks(review, { a: 'Spa', b: 'Spa', c: 'Spa' }), [{ key: 'a', track: 'Spa' }, { key: 'c', track: 'Spa' }])
  assert.deepEqual([...importClashes(review, { a: 'Spa', b: 'Spa', c: 'Spa' })], ['b'])
  assert.deepEqual(importClashes(review, { a: 'Spa', b: 'Monza', c: 'Spa' }).size, 0, 'another track takes it')
})
