import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LapChannelTrace } from './AnalysisDomain'
import { buildLapCharts, chartRecorded, cornerGapLabel, lapCorners, lapMapComparison, shadeAt, verdict } from './AnalysisLapCharts'
import { DEFAULT_LAP_LAYOUT } from './AnalysisLapLayout'
import type { LapChartId, LapLayout } from './AnalysisLapLayout'
import type { PanelOwner } from './AnalysisLapCharts'

/** The default layout with these charts, each one or more channels sharing it. */
const layoutOf = (...charts: LapChartId[][]): LapLayout => ({ ...DEFAULT_LAP_LAYOUT, items: charts.map((draws) => ({ kind: 'chart', draws, height: null })) })

/** A panel's owner in short: the delta, or the channels of its chart joined by "+". */
const owner = (of: PanelOwner): string => (of.kind === 'delta' ? 'delta' : of.draws.join('+'))

/** A 1 km lap with two corners (speed dips at 30 % and 70 %), a neutral blip in its gear, and optionally what the car got. */
function trace(applied: boolean): LapChannelTrace {
  const count = 201
  const xs = Array.from({ length: count }, (_, index) => index / (count - 1))
  const dip = (x: number, at: number) => 120 * Math.exp(-(((x - at) / 0.03) ** 2))
  const speed = xs.map((x) => 250 - dip(x, 0.3) - dip(x, 0.7))
  const channels: Record<string, number[]> = {
    speedKph: speed,
    throttle: speed.map((v) => (v > 240 ? 1 : 0)),
    brake: speed.map((v) => (v < 200 ? 0.8 : 0)),
    steering: xs.map(() => 0),
    gear: xs.map((_, index) => (index === 50 ? 0 : 5)),
    elapsedSeconds: xs.map((x) => x * 60),
  }
  if (applied) {
    channels.throttleApplied = channels.throttle.map((v) => v * 0.8)
    channels.brakeApplied = channels.brake.map((v) => v * 0.7)
  }
  return { version: 1, positionStep: 1 / (count - 1), trackLengthMeters: 1000, channels, car: null }
}

test('a lap alone: its channels in their own colours, what the car got dotted beside throttle and brake', () => {
  const charts = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: trace(true), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(charts.panels.map((panel) => panel.title), ['Speed', 'Throttle & brake', 'Steering', 'Gear'])
  const pedals = charts.panels[1]
  assert.deepEqual(pedals.series.map((line) => [line.name, line.tone, line.stroke]), [
    ['Throttle', 'throttle', 'solid'],
    ['Throttle the car got', 'throttle', 'dotted'],
    ['Brake', 'brake', 'solid'],
    ['Brake the car got', 'brake', 'dotted'],
  ])
  // One unit: one scale, and each channel's name is a handle in the legend.
  assert.equal(pedals.second, undefined)
  assert.deepEqual(pedals.legend?.map((entry) => [entry.name, entry.grab ?? null]), [
    ['Throttle', 'throttle'],
    ['Brake', 'brake'],
    ['What the car got', null],
  ])
  assert.deepEqual(charts.notes, [null, null, null, null])
})

test('an older lap says ABS & TC were not recorded instead of drawing nothing', () => {
  const charts = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(charts.panels[1].series.map((line) => line.name), ['Throttle', 'Brake'])
  assert.equal(charts.notes[1], 'ABS & TC not recorded for this lap')
})

test('compared: the gap leads, the shown lap solid in the label colour and the other dashed in its own', () => {
  const charts = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: trace(true), label: 'Lap 5', tone: 'neutral' }, [{ trace: trace(false), label: 'Quali lap 3', tone: 'lap1' }])
  assert.deepEqual(charts.panels.map((panel) => panel.title), ['Gap to Quali lap 3', 'Speed', 'Throttle & brake', 'Steering', 'Gear'])
  assert.deepEqual(charts.owners.map(owner), ['delta', 'speed', 'throttle+brake', 'steering', 'gear'])
  assert.deepEqual(charts.panels[1].series.map((line) => [line.name, line.tone, line.stroke]), [
    ['Lap 5', 'neutral', 'solid'],
    ['Quali lap 3', 'lap1', 'dashed'],
  ])
})

test('a compare set of three: one gap per lap, every lap in every chart in its colour', () => {
  const charts = buildLapCharts(layoutOf(['speed']), { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [
    { trace: trace(false), label: 'Ada', tone: 'lap1' },
    { trace: trace(false), label: 'Quali lap 3', tone: 'lap2' },
  ])
  assert.deepEqual(charts.panels.map((panel) => panel.title), ['Gap', 'Speed'])
  assert.deepEqual(charts.panels[0].series.map((line) => [line.name, line.tone]), [
    ['Ada', 'lap1'],
    ['Quali lap 3', 'lap2'],
  ])
  assert.deepEqual(charts.panels[1].series.map((line) => [line.name, line.tone, line.stroke]), [
    ['Lap 5', 'neutral', 'solid'],
    ['Ada', 'lap1', 'dashed'],
    ['Quali lap 3', 'lap2', 'dashed'],
  ])
})

test('channels of two units share a chart on two scales; compared, each lap draws them in its own colour, each channel in its own stroke', () => {
  const charts = buildLapCharts(layoutOf(['speed', 'gear']), { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [{ trace: trace(false), label: 'Ada', tone: 'lap1' }])
  const shared = charts.panels[1]
  assert.equal(shared.title, 'Speed & gear')
  assert.deepEqual([shared.unit, shared.second], ['km/h', { unit: null }])
  assert.deepEqual(shared.series.map((line) => [line.name, line.tone, line.stroke, line.axis ?? 'first']), [
    ['Speed · Lap 5', 'neutral', 'solid', 'first'],
    ['Speed · Ada', 'lap1', 'solid', 'first'],
    ['Gear · Lap 5', 'neutral', 'dashed', 'second'],
    ['Gear · Ada', 'lap1', 'dashed', 'second'],
  ])
  assert.deepEqual(shared.legend?.map((entry) => [entry.name, entry.stroke]), [
    ['Speed', 'solid'],
    ['Gear', 'dashed'],
  ])
})

test('a shared chart whose first channel this lap did not record draws the rest on the left scale', () => {
  const charts = buildLapCharts(layoutOf(['rpm', 'speed']), { trace: { ...trace(false), car: null }, label: 'Lap 5', tone: 'neutral' }, [])
  const shared = charts.panels[0]
  assert.deepEqual([shared.unit, shared.second], ['km/h', undefined])
  assert.deepEqual(shared.series.map((line) => [line.name, line.axis ?? 'first']), [['Speed', 'first']])
})

test('a group draws its head before its charts, and folded draws only the head', () => {
  const grouped: LapLayout = {
    ...DEFAULT_LAP_LAYOUT,
    items: [
      { kind: 'chart', draws: ['speed'], height: 200 },
      { kind: 'group', id: 'g1', name: 'Inputs', folded: false, charts: [{ kind: 'chart', draws: ['steering'], height: null }, { kind: 'chart', draws: ['gear'], height: null }] },
    ],
  }
  const open = buildLapCharts(grouped, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(open.heads.map((head) => [head.at, head.group.name]), [[1, 'Inputs']])
  assert.deepEqual(open.owners.map((of) => (of.kind === 'chart' ? [of.group, of.groupEnd] : null)), [[null, false], ['g1', false], ['g1', true]])
  // A chart the driver sized keeps that height.
  assert.equal(open.heights[0], 200)

  const folded = buildLapCharts({ ...grouped, items: grouped.items.map((item) => (item.kind === 'group' ? { ...item, folded: true } : item)) }, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(folded.panels.map((panel) => panel.title), ['Speed'])
  assert.deepEqual(folded.heads.map((head) => head.at), [1])
})

test('gear holds through the neutral blip of a shift', () => {
  const charts = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [])
  const gear = charts.panels[3].series[0]
  assert.ok(gear.samples.every((sample) => sample.y === 5))
})

test('corners are where the speed bottoms out after a real drop, numbered from the line', () => {
  const corners = lapCorners(trace(false), null)
  assert.deepEqual(corners.map((corner) => corner.label), ['T1', 'T2'])
  assert.ok(Math.abs(corners[0].position - 0.3) < 0.01)
  assert.ok(Math.abs(corners[1].position - 0.7) < 0.01)
})

test('with the track’s real turns, the corners are those, a chicane’s turns as one', () => {
  // Monza from the data: the first chicane, the flat-out Curva Grande, the Roggia chicane.
  const turns = [
    { number: 1, at: 0.16 },
    { number: 2, at: 0.17 },
    { number: 3, at: 0.24 },
    { number: 4, at: 0.37 },
    { number: 5, at: 0.38 },
  ]
  const corners = lapCorners({ ...trace(false), trackLengthMeters: 5780 }, turns)
  assert.deepEqual(
    corners.map((corner) => [corner.label, Number(corner.position.toFixed(3))]),
    [
      ['T1–2', 0.165],
      ['T3', 0.24],
      ['T4–5', 0.375],
    ],
  )
})

test('a real turn the data places behind the one before it is left out', () => {
  const turns = [
    { number: 1, at: 0.3 },
    { number: 2, at: 0.1 },
    { number: 3, at: 0.6 },
  ]
  assert.deepEqual(
    lapCorners(trace(false), turns).map((corner) => corner.label),
    ['T1', 'T3'],
  )
})

test('the verdict names the faster lap', () => {
  assert.deepEqual(verdict('Lap 5', 125.263, 'Quali lap 3', 124.501), { faster: 'Quali lap 3', gap: 125.263 - 124.501 })
  assert.equal(verdict('Lap 5', 125.263, 'Lap 5 again', 125.263), null)
})

test('the Car settings chart: a panel of lanes, the unchanged settings in its head, none on an older lap', () => {
  const withSettings = (tc: number[]): LapChannelTrace => {
    const lap = trace(false)
    const count = lap.channels.speedKph.length
    return { ...lap, channels: { ...lap.channels, tc: Array.from({ length: count }, (_, index) => (index < count / 2 ? tc[0] : tc[tc.length - 1])), motorMap: Array.from({ length: count }, () => 3) } }
  }

  const alone = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: withSettings([3, 5]), label: 'Lap 5', tone: 'neutral' }, [])
  const index = alone.owners.map(owner).indexOf('settings')
  assert.equal(alone.panels[index].title, 'Car settings')
  assert.equal(alone.notes[index], 'Same all lap: Motor map 3')
  assert.deepEqual(alone.settings?.lanes.map((lane) => lane.setting.channel), ['tc'])

  const compared = buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: withSettings([3, 5]), label: 'Lap 5', tone: 'neutral' }, [{ trace: withSettings([5]), label: 'Ada', tone: 'lap1' }])
  assert.equal(compared.notes[compared.owners.map(owner).indexOf('settings')], 'Same on both laps: Motor map 3')
  assert.ok(compared.heights[compared.owners.map(owner).indexOf('settings')] > alone.heights[index])

  assert.equal(buildLapCharts(DEFAULT_LAP_LAYOUT, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, []).owners.map(owner).includes('settings'), false)
})

/** The lap with what the car reported: brakes per wheel (the fronts hotter), fuel, and no wheel loads. */
function withCar(lap: LapChannelTrace): LapChannelTrace {
  const flat = (value: number) => Array.from({ length: 51 }, () => value)
  return { ...lap, car: { positionStep: 1 / 50, channels: { fuel: flat(40), brakeTempFL: flat(500), brakeTempFR: flat(510), brakeTempRL: flat(400), brakeTempRR: flat(410), rideHeightFL: flat(0.05) } } }
}

test('a chart of the four wheels: one line per corner in its colour, in the unit of the chart', () => {
  const layout = layoutOf(['brakeTemp'], ['rideHeight'], ['fuel'])
  const charts = buildLapCharts(layout, { trace: withCar(trace(false)), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(charts.panels.map((panel) => [panel.title, panel.unit]), [
    ['Brake temperature', '°C'],
    ['Ride height', 'mm'],
    ['Fuel', 'L'],
  ])
  assert.deepEqual(charts.panels[0].series.map((line) => [line.name, line.tone, line.samples[0].y]), [
    ['FL', 'fl', 500],
    ['FR', 'fr', 510],
    ['RL', 'rl', 400],
    ['RR', 'rr', 410],
  ])
  // Metres on the wire, millimetres on the chart; a wheel the lap has no reading for draws no line.
  assert.deepEqual(charts.panels[1].series.map((line) => [line.name, line.samples[0].y]), [['FL', 50]])
})

test('compared, a chart of the four wheels is a chart per wheel, each lap in its colour', () => {
  const layout = layoutOf(['brakeTemp'])
  const charts = buildLapCharts(layout, { trace: withCar(trace(false)), label: 'Lap 5', tone: 'neutral' }, [{ trace: withCar(trace(false)), label: 'Ada', tone: 'lap1' }])
  assert.deepEqual(charts.panels.map((panel) => panel.title), [
    'Gap to Ada',
    'Brake temperature · front left',
    'Brake temperature · front right',
    'Brake temperature · rear left',
    'Brake temperature · rear right',
  ])
  assert.deepEqual(charts.owners.slice(1).map(owner), ['brakeTemp', 'brakeTemp', 'brakeTemp', 'brakeTemp'])
  // The grip and the ⋯ sit on the chart's first panel only.
  assert.deepEqual(charts.owners.slice(1).map((of) => of.kind === 'chart' && of.first), [true, false, false, false])
  assert.deepEqual(charts.panels[2].series.map((line) => [line.name, line.tone, line.stroke]), [
    ['Lap 5', 'neutral', 'solid'],
    ['Ada', 'lap1', 'dashed'],
  ])
})

test('what a lap did not record: its chart stays, empty, and the channel list can tell', () => {
  const layout = layoutOf(['wheelLoad'], ['tyreTemp'], ['energy'])
  const older = buildLapCharts(layout, { trace: trace(false), label: 'Lap 5', tone: 'neutral' }, [])
  assert.deepEqual(older.panels.map((panel) => [panel.title, panel.series.length]), [
    ['Wheel load', 0],
    ['Tyre temperature · middle', 0],
    ['Battery & energy', 0],
  ])
  assert.equal(chartRecorded('brakeTemp', trace(false)), false)
  assert.equal(chartRecorded('speed', trace(false)), true)
  assert.equal(chartRecorded('brakeTemp', withCar(trace(false))), true)
  assert.equal(chartRecorded('wheelLoad', withCar(trace(false))), false)
})

/** The test lap (60 s, corners at 30 % and 70 %) with `extra(x)` seconds added to its clock by each place. */
function timed(extra: (x: number) => number): LapChannelTrace {
  const lap = trace(false)
  return { ...lap, channels: { ...lap.channels, elapsedSeconds: lap.channels.elapsedSeconds.map((seconds, index) => seconds + extra(index * lap.positionStep)) } }
}

/** `seconds` spread evenly between `from` and `to` along the lap. */
const spread = (seconds: number, from: number, to: number) => (x: number) => seconds * Math.min(1, Math.max(0, (x - from) / (to - from)))

test('the map: green where this lap gains, red where it loses, stronger the faster, even elsewhere', () => {
  // Over 0.25–0.35 (6 s), 0.6 s lost: 10 % of the time it took, the strongest red. Over 0.65–0.75, 0.06 s gained: 1 %, the faintest green.
  const lap = timed((x) => spread(0.6, 0.25, 0.35)(x) - spread(0.06, 0.65, 0.75)(x))
  const comparison = lapMapComparison(lap, trace(false), lapCorners(lap, null))
  assert.ok(comparison)
  assert.equal(shadeAt(comparison.shades, 0.1), 0)
  assert.equal(shadeAt(comparison.shades, 0.3), -3)
  assert.equal(shadeAt(comparison.shades, 0.5), 0)
  assert.equal(shadeAt(comparison.shades, 0.7), 1)
  assert.equal(shadeAt(comparison.shades, 0.9), 0)
})

test('the map: a lap a little slower all the way round is faintly red everywhere, a hair slower is even', () => {
  const slower = lapMapComparison(timed((x) => x * 0.6), trace(false), [])
  assert.ok(slower)
  assert.ok(slower.shades.every((shade) => shade === -1))
  const hair = lapMapComparison(timed((x) => x * 0.12), trace(false), [])
  assert.ok(hair)
  assert.ok(hair.shades.every((shade) => shade === 0))
})

test('each corner carries what the lap lost (+) or gained (−) over its stretch, and they add up to the lap', () => {
  const lap = timed((x) => spread(0.2, 0.25, 0.35)(x) - spread(0.1, 0.65, 0.75)(x) + spread(0.05, 0, 0.1)(x))
  const comparison = lapMapComparison(lap, trace(false), lapCorners(lap, null))
  assert.ok(comparison)
  // T1's stretch runs from the line to halfway to T2, so it takes the start's 0.05 s too.
  assert.deepEqual(comparison.corners.map((corner) => [corner.label, Math.round(corner.seconds * 1000) / 1000]), [
    ['T1', 0.25],
    ['T2', -0.1],
  ])
  assert.ok(Math.abs(comparison.corners.reduce((sum, corner) => sum + corner.seconds, 0) - 0.15) < 1e-9)
})

test('without elapsed time there is nothing to colour the map by', () => {
  const lap = trace(false)
  const { elapsedSeconds: _, ...channels } = lap.channels
  assert.equal(lapMapComparison({ ...lap, channels }, trace(false), lapCorners(lap, null)), null)
})

test('a corner gap reads to the hundredth, red when lost, green when gained', () => {
  assert.deepEqual(cornerGapLabel(0.312), { text: '+0.31', tone: 'loss' })
  assert.deepEqual(cornerGapLabel(-0.078), { text: '−0.08', tone: 'gain' })
  assert.deepEqual(cornerGapLabel(0.004), { text: '±0.00', tone: null })
})
