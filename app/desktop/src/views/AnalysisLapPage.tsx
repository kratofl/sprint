import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DashColoursContext } from '@sprint/dashboard'
import { ArrowDown, ArrowUp, Ban, Check, Group, Layers, Maximize2, MoreHorizontal, Pencil, Plus, RotateCcw, Split, Trash2, Ungroup } from 'lucide-react'
import type { SprintCommand } from '../bridge'
import { tyreHeat } from '../colours'
import { SCHEMATIC_WHEELS, SchematicCar, type Wheel } from '../pitwall/tiles/SchematicCar'
import { DisplayButton } from '../shell/DisplayButton'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { usePageLayout, usePageTools } from '../shell/pageTools'
import { CORNER_NAMES, carHere } from './AnalysisCar'
import type { Corner, CornerHere } from './AnalysisCar'
import { buildAddLapNote, buildDeleteLapNote, buildUpdateLapNote, formatGap, formatLapSeconds } from './AnalysisDomain'
import type { CorpusLap, CorpusSession, LapChannelTrace, LapNote, TraceGrid } from './AnalysisDomain'
import { LapTraceChartStack, LineKey } from './AnalysisChart'
import type { ChartMark, PanelExtras } from './AnalysisChart'
import { buildLapCharts, cornerGapLabel, lapCorners, lapMapComparison, shadeAt } from './AnalysisLapCharts'
import type { ComparedLap, GainShade, LapMapComparison, PanelOwner } from './AnalysisLapCharts'
import { ChannelList, DragGhost, Grip, GroupHead, HeightHandle, useArrange } from './AnalysisLapArrange'
import type { Arrange } from './AnalysisLapArrange'
import {
  LAP_CHART_IDS,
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
  toggleChannel,
} from './AnalysisLapLayout'
import type { LapChartId, LapLayout, MapView } from './AnalysisLapLayout'
import { lapMeters, lapPins, placeLabel, settingChanges } from './AnalysisLapMarks'
import { CarSettingsLanes, NoteBubble, NoteEditor, PinRows, pinLines, pinRowsHeight, popoverLeft } from './AnalysisLapPins'
import type { PinRow } from './AnalysisLapPins'
import { CompareStrip } from './AnalysisLapStrip'
import { firstName } from './FriendBadge'
import { LABEL_CHAR, WHOLE_LAP, isZoomed, mapFrame, uncrowded } from './AnalysisPlot'
import type { LapWindow } from './AnalysisPlot'
import { addPage, isSprintPage, pageChanged, pageOf, parseWorkbook, removePage, resetPage, setPageLayout, storedWorkbook } from './AnalysisWorkbook'
import type { Workbook } from './AnalysisWorkbook'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { LAP_TONES, type AddLapRow, type LapStep, type LapTone } from './LapCompare'
import { useLapTraces } from './useLapTrace'
import { SkeletonChartCard } from '../shell/Skeleton'
import { trackTurns } from './trackTurns'

/**
 * Sessions' third step, the lap detail (docs/design/DESIGN.md → Sessions): the workbook. Its pages
 * are view tabs after the session's name in the toolbar (‹ Practice); the strip under it is the
 * compare set, + Lap and the steps to the lap before, the fastest and the lap after. A page is its
 * cards (where the time goes, the track map, the car at the cursor) over one full-width chart stack
 * on a lap-distance axis with one cursor, every lap of the set in every chart. Display picks what
 * the page shows; Edit page shows the grips, the height handles and what to add, and Reset page
 * returns Sprint's layout. Pins over the charts mark where a car setting changed or a note was left
 * (every lap's of the set); a click on the charts leaves a note there (`onNote` sends it and says
 * whether the host took it). The charts zoom and pan together over one stretch of the lap, which the
 * map marks; it is local to the page.
 */
export function LapPage({
  lap,
  session,
  backLabel,
  onBack,
  compared,
  toneOf,
  full,
  context,
  nameOf,
  lapsOf,
  steps,
  adding,
  onAdding,
  addRows,
  book,
  pageId,
  editing,
  onPageId,
  onBook,
  onEditing,
  onShow,
  onReplace,
  onRemove,
  onAdd,
  onStep,
  onNote,
  notices,
}: {
  lap: CorpusLap
  session: CorpusSession
  /** The level above, the lap's session ("Practice"), and the way there. */
  backLabel: string
  onBack: () => void
  /** The laps the shown one is compared with, in their colour order (`LapCompare.ts`). */
  compared: readonly CorpusLap[]
  /** A compared lap's line colour: its slot in the set, the colour the weekend's pace chart rings it in (`compareTone`). */
  toneOf: (lap: CorpusLap) => LapTone
  /** Whether the set holds all the laps it can: + Lap is greyed. */
  full: boolean
  context: string
  nameOf: (lap: CorpusLap) => string
  lapsOf: (lap: CorpusLap) => readonly CorpusLap[]
  steps: Record<LapStep, CorpusLap | null>
  adding: boolean
  onAdding: (open: boolean) => void
  addRows: (query: string) => AddLapRow[]
  book: Workbook
  pageId: string
  editing: boolean
  onPageId: (id: string) => void
  onBook: (book: Workbook) => void
  onEditing: (editing: boolean) => void
  onShow: (lap: CorpusLap) => void
  onReplace: (replaced: CorpusLap, lap: CorpusLap) => void
  onRemove: (lap: CorpusLap) => void
  onAdd: (lap: CorpusLap) => void
  onStep: (step: LapStep) => void
  onNote: (command: SprintCommand) => Promise<boolean>
  /** The page's notices (a change not applied, a lap saved), shown under the strip. */
  notices: ReactNode
}) {
  const traceOf = useLapTraces([lap, ...compared])
  const lapTrace = traceOf(lap)
  // Each lap keeps its colour while another one's line is still on its way.
  const set: SetLap[] = compared.flatMap((other) => {
    const state = traceOf(other)
    return state.kind === 'ready' ? [{ lap: other, trace: state.trace, label: lapName(other, session), tone: toneOf(other) }] : []
  })
  const page = pageOf(book, pageId)
  const layout = page.layout
  const onLayout = (next: LapLayout) => onBook(setPageLayout(book, page.id, next))
  const tools = usePageTools({ filter: false, display: true })
  usePageLayout(editing ? null : () => onEditing(true), pageChanged(page) ? () => onBook(resetPage(book, page.id)) : null)
  const hasMap = lapTrace.kind === 'ready' && 'worldX' in lapTrace.trace.channels && 'worldZ' in lapTrace.trace.channels
  const cards: readonly { id: 'corners' | 'map' | 'car'; label: string; on: boolean }[] = [
    { id: 'corners', label: 'Where the time goes', on: layout.corners },
    { id: 'map', label: 'Track map', on: layout.map },
    { id: 'car', label: 'Car', on: layout.car },
  ]
  const shownCharts = new Set(onPage(layout))

  return (
    <>
      <PageHeader title="Sessions">
        {editing ? (
          <>
            {!isSprintPage(page.id) && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  onBook(removePage(book, page.id))
                  onPageId(book.pages[0]?.id ?? page.id)
                  onEditing(false)
                }}
              >
                <Trash2 /> Remove page
              </button>
            )}
            <button type="button" className="button" disabled={!pageChanged(page)} title={pageChanged(page) ? `${page.name} as Sprint ships it` : 'This page is as Sprint ships it'} onClick={() => onBook(resetPage(book, page.id))}>
              <RotateCcw /> Reset page
            </button>
            <button type="button" className="button primary" onClick={() => onEditing(false)}>
              <Check /> Done
            </button>
          </>
        ) : (
          <>
            <DisplayButton
              open={tools.open === 'display'}
              onOpenChange={(open) => tools.setOpen(open ? 'display' : null)}
              rows={[
                {
                  label: 'Track map',
                  value: layout.mapView,
                  options: MAP_VIEWS.map(([id, name]) => ({ id, label: name })),
                  onChange: (id) => onLayout({ ...layout, mapView: id === 'corner' ? 'corner' : 'track' }),
                },
              ]}
              properties={{
                items: [
                  ...cards.map((card) => ({ id: card.id, label: card.label, on: card.on })),
                  ...LAP_CHART_IDS.map((id) => ({ id, label: LAP_CHART_TITLES[id], on: shownCharts.has(id) })),
                ],
                onToggle: (id) => {
                  if (id === 'corners' || id === 'map' || id === 'car') onLayout({ ...layout, [id]: !layout[id] })
                  else if (isChartId(id)) onLayout(toggleChannel(layout, id))
                },
              }}
              changed={pageChanged(page)}
              onReset={() => onBook(resetPage(book, page.id))}
            />
            <button type="button" className="button subtle tool" onClick={() => onEditing(true)}>
              <Pencil /> Edit page
            </button>
          </>
        )}
      </PageHeader>
      <PageCrumbs
        root={{ label: backLabel, go: onBack }}
        trail={[]}
        switcher={
          <div className="tabs lap-page-tabs" role="tablist" aria-label="Pages">
            {book.pages.map((candidate, index) => (
              <button
                key={candidate.id}
                type="button"
                role="tab"
                className="tab"
                aria-selected={candidate.id === page.id}
                aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
                title={index < 9 ? `${candidate.name} (${index + 1})` : candidate.name}
                onClick={() => onPageId(candidate.id)}
              >
                {candidate.name}
              </button>
            ))}
            <button
              type="button"
              className="icon-button lap-page-add"
              aria-label="Add a page"
              title="Add a page"
              onClick={() => {
                const added = addPage(book)
                onBook(added.book)
                onPageId(added.id)
                onEditing(true)
              }}
            >
              <Plus size={15} />
            </button>
          </div>
        }
      />
      <CompareStrip
        shown={lap}
        compared={compared}
        toneOf={toneOf}
        full={full}
        context={context}
        nameOf={nameOf}
        lapsOf={lapsOf}
        steps={steps}
        adding={adding}
        addRows={addRows}
        session={session}
        onAdding={onAdding}
        onShow={onShow}
        onReplace={onReplace}
        onRemove={onRemove}
        onAdd={onAdd}
        onStep={onStep}
      />
      {notices}
      {lapTrace.kind === 'loading' ? (
        <SkeletonChartCard height="280px" />
      ) : lapTrace.kind === 'unavailable' ? (
        <div className="card">
          <p className="list-card-empty">This lap’s line could not be read.</p>
        </div>
      ) : (
        <LapBody
          lap={lap}
          pageName={page.name}
          onNote={onNote}
          shown={{ lap, trace: lapTrace.trace, label: lapName(lap, session), tone: LAP_TONES[0] }}
          set={set}
          hasMap={hasMap}
          layout={layout}
          onLayout={onLayout}
          editing={editing}
        />
      )}
    </>
  )
}

/** A lap of the compare set with its line, as the page draws it. */
type SetLap = ComparedLap & { lap: CorpusLap }

/** What to call a lap beside another: a shared lap by its driver, one of this session by number, others by their session. */
export function lapName(lap: CorpusLap, session: CorpusSession): string {
  if (lap.sharedFrom) return lap.sharedFrom
  if (lap.sessionId === session.id) return `Lap ${lap.lapNumber}`
  const kind = lap.detail.split(' · ')[0] ?? ''
  return `${kind === 'Qualify' ? 'Quali' : kind} lap ${lap.lapNumber}`.trim()
}

/** A lap's name in a title or tooltip: "Lap 5 · 2:05.263", or a shared lap by its driver. */
export function lapTitle(lap: CorpusLap): string {
  return `${lap.sharedFrom ? `${lap.sharedFrom}’s lap` : `Lap ${lap.lapNumber}`} · ${formatLapSeconds(lap.lapTimeSeconds)}`
}

/**
 * The page under the strip: its cards over the chart stack, and while Edit page is on what to add
 * beside them (`ChannelList`). Holds the stretch of the lap the charts show, where the cursor is
 * and the drag that arranges the page (`AnalysisLapArrange.tsx`).
 */
function LapBody({
  lap,
  pageName,
  onNote,
  shown,
  set,
  hasMap,
  layout,
  onLayout,
  editing,
}: {
  lap: CorpusLap
  pageName: string
  onNote: (command: SprintCommand) => Promise<boolean>
  shown: SetLap
  /** The laps compared with, their lines here. */
  set: readonly SetLap[]
  hasMap: boolean
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  editing: boolean
}) {
  const trace = shown.trace
  const [cursor, setCursor] = useState<number | null>(null)
  // The car card keeps showing the last place the cursor was once the pointer leaves the charts.
  const [here, setHere] = useState(0)
  const [view, setView] = useState<LapWindow>(WHOLE_LAP)
  const marks = useMemo(() => lapCorners(trace, trackTurns(lap.context.game, lap.context.trackCourse)), [trace, lap.context.game, lap.context.trackCourse])
  // Compared, the map and where the time goes set the shown lap against the next lap of the set.
  const next = set[0] ?? null
  const nextTrace = next?.trace ?? null
  const comparison = useMemo(() => (nextTrace ? lapMapComparison(trace, nextTrace, marks) : null), [trace, nextTrace, marks])
  const showMap = layout.map && hasMap
  const carAt = cursor ?? here
  const arrange = useArrange(layout, onLayout)
  const hasCards = layout.corners || showMap || layout.car
  return (
    <div className={['analysis-lap-body', editing ? 'editing' : '', arrange.dragging ? 'arranging' : ''].filter(Boolean).join(' ')} role="tabpanel" aria-label={pageName}>
      {editing && <ChannelList trace={trace} hasMap={hasMap} layout={layout} onLayout={onLayout} arrange={arrange} />}
      <div className="lap-page">
        {hasCards && (
          <div className="lap-cards">
            {layout.corners && (
              <CornersCard
                shown={shown}
                next={next}
                comparison={comparison}
                onRemove={() => onLayout({ ...layout, corners: false })}
              />
            )}
            {showMap && (
              <TrackMapCard
                trace={trace}
                marks={marks}
                compared={comparison && next ? { comparison, lapLabel: shown.label, otherLabel: next.label } : null}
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
        <TelemetryCard
          lap={lap}
          onNote={onNote}
          shown={shown}
          set={set}
          marks={marks}
          layout={layout}
          onLayout={onLayout}
          arrange={arrange}
          editing={editing}
          view={view}
          onView={setView}
          cursor={cursor}
          onCursor={(position) => {
            setCursor(position)
            if (position !== null) setHere(position)
          }}
        />
      </div>
      {arrange.dragging && <DragGhost dragging={arrange.dragging} />}
    </div>
  )
}

/** How many corners Where the time goes lists: the ones that cost or won the most. */
const CORNER_ROWS = 5

/**
 * Where the time goes: the shown lap against the next lap of the set — the gap over the lap, then
 * the corners that cost or won the most, each with its share as a bar. Without a lap to compare
 * with it says how to get one.
 */
function CornersCard({ shown, next, comparison, onRemove }: { shown: SetLap; next: SetLap | null; comparison: LapMapComparison | null; onRemove: () => void }) {
  const corners = comparison ? [...comparison.corners].sort((a, b) => Math.abs(b.seconds) - Math.abs(a.seconds)).slice(0, CORNER_ROWS) : []
  const widest = Math.max(0.01, ...corners.map((corner) => Math.abs(corner.seconds)))
  const gap = next ? shown.lap.lapTimeSeconds - next.lap.lapTimeSeconds : null
  return (
    <section className="card lap-corners-card" aria-label="Where the time goes">
      <div className="card-header">
        <h2 className="card-title">{next ? `${shown.label} against ${next.label}` : 'Where the time goes'}</h2>
        <span className="analysis-spacer" />
        <WidgetMenu label="Where the time goes" removeLabel="Remove card" onRemove={onRemove} />
      </div>
      {next && gap !== null ? (
        <>
          <div className={`lap-corners-gap tabular ${gap > 0.0005 ? 'loss' : gap < -0.0005 ? 'gain' : ''}`}>{formatGap(gap)}</div>
          <p className="lap-corners-line tabular">
            {formatLapSeconds(shown.lap.lapTimeSeconds)} against {formatLapSeconds(next.lap.lapTimeSeconds)}
          </p>
          {corners.length > 0 ? (
            <ul className="lap-corners">
              {corners.map((corner) => {
                const label = cornerGapLabel(corner.seconds)
                return (
                  <li key={corner.label} className="lap-corner">
                    <span className="lap-corner-name">{corner.label}</span>
                    <span className="lap-corner-bar" aria-hidden="true">
                      <span className={label.tone ?? ''} style={{ width: `${(Math.abs(corner.seconds) / widest) * 100}%` }} />
                    </span>
                    <span className={`lap-corner-gap tabular ${label.tone ?? ''}`}>{label.text}</span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="list-card-empty">These laps do not say where the time went.</p>
          )}
        </>
      ) : (
        <p className="list-card-empty">Add a lap to compare (+ Lap) to see where the time goes, corner by corner.</p>
      )}
    </section>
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

/** An open layer over the charts: a note being written, one being read (`lapName` when it is another lap's), or one being rewritten. */
type NoteLayer =
  | { kind: 'new'; position: number }
  | { kind: 'read'; note: LapNote; lap: CorpusLap; position: number; lapName: string | null }
  | { kind: 'edit'; note: LapNote; lap: CorpusLap; position: number }

type DrawnLaps = { shown: ComparedLap; set: readonly ComparedLap[] }

const sameLine = (a: ComparedLap, b: ComparedLap | undefined): boolean => b !== undefined && a.trace === b.trace && a.label === b.label && a.tone === b.tone

/**
 * The laps as the charts draw them (line, name, colour): the same object until one of those
 * changes. Every state poll brings new lap objects, which alone must not build the charts again.
 */
function useDrawnLaps(shown: ComparedLap, set: readonly ComparedLap[]): DrawnLaps {
  const held = useRef<DrawnLaps>({ shown, set })
  const last = held.current
  if (!sameLine(shown, last.shown) || set.length !== last.set.length || set.some((lap, index) => !sameLine(lap, last.set[index]))) {
    held.current = { shown, set }
  }
  return held.current
}

/**
 * The chart stack, full width, each chart its own panel with its ⋯ menu (and, while Edit page is
 * on, a grip and a height handle), groups framed under their heads. Over them, a row of pins per lap
 * of the set; a click on the charts (or Enter at the keyboard cursor) writes a note there. While
 * something is dragged, each chart shows what a drop on it would do (`AnalysisLapArrange.tsx`).
 */
function TelemetryCard({
  lap,
  onNote,
  shown,
  set,
  marks,
  layout,
  onLayout,
  arrange,
  editing,
  view,
  onView,
  cursor,
  onCursor,
}: {
  lap: CorpusLap
  onNote: (command: SprintCommand) => Promise<boolean>
  shown: SetLap
  set: readonly SetLap[]
  marks: readonly ChartMark[]
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  arrange: Arrange
  editing: boolean
  /** The stretch of the lap every chart shows, and a change to it (zoom, pan, Whole lap). */
  view: LapWindow
  onView: (view: LapWindow) => void
  cursor: number | null
  onCursor: (position: number | null) => void
}) {
  const [layer, setLayer] = useState<NoteLayer | null>(null)
  // A height being dragged: the chart (by its first channel) and the height so far.
  const [sizing, setSizing] = useState<{ chart: LapChartId; height: number } | null>(null)
  const trace = shown.trace
  const comparing = set.length > 0
  // The page draws again whenever the cursor moves or the state polls; the charts change only with what they draw.
  const drawn = useDrawnLaps(shown, set)
  const charts = useMemo(() => buildLapCharts(layout, drawn.shown, drawn.set), [layout, drawn])
  const meters = lapMeters(trace, lap)
  const placeOf = (position: number) => placeLabel(position, meters, marks)
  const heights = charts.heights.map((height, index) => {
    const owner = charts.owners[index]
    return sizing && owner.kind === 'chart' && owner.draws[0] === sizing.chart ? clampHeight(sizing.height) : height
  })

  // Compared, each row is named (a friend by first name, to fit beside the axis); alone, the one
  // row needs no name. A row with no pin is left out.
  const rowLabel = (of: SetLap) => (of.lap.sharedFrom ? firstName(of.lap.sharedFrom) : of.label)
  const members = [shown, ...set]
  const rows: PinRow[] = members
    .map((member, index) => ({
      key: `lap-${index}`,
      label: comparing ? rowLabel(member) : null,
      other: index > 0,
      pins: lapPins(settingChanges(member.trace), member.lap.notes, lapMeters(member.trace, member.lap)),
    }))
    .filter((row) => row.pins.length > 0)
  const memberOf = (row: PinRow): SetLap => members[Number(row.key.slice('lap-'.length))] ?? shown
  const lines = pinLines(rows)

  // A chart of several panels (the four wheels, compared) has its menu and grip on the first only.
  const menuFor = (index: number) => {
    const owner = charts.owners[index]
    if (owner.kind !== 'chart' || !owner.first) return null
    return <ChartMenu draws={owner.draws} layout={layout} onLayout={onLayout} comparing={comparing} />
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
      onGrab: editing && owner.draws.length > 1 ? (channel, event) => (isChartId(channel) ? arrange.start({ kind: 'channel', id: channel }, LAP_CHART_TITLES[channel], event) : undefined) : undefined,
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
            lapName={layer.lapName}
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
                onNote={(note, row, position) => {
                  const member = memberOf(row)
                  setLayer(layer?.kind === 'read' && layer.note.id === note.id ? null : { kind: 'read', note, lap: member.lap, position, lapName: row.other ? member.label : null })
                }}
              />
              {drawLayer(width)}
            </div>
          )}
          body={(index, width, cursorPosition) => {
            const owner = charts.owners[index]
            return owner.kind === 'chart' && owner.draws[0] === 'settings' && charts.settings ? (
              <CarSettingsLanes chart={charts.settings} width={width} height={heights[index]} view={view} cursorPosition={cursorPosition} lines={lines} compared={comparing} />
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
          {(pedals || draws.includes('tyreTemp')) && (
            <span className="menu-head" role="presentation">
              Show
            </span>
          )}
          {pedals && (
            <button type="button" role="menuitemcheckbox" aria-checked={layout.applied} className="menu-item" disabled={comparing} onClick={() => act({ ...layout, applied: !layout.applied })}>
              {check(layout.applied && !comparing)} What the car got (ABS &amp; TC)
            </button>
          )}
          {draws.includes('tyreTemp') &&
            TYRE_BANDS.map((band) => (
              <button key={band} type="button" role="menuitemradio" aria-checked={layout.tyreBand === band} className="menu-item" onClick={() => act({ ...layout, tyreBand: band })}>
                {check(layout.tyreBand === band)} {band === 'Core' ? 'Core' : `${band} of the tread`}
              </button>
            ))}
          <span className="menu-head" role="presentation">
            Arrange
          </span>
          {draws.length > 1 &&
            draws.map((id) => (
              <button key={id} type="button" role="menuitem" className="menu-item" onClick={() => act(splitChannel(layout, id))}>
                <Split /> {LAP_CHART_TITLES[id]} as its own chart
              </button>
            ))}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={above === null || aboveWhy !== null}
            title={aboveWhy ?? undefined}
            onClick={() => above && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'on', chart: above.draws[0] }))}
          >
            <Layers /> Draw on the chart above
          </button>
          {found?.group ? (
            <button type="button" role="menuitem" className="menu-item" onClick={() => found.group && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'after', anchor: { group: found.group.id } }))}>
              <Ungroup /> Take out of {found.group.name}
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              disabled={above === null}
              onClick={() => above && act(applyDrop(layout, { kind: 'chart', chart: first }, { kind: 'group', chart: above.draws[0] }))}
            >
              <Group /> Group with the chart above
            </button>
          )}
          <button type="button" role="menuitem" className="menu-item" disabled={index <= 0} onClick={() => act(moveChart(layout, first, -1))}>
            <ArrowUp /> Move up
          </button>
          <button type="button" role="menuitem" className="menu-item" disabled={index < 0 || index >= siblings.length - 1} onClick={() => act(moveChart(layout, first, 1))}>
            <ArrowDown /> Move down
          </button>
          <button type="button" role="menuitem" className="menu-item destructive" onClick={() => act(removeChart(layout, first))}>
            <Trash2 /> Remove chart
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
            <Trash2 /> {removeLabel}
          </button>
        </MenuLayer>
      )}
    </>
  )
}

/** Reads one key of browser storage as JSON; null when it is not there or storage is off. */
function readStored(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    return value
  } catch {
    return null
  }
}

/**
 * Keeps the workbook in browser storage: one for every lap, per viewer. A lap layout stored before
 * the workbook (one arrangement for every lap) becomes its Driving page until the workbook is kept.
 */
export function useStoredWorkbook(): [Workbook, (book: Workbook) => void] {
  const [book, setBook] = useState<Workbook>(() => parseWorkbook(readStored(WORKBOOK_KEY), readStored(OLDER_LAYOUT_KEY)))
  useEffect(() => {
    try {
      window.localStorage.setItem(WORKBOOK_KEY, JSON.stringify(storedWorkbook(book)))
    } catch {
      // Storage off (a private profile): the pages still work, they just are not remembered.
    }
  }, [book])
  return [book, setBook]
}

const WORKBOOK_KEY = 'sprint.analysis.workbook'
const OLDER_LAYOUT_KEY = 'sprint.analysis.lapLayout'
