/**
 * What one page of the lap detail shows, and in which order: its cards (where the time goes, the
 * track map, the car) over the charts, which run under each other. A chart draws one channel, or
 * two or more drawn together — at most two scales, one each side — and charts can sit in a named
 * group, framed together like apps in a folder. The workbook (`AnalysisWorkbook.ts`) holds a
 * layout per page, the same for every lap; the driver changes it with Display, Edit page (dragging
 * a chart, a channel or a group), each ⋯ menu and a value on the car. Pure: the view keeps it in
 * state and in browser storage (`parseLapLayout` narrows what storage hands back).
 */

/**
 * A channel the lap page can chart. `settings` is the car's in-car settings (TC, ABS, brake bias,
 * …) along the lap. The car's own readings are one line, or one per wheel.
 */
export type LapChartId =
  | 'speed'
  | 'throttle'
  | 'brake'
  | 'steering'
  | 'gear'
  | 'settings'
  | 'rpm'
  | 'fuel'
  | 'energy'
  | 'tyreTemp'
  | 'tyrePressure'
  | 'tyreWear'
  | 'brakeTemp'
  | 'rideHeight'
  | 'suspension'
  | 'wheelLoad'
  | 'wheelSlip'

/** The channels by part of the car, as the channel list shows them: each by its short name under the group's. */
export const LAP_CHART_GROUPS: readonly { title: string; charts: readonly { id: LapChartId; name: string }[] }[] = [
  {
    title: 'Driving',
    charts: [
      { id: 'speed', name: 'Speed' },
      { id: 'throttle', name: 'Throttle' },
      { id: 'brake', name: 'Brake' },
      { id: 'steering', name: 'Steering' },
      { id: 'gear', name: 'Gear' },
      { id: 'settings', name: 'Car settings' },
    ],
  },
  {
    title: 'Engine & fuel',
    charts: [
      { id: 'rpm', name: 'RPM' },
      { id: 'fuel', name: 'Fuel' },
      { id: 'energy', name: 'Battery & energy' },
    ],
  },
  {
    title: 'Tyres',
    charts: [
      { id: 'tyreTemp', name: 'Temperature' },
      { id: 'tyrePressure', name: 'Pressure' },
      { id: 'tyreWear', name: 'Wear' },
    ],
  },
  { title: 'Brakes', charts: [{ id: 'brakeTemp', name: 'Temperature' }] },
  {
    title: 'Chassis',
    charts: [
      { id: 'rideHeight', name: 'Ride height' },
      { id: 'suspension', name: 'Suspension travel' },
      { id: 'wheelLoad', name: 'Wheel load' },
    ],
  },
  { title: 'Grip', charts: [{ id: 'wheelSlip', name: 'Wheel slip' }] },
]

export const LAP_CHART_IDS: readonly LapChartId[] = LAP_CHART_GROUPS.flatMap((group) => group.charts.map((chart) => chart.id))

export const LAP_CHART_TITLES: Record<LapChartId, string> = {
  speed: 'Speed',
  throttle: 'Throttle',
  brake: 'Brake',
  steering: 'Steering',
  gear: 'Gear',
  settings: 'Car settings',
  rpm: 'RPM',
  fuel: 'Fuel',
  energy: 'Battery & energy',
  tyreTemp: 'Tyre temperature',
  tyrePressure: 'Tyre pressure',
  tyreWear: 'Tyre wear',
  brakeTemp: 'Brake temperature',
  rideHeight: 'Ride height',
  suspension: 'Suspension travel',
  wheelLoad: 'Wheel load',
  wheelSlip: 'Wheel slip',
}

/**
 * How a channel draws: a line in a unit — it can share a chart, two units at most — or a chart of
 * its own that never shares one (the settings' lanes, the four wheels, the energy shares).
 */
type ChannelDraw = { kind: 'line'; unit: string } | { kind: 'alone'; why: string }

const line = (unit: string): ChannelDraw => ({ kind: 'line', unit })
const wheels: ChannelDraw = { kind: 'alone', why: 'draws all four wheels' }

const CHANNEL_DRAWS: Record<LapChartId, ChannelDraw> = {
  speed: line('km/h'),
  throttle: line('%'),
  brake: line('%'),
  steering: line('%'),
  gear: line('gear'),
  rpm: line('rpm'),
  fuel: line('L'),
  settings: { kind: 'alone', why: 'draws lanes, not lines' },
  energy: { kind: 'alone', why: 'draws a chart per share' },
  tyreTemp: wheels,
  tyrePressure: wheels,
  tyreWear: wheels,
  brakeTemp: wheels,
  rideHeight: wheels,
  suspension: wheels,
  wheelLoad: wheels,
  wheelSlip: wheels,
}

/** A line channel's unit (`gear` for the gear, which has none), or null for a chart that draws alone. */
export const channelUnit = (id: LapChartId): string | null => {
  const draw = CHANNEL_DRAWS[id]
  return draw.kind === 'line' ? draw.unit : null
}

/** Where on a tyre its temperature is read: across the tread, or the carcass under it. */
export const TYRE_BANDS = ['Inner', 'Middle', 'Outer', 'Core'] as const
export type TyreBand = (typeof TYRE_BANDS)[number]

/** The track map's frame: the whole track, or the stretch the charts are zoomed on, close up. */
export type MapView = 'track' | 'corner'

/** A chart on the page: the channels it draws (one, or several sharing it) and its height, null for the channel's own. */
export type PageChart = { kind: 'chart'; draws: LapChartId[]; height: number | null }

/** Charts framed together under a name, like apps in a folder; folded, only its head shows. */
export type PageGroup = { kind: 'group'; id: string; name: string; folded: boolean; charts: PageChart[] }

export type PageItem = PageChart | PageGroup

export type LapLayout = {
  /** Where the time goes against the next lap of the compare set, corner by corner. */
  corners: boolean
  map: boolean
  mapView: MapView
  /** The car at the cursor. */
  car: boolean
  /** The charts and groups, top to bottom. Every channel is on the page at most once. */
  items: PageItem[]
  /** Next to throttle and brake, what reached the car once ABS or TC cut in (dotted). */
  applied: boolean
  /** Which temperature the Tyre temperature chart draws. */
  tyreBand: TyreBand
}

export const chart = (...draws: LapChartId[]): PageChart => ({ kind: 'chart', draws, height: null })

/** Sprint's Driving page, and the layout a page added by the driver starts from. */
export const DEFAULT_LAP_LAYOUT: LapLayout = {
  corners: false,
  map: true,
  mapView: 'track',
  car: true,
  items: [chart('speed'), chart('throttle', 'brake'), chart('steering'), chart('gear'), chart('settings')],
  applied: true,
  tyreBand: 'Middle',
}

/** How short and how tall the driver can make a chart. */
export const CHART_HEIGHT = { min: 56, max: 480 } as const

export const clampHeight = (height: number): number => Math.round(Math.min(CHART_HEIGHT.max, Math.max(CHART_HEIGHT.min, height)))

/** Every chart on the page, in order, groups opened up. */
export const pageCharts = (layout: LapLayout): PageChart[] => layout.items.flatMap((item) => (item.kind === 'group' ? item.charts : [item]))

/** Every channel on the page. */
export const onPage = (layout: LapLayout): LapChartId[] => pageCharts(layout).flatMap((item) => item.draws)

/** The chart that draws `id`, and the group it sits in (null at the top). */
export function findChart(layout: LapLayout, id: LapChartId): { chart: PageChart; group: PageGroup | null } | null {
  for (const item of layout.items) {
    if (item.kind === 'chart' && item.draws.includes(id)) return { chart: item, group: null }
    if (item.kind === 'group') {
      const found = item.charts.find((candidate) => candidate.draws.includes(id))
      if (found) return { chart: found, group: item }
    }
  }
  return null
}

/** A chart's name: its channel's, or theirs joined when several share it. */
export const chartTitle = (draws: readonly LapChartId[]): string => draws.map((id, at) => (at === 0 ? LAP_CHART_TITLES[id] : lowerName(LAP_CHART_TITLES[id]))).join(' & ')

/** A title mid-sentence: lower case, but an initialism such as RPM stays as it is. */
const lowerName = (title: string): string => (/^[A-Z]{2,}\b/.test(title) ? title : title.toLowerCase())

const unitName = (unit: string): string => (unit === 'gear' ? 'gears' : unit)

/**
 * Why `adding` cannot be drawn on a chart of `target`, or null when it can: a chart that draws
 * alone shares with nothing, and a chart holds two units at most, one scale each side.
 */
export function drawCheck(target: readonly LapChartId[], adding: readonly LapChartId[]): string | null {
  const alone = [...target, ...adding].find((id) => CHANNEL_DRAWS[id].kind === 'alone')
  if (alone) {
    const draw = CHANNEL_DRAWS[alone]
    return `${LAP_CHART_TITLES[alone]} ${draw.kind === 'alone' ? draw.why : ''} — it can't share a chart`
  }
  const units = (ids: readonly LapChartId[]) => [...new Set(ids.map((id) => channelUnit(id) ?? id))]
  const all = units([...target, ...adding])
  if (all.length <= 2) return null
  const theirs = units(target)
  return theirs.length >= 2
    ? `Already ${theirs.map(unitName).join(' and ')} — a third unit can't share this chart`
    : `${all.map(unitName).join(', ')}: a chart shares two units at most`
}

/** What is being dragged: a whole chart (named by a channel it draws), one channel, or a group. */
export type Grab = { kind: 'chart'; chart: LapChartId } | { kind: 'channel'; id: LapChartId } | { kind: 'group'; group: string }

/** Something on the page a drop lands next to: the chart drawing a channel, or a group. */
export type Anchor = { chart: LapChartId } | { group: string }

/**
 * Where a drag lands: drawn on a chart (`on`), grouped with it (`group`), into a group at its
 * end (`into`), before or after a chart or group, at the end of the page, or off it.
 */
export type Drop =
  | { kind: 'on'; chart: LapChartId }
  | { kind: 'group'; chart: LapChartId }
  | { kind: 'into'; group: string }
  | { kind: 'before' | 'after'; anchor: Anchor }
  | { kind: 'end' }
  | { kind: 'off' }

/** The channels a grab carries, for drawing on a chart; a group carries none it could draw. */
export function grabbedChannels(layout: LapLayout, grab: Grab): LapChartId[] {
  if (grab.kind === 'channel') return [grab.id]
  if (grab.kind === 'chart') return findChart(layout, grab.chart)?.chart.draws ?? []
  return []
}

/** The channel a drop is about, when it is about a chart. */
const dropChart = (drop: Drop): LapChartId | null =>
  drop.kind === 'on' || drop.kind === 'group' ? drop.chart : (drop.kind === 'before' || drop.kind === 'after') && 'chart' in drop.anchor ? drop.anchor.chart : null

/** Whether the grab is the very thing the drop points at (a chart onto itself), which changes nothing. */
function ontoItself(layout: LapLayout, grab: Grab, drop: Drop): boolean {
  const target = dropChart(drop)
  if (grab.kind === 'group') {
    const anchorGroup = (drop.kind === 'before' || drop.kind === 'after') && 'group' in drop.anchor ? drop.anchor.group : drop.kind === 'into' ? drop.group : null
    return anchorGroup === grab.group || (target !== null && findChart(layout, target)?.group?.id === grab.group)
  }
  if (target === null) return false
  const carried = grab.kind === 'chart' ? grabbedChannels(layout, grab) : [grab.id]
  if (carried.includes(target)) return true
  // A channel dropped on the chart it already sits in.
  return grab.kind === 'channel' && drop.kind === 'on' && findChart(layout, target)?.chart.draws.includes(grab.id) === true
}

/** Why a drop cannot land, or null when it can. A drop onto itself is not refused: it simply changes nothing. */
export function dropCheck(layout: LapLayout, grab: Grab, drop: Drop): string | null {
  if (ontoItself(layout, grab, drop)) return null
  if (grab.kind === 'group') {
    if (drop.kind === 'on' || drop.kind === 'group' || drop.kind === 'into') return 'A group can’t go inside a chart or another group'
    return null
  }
  if (drop.kind === 'on') {
    const target = findChart(layout, drop.chart)
    return target ? drawCheck(target.chart.draws, grabbedChannels(layout, grab)) : null
  }
  return null
}

/**
 * The layout without what `grab` carries, and what it carried; a channel not on the page comes as a
 * new chart. A group it empties stays, to anchor the landing; `applyDrop` tidies it away after.
 */
function take(layout: LapLayout, grab: Grab): { rest: LapLayout; carried: PageItem } | null {
  if (grab.kind === 'group') {
    const group = layout.items.find((item): item is PageGroup => item.kind === 'group' && item.id === grab.group)
    return group ? { rest: { ...layout, items: layout.items.filter((item) => item !== group) }, carried: group } : null
  }
  if (grab.kind === 'channel' && !onPage(layout).includes(grab.id)) return { rest: layout, carried: chart(grab.id) }
  const found = findChart(layout, grab.kind === 'chart' ? grab.chart : grab.id)
  if (!found) return null
  const carried = grab.kind === 'chart' ? found.chart : chart(grab.id)
  const left: PageChart | null = grab.kind === 'chart' ? null : { ...found.chart, draws: found.chart.draws.filter((id) => id !== grab.id) }
  const swap = (charts: readonly PageChart[]): PageChart[] => charts.flatMap((candidate) => (candidate === found.chart ? (left && left.draws.length > 0 ? [left] : []) : [candidate]))
  const items = layout.items.flatMap((item): PageItem[] => {
    if (item.kind === 'chart') return swap([item])
    return [{ ...item, charts: swap(item.charts) }]
  })
  return { rest: { ...layout, items }, carried }
}

/** No empty group stays on the page. */
const tidy = (layout: LapLayout): LapLayout => ({ ...layout, items: layout.items.filter((item) => item.kind === 'chart' || item.charts.length > 0) })

/** A name for a new group that no other group has: "Speed & fuel", or numbered when it is taken. */
function groupName(layout: LapLayout, base: string): string {
  const taken = new Set(layout.items.flatMap((item) => (item.kind === 'group' ? [item.name] : [])))
  if (!taken.has(base)) return base
  let number = 2
  while (taken.has(`${base} ${number}`)) number++
  return `${base} ${number}`
}

function newGroupId(layout: LapLayout): string {
  const numbers = layout.items.flatMap((item) => (item.kind === 'group' ? [Number(item.id.replace(/^g/, '')) || 0] : []))
  return `g${Math.max(0, ...numbers) + 1}`
}

/** `charts` with `add` put before or after the chart drawing `anchor`. */
const insertBy = (charts: readonly PageChart[], anchor: LapChartId, add: PageChart, after: boolean): PageChart[] =>
  charts.flatMap((candidate) => (candidate.draws.includes(anchor) ? (after ? [candidate, add] : [add, candidate]) : [candidate]))

/** Lands `grab` at `drop`. A drop that is refused (`dropCheck`) or lands on itself leaves the layout as it was. */
export function applyDrop(layout: LapLayout, grab: Grab, drop: Drop): LapLayout {
  if (ontoItself(layout, grab, drop) || dropCheck(layout, grab, drop) !== null) return layout
  const taken = take(layout, grab)
  if (!taken) return layout
  return tidy(land(taken.rest, taken.carried, drop))
}

/** `carried` put before or after the top-level item at `at` (at the end when there is none). */
function beside(rest: LapLayout, at: number, carried: PageItem, after: boolean): LapLayout {
  if (at < 0) return { ...rest, items: [...rest.items, carried] }
  const index = after ? at + 1 : at
  return { ...rest, items: [...rest.items.slice(0, index), carried, ...rest.items.slice(index)] }
}

/** `carried`, already taken out of `rest`, landed at `drop`. */
function land(rest: LapLayout, carried: PageItem, drop: Drop): LapLayout {
  if (drop.kind === 'off') return rest
  if (drop.kind === 'end') return { ...rest, items: [...rest.items, carried] }
  const groupAt = (id: string) => rest.items.findIndex((item) => item.kind === 'group' && item.id === id)

  // A group only moves between the top-level items: next to a chart inside a group means next to that group.
  if (carried.kind === 'group') {
    if (drop.kind !== 'before' && drop.kind !== 'after') return rest
    const anchor = drop.anchor
    const inGroup = 'chart' in anchor ? findChart(rest, anchor.chart)?.group?.id : anchor.group
    const at = inGroup !== undefined ? groupAt(inGroup) : rest.items.findIndex((item) => item.kind === 'chart' && 'chart' in anchor && item.draws.includes(anchor.chart))
    return beside(rest, at, carried, drop.kind === 'after')
  }

  const map = (fn: (charts: readonly PageChart[], group: PageGroup | null) => PageChart[] | null): LapLayout => ({
    ...rest,
    items: rest.items.flatMap((item): PageItem[] => (item.kind === 'group' ? [{ ...item, charts: fn(item.charts, item) ?? item.charts }] : (fn([item], null) ?? [item]))),
  })

  switch (drop.kind) {
    case 'into':
      return { ...rest, items: rest.items.map((item) => (item.kind === 'group' && item.id === drop.group ? { ...item, folded: false, charts: [...item.charts, carried] } : item)) }
    case 'on':
      return map((charts) => charts.map((candidate) => (candidate.draws.includes(drop.chart) ? { ...candidate, draws: [...candidate.draws, ...carried.draws] } : candidate)))
    case 'before':
    case 'after': {
      const anchor = drop.anchor
      if ('group' in anchor) return beside(rest, groupAt(anchor.group), carried, drop.kind === 'after')
      return map((charts) => (charts.some((candidate) => candidate.draws.includes(anchor.chart)) ? insertBy(charts, anchor.chart, carried, drop.kind === 'after') : null))
    }
    case 'group': {
      const target = findChart(rest, drop.chart)
      if (!target) return rest
      // Into a group already: it joins that group, under the chart it was dropped on.
      if (target.group) return map((charts, group) => (group?.id === target.group?.id ? insertBy(charts, drop.chart, carried, true) : null))
      // Named and numbered against the groups that stay, not one this drop just emptied.
      const settled = tidy(rest)
      const group: PageGroup = {
        kind: 'group',
        id: newGroupId(settled),
        name: groupName(settled, `${chartTitle(target.chart.draws)} & ${lowerName(chartTitle(carried.draws))}`),
        folded: false,
        charts: [target.chart, carried],
      }
      return { ...rest, items: rest.items.map((item) => (item === target.chart ? group : item)) }
    }
  }
}

/** Onto the page as a chart of its own (at the end), or off it: a click in the channel list, a value on the car. */
export const toggleChannel = (layout: LapLayout, id: LapChartId): LapLayout =>
  onPage(layout).includes(id) ? applyDrop(layout, { kind: 'channel', id }, { kind: 'off' }) : { ...layout, items: [...layout.items, chart(id)] }

/** A whole chart off the page. */
export const removeChart = (layout: LapLayout, id: LapChartId): LapLayout => applyDrop(layout, { kind: 'chart', chart: id }, { kind: 'off' })

/** A channel out of a chart it shares, as a chart of its own right under it. */
export function splitChannel(layout: LapLayout, id: LapChartId): LapLayout {
  const found = findChart(layout, id)
  const stays = found?.chart.draws.find((other) => other !== id)
  return stays ? applyDrop(layout, { kind: 'channel', id }, { kind: 'after', anchor: { chart: stays } }) : layout
}

/** The chart right above the one drawing `id`, in the same group or at the top. */
export function chartAbove(layout: LapLayout, id: LapChartId): PageChart | null {
  const found = findChart(layout, id)
  if (!found) return null
  const charts = found.group ? found.group.charts : layout.items.map((item) => (item.kind === 'chart' ? item : null))
  const at = charts.indexOf(found.chart)
  return at > 0 ? charts[at - 1] : null
}

/** Moves the chart drawing `id` one place up (-1) or down (1) among its neighbours; at either end it stays. */
export function moveChart(layout: LapLayout, id: LapChartId, direction: -1 | 1): LapLayout {
  const found = findChart(layout, id)
  if (!found) return layout
  const swap = <T,>(list: readonly T[], item: T): T[] | null => {
    const from = list.indexOf(item)
    const to = from + direction
    if (from < 0 || to < 0 || to >= list.length) return null
    const next = [...list]
    next[from] = next[to]
    next[to] = item
    return next
  }
  if (found.group) {
    const group = found.group
    const charts = swap(group.charts, found.chart)
    return charts ? { ...layout, items: layout.items.map((item) => (item === group ? { ...group, charts } : item)) } : layout
  }
  const items = swap(layout.items, found.chart)
  return items ? { ...layout, items } : layout
}

/** Moves a group one place up (-1) or down (1) among the page's items. */
export function moveGroup(layout: LapLayout, id: string, direction: -1 | 1): LapLayout {
  const from = layout.items.findIndex((item) => item.kind === 'group' && item.id === id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= layout.items.length) return layout
  const items = [...layout.items]
  ;[items[from], items[to]] = [items[to], items[from]]
  return { ...layout, items }
}

const updateGroup = (layout: LapLayout, id: string, change: (group: PageGroup) => PageItem[]): LapLayout => ({
  ...layout,
  items: layout.items.flatMap((item) => (item.kind === 'group' && item.id === id ? change(item) : [item])),
})

/** Renames a group; a blank name keeps the old one. */
export const renameGroup = (layout: LapLayout, id: string, name: string): LapLayout =>
  updateGroup(layout, id, (group) => [{ ...group, name: name.trim().length > 0 ? name.trim() : group.name }])

export const foldGroup = (layout: LapLayout, id: string, folded: boolean): LapLayout => updateGroup(layout, id, (group) => [{ ...group, folded }])

/** The group's charts back on the page where it was, without the frame. */
export const ungroup = (layout: LapLayout, id: string): LapLayout => updateGroup(layout, id, (group) => group.charts)

/** The group and its charts off the page. */
export const removeGroup = (layout: LapLayout, id: string): LapLayout => updateGroup(layout, id, () => [])

/** Sets the height of the chart drawing `id`; null goes back to the channel's own. */
export function setChartHeight(layout: LapLayout, id: LapChartId, height: number | null): LapLayout {
  const found = findChart(layout, id)
  if (!found) return layout
  const next: PageChart = { ...found.chart, height: height === null ? null : clampHeight(height) }
  const swap = (candidate: PageChart): PageChart => (candidate === found.chart ? next : candidate)
  return { ...layout, items: layout.items.map((item) => (item.kind === 'group' ? { ...item, charts: item.charts.map(swap) } : swap(item))) }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
export const isChartId = (value: unknown): value is LapChartId => LAP_CHART_IDS.some((id) => id === value)
const isTyreBand = (value: unknown): value is TyreBand => TYRE_BANDS.some((band) => band === value)

// The channels a layout stored before it recorded which it had seen knew about.
const FIRST_CHARTS: readonly string[] = ['speed', 'pedals', 'steering', 'gear']

/**
 * A layout as storage keeps it: with the channels it knew about, so one that starts on the page
 * and was added in a later version joins it once (at the end) while one the driver removed stays
 * removed. The car's channels start off the page: nobody is handed sixteen charts.
 */
export const storedLapLayout = (layout: LapLayout): LapLayout & { seen: readonly LapChartId[] } => ({ ...layout, seen: LAP_CHART_IDS })

/** A stored chart, its channels narrowed to those not yet on the page; null when none is left. */
function parseChart(value: unknown, used: Set<LapChartId>): PageChart | null {
  if (!isRecord(value) || !Array.isArray(value.draws)) return null
  const draws = value.draws.filter(isChartId).filter((id) => !used.has(id))
  // Two that cannot share a chart (stored by hand, or rules changed): only the first keeps it.
  const kept = draws.reduce<LapChartId[]>((sharing, id) => (sharing.length === 0 || drawCheck(sharing, [id]) === null ? [...sharing, id] : sharing), [])
  if (kept.length === 0) return null
  kept.forEach((id) => used.add(id))
  return { kind: 'chart', draws: kept, height: typeof value.height === 'number' && Number.isFinite(value.height) ? clampHeight(value.height) : null }
}

/**
 * The items of a layout stored before charts could share and group: a list of charts, where
 * `pedals` was throttle and brake, together or (`pedalsSeparate`) as two.
 */
function olderItems(charts: readonly unknown[], pedalsSeparate: boolean): PageItem[] {
  return charts.flatMap((id): PageItem[] => {
    if (id === 'pedals') return pedalsSeparate ? [chart('throttle'), chart('brake')] : [chart('throttle', 'brake')]
    return isChartId(id) ? [chart(id)] : []
  })
}

/** A stored layout, or `initial` (the page's own, Sprint's) when storage holds nothing usable. */
export function parseLapLayout(value: unknown, initial: LapLayout = DEFAULT_LAP_LAYOUT): LapLayout {
  if (!isRecord(value)) return initial
  const record = value
  const used = new Set<LapChartId>()
  const stored: unknown[] = Array.isArray(record.items) ? record.items : olderItems(Array.isArray(record.charts) ? record.charts : [], record.pedalsSeparate === true)
  const fromStorage = Array.isArray(record.items) || Array.isArray(record.charts)
  const items = (fromStorage ? stored : initial.items).flatMap((item): PageItem[] => {
    if (isRecord(item) && item.kind === 'group') {
      const charts = (Array.isArray(item.charts) ? item.charts : []).flatMap((entry) => parseChart(entry, used) ?? [])
      if (charts.length === 0) return []
      return [
        {
          kind: 'group',
          id: typeof item.id === 'string' && item.id.length > 0 ? item.id : `g${used.size}`,
          name: typeof item.name === 'string' && item.name.trim().length > 0 ? item.name.trim() : 'Group',
          folded: item.folded === true,
          charts,
        },
      ]
    }
    const parsed = parseChart(item, used)
    return parsed ? [parsed] : []
  })
  // Seen before the split, the pedals stand for throttle and brake.
  const seen = (Array.isArray(record.seen) ? record.seen : FIRST_CHARTS).flatMap((id) => (id === 'pedals' ? ['throttle', 'brake'] : [id])).filter(isChartId)
  const added = initial.items.flatMap((item): PageItem[] => {
    if (item.kind !== 'chart') return []
    const draws = item.draws.filter((id) => !seen.includes(id) && !used.has(id))
    return draws.length > 0 ? [chart(...draws)] : []
  })
  const groups = new Set<string>()
  return {
    corners: typeof record.corners === 'boolean' ? record.corners : initial.corners,
    map: typeof record.map === 'boolean' ? record.map : initial.map,
    mapView: record.mapView === 'corner' ? 'corner' : 'track',
    car: typeof record.car === 'boolean' ? record.car : initial.car,
    // Group ids stay unique, whatever storage held.
    items: [...items, ...added].map((item) => {
      if (item.kind !== 'group') return item
      let id = item.id
      for (let number = 2; groups.has(id); number++) id = `${item.id}-${number}`
      groups.add(id)
      return id === item.id ? item : { ...item, id }
    }),
    applied: typeof record.applied === 'boolean' ? record.applied : initial.applied,
    tyreBand: isTyreBand(record.tyreBand) ? record.tyreBand : initial.tyreBand,
  }
}
