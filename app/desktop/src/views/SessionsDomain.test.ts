import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CorpusSession } from './AnalysisDomain'
import type { SessionPlan } from './SessionPlannerDomain'
import { applyFilters } from '../shell/listView'
import { entryCars, entryFilters, entryGroup, entryName, entryOf, entryTracks, planLaps, searchEntries, sessionEntries, weatherText, weekendSession } from './SessionsDomain'

function session(id: string, startedAt: string, extra: Partial<CorpusSession> = {}): CorpusSession {
  return {
    id,
    context: { game: 'LeMansUltimate', trackCourse: 'Circuit de Spa-Francorchamps', carModel: 'Hypercar Porsche', carType: 'Porsche 963', livery: null, trackLengthMeters: null, carClass: 'Hyper' },
    kind: 'Practice',
    origin: 'Recorded',
    startedAt,
    lapCount: 9,
    tracedLapCount: 9,
    bestLapSeconds: 125.5,
    sharedFrom: null,
    day: null,
    label: 'Practice',
    detail: '',
    hasChannels: true,
    runs: 2,
    circuitId: 'spa',
    circuitName: 'Spa-Francorchamps',
    layout: 'Grand Prix',
    country: 'BE',
    classTag: 'HYP',
    make: 'Porsche',
    marks: { car: 'Porsche 963', classTag: 'HYP', make: 'Porsche', country: 'BE' },
    wetness: null,
    drivenSeconds: 0,
    cleanLaps: 0,
    planId: null,
    ...extra,
  }
}

function plan(id: string, createdAt: string, endedAt: string | null, extra: Partial<SessionPlan> = {}): SessionPlan {
  return {
    id,
    name: `Plan ${id}`,
    game: 'Le Mans Ultimate',
    car: 'Hypercar Porsche',
    track: 'Circuit de Spa-Francorchamps',
    status: endedAt ? 'Completed' : 'Armed',
    mode: 'Planned',
    kind: 'Weekly',
    qualifyingIncluded: true,
    raceLengthFormat: 'TimeBased',
    raceLengthValue: 60,
    fuelReserveLaps: 1,
    avgLapTimeSeconds: null,
    fuelPerLapLiters: null,
    tankLimitLiters: null,
    virtualEnergyPercent: null,
    setupReferences: [],
    notes: '',
    createdAt,
    startedAt: null,
    endedAt,
    segments: [],
    targets: [],
    warnings: [],
    ...extra,
  }
}

// The host stamps the sessions driven while the plan was armed or tracking with its id.
const practice = session('p', '2026-12-12T15:30:00Z', { bestLapSeconds: 125.8, planId: 'six-hours' })
const quali = session('q', '2026-12-12T17:00:00Z', { kind: 'Qualifying', bestLapSeconds: 125.4, planId: 'six-hours' })
const race = session('r', '2026-12-12T18:00:00Z', { kind: 'Race', bestLapSeconds: 126.1, lapCount: 28, planId: 'six-hours' })
const lone = session('lone', '2026-12-03T19:00:00Z', { kind: 'Race', bestLapSeconds: 126.4 })
const before = session('before', '2026-12-12T09:00:00Z')
const after = session('after', '2026-12-13T10:00:00Z')
const shared = session('ada', '2026-12-10T10:00:00Z', { sharedFrom: 'Ada Brandt', origin: 'Shared' })
const weekend = plan('six-hours', '2026-12-12T12:00:00Z', '2026-12-12T19:30:00Z', { name: 'Spa 6 Hours prep' })

test('a plan holds the sessions stamped with its id; the rest are lone and shared laps none', () => {
  const entries = sessionEntries([after, race, quali, practice, shared, before, lone], [weekend])
  assert.deepEqual(
    entries.map((entry) => entry.key),
    ['session:after', 'plan:six-hours', 'session:before', 'session:lone'],
  )
  const held = entries[1]
  assert.equal(held.kind, 'weekend')
  if (held.kind === 'weekend') assert.deepEqual(held.sessions.map((each) => each.id), ['p', 'q', 'r'])
  assert.equal(entryName(held), 'Spa 6 Hours prep')
})

test('a session without a plan id stands alone, even at the plan’s car and track while it ran', () => {
  const unstamped = session('unstamped', '2026-12-12T16:00:00Z')
  const entries = sessionEntries([unstamped, practice], [weekend])
  assert.equal(entryOf(entries, unstamped).kind, 'session')
  assert.equal(entryOf(entries, practice).key, 'plan:six-hours')
})

test('a plan declined back to Draft owns nothing: its sessions are lone entries', () => {
  const declined = plan('six-hours', '2026-12-12T12:00:00Z', null, { status: 'Draft' })
  assert.deepEqual(sessionEntries([quali, practice], [declined]).map((entry) => entry.key), ['session:q', 'session:p'])
})

test('a deleted plan owns nothing: its sessions are lone entries', () => {
  assert.deepEqual(sessionEntries([quali, practice], []).map((entry) => entry.key), ['session:q', 'session:p'])
})

test('a plan’s weekend opens on its newest session; a plan that drove none has no weekend', () => {
  assert.equal(weekendSession([race, practice, quali, lone], [weekend], 'six-hours'), 'r')
  assert.equal(weekendSession([lone], [weekend], 'six-hours'), null)
})

test('a plan’s laps are its weekend’s, by session; a lone session’s are not', () => {
  const warmup = session('w', '2026-12-12T17:50:00Z', { kind: 'Warmup', lapCount: 2, planId: 'six-hours' })
  assert.deepEqual(planLaps([race, warmup, quali, practice, lone], [weekend], 'six-hours'), { Practice: 11, Qualifying: 9, Race: 28 })
  assert.deepEqual(planLaps([race, quali, practice], [], 'six-hours'), { Practice: 0, Qualifying: 0, Race: 0 })
})

test('a shared lap opens as an entry of its own, never inside a weekend', () => {
  const entries = sessionEntries([shared, practice], [weekend])
  assert.deepEqual(entryOf(entries, shared), { kind: 'session', key: 'session:ada', session: shared })
})

test('a car’s tracks list the weekends first, then lone sessions by type, each with your best there', () => {
  const monza = session('monza', '2026-12-05T19:00:00Z', { context: { ...practice.context, trackCourse: 'Autodromo Nazionale Monza' }, circuitId: 'monza', circuitName: 'Monza', bestLapSeconds: 98.2 })
  const entries = sessionEntries([after, race, quali, practice, monza, lone], [weekend])
  const tracks = entryTracks(entries, 'newest')
  assert.deepEqual(tracks.map((track) => [track.name, track.bestSeconds, track.layout]), [
    ['Spa-Francorchamps', 125.4, null],
    ['Monza', 98.2, null],
  ])
  assert.deepEqual(tracks[0].groups.map((group) => [group.name, group.entries.map((entry) => entry.key)]), [
    ['Weekends', ['plan:six-hours']],
    ['Race', ['session:lone']],
    ['Practice', ['session:after']],
  ])
})

test('two layouts of one circuit are two tracks, each naming its layout', () => {
  const endurance = session('end', '2026-12-04T19:00:00Z', { context: { ...practice.context, trackCourse: 'Circuit de Spa-Francorchamps Endurance' }, layout: 'Endurance' })
  const tracks = entryTracks(sessionEntries([practice, endurance], []), 'newest')
  assert.deepEqual(tracks.map((track) => track.layout), ['Grand Prix', 'Endurance'])
})

test('fastest first orders a group by its best lap', () => {
  const slow = session('slow', '2026-12-14T10:00:00Z', { bestLapSeconds: 127 })
  const quick = session('quick', '2026-12-01T10:00:00Z', { bestLapSeconds: 125 })
  const [track] = entryTracks(sessionEntries([slow, quick], []), 'fastest')
  assert.deepEqual(track.groups[0].entries.map((entry) => entry.key), ['session:quick', 'session:slow'])
})

test('a warm-up or a session of no known kind sits with practice', () => {
  const [warmup] = sessionEntries([session('w', '2026-12-01T10:00:00Z', { kind: 'Warmup' })], [])
  assert.equal(entryGroup(warmup), 'Practice')
})

test('the sidebar has a row per car, the search keeps entries by car, track or weekend name', () => {
  const ferrari = session('ferrari', '2026-12-12T16:00:00Z', { context: { ...practice.context, carModel: 'Hypercar Ferrari', carType: 'Ferrari 499P' }, make: 'Ferrari' })
  const entries = sessionEntries([ferrari, race, quali, practice, lone], [weekend])
  assert.deepEqual(entryCars(entries).map((car) => [car.model, car.entries.length]), [['Porsche 963', 2], ['Ferrari 499P', 1]])
  assert.deepEqual(searchEntries(entries, '6 hours').map((entry) => entry.key), ['plan:six-hours'])
  assert.equal(searchEntries(entries, 'ferrari spa').length, 1)
})

test('the filters narrow by type and how recently it was driven', () => {
  const now = Date.parse('2026-12-14T12:00:00Z')
  const entries = sessionEntries([race, quali, practice, lone], [weekend])
  const filters = entryFilters(now)
  assert.deepEqual(applyFilters(entries, filters, [{ property: 'type', verb: 'is', values: ['Weekend'] }]).map((entry) => entry.key), ['plan:six-hours'])
  assert.deepEqual(applyFilters(entries, filters, [{ property: 'driven', verb: 'is', values: ['Last 7 days'] }]).map((entry) => entry.key), ['plan:six-hours'])
})

test('the weather says dry, or how wet the line got', () => {
  assert.equal(weatherText([practice]), null)
  assert.equal(weatherText([{ ...practice, wetness: 0 }]), 'Dry')
  assert.equal(weatherText([{ ...practice, wetness: 0 }, { ...race, wetness: 0.42 }]), 'Wet · 42 %')
})
