import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DashColoursContext } from '@sprint/dashboard'
import { Ban, Check, ChevronDown, Crosshair, GitCompareArrows, Layers, Maximize2, MoreHorizontal, Plus, X } from 'lucide-react'
import type { SprintCommand } from '../bridge'
import { tyreHeat } from '../colours'
import { SCHEMATIC_WHEELS, SchematicCar, type Wheel } from '../pitwall/tiles/SchematicCar'
import { CORNER_NAMES, carHere } from './AnalysisCar'
import type { Corner, CornerHere } from './AnalysisCar'
import { buildAddLapNote, buildDeleteLapNote, buildUpdateLapNote, formatGap, formatLapSeconds, fuelText, tyreText } from './AnalysisDomain'
import { CarName, TrackName } from './CarBadges'
import type { CorpusLap, CorpusRun, CorpusSession, LapChannelTrace, LapNote, TraceGrid } from './AnalysisDomain'
import { LapTraceChartStack, LineKey } from './AnalysisChart'
import type { ChartMark, PanelExtras } from './AnalysisChart'
import { buildLapCharts, chartRecorded, cornerGapLabel, lapCorners, lapMapComparison, shadeAt, verdict } from './AnalysisLapCharts'
import type { GainShade, LapMapComparison, PanelOwner } from './AnalysisLapCharts'
import { ChannelList, DragGhost, Grip, GroupHead, HeightHandle, useArrange } from './AnalysisLapArrange'
import type { Arrange } from './AnalysisLapArrange'
import {
  LAP_CHART_TITLES,
  TYRE_BANDS,
  applyDrop,
  chartAbove,
  chartTitle,
  clampHeight,
  drawCheck,
  findChart,
  isChartId,
  moveChart,
  onPage,
  removeChart,
  setChartHeight,
  splitChannel,
  storedLapLayout,
  toggleChannel,
} from './AnalysisLapLayout'
import type { LapChartId, LapLayout, MapView } from './AnalysisLapLayout'
import { lapMeters, lapPins, placeLabel, settingChanges } from './AnalysisLapMarks'
import { CarSettingsLanes, NoteBubble, NoteEditor, PinRows, pinLines, pinRowsHeight, popoverLeft } from './AnalysisLapPins'
import type { PinRow } from './AnalysisLapPins'
import { LABEL_CHAR, WHOLE_LAP, isZoomed, mapFrame, uncrowded } from './AnalysisPlot'
import type { LapWindow } from './AnalysisPlot'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { FriendBadge, shortDay } from './OnTrackPages'
import { sameLap } from './OnTrackLaps'
import { useLapTrace } from './useLapTrace'
import { SkeletonChartCard } from '../shell/Skeleton'
import { trackTurns } from './trackTurns'

/**
 * Analysis's third page: one lap, on its own. Where it went on the track (the map) and the car
 * at the charts' cursor (tyres, brakes, fuel, damage) beside its channels, each chart arranged by
 * the driver (its ⋯ menu, "Add chart", a click on one of the car's values). Comparing is a choice:
 * "Compare with…" picks another lap with this car on this track — yours first, then shared ones —
 * and it joins every chart grey and dashed until "Stop comparing". Pins over the charts mark where
 * a car setting changed or a note was left (both laps' when comparing); a click on the charts
 * leaves a note there (`onNote` sends it and says whether the host took it). The charts zoom and
 * pan together over one stretch of the lap, which the map marks; it is local to the page.
 */
export function LapPage({
  lap,
  session,
  runs,
  sessionLaps,
  courseLaps,
  yourBest,
  compareWith,
  layout,
  onLayout,
  onCompare,
  onTrain,
  onNote,
  notices,
}: {
  lap: CorpusLap
  session: CorpusSession
  runs: readonly CorpusRun[]
  sessionLaps: readonly CorpusLap[]
  /** Every lap with this car on this track that has a line, fastest first: what Compare with… offers. */
  courseLaps: readonly CorpusLap[]
  yourBest: CorpusLap | null
  compareWith: CorpusLap | null
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  onCompare: (lap: CorpusLap | null) => void
  onTrain: (lap: CorpusLap) => void
  onNote: (command: SprintCommand) => Promise<boolean>
  /** The page's notices (a change not applied, a lap saved), shown under the strip. */
  notices: ReactNode
}) {
  const lapTrace = useLapTrace(lap)
  const otherTrace = useLapTrace(compareWith)
  const [cursor, setCursor] = useState<number | null>(null)
  const others = courseLaps.filter((candidate) => !sameLap(candidate, lap))

  return (
    <>
      <LapHead
        lap={lap}
        session={session}
        runs={runs}
        sessionLaps={sessionLaps}
        yourBest={yourBest}
        compareWith={compareWith}
        others={others}
        onCompare={onCompare}
        onTrain={onTrain}
      />
      {notices}
      {lapTrace.kind === 'loading' || lapTrace.kind === 'none' ? (
        <SkeletonChartCard height="280px" />
      ) : lapTrace.kind === 'unavailable' ? (
        <div className="card">
          <p className="list-card-empty">This lap’s line could not be read.</p>
        </div>
      ) : (
        <LapBody
          lap={lap}
          onNote={onNote}
          lapLabel={lapName(lap, session)}
          otherLabel={compareWith ? lapName(compareWith, session) : null}
          trace={lapTrace.trace}
          compareWith={compareWith}
          otherTrace={otherTrace.kind === 'ready' ? otherTrace.trace : null}
          layout={layout}
          onLayout={onLayout}
          cursor={cursor}
          onCursor={setCursor}
        />
      )}
    </>
  )
}

/** What to call a lap beside another: a shared lap by its driver, one of this session by number, others by their session. */
export function lapName(lap: CorpusLap, session: CorpusSession): string {
  if (lap.sharedFrom) return lap.sharedFrom
  if (lap.sessionId === session.id) return `Lap ${lap.lapNumber}`
  const kind = lap.detail.split(' · ')[0] ?? ''
  return `${kind === 'Qualify' ? 'Quali' : kind} lap ${lap.lapNumber}`.trim()
}

/** The lap's name in the toolbar's path: "Lap 5 · 2:05.263", or a shared lap by its driver. */
export function lapTitle(lap: CorpusLap): string {
  return `${lap.sharedFrom ? `${lap.sharedFrom}’s lap` : `Lap ${lap.lapNumber}`} · ${formatLapSeconds(lap.lapTimeSeconds)}`
}

/**
 * The strip the lap's page opens with, under a hairline: its run, tyres, fuel and how it stands
 * on the left; training and comparing (and, while comparing, which lap is faster) on the right.
 * The lap's name and time are in the toolbar's path (`lapTitle`), so the sheet has no title.
 */
function LapHead({
  lap,
  session,
  runs,
  sessionLaps,
  yourBest,
  compareWith,
  others,
  onCompare,
  onTrain,
}: {
  lap: CorpusLap
  session: CorpusSession
  runs: readonly CorpusRun[]
  sessionLaps: readonly CorpusLap[]
  yourBest: CorpusLap | null
  compareWith: CorpusLap | null
  others: readonly CorpusLap[]
  onCompare: (lap: CorpusLap | null) => void
  onTrain: (lap: CorpusLap) => void
}) {
  const run = runs.find((candidate) => candidate.outing === lap.outing && lap.outing !== 0)
  const fastest = sessionLaps.reduce<CorpusLap | null>((best, candidate) => (best === null || candidate.lapTimeSeconds < best.lapTimeSeconds ? candidate : best), null)
  const isYourBest = yourBest !== null && sameLap(yourBest, lap)
  const line = [
    run ? `Run ${run.number}` : null,
    tyreText(lap.frontCompound, lap.rearCompound),
    lap.fuelUsedLiters !== null ? fuelText(lap.fuelUsedLiters) : null,
    fastest !== null && sameLap(fastest, lap) && sessionLaps.length > 1 ? 'fastest of the session' : null,
    isYourBest ? 'your best here' : yourBest && !lap.sharedFrom ? `${formatGap(lap.lapTimeSeconds - yourBest.lapTimeSeconds)} to your best here` : null,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(' · ')
  const name = lapName(lap, session)
  const result = compareWith ? verdict(name, lap.lapTimeSeconds, lapName(compareWith, session), compareWith.lapTimeSeconds) : null

  return (
    <div className="analysis-strip">
      <span className="analysis-strip-context tabular">{line}</span>
      <div className="analysis-lap-actions">
        {compareWith ? (
          <>
            <ComparePicker lap={lap} session={session} others={others} chosen={compareWith} onPick={onCompare} />
            <button type="button" className="button subtle" onClick={() => onCompare(null)}>
              <X /> Stop comparing
            </button>
            {result && (
              <span className="analysis-verdict">
                <span className="analysis-secondary">{result.faster} is faster by</span>
                <strong className="tabular">{result.gap.toFixed(3)} s</strong>
              </span>
            )}
          </>
        ) : (
          <>
            {lap.hasChannels && (
              <button type="button" className="button subtle" onClick={() => onTrain(lap)}>
                <Crosshair /> Train against it
              </button>
            )}
            <ComparePicker lap={lap} session={session} others={others} chosen={null} onPick={onCompare} />
          </>
        )}
      </div>
    </div>
  )
}

const PICKER_WIDTH = 440

/**
 * "Compare with…", or once comparing the lap compared with: a menu of the other laps with this
 * car on this track — yours, then shared ones — each with its session and its gap to this lap.
 */
function ComparePicker({
  lap,
  session,
  others,
  chosen,
  onPick,
}: {
  lap: CorpusLap
  session: CorpusSession
  others: readonly CorpusLap[]
  chosen: CorpusLap | null
  onPick: (lap: CorpusLap) => void
}) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }
  const mine = others.filter((other) => !other.sharedFrom)
  const shared = others.filter((other) => other.sharedFrom)
  const row = (other: CorpusLap) => {
    const day = other.sessionStartedAt ? shortDay(other.sessionStartedAt) : null
    const isChosen = chosen !== null && sameLap(chosen, other)
    return (
      <button
        key={`${other.sessionId}-${other.lapNumber}`}
        type="button"
        role="menuitemradio"
        aria-checked={isChosen}
        className={`menu-item analysis-pick-row${isChosen ? ' selected' : ''}`}
        onClick={() => {
          close()
          onPick(other)
        }}
      >
        {other.sharedFrom && <FriendBadge name={other.sharedFrom} />}
        <span className="analysis-pick-text">
          <span className="analysis-strong">{lapName(other, session)}</span>
          <span className="analysis-secondary">{[other.sharedFrom ? 'Shared' : other.detail, day].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="analysis-secondary tabular">{formatGap(other.lapTimeSeconds - lap.lapTimeSeconds)}</span>
        <span className="analysis-strong tabular">{formatLapSeconds(other.lapTimeSeconds)}</span>
      </button>
    )
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={chosen ? 'button analysis-compared' : 'button'}
        disabled={others.length === 0}
        title={others.length === 0 ? 'No other lap with a recorded line on this car and track yet' : undefined}
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: Math.max(8, box.right - PICKER_WIDTH), y: box.bottom + 4 })
        }}
      >
        {chosen ? (
          <>
            <span className="analysis-secondary">Compared with</span> {lapName(chosen, session)} <ChevronDown />
          </>
        ) : (
          <>
            <GitCompareArrows /> Compare with…
          </>
        )}
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label="Compare with" width={PICKER_WIDTH} onClose={close}>
          <div className="analysis-pick-scope">
            <CarName marks={session.marks} />
            {session.context.trackCourse && (
              <>
                {' · '}
                <TrackName track={session.context.trackCourse} country={session.marks.country} />
              </>
            )}
          </div>
          {mine.length > 0 && <div className="analysis-pick-head">Your laps</div>}
          {mine.map(row)}
          {shared.length > 0 && <div className="analysis-pick-head">Shared laps</div>}
          {shared.map(row)}
        </MenuLayer>
      )}
    </>
  )
}

/**
 * The channel list, the charts and, beside them, the map and the car (the charts alone take the
 * room when both are off). Holds the stretch of the lap the charts show and the drag that
 * arranges the page (`AnalysisLapArrange.tsx`).
 */
function LapBody({
  lap,
  onNote,
  lapLabel,
  otherLabel,
  trace,
  compareWith,
  otherTrace,
  layout,
  onLayout,
  cursor,
  onCursor,
}: {
  lap: CorpusLap
  onNote: (command: SprintCommand) => Promise<boolean>
  lapLabel: string
  otherLabel: string | null
  trace: LapChannelTrace
  compareWith: CorpusLap | null
  otherTrace: LapChannelTrace | null
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  cursor: number | null
  onCursor: (position: number | null) => void
}) {
  // The car card keeps showing the last place the cursor was once the pointer leaves the charts.
  const [here, setHere] = useState(0)
  const [view, setView] = useState<LapWindow>(WHOLE_LAP)
  const marks = useMemo(() => lapCorners(trace, trackTurns(lap.context.game, lap.context.trackCourse)), [trace, lap.context.game, lap.context.trackCourse])
  // While comparing, the map shows where this lap gains and loses on the other.
  const comparison = useMemo(() => (otherTrace ? lapMapComparison(trace, otherTrace, marks) : null), [trace, otherTrace, marks])
  const hasMap = 'worldX' in trace.channels && 'worldZ' in trace.channels
  const showMap = layout.map && hasMap
  const carAt = cursor ?? here
  const arrange = useArrange(layout, onLayout)
  const side = showMap || layout.car
  return (
    <div className={['analysis-lap-body', side ? 'with-side' : '', layout.channels ? 'with-channels' : '', arrange.dragging ? 'arranging' : ''].filter(Boolean).join(' ')}>
      <ChannelList trace={trace} hasMap={hasMap} layout={layout} onLayout={onLayout} arrange={arrange} />
      <TelemetryCard
        lap={lap}
        onNote={onNote}
        lapLabel={lapLabel}
        otherLabel={otherLabel}
        trace={trace}
        compareWith={compareWith}
        otherTrace={otherTrace}
        marks={marks}
        layout={layout}
        onLayout={onLayout}
        arrange={arrange}
        view={view}
        onView={setView}
        onCursor={(position) => {
          onCursor(position)
          if (position !== null) setHere(position)
        }}
      />
      {side && (
        <div className="analysis-lap-side">
          {showMap && (
            <TrackMapCard
              trace={trace}
              marks={marks}
              compared={comparison && otherLabel ? { comparison, lapLabel, otherLabel } : null}
              cursor={cursor}
              view={view}
              mapView={layout.mapView}
              onMapView={(mapView) => onLayout({ ...layout, mapView })}
              onRemove={() => onLayout({ ...layout, map: false })}
            />
          )}
          {layout.car && <CarCard car={trace.car} position={carAt} place={placeLabel(carAt, lapMeters(trace, lap), marks)} layout={layout} onLayout={onLayout} />}
        </div>
      )}
      {arrange.dragging && <DragGhost dragging={arrange.dragging} />}
    </div>
  )
}

const MAP_WIDTH = 360
// Room round the line for the corner labels, which sit outside it.
const MAP_PAD = 28

/** While comparing: where this lap gains and loses on the other, and what to call the two. */
type MapCompared = { comparison: LapMapComparison; lapLabel: string; otherLabel: string }

type MapStroke = 'brake' | 'throttle' | 'coast' | (typeof GAIN_STROKES)[number] | (typeof LOSS_STROKES)[number]

const GAIN_STROKES = ['gain strength-1', 'gain strength-2', 'gain strength-3'] as const
const LOSS_STROKES = ['loss strength-1', 'loss strength-2', 'loss strength-3'] as const

const MAP_VIEWS: readonly (readonly [MapView, string, string])[] = [
  ['track', 'Whole track', 'Always the whole lap'],
  ['corner', 'Corner', 'Close up on the stretch the charts are zoomed on'],
]

/**
 * The lap drawn on the track from the car's recorded position, seen from above: green where the
 * throttle was flat, red under braking, grey in between. While comparing it is coloured instead
 * by where this lap gains (green) or loses (red) on the other, stronger the faster, grey where
 * even, and each corner's label carries its gap. The dot follows the charts' cursor; while the
 * charts are zoomed, a quiet band under the line marks the stretch they show. "Corner" frames that
 * stretch close up, so zooming the charts onto a corner zooms the map onto it too; "Whole track"
 * always shows the lap.
 */
function TrackMapCard({
  trace,
  marks,
  compared,
  cursor,
  view,
  mapView,
  onMapView,
  onRemove,
}: {
  trace: LapChannelTrace
  marks: readonly ChartMark[]
  compared: MapCompared | null
  cursor: number | null
  view: LapWindow
  mapView: MapView
  onMapView: (mapView: MapView) => void
  onRemove: () => void
}) {
  const xs = trace.channels.worldX
  const zs = trace.channels.worldZ
  const throttle = trace.channels.throttle ?? []
  const brake = trace.channels.brake ?? []
  const whole = mapFrame(xs, zs, trace.positionStep, null)
  // As tall as the whole track's shape asks, within reason, so a wide track leaves no empty band;
  // the close-up keeps that height, so the card does not jump as the charts zoom.
  const height = Math.min(480, Math.max(240, ((whole.maxZ - whole.minZ) / (whole.maxX - whole.minX || 1)) * (MAP_WIDTH - MAP_PAD * 2) + MAP_PAD * 2))
  const close = mapView === 'corner' && isZoomed(view)
  const { minX, maxX, minZ, maxZ } = close ? mapFrame(xs, zs, trace.positionStep, view) : whole
  const scale = Math.min((MAP_WIDTH - MAP_PAD * 2) / (maxX - minX || 1), (height - MAP_PAD * 2) / (maxZ - minZ || 1))
  const offsetX = (MAP_WIDTH - (maxX - minX) * scale) / 2
  const offsetY = (height - (maxZ - minZ) * scale) / 2
  const centre: [number, number] = [MAP_WIDTH / 2, height / 2]
  // Right-handed, Y up: from above, +X runs right and +Z runs down the screen.
  const point = (index: number): [number, number] => [offsetX + (xs[index] - minX) * scale, offsetY + (zs[index] - minZ) * scale]
  const at = (position: number): number => Math.min(xs.length - 1, Math.max(0, Math.round(position / trace.positionStep)))

  // Runs of one stroke as one path each, so the map is a handful of paths, not thousands of lines.
  const step = Math.max(1, Math.floor(xs.length / 1500))
  const pedals = (index: number): MapStroke => ((brake[index] ?? 0) > 0.05 ? 'brake' : (throttle[index] ?? 0) > 0.9 ? 'throttle' : 'coast')
  const gains =
    (shades: readonly GainShade[]) =>
    (index: number): MapStroke => {
      const shade = shadeAt(shades, index * trace.positionStep)
      return shade === 0 ? 'coast' : shade > 0 ? GAIN_STROKES[shade - 1] : LOSS_STROKES[-shade - 1]
    }
  const stroke = compared ? gains(compared.comparison.shades) : pedals
  const runs: { stroke: MapStroke; d: string }[] = []
  for (let index = 0; index < xs.length; index += step) {
    const [x, y] = point(index)
    const current = stroke(index)
    const last = runs[runs.length - 1]
    if (last && last.stroke === current) last.d += ` L${x.toFixed(1)},${y.toFixed(1)}`
    else {
      const [px, py] = last ? point(Math.max(0, index - step)) : [x, y]
      runs.push({ stroke: current, d: `M${px.toFixed(1)},${py.toFixed(1)} L${x.toFixed(1)},${y.toFixed(1)}` })
    }
  }
  const [startX, startY] = point(0)
  const dot = cursor !== null ? point(at(cursor)) : null
  let shown = ''
  if (isZoomed(view)) {
    const last = at(view.to)
    for (let index = at(view.from); index <= last; index += Math.min(step, Math.max(1, last - index))) {
      const [x, y] = point(index)
      shown += `${shown ? ' L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
      if (index === last) break
    }
  }

  // Compared, each corner's label carries its gap: "T4 +0.31", red where this lap lost time there.
  const labels = compared
    ? compared.comparison.corners.map((corner) => ({ label: corner.label, position: corner.position, gap: cornerGapLabel(corner.seconds) }))
    : marks.map((mark) => ({ label: mark.label, position: mark.position, gap: null }))
  // Each label sits just outside the line, away from the track's middle. One with its gap is wide:
  // above or below the line it stands further off, and one that would run off the card sits inside
  // the line instead. One that would land on another waits for the Corner view.
  const placed = uncrowded(
    labels.map((label) => {
      const [x, y] = point(at(label.position))
      const dx = x - centre[0]
      const dy = y - centre[1]
      const length = Math.hypot(dx, dy) || 1
      const outward = dx / length > 0.35 ? 'start' : dx / length < -0.35 ? 'end' : 'middle'
      const push = label.gap === null ? 12 : outward === 'middle' ? 20 : 14
      const wide = (label.label.length + (label.gap === null ? 0 : label.gap.text.length + 1)) * LABEL_CHAR
      const outX = x + (dx / length) * push
      const inside = (outward === 'start' && outX + wide > MAP_WIDTH - 2) || (outward === 'end' && outX - wide < 2)
      const side = inside ? -1 : 1
      const anchor: 'start' | 'middle' | 'end' = inside ? (outward === 'start' ? 'end' : 'start') : outward
      return { ...label, x: x + side * (dx / length) * push, y: y + side * (dy / length) * push + 4, anchor, wide }
    }),
    (label) => {
      const left = label.anchor === 'start' ? label.x : label.anchor === 'end' ? label.x - label.wide : label.x - label.wide / 2
      return { left, right: left + label.wide, top: label.y - 10, bottom: label.y + 2 }
    },
    2,
  )
  const lineLabel = compared ? `The lap’s line on the track, coloured by where it gains or loses on ${compared.otherLabel}` : 'The lap’s line on the track'

  return (
    <section className="card analysis-map-card" aria-label="Track map">
      <div className="card-header">
        <h2 className="card-title">Track map</h2>
        <span className="analysis-spacer" />
        <div className="segmented" role="radiogroup" aria-label="Map shows">
          {MAP_VIEWS.map(([option, name, hint]) => (
            <button key={option} type="button" role="radio" className="segmented-item" aria-checked={mapView === option} title={hint} onClick={() => onMapView(option)}>
              {name}
            </button>
          ))}
        </div>
        <WidgetMenu label="Track map" onRemove={onRemove} removeLabel="Remove map" />
      </div>
      <svg viewBox={`0 0 ${MAP_WIDTH} ${height}`} className="analysis-map-svg" role="img" aria-label={shown ? `${lineLabel}, the stretch the charts show marked` : lineLabel}>
        {shown && <path d={shown} className="analysis-map-window" />}
        {runs.map((run, index) => (
          <path key={index} d={run.d} className={`analysis-map-line ${run.stroke}`} />
        ))}
        <circle cx={startX} cy={startY} r={4} className="analysis-map-start" />
        {placed.map((label) => (
          <text key={label.label} x={label.x} y={label.y} textAnchor={label.anchor} className="analysis-map-label">
            {label.label}
            {label.gap !== null && (
              <tspan dx={4} className={label.gap.tone ? `tabular ${label.gap.tone}` : 'tabular'}>
                {label.gap.text}
              </tspan>
            )}
          </text>
        ))}
        {dot && <circle cx={dot[0]} cy={dot[1]} r={7} className="analysis-map-dot" />}
      </svg>
      <div className="analysis-map-keys">
        {compared ? (
          <>
            <span className="analysis-chart-legend-item">
              <span className="analysis-line-key solid analysis-map-gain-key" aria-hidden="true" /> {compared.lapLabel} faster
            </span>
            <span className="analysis-chart-legend-item">
              <span className="analysis-line-key solid analysis-map-loss-key" aria-hidden="true" /> {compared.otherLabel} faster
            </span>
            <span className="analysis-chart-legend-item">
              <span className="analysis-line-key solid analysis-map-coast-key" aria-hidden="true" /> Even
            </span>
          </>
        ) : (
          <>
            <span className="analysis-chart-legend-item">
              <LineKey tone="throttle" stroke="solid" /> Full throttle
            </span>
            <span className="analysis-chart-legend-item">
              <LineKey tone="brake" stroke="solid" /> Braking
            </span>
            <span className="analysis-chart-legend-item">
              <span className="analysis-line-key solid analysis-map-coast-key" aria-hidden="true" /> Coasting
            </span>
          </>
        )}
      </div>
    </section>
  )
}

// The car drawing's own units (`SchematicCar`, 120 wide): each tyre drawn large over its wheel, growing
// outward and evenly up and down, its three bands across the tread.
const TYRE = { width: 40, height: 56, band: 12, gap: 1 }
const WHEEL_OF: Record<Corner, Wheel> = { FL: 'fl', FR: 'fr', RL: 'rl', RR: 'rr' }

/**
 * A tyre across its tread in the pit wall's heat colours, the inner side facing the car; under it,
 * what stands out about the wheel. A lap keeps no compound ideal, so the bands use the fallback one.
 */
function TyreBands({ corner }: { corner: CornerHere }) {
  const { limits } = useContext(DashColoursContext)
  const left = corner.corner.endsWith('L')
  const wheel = SCHEMATIC_WHEELS[WHEEL_OF[corner.corner]]
  const x = left ? wheel.x + wheel.width - TYRE.width : wheel.x
  const y = wheel.y + (wheel.height - TYRE.height) / 2
  const across = left ? [corner.outer, corner.middle, corner.inner] : [corner.inner, corner.middle, corner.outer]
  return (
    <g>
      <rect x={x} y={y - 2} width={TYRE.width} height={TYRE.height + 4} rx={5} className="analysis-car-tyre" />
      {across.map((celsius, index) => (
        <rect
          key={index}
          x={x + TYRE.gap + index * (TYRE.band + TYRE.gap)}
          y={y}
          width={TYRE.band}
          height={TYRE.height}
          rx={index === 1 ? 0 : 4}
          className={celsius === null ? 'analysis-heat none' : `analysis-heat ${tyreHeat(celsius, 0, limits)}`}
        />
      ))}
      {corner.state && (
        <text x={x + TYRE.width / 2} y={y + TYRE.height + 15} textAnchor="middle" className="analysis-car-state">
          {corner.state}
        </text>
      )}
    </g>
  )
}

const HEAT_KEYS = [
  ['cold', 'Cold'],
  ['ok', 'In window'],
  ['warm', 'Warm'],
  ['hot', 'Hot'],
] as const

const whole = (value: number | null): string => (value === null ? '—' : String(Math.round(value)))

/**
 * The whole car at one place on the lap: each tyre across its tread, its pressure, brake and
 * tread, then the engine, the fuel, the ride height and the damage. It follows the charts' cursor.
 * A click on a value puts its chart on the page, a second one takes it off again.
 */
function CarCard({ car, position, place, layout, onLayout }: { car: TraceGrid | null; position: number; place: string; layout: LapLayout; onLayout: (layout: LapLayout) => void }) {
  const value = (chart: LapChartId, text: string, label: string) => {
    const on = onPage(layout).includes(chart)
    return (
      <button
        type="button"
        className="analysis-car-value tabular"
        aria-pressed={on}
        aria-label={label}
        title={on ? `Remove the ${LAP_CHART_TITLES[chart]} chart` : `Show ${LAP_CHART_TITLES[chart]} as a chart`}
        onClick={() => onLayout(toggleChannel(layout, chart))}
      >
        {text}
      </button>
    )
  }
  const reading = car ? carHere(car, position) : null

  return (
    <section className="card analysis-car-card" aria-label="Car">
      <div className="card-header">
        <h2 className="card-title">Car</h2>
        <div className="analysis-car-head">
          {reading && <span className="analysis-secondary tabular">{place}</span>}
          <WidgetMenu label="The car" removeLabel="Remove car" onRemove={() => onLayout({ ...layout, car: false })} />
        </div>
      </div>
      {reading === null ? (
        <p className="list-card-empty">Not recorded for this lap. Laps driven from now on keep what the car reports.</p>
      ) : (
        <>
          <div className="analysis-car">
            {reading.corners.map((corner) => {
              const name = CORNER_NAMES[corner.corner]
              const left = corner.corner.endsWith('L')
              const across = left ? [corner.outer, corner.middle, corner.inner] : [corner.inner, corner.middle, corner.outer]
              return (
                <div key={corner.corner} className={`analysis-car-corner ${corner.corner.toLowerCase()}`}>
                  <span className="analysis-car-corner-name">{name}</span>
                  <span className="analysis-car-label">Tyre</span>
                  {value(
                    'tyreTemp',
                    `${across.map(whole).join(' ')}°`,
                    `${name} tyre across the tread, ${left ? 'outside to inside' : 'inside to outside'}: ${across.map(whole).join(', ')} degrees`,
                  )}
                  <span className="analysis-car-label">Pressure</span>
                  {value('tyrePressure', `${whole(corner.pressureKPa)} kPa`, `${name} tyre pressure: ${whole(corner.pressureKPa)} kilopascal`)}
                  <span className="analysis-car-label">Brake</span>
                  {value('brakeTemp', `${whole(corner.brakeCelsius)}°`, `${name} brake: ${whole(corner.brakeCelsius)} degrees`)}
                  <span className="analysis-car-label">Tread</span>
                  {value('tyreWear', `${whole(corner.treadPercent)} %`, `${name} tyre: ${whole(corner.treadPercent)} per cent tread left`)}
                </div>
              )
            })}
            <div className="analysis-car-drawing">
              <SchematicCar
                label="The car from above, nose up"
                wheels={false}
                extra={reading.corners.map((corner) => (
                  <TyreBands key={corner.corner} corner={corner} />
                ))}
              />
            </div>
          </div>
          <div className="analysis-car-keys">
            {HEAT_KEYS.map(([heat, name]) => (
              <span key={heat} className="analysis-chart-legend-item">
                <span className={`analysis-heat-key analysis-heat ${heat}`} aria-hidden="true" /> {name}
              </span>
            ))}
          </div>
          <div className="analysis-car-facts">
            {reading.facts.map((fact) => (
              <div key={fact.label} className="analysis-car-fact">
                <span className="analysis-car-name">{fact.label}</span>
                {fact.chart ? value(fact.chart, fact.text, `${fact.label}: ${fact.text}`) : <span className="analysis-car-still tabular">{fact.text}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/** An open layer over the charts: a note being written, one being read, or one being rewritten. */
type NoteLayer =
  | { kind: 'new'; position: number }
  | { kind: 'read'; note: LapNote; lap: CorpusLap; position: number; other: boolean }
  | { kind: 'edit'; note: LapNote; lap: CorpusLap; position: number }

/**
 * The charts, each its own panel with a grip, a height handle and its ⋯ menu, groups framed under
 * their heads. Over them, a row of pins per lap; a click on the charts (or Enter at the keyboard
 * cursor) writes a note there. While something is dragged, each chart shows what a drop on it
 * would do (`AnalysisLapArrange.tsx`).
 */
function TelemetryCard({
  lap,
  onNote,
  lapLabel,
  otherLabel,
  trace,
  compareWith,
  otherTrace,
  marks,
  layout,
  onLayout,
  arrange,
  view,
  onView,
  onCursor,
}: {
  lap: CorpusLap
  onNote: (command: SprintCommand) => Promise<boolean>
  lapLabel: string
  otherLabel: string | null
  trace: LapChannelTrace
  compareWith: CorpusLap | null
  otherTrace: LapChannelTrace | null
  marks: readonly ChartMark[]
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  arrange: Arrange
  /** The stretch of the lap every chart shows, and a change to it (zoom, pan, Whole lap). */
  view: LapWindow
  onView: (view: LapWindow) => void
  onCursor: (position: number | null) => void
}) {
  const [layer, setLayer] = useState<NoteLayer | null>(null)
  // A height being dragged: the chart (by its first channel) and the height so far.
  const [sizing, setSizing] = useState<{ chart: LapChartId; height: number } | null>(null)
  const compared = compareWith && otherTrace && otherLabel ? { lap: compareWith, trace: otherTrace, label: otherLabel } : null
  const comparedTrace = compared?.trace ?? null
  const comparedLabel = compared?.label ?? null
  // The page draws again whenever the cursor moves; the charts change only with what they draw.
  const charts = useMemo(
    () => buildLapCharts(layout, { trace, label: lapLabel }, comparedTrace && comparedLabel !== null ? { trace: comparedTrace, label: comparedLabel } : null),
    [layout, trace, lapLabel, comparedTrace, comparedLabel],
  )
  const meters = lapMeters(trace, lap)
  const placeOf = (position: number) => placeLabel(position, meters, marks)
  const heights = charts.heights.map((height, index) => {
    const owner = charts.owners[index]
    return sizing && owner.kind === 'chart' && owner.draws[0] === sizing.chart ? clampHeight(sizing.height) : height
  })

  // Compared, each row is named (a friend by first name, to fit beside the axis); alone, the one
  // row needs no name. A row with no pin is left out.
  const rowLabel = (of: CorpusLap, label: string) => (of.sharedFrom ? (of.sharedFrom.trim().split(/\s+/)[0] ?? label) : label)
  const rows: PinRow[] = [
    { key: 'mine', label: compared ? rowLabel(lap, lapLabel) : null, other: false, pins: lapPins(settingChanges(trace), lap.notes, meters) },
    ...(compared
      ? [{ key: 'other', label: rowLabel(compared.lap, compared.label), other: true, pins: lapPins(settingChanges(compared.trace), compared.lap.notes, lapMeters(compared.trace, compared.lap)) }]
      : []),
  ].filter((row) => row.pins.length > 0)
  const lines = pinLines(rows)

  // A chart of several panels (the four wheels, compared) has its menu and grip on the first only.
  const menuFor = (index: number) => {
    const owner = charts.owners[index]
    if (owner.kind !== 'chart' || !owner.first) return null
    return <ChartMenu draws={owner.draws} layout={layout} onLayout={onLayout} comparing={compareWith !== null} />
  }

  const dragging = arrange.dragging
  const extras = (index: number): PanelExtras => {
    const owner: PanelOwner = charts.owners[index]
    if (owner.kind !== 'chart') return {}
    const title = chartTitle(owner.draws)
    const drop = dragging?.drop ?? null
    const carriesThis = dragging !== null && dragging.carried.length > 0 && owner.draws.every((id) => dragging.carried.includes(id))
    // Over the chart it carries, a drop changes nothing, so the chart offers nothing.
    const target = drop && !carriesThis && (drop.kind === 'on' || drop.kind === 'group') && owner.draws.includes(drop.chart) ? drop : null
    // A chart of several panels: the line before it over its first, the line after it under its last.
    const next = charts.owners[index + 1]
    const last = next?.kind !== 'chart' || next.draws[0] !== owner.draws[0]
    const edge =
      drop && (drop.kind === 'before' || drop.kind === 'after') && (drop.kind === 'before' ? owner.first : last) && 'chart' in drop.anchor && owner.draws.includes(drop.anchor.chart) ? drop.kind : null
    const cannot = dragging !== null && dragging.grab.kind !== 'group' && !carriesThis && drawCheck(owner.draws, dragging.carried) !== null
    const group = owner.group ? (layout.items.find((item) => item.kind === 'group' && item.id === owner.group) ?? null) : null
    const groupName = group?.kind === 'group' ? group.name : null
    const classes = [
      owner.group ? 'in-group' : '',
      owner.groupEnd ? 'group-end' : '',
      carriesThis && dragging?.grab.kind === 'chart' ? 'lifted' : '',
      cannot ? 'cannot-take' : '',
      target?.kind === 'on' && dragging?.refused === null ? 'drop-on' : '',
      target ? 'drop-target' : '',
    ]
    const name = dragging?.label ?? ''
    const overlay = (
      <>
        {edge && <span className={`analysis-drop-line ${edge}`} aria-hidden="true" />}
        {target && owner.first && dragging && (
          <>
            {target.kind === 'on' && dragging.refused ? (
              <span className="analysis-drop-reason">
                <Ban size={13} /> {dragging.refused}
              </span>
            ) : target.kind === 'on' ? (
              <span className="analysis-drop-pill center">
                <Plus size={13} /> Draw {name} on {title}
              </span>
            ) : null}
            {dragging.grab.kind !== 'group' && (
              <span className={target.kind === 'group' ? 'analysis-drop-foot active' : 'analysis-drop-foot'}>
                <Layers size={13} /> {groupName ? `Add to ${groupName}` : `Group with ${title}`}
              </span>
            )}
          </>
        )}
        {!dragging && owner.first && (
          <HeightHandle
            label={title}
            height={heights[index]}
            onSizing={(height) => setSizing(height === null ? null : { chart: owner.draws[0], height })}
            onHeight={(height) => onLayout(setChartHeight(layout, owner.draws[0], height))}
          />
        )}
      </>
    )
    return {
      className: classes.filter(Boolean).join(' '),
      chart: owner.draws.join(','),
      lead: owner.first ? (
        <Grip label={title} onPointerDown={(event) => arrange.start({ kind: 'chart', chart: owner.draws[0] }, title, event)} onMove={(direction) => onLayout(moveChart(layout, owner.draws[0], direction))} />
      ) : null,
      overlay,
      onGrab: owner.draws.length > 1 ? (channel, event) => (isChartId(channel) ? arrange.start({ kind: 'channel', id: channel }, LAP_CHART_TITLES[channel], event) : undefined) : undefined,
    }
  }
  const heads = charts.heads.map((head) => ({ at: head.at, key: head.group.id, node: <GroupHead group={head.group} layout={layout} onLayout={onLayout} arrange={arrange} /> }))

  // A click on the charts closes a note being read; with none open it starts one there. A note
  // being written keeps its place until it is saved or cancelled.
  const pick = (position: number) => {
    if (layer?.kind === 'new' || layer?.kind === 'edit') return
    setLayer(layer ? null : { kind: 'new', position })
  }
  const send = async (command: SprintCommand) => {
    const sent = await onNote(command)
    if (sent) setLayer(null)
    return sent
  }

  const drawLayer = (width: number) => {
    if (!layer) return null
    const style = { left: popoverLeft(layer.position, width, view), top: pinRowsHeight(rows) + 4 }
    return (
      <div className="analysis-note-layer" style={style}>
        {layer.kind === 'new' ? (
          <NoteEditor title="New note" place={placeOf(layer.position)} initial="" onCancel={() => setLayer(null)} onSave={(text) => send(buildAddLapNote(lap, layer.position * meters, text))} />
        ) : layer.kind === 'edit' ? (
          <NoteEditor
            title="Edit note"
            place={placeOf(layer.position)}
            initial={layer.note.text}
            onCancel={() => setLayer(null)}
            onSave={(text) => send(buildUpdateLapNote(layer.lap, layer.note.id, text))}
          />
        ) : (
          <NoteBubble
            note={layer.note}
            place={placeOf(layer.position)}
            lapName={layer.other ? (compared?.label ?? null) : null}
            onClose={() => setLayer(null)}
            onEdit={() => setLayer({ kind: 'edit', note: layer.note, lap: layer.lap, position: layer.position })}
            onDelete={() => void send(buildDeleteLapNote(layer.lap, layer.note.id))}
          />
        )}
      </div>
    )
  }

  return (
    <section className="analysis-telemetry-card" aria-label="Telemetry">
      {isZoomed(view) && (
        <div className="analysis-telemetry-head">
          <button
            type="button"
            className="button subtle"
            title="Whole lap (or double-click the charts)"
            onClick={(event) => {
              onView(WHOLE_LAP)
              // The button goes with the zoom; the charts keep the keyboard rather than the page losing it.
              event.currentTarget.closest('.analysis-telemetry-card')?.querySelector<HTMLElement>('.analysis-chart-stack')?.focus()
            }}
          >
            <Maximize2 /> Whole lap
          </button>
        </div>
      )}
      {charts.panels.length > 0 || charts.heads.length > 0 ? (
        <LapTraceChartStack
          panels={charts.panels}
          heights={heights}
          notes={charts.notes}
          marks={marks}
          actions={menuFor}
          trackLengthMeters={trace.trackLengthMeters}
          emptyText="Not recorded for this lap."
          onCursor={onCursor}
          lines={lines}
          onPick={pick}
          view={view}
          onView={onView}
          extras={extras}
          heads={heads}
          top={(width) => (
            <div className="analysis-pins" style={{ height: pinRowsHeight(rows) }}>
              <PinRows
                rows={rows}
                width={width}
                view={view}
                placeOf={placeOf}
                openNoteId={layer?.kind === 'read' ? layer.note.id : null}
                onNote={(note, row, position) =>
                  setLayer(layer?.kind === 'read' && layer.note.id === note.id ? null : { kind: 'read', note, lap: row.other && compared ? compared.lap : lap, position, other: row.other })
                }
              />
              {drawLayer(width)}
            </div>
          )}
          body={(index, width, cursorPosition) => {
            const owner = charts.owners[index]
            return owner.kind === 'chart' && owner.draws[0] === 'settings' && charts.settings ? (
              <CarSettingsLanes chart={charts.settings} width={width} height={heights[index]} view={view} cursorPosition={cursorPosition} lines={lines} compared={compared !== null} />
            ) : null
          }}
        />
      ) : (
        <p className="list-card-empty analysis-telemetry-empty">No charts on the page. Drag a channel here from the list, or click one.</p>
      )}
    </section>
  )
}

const MENU_WIDTH = 248

/** Opens a menu from a small ⋯ button; `children` gets the close-then-act helper. */
function useMenu(width: number) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }
  const open = (box: DOMRect) => setMenuAt({ x: Math.max(8, box.right - width), y: box.bottom + 4 })
  return { menuAt, button, close, open }
}

/**
 * A chart's ⋯: what the car got (throttle and brake), which temperature (the tyres), and the
 * keyboard's way to arrange it — take a channel out of a shared chart, draw it on the chart
 * above or group it with that one, take it out of its group, move it, remove it.
 */
function ChartMenu({ draws, layout, onLayout, comparing }: { draws: LapChartId[]; layout: LapLayout; onLayout: (layout: LapLayout) => void; comparing: boolean }) {
  const menu = useMenu(MENU_WIDTH)
  const first = draws[0]
  const title = chartTitle(draws)
  const found = findChart(layout, first)
  const above = chartAbove(layout, first)
  const aboveWhy = above ? drawCheck(above.draws, draws) : null
  const siblings = found?.group ? found.group.charts : layout.items
  const index = found ? siblings.findIndex((item) => item === found.chart) : -1
  const act = (next: LapLayout) => {
    menu.close()
    onLayout(next)
  }
  const check = (on: boolean) => <Check size={14} className={on ? undefined : 'analysis-menu-check-off'} />
  const pedals = draws.includes('throttle') || draws.includes('brake')

  return (
    <>
      <button
        ref={menu.button}
        type="button"
        className="icon-button analysis-chart-more"
        aria-label={`${title} options`}
        aria-haspopup="menu"
        aria-expanded={menu.menuAt !== null}
        onClick={(event) => menu.open(event.currentTarget.getBoundingClientRect())}
      >
        <MoreHorizontal size={16} />
      </button>
      {menu.menuAt && (
        <MenuLayer anchor={menu.menuAt} label={title} width={MENU_WIDTH} onClose={menu.close}>
          {pedals && (
            <button type="button" role="menuitemcheckbox" aria-checked={layout.applied} className="menu-item analysis-menu-split" disabled={comparing} onClick={() => act({ ...layout, applied: !layout.applied })}>
              {check(layout.applied && !comparing)} What the car got (ABS &amp; TC)
            </button>
          )}
          {draws.includes('tyreTemp') &&
            TYRE_BANDS.map((band) => (
              <button key={band} type="button" role="menuitemradio" aria-checked={layout.tyreBand === band} className="menu-item" onClick={() => act({ ...layout, tyreBand: band })}>
                {check(layout.tyreBand === band)} {band === 'Core' ? 'Core' : `${band} of the tread`}
              </button>
            ))}
          {draws.length > 1 &&
            draws.map((id) => (
              <button key={id} type="button" role="menuitem" className="menu-item" onClick={() => act(splitChannel(layout, id))}>
                {check(false)} {LAP_CHART_TITLES[id]} as its own chart
              </button>
            ))}
          <button
            type="button"
            role="menuitem"
            className={pedals || draws.includes('tyreTemp') || draws.length > 1 ? 'menu-item analysis-menu-split' : 'menu-item'}
            disabled={above === null || aboveWhy !== null}
            title={aboveWhy ?? undefined}
            onClick={() => above && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'on', chart: above.draws[0] }))}
          >
            {check(false)} Draw on the chart above
          </button>
          {found?.group ? (
            <button type="button" role="menuitem" className="menu-item" onClick={() => found.group && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'after', anchor: { group: found.group.id } }))}>
              {check(false)} Take out of {found.group.name}
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              disabled={above === null}
              onClick={() => above && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'group', chart: above.draws[0] }))}
            >
              {check(false)} Group with the chart above
            </button>
          )}
          <button type="button" role="menuitem" className="menu-item analysis-menu-split" disabled={index <= 0} onClick={() => act(moveChart(layout, first, -1))}>
            {check(false)} Move up
          </button>
          <button type="button" role="menuitem" className="menu-item" disabled={index < 0 || index >= siblings.length - 1} onClick={() => act(moveChart(layout, first, 1))}>
            {check(false)} Move down
          </button>
          <button type="button" role="menuitem" className="menu-item destructive analysis-menu-split" onClick={() => act(removeChart(layout, first))}>
            {check(false)} Remove chart
          </button>
        </MenuLayer>
      )}
    </>
  )
}

/** The ⋯ of a card beside the charts (the map, the car): only removing it. */
function WidgetMenu({ label, removeLabel, onRemove }: { label: string; removeLabel: string; onRemove: () => void }) {
  const menu = useMenu(MENU_WIDTH)
  return (
    <>
      <button
        ref={menu.button}
        type="button"
        className="icon-button analysis-chart-more"
        aria-label={`${label} options`}
        aria-haspopup="menu"
        aria-expanded={menu.menuAt !== null}
        onClick={(event) => menu.open(event.currentTarget.getBoundingClientRect())}
      >
        <MoreHorizontal size={16} />
      </button>
      {menu.menuAt && (
        <MenuLayer anchor={menu.menuAt} label={label} width={MENU_WIDTH} onClose={menu.close}>
          <button
            type="button"
            role="menuitem"
            className="menu-item destructive"
            onClick={() => {
              menu.close()
              onRemove()
            }}
          >
            {removeLabel}
          </button>
        </MenuLayer>
      )}
    </>
  )
}

/** Keeps the lap layout in browser storage: one arrangement for every lap, per viewer. */
export function useStoredLapLayout(parse: (value: unknown) => LapLayout, initial: LapLayout): [LapLayout, (layout: LapLayout) => void] {
  const [layout, setLayout] = useState<LapLayout>(() => {
    try {
      const raw = window.localStorage.getItem(LAYOUT_KEY)
      return raw ? parse(JSON.parse(raw)) : initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(storedLapLayout(layout)))
    } catch {
      // Storage off (a private profile): the layout still works, it just is not remembered.
    }
  }, [layout])
  return [layout, setLayout]
}

const LAYOUT_KEY = 'sprint.analysis.lapLayout'
