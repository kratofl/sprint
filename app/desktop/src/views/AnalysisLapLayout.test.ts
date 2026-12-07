import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_LAP_LAYOUT,
  applyDrop,
  dropCheck,
  drawCheck,
  moveChart,
  onPage,
  parseLapLayout,
  removeChart,
  renameGroup,
  splitChannel,
  storedLapLayout,
  toggleChannel,
  ungroup,
} from './AnalysisLapLayout'
import type { LapLayout, PageItem } from './AnalysisLapLayout'

/** The page's items in short: a chart as its channels joined by "+", a group as its name and charts. */
const shape = (layout: LapLayout): unknown[] =>
  layout.items.map((item: PageItem) => (item.kind === 'chart' ? item.draws.join('+') : { [item.name]: item.charts.map((chart) => chart.draws.join('+')) }))

test('a channel goes on the page as its own chart at the end, and off it again', () => {
  const pinned = toggleChannel(DEFAULT_LAP_LAYOUT, 'rpm')
  assert.deepEqual(shape(pinned), ['speed', 'throttle+brake', 'steering', 'gear', 'settings', 'rpm'])
  assert.deepEqual(shape(toggleChannel(pinned, 'rpm')), shape(DEFAULT_LAP_LAYOUT))
  // Off the page from a chart it shares: the other channel keeps the chart.
  assert.deepEqual(shape(toggleChannel(DEFAULT_LAP_LAYOUT, 'brake')), ['speed', 'throttle', 'steering', 'gear', 'settings'])
})

test('a chart takes two units at most, and a chart that draws alone shares with nothing', () => {
  assert.equal(drawCheck(['speed'], ['rpm']), null)
  assert.equal(drawCheck(['throttle', 'brake'], ['steering']), null, 'one unit, however many channels')
  assert.equal(drawCheck(['speed', 'rpm'], ['fuel']), 'Already km/h and rpm — a third unit can’t share this chart'.replace('’', "'"))
  assert.match(drawCheck(['speed'], ['tyreTemp']) ?? '', /^Tyre temperature draws all four wheels/)
  assert.match(drawCheck(['settings'], ['speed']) ?? '', /^Car settings draws lanes/)
})

test('a channel dropped on a chart draws there; one that does not fit is refused and changes nothing', () => {
  const both = applyDrop(toggleChannel(DEFAULT_LAP_LAYOUT, 'rpm'), { kind: 'channel', id: 'rpm' }, { kind: 'on', chart: 'speed' })
  assert.deepEqual(shape(both), ['speed+rpm', 'throttle+brake', 'steering', 'gear', 'settings'])
  // From the channel list, not on the page yet: it lands the same way.
  assert.deepEqual(shape(applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'channel', id: 'rpm' }, { kind: 'on', chart: 'speed' }))[0], 'speed+rpm')

  const fuel = { kind: 'channel', id: 'fuel' } as const
  assert.notEqual(dropCheck(both, fuel, { kind: 'on', chart: 'speed' }), null)
  assert.equal(applyDrop(both, fuel, { kind: 'on', chart: 'rpm' }), both)
})

test('grouping puts two charts in one named frame, and a chart dropped on a grouped one joins its group', () => {
  const grouped = applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'channel', id: 'fuel' }, { kind: 'group', chart: 'speed' })
  assert.deepEqual(shape(grouped), [{ 'Speed & fuel': ['speed', 'fuel'] }, 'throttle+brake', 'steering', 'gear', 'settings'])
  // An initialism keeps its capitals mid-name.
  assert.deepEqual(shape(applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'channel', id: 'rpm' }, { kind: 'group', chart: 'speed' }))[0], { 'Speed & RPM': ['speed', 'rpm'] })
  const joined = applyDrop(grouped, { kind: 'chart', chart: 'gear' }, { kind: 'group', chart: 'speed' })
  assert.deepEqual(shape(joined), [{ 'Speed & fuel': ['speed', 'gear', 'fuel'] }, 'throttle+brake', 'steering', 'settings'])

  // A channel pulled out of the chart it shares, grouped with what is left.
  assert.deepEqual(shape(applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'channel', id: 'brake' }, { kind: 'group', chart: 'throttle' }))[1], { 'Throttle & brake': ['throttle', 'brake'] })

  const renamed = renameGroup(joined, 'g1', '  Engine ')
  assert.deepEqual(shape(renamed)[0], { Engine: ['speed', 'gear', 'fuel'] })
  assert.deepEqual(shape(ungroup(renamed, 'g1')), ['speed', 'gear', 'fuel', 'throttle+brake', 'steering', 'settings'])
  // The last chart out of a group takes the frame with it.
  const emptied = removeChart(removeChart(removeChart(renamed, 'speed'), 'gear'), 'fuel')
  assert.deepEqual(shape(emptied), ['throttle+brake', 'steering', 'settings'])
})

test('a group moves between the top-level items only, and never into a chart', () => {
  const grouped = applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'chart', chart: 'gear' }, { kind: 'group', chart: 'steering' })
  const group = { kind: 'group', group: 'g1' } as const
  assert.deepEqual(shape(applyDrop(grouped, group, { kind: 'before', anchor: { chart: 'speed' } }))[0], { 'Steering & gear': ['steering', 'gear'] })
  assert.notEqual(dropCheck(grouped, group, { kind: 'on', chart: 'speed' }), null)
})

test('dragging a chart before or after another moves it; onto itself changes nothing', () => {
  const moved = applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'chart', chart: 'gear' }, { kind: 'before', anchor: { chart: 'speed' } })
  assert.deepEqual(shape(moved), ['gear', 'speed', 'throttle+brake', 'steering', 'settings'])
  assert.equal(applyDrop(DEFAULT_LAP_LAYOUT, { kind: 'chart', chart: 'gear' }, { kind: 'after', anchor: { chart: 'gear' } }), DEFAULT_LAP_LAYOUT)
  assert.deepEqual(shape(moveChart(DEFAULT_LAP_LAYOUT, 'steering', -1)), ['speed', 'steering', 'throttle+brake', 'gear', 'settings'])
  assert.equal(moveChart(DEFAULT_LAP_LAYOUT, 'speed', -1), DEFAULT_LAP_LAYOUT)
})

test('a channel splits out of a chart it shares into its own, right under it', () => {
  assert.deepEqual(shape(splitChannel(DEFAULT_LAP_LAYOUT, 'brake')), ['speed', 'throttle', 'brake', 'steering', 'gear', 'settings'])
  assert.equal(splitChannel(DEFAULT_LAP_LAYOUT, 'speed'), DEFAULT_LAP_LAYOUT)
})

test('a stored layout keeps what it knows and drops what it does not', () => {
  assert.deepEqual(parseLapLayout(null), DEFAULT_LAP_LAYOUT)
  const stored = {
    map: false,
    mapView: 'corner',
    car: false,
    items: [
      { kind: 'chart', draws: ['gear', 'boost', 'speed', 'tyreTemp'], height: 900 },
      { kind: 'group', id: 'g1', name: 'Engine', folded: true, charts: [{ kind: 'chart', draws: ['rpm', 'gear'], height: null }] },
      { kind: 'group', id: 'g2', name: 'Empty', charts: [] },
    ],
    applied: false,
    tyreBand: 'Core',
    seen: ['speed', 'throttle', 'brake', 'steering', 'gear', 'settings'],
  }
  const parsed = parseLapLayout(stored)
  // Gear is on the page once; tyre temperature cannot share a chart; an empty group goes.
  assert.deepEqual(shape(parsed), ['gear+speed', { Engine: ['rpm'] }])
  assert.equal(parsed.items[0].kind === 'chart' ? parsed.items[0].height : null, 480)
  assert.equal(parsed.mapView, 'corner')

  // Group ids stay apart even when storage repeats them.
  const group = (id: string, draws: string) => ({ kind: 'group', id, name: id, charts: [{ kind: 'chart', draws: [draws], height: null }] })
  const ids = parseLapLayout({ items: [group('a', 'speed'), group('a-2', 'rpm'), group('a', 'fuel')] }).items.flatMap((item) => (item.kind === 'group' ? [item.id] : []))
  assert.deepEqual(ids, ['a', 'a-2', 'a-3'])
})

test('the last chart of a group dragged out keeps its place, or back onto its own group stays in it', () => {
  const alone: LapLayout = {
    ...DEFAULT_LAP_LAYOUT,
    items: [
      { kind: 'chart', draws: ['speed'], height: null },
      { kind: 'group', id: 'g1', name: 'Gears', folded: false, charts: [{ kind: 'chart', draws: ['gear'], height: null }] },
      { kind: 'chart', draws: ['steering'], height: null },
    ],
  }
  assert.deepEqual(shape(applyDrop(alone, { kind: 'chart', chart: 'gear' }, { kind: 'after', anchor: { group: 'g1' } })), ['speed', 'gear', 'steering'])
  assert.deepEqual(shape(applyDrop(alone, { kind: 'chart', chart: 'gear' }, { kind: 'into', group: 'g1' })), ['speed', { Gears: ['gear'] }, 'steering'])
})

test('a layout stored before charts could share comes over: the pedals as throttle and brake', () => {
  const together = parseLapLayout({ map: true, charts: ['gear', 'pedals', 'speed'], pedalsSeparate: false, applied: true, seen: ['speed', 'pedals', 'steering', 'gear', 'settings'] })
  assert.deepEqual(shape(together), ['gear', 'throttle+brake', 'speed'])
  const apart = parseLapLayout({ map: true, charts: ['pedals'], pedalsSeparate: true, seen: ['speed', 'pedals', 'steering', 'gear', 'settings'] })
  assert.deepEqual(shape(apart), ['throttle', 'brake'])
  // Stored before Car settings existed: it joins at the end.
  assert.deepEqual(shape(parseLapLayout({ map: true, charts: ['gear', 'speed'], applied: true })), ['gear', 'speed', 'settings'])
})

test('a channel the driver removed stays removed once stored', () => {
  const removed = storedLapLayout(removeChart(DEFAULT_LAP_LAYOUT, 'settings'))
  assert.deepEqual(onPage(parseLapLayout(JSON.parse(JSON.stringify(removed)))), ['speed', 'throttle', 'brake', 'steering', 'gear'])
})
