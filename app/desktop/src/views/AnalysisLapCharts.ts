import { CORNERS, CORNER_NAMES, CORNER_TONES, WHEEL_SLIP, percentScale, withWheelSlip } from './AnalysisCar'
import type { Corner } from './AnalysisCar'
import { LAP_SAMPLE_COUNT, channelTone, traceValueAt } from './AnalysisDomain'
import type { ChartInterpolation, ChartLegendEntry, ChartPanel, ChartSample, ChartSeries, ChartSeriesRole, LapChannelTrace, SeriesStroke, SeriesTone, TraceGrid } from './AnalysisDomain'
import type { ChartMark } from './AnalysisChart'
import { LAP_CHART_TITLES, chartTitle, channelUnit } from './AnalysisLapLayout'
import type { LapChartId, LapLayout, PageChart, PageGroup } from './AnalysisLapLayout'
import { carSettingsChart } from './AnalysisLapMarks'
import type { CarSettingsChart } from './AnalysisLapMarks'
import { timeGained } from './LapKey'
import type { LapTone } from './LapCompare'
import type { TrackTurn } from './trackTurns'

/**
 * The lap detail's charts, from a page's layout and the traces of the compare set: the shown lap,
 * then the laps it is compared with. Pure: samples in, panels out. A lap alone shows each channel
 * in its colour, with what reached the car after ABS/TC dotted beside throttle and brake; compared,
 * every lap of the set is in every chart in its own colour (`LapCompare.ts`: the shown lap solid
 * in the label colour, the others dashed), and the gap to each leads. Channels sharing a chart (`PageChart.draws`) keep a scale
 * per unit: the first unit's on the left, a second one's on the right. The Car settings chart is
 * not lines but lanes of steps (`AnalysisLapMarks.ts`); its panel carries no series, and the page
 * draws it from `settings`.
 * <p>
 * What the car itself reported (`AnalysisCar.ts`) is one line, or one per wheel in that corner's
 * colour; compared, a chart of the four wheels is a chart per wheel, so no chart carries eight lines.
 */

/** Whose a panel is: the time gained (not the driver's to remove), or a chart of the page, maybe in a group. */
export type PanelOwner =
  | { kind: 'delta' }
  | {
      kind: 'chart'
      /** The channels of the chart; the first names it. */
      draws: LapChartId[]
      group: string | null
      /** The chart's first panel (a chart of the four wheels compared is four). */
      first: boolean
      /** The last panel of its group, where the group's frame closes. */
      groupEnd: boolean
    }

export type LapCharts = {
  panels: ChartPanel[]
  /** Whose each panel is, by index. */
  owners: PanelOwner[]
  heights: number[]
  notes: (string | null)[]
  /** The Car settings chart, when it is on the page and either lap carries settings. */
  settings: CarSettingsChart | null
  /** Each group's head, drawn before the panel at `at` (folded, its charts draw no panel). */
  heads: { at: number; group: PageGroup }[]
}

/** A lap of the compare set as the charts draw it: its trace, what its lines are called and their colour (`LAP_TONES`). */
export type ComparedLap = { trace: LapChannelTrace; label: string; tone: LapTone }

export const THROTTLE_APPLIED = 'throttleApplied'
export const BRAKE_APPLIED = 'brakeApplied'

/** `car` is a single reading of the car, `wheels` the four wheels in one chart, `wheel` one of them when comparing. */
const HEIGHT = { delta: 96, speed: 128, pedal: 88, steering: 96, gear: 88, car: 96, wheels: 120, wheel: 88 }
/** A chart shared by channels stands a little taller than the tallest of them alone. */
const SHARED_EXTRA = 16

/** Compared, a shared chart's channels in order: the laps wear their colours, the channels these strokes. */
const CHANNEL_STROKES: readonly SeriesStroke[] = ['solid', 'dashed', 'dotted']

/** A Car settings lane: its name over one bar, or over two (yours, then the other lap's) when compared. */
export const SETTINGS_LANE = { label: 16, bar: 16, between: 3, after: 8 }

/** How tall the Car settings chart draws: its lanes, nothing when every setting folded into its head. */
export const settingsChartHeight = (chart: CarSettingsChart, compared: boolean): number =>
  chart.lanes.length * (SETTINGS_LANE.label + SETTINGS_LANE.bar + (compared ? SETTINGS_LANE.between + SETTINGS_LANE.bar : 0) + SETTINGS_LANE.after)

/** Whether the lap recorded what reached the car (older laps, and other games, do not). */
export const hasAppliedPedals = (trace: LapChannelTrace): boolean => THROTTLE_APPLIED in trace.channels && BRAKE_APPLIED in trace.channels

/**
 * A channel sampled along the lap. Gear holds its last gear through the neutral blip of every
 * shift: the raw channel drops to 0 between gears, which no driver would read as a gear.
 */
function sampled(trace: TraceGrid, channel: string, scale: Line['scale']): ChartSample[] {
  if (!(channel in trace.channels)) return []
  const factor = scale === 'percent' ? percentScale(trace.channels[channel]) : scale
  const step = 1 / (LAP_SAMPLE_COUNT - 1)
  const samples: ChartSample[] = []
  let lastGear: number | null = null
  for (let index = 0; index < LAP_SAMPLE_COUNT; index++) {
    const x = index * step
    if (channel === 'gear') {
      // The nearest recorded gear, never a blend: halfway between 3 and the neutral blip is not 2nd.
      const gears = trace.channels.gear
      const gear = Math.round(gears[Math.min(gears.length - 1, Math.round(x / trace.positionStep))])
      if (gear > 0 || lastGear === null) lastGear = gear
      samples.push({ x, y: lastGear })
      continue
    }
    const raw = traceValueAt(trace, channel, x)
    if (raw !== null) samples.push({ x, y: raw * factor })
  }
  return samples
}

/** A line to draw: `scale` turns the channel into the chart's unit, `percent` whichever way the car reports a share. */
type Line = { channel: string; scale: number | 'percent'; name: string; stroke: SeriesStroke; fill?: boolean; interpolation?: ChartInterpolation; tone?: SeriesTone }

/** A line off a grid, in its own colour or its channel's; no samples when the lap has no such grid (the car's, on an older lap) or channel. */
function series(trace: TraceGrid | null, line: Line, role: ChartSeriesRole): ChartSeries {
  return {
    name: line.name,
    samples: trace ? sampled(trace, line.channel, line.scale) : [],
    interpolation: line.interpolation ?? 'Linear',
    role,
    fillArea: line.fill === true,
    tone: line.tone ?? channelTone(line.channel),
    stroke: line.stroke,
  }
}

const SPEED: Line = { channel: 'speedKph', scale: 1, name: 'Speed', stroke: 'solid' }
const THROTTLE: Line = { channel: 'throttle', scale: 100, name: 'Throttle', stroke: 'solid' }
const BRAKE: Line = { channel: 'brake', scale: 100, name: 'Brake', stroke: 'solid', fill: true }
const THROTTLE_GOT: Line = { channel: THROTTLE_APPLIED, scale: 100, name: 'Throttle the car got', stroke: 'dotted' }
const BRAKE_GOT: Line = { channel: BRAKE_APPLIED, scale: 100, name: 'Brake the car got', stroke: 'dotted' }
const STEERING: Line = { channel: 'steering', scale: 100, name: 'Steering', stroke: 'solid' }
const GEAR: Line = { channel: 'gear', scale: 1, name: 'Gear', stroke: 'solid', interpolation: 'Stepped' }

const RPM: Line = { channel: 'rpm', scale: 1, name: 'RPM', stroke: 'solid' }
const FUEL: Line = { channel: 'fuel', scale: 1, name: 'Fuel', stroke: 'solid' }
const VIRTUAL_ENERGY: Line = { channel: 'virtualEnergy', scale: 'percent', name: 'Virtual energy', stroke: 'solid' }
const BATTERY: Line = { channel: 'battery', scale: 'percent', name: 'Battery', stroke: 'solid' }

/**
 * The channels that draw as a line, so they can share a chart: the line, whether it is the car's
 * own reading (its grid) or the driving's, what the car got (dotted) beside it, and its height alone.
 */
const LINE_CHANNELS: Partial<Record<LapChartId, { line: Line; car: boolean; got: Line | null; height: number }>> = {
  speed: { line: SPEED, car: false, got: null, height: HEIGHT.speed },
  throttle: { line: THROTTLE, car: false, got: THROTTLE_GOT, height: HEIGHT.pedal },
  brake: { line: BRAKE, car: false, got: BRAKE_GOT, height: HEIGHT.pedal },
  steering: { line: STEERING, car: false, got: null, height: HEIGHT.steering },
  gear: { line: GEAR, car: false, got: null, height: HEIGHT.gear },
  rpm: { line: RPM, car: true, got: null, height: HEIGHT.car },
  fuel: { line: FUEL, car: true, got: null, height: HEIGHT.car },
}

type WheelChartId = 'tyreTemp' | 'tyrePressure' | 'tyreWear' | 'brakeTemp' | 'rideHeight' | 'suspension' | 'wheelLoad' | 'wheelSlip'

/** A chart of the four wheels: the channel each corner's name goes behind, and what turns it into the unit. */
const WHEEL_CHARTS: Record<WheelChartId, { channel: string; unit: string; scale: number }> = {
  // Which temperature is the layout's choice (`tyreBand`): the channel named here is completed from it.
  tyreTemp: { channel: 'tyreTemp', unit: '°C', scale: 1 },
  tyrePressure: { channel: 'tyrePressure', unit: 'kPa', scale: 1 },
  // The game reports wear as the tread that is left.
  tyreWear: { channel: 'tyreWear', unit: '% tread', scale: 1 },
  brakeTemp: { channel: 'brakeTemp', unit: '°C', scale: 1 },
  rideHeight: { channel: 'rideHeight', unit: 'mm', scale: 1000 },
  suspension: { channel: 'suspension', unit: 'mm', scale: 1000 },
  wheelLoad: { channel: 'wheelLoad', unit: 'kN', scale: 0.001 },
  wheelSlip: { channel: WHEEL_SLIP, unit: 'm/s', scale: 1 },
}

const isWheelChart = (id: LapChartId): id is WheelChartId => id in WHEEL_CHARTS

// One channel that is there whenever the lap recorded what the chart draws.
const CAR_CHART_CHANNELS: Partial<Record<LapChartId, readonly string[]>> = {
  rpm: ['rpm'],
  fuel: ['fuel'],
  energy: ['virtualEnergy', 'battery'],
  tyreTemp: ['tyreTempMiddleFL'],
  tyrePressure: ['tyrePressureFL'],
  tyreWear: ['tyreWearFL'],
  brakeTemp: ['brakeTempFL'],
  rideHeight: ['rideHeightFL'],
  suspension: ['suspensionFL'],
  wheelLoad: ['wheelLoadFL'],
  wheelSlip: ['slipLongFL'],
}

/** Whether the lap recorded what a chart draws: an older lap, or another game, lacks some of the car's readings. */
export function chartRecorded(id: LapChartId, trace: LapChannelTrace): boolean {
  const channels = CAR_CHART_CHANNELS[id]
  if (!channels) return true
  const car = trace.car
  return car !== null && channels.some((channel) => channel in car.channels)
}

const NOT_RECORDED = 'ABS & TC not recorded for this lap'

/** A unit as the chart's head states it; the gear has none. */
const unitLabel = (unit: string | null): string | null => (unit === null || unit === 'gear' ? null : unit)

type Built = { panel: ChartPanel; height: number; note: string | null }

export function buildLapCharts(layout: LapLayout, lap: ComparedLap, compared: readonly ComparedLap[]): LapCharts {
  const out: LapCharts = { panels: [], owners: [], heights: [], notes: [], settings: null, heads: [] }
  const comparing = compared.length > 0
  const carOf = (trace: LapChannelTrace): TraceGrid | null => (trace.car ? withWheelSlip(trace.car) : null)
  const nonEmpty = (line: ChartSeries) => line.samples.length > 0

  /**
   * One line of every lap of the set, named after its lap: the shown lap solid in the label colour,
   * the others dashed in theirs. A chart of the four wheels is a chart per wheel when comparing, so
   * a corner's colour never has to name a lap.
   */
  const setLines = (car: boolean, line: Line): ChartSeries[] =>
    [
      series(car ? carOf(lap.trace) : lap.trace, { ...line, name: lap.label, tone: 'neutral' }, 'Current'),
      ...compared.map((other) =>
        series(car ? carOf(other.trace) : other.trace, { ...line, name: other.label, tone: other.tone, stroke: 'dashed', fill: false }, 'Comparison'),
      ),
    ].filter(nonEmpty)
  /** A lap alone: its lines in their channels' colours. A channel the lap never recorded (what the car got, on an older lap) draws no line. */
  const ownLines = (car: boolean, lines: readonly Line[]): ChartSeries[] => lines.map((line) => series(car ? carOf(lap.trace) : lap.trace, line, 'Current')).filter(nonEmpty)

  if (comparing) {
    // As a lap time's gap reads, like the corners on the map: + where the shown lap is behind.
    const gaps = compared.flatMap((other): ChartSeries[] => {
      const gained = timeGained(lap.trace, other.trace)
      if (!gained) return []
      return [{ name: other.label, samples: gained.map((sample) => ({ x: sample.x, y: -sample.y })), interpolation: 'Linear', role: 'Comparison', fillArea: false, tone: other.tone, stroke: 'solid' }]
    })
    if (gaps.length > 0) {
      out.panels.push({ title: compared.length === 1 ? `Gap to ${compared[0].label}` : 'Gap', unit: 's', series: gaps })
      out.owners.push({ kind: 'delta' })
      out.heights.push(HEIGHT.delta)
      out.notes.push(null)
    }
  }

  // What the car got only beside a lap alone: compared, the chart is about the laps.
  const applied = layout.applied && !comparing
  const appliedNote = (draws: readonly LapChartId[]) => (applied && draws.some((id) => LINE_CHANNELS[id]?.got) && !hasAppliedPedals(lap.trace) ? NOT_RECORDED : null)

  /** A chart of one channel. */
  const alone = (id: LapChartId): Built[] => {
    const lineChannel = LINE_CHANNELS[id]
    if (lineChannel) {
      const { line, car, got } = lineChannel
      const unit = unitLabel(channelUnit(id))
      const drawn = comparing ? setLines(car, line) : ownLines(car, applied && got ? [line, got] : [line])
      return [{ panel: { title: LAP_CHART_TITLES[id], unit, series: drawn }, height: lineChannel.height, note: appliedNote([id]) }]
    }
    switch (id) {
      case 'settings': {
        // Older laps carry no settings: no chart rather than an empty one. Compared, the lanes set
        // the shown lap beside the next lap of the set.
        const next = compared[0] ?? null
        const settings = carSettingsChart(lap.trace, next?.trace ?? null)
        if (settings === null) return []
        out.settings = settings
        const same = settings.same ? `${next ? 'Same on both laps' : 'Same all lap'}: ${settings.same}` : null
        return [{ panel: { title: 'Car settings', unit: null, series: [] }, height: settingsChartHeight(settings, next !== null), note: same }]
      }
      case 'energy': {
        // Two shares of different things: a chart each, for whichever the car has.
        const shares = [VIRTUAL_ENERGY, BATTERY].map((share) => ({ title: share.name, series: comparing ? setLines(true, share) : ownLines(true, [share]) })).filter((share) => share.series.length > 0)
        if (shares.length === 0) return [{ panel: { title: LAP_CHART_TITLES.energy, unit: '%', series: [] }, height: HEIGHT.car, note: null }]
        return shares.map((share) => ({ panel: { title: share.title, unit: '%', series: share.series }, height: HEIGHT.car, note: null }))
      }
    }
    if (!isWheelChart(id)) return []
    const spec = WHEEL_CHARTS[id]
    const channel = id === 'tyreTemp' ? spec.channel + layout.tyreBand : spec.channel
    const title = id === 'tyreTemp' ? `${LAP_CHART_TITLES.tyreTemp} · ${layout.tyreBand.toLowerCase()}` : LAP_CHART_TITLES[id]
    const wheel = (corner: Corner): Line => ({ channel: channel + corner, scale: spec.scale, name: corner, stroke: 'solid', tone: CORNER_TONES[corner] })
    if (comparing) {
      return CORNERS.map((corner) => ({ panel: { title: `${title} · ${CORNER_NAMES[corner].toLowerCase()}`, unit: spec.unit, series: setLines(true, wheel(corner)) }, height: HEIGHT.wheel, note: null }))
    }
    return [{ panel: { title, unit: spec.unit, series: ownLines(true, CORNERS.map(wheel)) }, height: HEIGHT.wheels, note: null }]
  }

  /**
   * A chart several line channels share, the first unit's scale on the left and a second unit's on
   * the right. A lap alone draws each channel in its own colour (a second one without a colour of
   * its own in purple); compared, every lap of the set draws each channel in the lap's colour, and
   * each channel in its own stroke (solid, dashed, dotted), which the legend shows.
   */
  const shared = (draws: readonly LapChartId[]): Built[] => {
    const tones: SeriesTone[] = []
    const legend: ChartLegendEntry[] = []
    let height = 0
    const lines = draws.flatMap((id, at) => {
      const channel = LINE_CHANNELS[id]
      if (!channel) return []
      const own = channel.line.tone ?? channelTone(channel.line.channel)
      const tone: SeriesTone = comparing ? 'neutral' : at > 0 && (own === 'neutral' || tones.includes(own)) ? 'extra' : own
      const stroke: SeriesStroke = comparing ? CHANNEL_STROKES[at % CHANNEL_STROKES.length] : 'solid'
      tones.push(tone)
      height = Math.max(height, channel.height)
      const drawn = comparing
        ? setLines(channel.car, { ...channel.line, fill: false }).map((line) => ({ ...line, name: `${channel.line.name} · ${line.name}`, stroke }))
        : ownLines(channel.car, applied && channel.got ? [{ ...channel.line, tone }, { ...channel.got, tone }] : [{ ...channel.line, tone }])
      legend.push({ name: LAP_CHART_TITLES[id], tone, stroke, grab: id })
      return [{ unit: channelUnit(id), drawn }]
    })
    // The scales go by what this lap drew: a channel it did not record (an older lap) takes no side.
    const recorded = lines.filter((line) => line.drawn.length > 0)
    const firstUnit = recorded[0]?.unit ?? lines[0]?.unit ?? null
    const secondUnit = recorded.find((line) => line.unit !== firstUnit)?.unit ?? null
    if (applied && draws.some((id) => LINE_CHANNELS[id]?.got) && hasAppliedPedals(lap.trace)) legend.push({ name: 'What the car got', tone: 'neutral', stroke: 'dotted' })
    const panel: ChartPanel = {
      title: chartTitle(draws),
      unit: unitLabel(firstUnit),
      series: lines.flatMap((line) => (line.unit === firstUnit ? line.drawn : line.drawn.map((drawn): ChartSeries => ({ ...drawn, axis: 'second' })))),
      legend,
      ...(secondUnit !== null ? { second: { unit: unitLabel(secondUnit) } } : {}),
    }
    return [{ panel, height: height + SHARED_EXTRA, note: appliedNote(draws) }]
  }

  const place = (item: PageChart, group: string | null) => {
    const built = item.draws.length > 1 ? shared(item.draws) : alone(item.draws[0])
    built.forEach(({ panel, height, note }, at) => {
      out.panels.push(panel)
      out.owners.push({ kind: 'chart', draws: item.draws, group, first: at === 0, groupEnd: false })
      // A chart the driver sized keeps its height, on every panel it draws.
      out.heights.push(item.height ?? height)
      out.notes.push(note)
    })
  }

  for (const item of layout.items) {
    if (item.kind === 'chart') {
      place(item, null)
      continue
    }
    out.heads.push({ at: out.panels.length, group: item })
    if (item.folded) continue
    for (const inGroup of item.charts) place(inGroup, item.id)
    const last = out.owners[out.owners.length - 1]
    if (last?.kind === 'chart' && last.group === item.id) out.owners[out.owners.length - 1] = { ...last, groupEnd: true }
  }

  return out
}

/** How close a turn's apex follows the one before for both to read as one place, "T1–2": a chicane. */
export const TURN_GROUP_METERS = 100

/**
 * The corners of a lap, labelled by turn. With the track's real turns (`trackTurns`) they are
 * those, numbered as the track numbers them, a chicane's turns as one ("T1–2"); without, they are
 * where the speed bottoms out after a real drop, numbered from the line.
 */
export function lapCorners(trace: LapChannelTrace, turns: readonly TrackTurn[] | null, samples: number = 600): ChartMark[] {
  return turns ? realTurns(turns, trace.trackLengthMeters) : slowestPoints(trace, samples)
}

function realTurns(turns: readonly TrackTurn[], length: number | null): ChartMark[] {
  const near = length && length > 0 ? TURN_GROUP_METERS / length : 0.015
  const groups: TrackTurn[][] = []
  for (const turn of turns) {
    const group = groups[groups.length - 1]
    const previous = group?.[group.length - 1]
    // A turn placed before the one it follows is a slip in the data: there is no telling where it is.
    if (previous && turn.at < previous.at) continue
    if (previous && turn.at - previous.at <= near) group.push(turn)
    else groups.push([turn])
  }
  return groups.map((group) => {
    const first = group[0].number
    const last = group[group.length - 1].number
    return {
      position: group.reduce((sum, turn) => sum + turn.at, 0) / group.length,
      label: first === last ? `T${first}` : `T${first}–${last}`,
    }
  })
}

/** Where the speed bottoms out by at least this much, without the track's real turns, is a corner. */
export const CORNER_DROP_KPH = 25

function slowestPoints(trace: LapChannelTrace, samples: number): ChartMark[] {
  if (!('speedKph' in trace.channels)) return []
  const speed: number[] = []
  for (let index = 0; index < samples; index++) speed.push(traceValueAt(trace, 'speedKph', index / (samples - 1)) ?? 0)

  // A few points either side smooth out the noise of a kerb or a lift.
  const smooth = speed.map((_, index) => {
    const from = Math.max(0, index - 3)
    const window = speed.slice(from, index + 4)
    return window.reduce((sum, value) => sum + value, 0) / window.length
  })

  // A corner is the slowest point within ~120 m either side; on an unknown length, 2 % of the lap.
  const length = trace.trackLengthMeters
  const reach = Math.max(2, Math.round(length && length > 0 ? (120 / length) * samples : samples * 0.02))
  const marks: ChartMark[] = []
  let last = -Infinity
  for (let index = reach; index < samples - reach; index++) {
    const value = smooth[index]
    let lowest = true
    for (let other = index - reach; other <= index + reach && lowest; other++) if (smooth[other] < value) lowest = false
    if (!lowest || index - last <= reach) continue
    const before = Math.max(...smooth.slice(Math.max(0, index - reach * 4), index))
    if (before - value < CORNER_DROP_KPH) continue
    marks.push({ position: index / (samples - 1), label: `T${marks.length + 1}` })
    last = index
  }
  return marks
}

/**
 * How fast this lap gains (+) or loses (−) time on the other at a place, in strengths: 0 is even,
 * 3 the fastest. The map colours its line by it while comparing.
 */
export type GainShade = -3 | -2 | -1 | 0 | 1 | 2 | 3

/** Seconds gained (or lost) per second driven at which a place turns one strength stronger; under the first it is even. */
export const GAIN_SHADE_RATES = [0.005, 0.02, 0.05] as const

/** How far either side of a place its rate is read over, as a share of the lap: enough to steady it, short of a corner. */
const GAIN_REACH = 0.01

const GAINING = [0, 1, 2, 3] as const
const LOSING = [0, -1, -2, -3] as const

/** A corner's share of the gap between two laps: + where this lap lost time there, − where it gained, as a lap time's gap reads. */
export type CornerGap = { label: string; position: number; seconds: number }

/** The map's comparison: a shade every evenly spaced place along the lap (`shadeAt` reads it), and each corner's gap. */
export type LapMapComparison = { shades: GainShade[]; corners: CornerGap[] }

/**
 * The shade at each sample of the time-gained line (`timeGained`, evenly spaced along `lap`): the
 * line's slope over the time `lap` took for the same stretch, so a tenth lost in a slow hairpin
 * and a tenth lost on a fast straight each weigh by how long they took.
 */
export function gainShades(lap: LapChannelTrace, gained: readonly ChartSample[]): GainShade[] {
  const reach = Math.max(1, Math.round(GAIN_REACH * (gained.length - 1)))
  return gained.map((_, index) => {
    const from = gained[Math.max(0, index - reach)]
    const to = gained[Math.min(gained.length - 1, index + reach)]
    const driven = (traceValueAt(lap, 'elapsedSeconds', to.x) ?? 0) - (traceValueAt(lap, 'elapsedSeconds', from.x) ?? 0)
    if (!(driven > 0)) return 0
    const rate = (to.y - from.y) / driven
    const size = Math.abs(rate)
    const strength = size >= GAIN_SHADE_RATES[2] ? 3 : size >= GAIN_SHADE_RATES[1] ? 2 : size >= GAIN_SHADE_RATES[0] ? 1 : 0
    return (rate > 0 ? GAINING : LOSING)[strength]
  })
}

/**
 * Each corner's gap: what the time-gained line did over the corner's stretch, which runs from
 * halfway after the previous corner to halfway before the next (the first from the line, the last
 * to it), so the stretches cover the lap and their gaps add up to the lap's.
 */
export function cornerGaps(gained: readonly ChartSample[], marks: readonly ChartMark[]): CornerGap[] {
  if (gained.length < 2) return []
  const at = (position: number): number => {
    const exact = Math.min(1, Math.max(0, position)) * (gained.length - 1)
    const index = Math.min(gained.length - 2, Math.floor(exact))
    return gained[index].y + (gained[index + 1].y - gained[index].y) * (exact - index)
  }
  const bounds = [0, ...marks.slice(1).map((mark, index) => (marks[index].position + mark.position) / 2), 1]
  return marks.map((mark, index) => ({ label: mark.label, position: mark.position, seconds: at(bounds[index]) - at(bounds[index + 1]) }))
}

/** Where `lap` gains and loses on `other` along the lap, for the map. Null when either lap has no elapsed time. */
export function lapMapComparison(lap: LapChannelTrace, other: LapChannelTrace, marks: readonly ChartMark[]): LapMapComparison | null {
  const gained = timeGained(lap, other)
  if (gained === null || gained.length < 2) return null
  return { shades: gainShades(lap, gained), corners: cornerGaps(gained, marks) }
}

/** The shade at a place along the lap (0..1): the nearest of the evenly spaced shades. */
export const shadeAt = (shades: readonly GainShade[], position: number): GainShade =>
  shades.length === 0 ? 0 : shades[Math.min(shades.length - 1, Math.max(0, Math.round(position * (shades.length - 1))))]

/** A corner's gap on the map, to the hundredth ("+0.31", "−0.08", "±0.00"), and whether this lap lost or gained there. */
export function cornerGapLabel(seconds: number): { text: string; tone: 'gain' | 'loss' | null } {
  const hundredths = Math.round(seconds * 100)
  const size = (Math.abs(hundredths) / 100).toFixed(2)
  if (hundredths > 0) return { text: `+${size}`, tone: 'loss' }
  if (hundredths < 0) return { text: `−${size}`, tone: 'gain' }
  return { text: `±${size}`, tone: null }
}

/** Which of two laps is faster, and by how much: "Quali lap 3 is faster by 0.762 s". */
export function verdict(lapLabel: string, lapSeconds: number, otherLabel: string, otherSeconds: number): { faster: string; gap: number } | null {
  const gap = Math.abs(lapSeconds - otherSeconds)
  if (gap < 0.0005) return null
  return { faster: lapSeconds < otherSeconds ? lapLabel : otherLabel, gap }
}
