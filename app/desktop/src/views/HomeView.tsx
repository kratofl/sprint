import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Fuel,
  Gauge,
  GripVertical,
  MapPin,
  MoreHorizontal,
  Pencil,
  Radio,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react'
import type { AppView } from '../bridge'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { PageHeader } from '../shell/PageHeader'
import { usePageLayout } from '../shell/pageTools'
import type { RuntimeState } from '../shell/runtime'
import { SkeletonBar, SkeletonPage } from '../shell/Skeleton'
import type { NavigationTarget } from '../shell/ViewRouter'
import { formatGap, formatLapSeconds, parseAnalysisState } from './AnalysisDomain'
import type { CorpusSession } from './AnalysisDomain'
import { TrackName } from './CarBadges'
import { parseDashLayouts } from './DashesDomain'
import { homeDevices } from './HomeDomain'
import { parseHudState } from './HudDomain'
import {
  CHART_IDS,
  FIGURE_IDS,
  RANGES,
  WIDGET_TITLES,
  calendarDay,
  dashboardOf,
  durationAxis,
  formatDuration,
  formatHours,
  isFigureId,
  lapAxis,
  layoutChanged,
  moveWidget,
  moveWidgetTo,
  monthDay,
  onPage,
  overviewPrimary,
  parseOverviewLayout,
  quickFacts,
  rangeLabel,
  replaceWidget,
  resetLayout,
  toggleWidget,
  trendDay,
} from './OverviewDomain'
import type { BestTrend, ChartId, Dashboard as DashboardData, DaysDriven, FigureId, FriendGap, OverviewLayout, OverviewPrimary, QuickFact, QuickId, RangeId, TimeBars, TrackTime, WidgetId } from './OverviewDomain'
import { parsePlans } from './SessionPlannerDomain'
import { kindName } from './SessionsDomain'
import './HomeView.css'

/**
 * Overview: a dashboard. The toolbar holds the time range and the primary (open the running
 * session, or the last one); under it the quick navigation to six features, each with what it
 * holds now; then the figures and the charts, which are widgets: each has ⋯ (change, remove), Edit
 * page adds and moves them and Reset returns Sprint's layout. Everything is worked out in
 * `OverviewDomain.ts` from the sessions the host sends; the layout is kept per viewer.
 */
export function HomeView({
  runtime,
  onNavigate,
  onOpenItem,
  onImportResults,
  onHudSettings,
}: {
  runtime: RuntimeState
  onNavigate: (view: AppView) => void
  onOpenItem: (target: NavigationTarget) => void
  /** Opens the shell's results import dialog; absent when the game has no results archive. */
  onImportResults?: () => void
  /** Tools › HUD settings…: the lap the HUD drives against. */
  onHudSettings: () => void
}) {
  const [layout, setLayout] = useStoredOverview()
  const [editing, setEditing] = useState(false)
  usePageLayout(editing ? null : () => setEditing(true), layoutChanged(layout) ? () => setLayout(resetLayout(layout)) : null)

  if (runtime.kind === 'loading') return <OverviewSkeleton />

  const { sprint } = runtime
  const analysis = parseAnalysisState(sprint)
  const primary = overviewPrimary(analysis.sessions, analysis.recording)
  const facts = quickFacts({
    sessions: analysis.sessions,
    recording: analysis.recording,
    hud: parseHudState(sprint),
    plans: parsePlans(sprint.plans),
    devices: homeDevices(sprint),
    dashCount: parseDashLayouts(sprint.dashLayouts).length,
    game: sprint.firstRun.game,
    link: sprint.link,
    now: Date.now(),
  })
  const open: Record<QuickId, () => void> = {
    sessions: () => onNavigate('Analysis'),
    lap: onHudSettings,
    fuel: () => onOpenItem({ view: 'SessionPlanner', dialog: 'calculator' }),
    dashes: () => onNavigate('Dashes'),
    setups: () => onNavigate('Setups'),
    engineer: () => onNavigate('RaceEngineer'),
  }

  return (
    <div className="overview">
      <PageHeader title="Overview">
        {editing ? (
          <>
            <button
              type="button"
              className="button"
              disabled={!layoutChanged(layout)}
              title={layoutChanged(layout) ? 'The figures and charts Sprint ships with' : 'The page is as Sprint ships it'}
              onClick={() => setLayout(resetLayout(layout))}
            >
              <RotateCcw /> Reset to Sprint’s layout
            </button>
            <button type="button" className="button primary" onClick={() => setEditing(false)}>
              <Check /> Done
            </button>
          </>
        ) : (
          <>
            <RangePicker range={layout.range} onRange={(range) => setLayout({ ...layout, range })} />
            <button type="button" className="button subtle tool" onClick={() => setEditing(true)}>
              <Pencil /> Edit page
            </button>
            <PrimaryButton primary={primary} onOpen={(sessionId) => onOpenItem({ view: 'Analysis', sessionId })} onImportResults={onImportResults} />
          </>
        )}
      </PageHeader>
      <QuickNav facts={facts} open={open} />
      <Dashboard
        sessions={analysis.sessions}
        layout={layout}
        onLayout={setLayout}
        editing={editing}
        onAllTime={() => setLayout({ ...layout, range: 'all' })}
        onImportLap={() => onOpenItem({ view: 'Analysis', importLap: true })}
      />
    </div>
  )
}

function OverviewSkeleton() {
  return (
    <SkeletonPage className="overview">
      <PageHeader title="Overview" />
      <div className="overview-quick">
        {FEATURES.map((feature) => (
          <div key={feature.id} className="card overview-quick-item">
            <span className="overview-quick-icon" />
            <span className="skeleton-stack">
              <SkeletonBar width="88px" />
              <SkeletonBar width="120px" />
            </span>
          </div>
        ))}
      </div>
      <div className="overview-figures">
        {FIGURE_IDS.map((id) => (
          <div key={id} className="card overview-figure">
            <SkeletonBar width="72px" />
            <SkeletonBar width="96px" size="figure" />
          </div>
        ))}
      </div>
    </SkeletonPage>
  )
}

// ── Toolbar ──────────────────────────────────────────────────────────────

/** The time range: a picker showing its value, its choices in a menu. */
function RangePicker({ range, onRange }: { range: RangeId; onRange: (range: RangeId) => void }) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle tool overview-range"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: box.left, y: box.bottom + 4 })
        }}
      >
        <CalendarDays /> {rangeLabel(range)} <ChevronDown />
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label="Time range" width={200} onClose={close}>
          {RANGES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === range}
              className="menu-item"
              onClick={() => {
                onRange(option.id)
                close()
              }}
            >
              <span className="menu-item-check">{option.id === range && <Check />}</span>
              <span className="menu-item-label">{option.label}</span>
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}

/** The one primary: the running session, else the last one; a new driver imports the game's results instead. */
function PrimaryButton({ primary, onOpen, onImportResults }: { primary: OverviewPrimary; onOpen: (sessionId: string) => void; onImportResults?: () => void }) {
  if (primary.kind === 'none' && onImportResults)
    return (
      <button type="button" className="button primary" onClick={onImportResults}>
        <BarChart3 /> Import the game’s results
      </button>
    )
  return (
    <button
      type="button"
      className="button primary"
      disabled={primary.kind === 'none'}
      title={primary.kind === 'none' ? 'Drive a session first' : undefined}
      onClick={() => primary.kind !== 'none' && onOpen(primary.sessionId)}
    >
      <BarChart3 /> {primary.kind === 'running' ? 'Open the running session' : 'Open last session'}
    </button>
  )
}

// ── Quick navigation ─────────────────────────────────────────────────────

const FEATURES: ReadonlyArray<{ id: QuickId; icon: LucideIcon }> = [
  { id: 'sessions', icon: BarChart3 },
  { id: 'lap', icon: Target },
  { id: 'fuel', icon: Fuel },
  { id: 'dashes', icon: Gauge },
  { id: 'setups', icon: SlidersHorizontal },
  { id: 'engineer', icon: Radio },
]

/** The fixed strip of features, each opening its own. */
function QuickNav({ facts, open }: { facts: readonly QuickFact[]; open: Record<QuickId, () => void> }) {
  return (
    <nav className="overview-quick" aria-label="Go to">
      {FEATURES.map(({ id, icon: Icon }) => {
        const fact = facts.find((entry) => entry.id === id)
        return (
          <button key={id} type="button" className="card overview-quick-item" onClick={open[id]} title={fact?.fact}>
            <span className="overview-quick-icon" aria-hidden="true">
              <Icon size={15} />
            </span>
            <span className="overview-quick-text">
              <span className="overview-quick-name">{fact?.name}</span>
              <span className="overview-quick-fact">{fact?.fact}</span>
            </span>
          </button>
        )
      })}
    </nav>
  )
}

// ── The widgets ──────────────────────────────────────────────────────────

const WIDGET_ICONS: Record<WidgetId, LucideIcon> = {
  time: Clock,
  laps: Repeat,
  bests: Trophy,
  clean: CircleCheck,
  weeks: BarChart3,
  trend: TrendingUp,
  tracks: MapPin,
  friends: Users,
  days: CalendarDays,
}

/**
 * The figures in a row and the charts two wide, and while Edit page is on what to add beside them
 * and a grip on each to move it (dragged onto another of its kind, or ← → on the keyboard).
 */
function Dashboard({
  sessions,
  layout,
  onLayout,
  editing,
  onAllTime,
  onImportLap,
}: {
  sessions: readonly CorpusSession[]
  layout: OverviewLayout
  onLayout: (layout: OverviewLayout) => void
  editing: boolean
  onAllTime: () => void
  onImportLap: () => void
}) {
  const data = dashboardOf(sessions, layout.range, Date.now())
  const drag = useWidgetDrag((id, target) => onLayout(moveWidgetTo(layout, id, target)))
  const tools = (id: WidgetId): WidgetTools => ({
    editing,
    over: drag.over === id && drag.dragging !== id,
    layout,
    onLayout,
    onGrab: (event) => drag.start(id, event),
  })
  // Nothing in the range: offer all time. A new driver: say what fills it (the primary imports the game's results).
  const empty = (fills: string): EmptyHint =>
    data.anyEver
      ? { text: `Nothing driven in the ${rangeLabel(layout.range).toLowerCase()}.`, action: layout.range === 'all' ? null : { label: 'Show all time', run: onAllTime } }
      : { text: fills, action: null }
  const noFriend: EmptyHint = { text: 'No friend has shared a lap where you drove.', action: { label: 'Import a friend’s lap…', run: onImportLap } }

  return (
    <div className={editing ? 'overview-body editing' : 'overview-body'}>
      {editing && <AddList layout={layout} onLayout={onLayout} />}
      <div className={drag.dragging ? 'overview-widgets dragging' : 'overview-widgets'}>
        {layout.figures.length > 0 && (
          <div className="overview-figures">
            {layout.figures.map((id) => (
              <FigureCard key={id} id={id} figure={data.figures[id]} tools={tools(id)} />
            ))}
          </div>
        )}
        {layout.charts.length > 0 && (
          <div className="overview-charts">
            {layout.charts.map((id) => (
              <ChartCard key={id} id={id} note={chartNote(id, data)} tools={tools(id)}>
                {id === 'weeks' ? (
                  <TimeBarsChart bars={data.bars} empty={empty('Your time on track shows here once you drive.')} />
                ) : id === 'trend' ? (
                  <TrendChart trend={data.trend} empty={empty('Your best lap of each session shows here, against your friends’.')} />
                ) : id === 'tracks' ? (
                  <TrackBars tracks={data.tracks} empty={empty('The tracks you drive show here, longest first.')} />
                ) : id === 'friends' ? (
                  <FriendsTable rows={data.friends} empty={data.anyEver && data.tracks.length === 0 ? empty('') : noFriend} />
                ) : (
                  <DaysCalendar days={data.days} />
                )}
              </ChartCard>
            ))}
          </div>
        )}
        {layout.figures.length === 0 && layout.charts.length === 0 && (
          <div className="card overview-empty">
            <span>Nothing on the page.</span>
            <button type="button" className="text-button" onClick={() => onLayout(resetLayout(layout))}>
              Reset to Sprint’s layout
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** What a chart says beside its title. */
function chartNote(id: ChartId, data: DashboardData): string | null {
  switch (id) {
    case 'weeks':
      return `hours per ${data.bars.unit}`
    case 'trend':
      return data.trend ? `${data.trend.track} · ${data.trend.marks.car} · per session` : null
    case 'tracks':
      return 'time per track'
    case 'friends':
      return 'your best per track'
    case 'days':
      return `${data.days.driven} of ${data.days.days} days`
  }
}

/** What Edit page gives each widget: its grip, whether a drag is over it, and the layout to change. */
type WidgetTools = { editing: boolean; over: boolean; layout: OverviewLayout; onLayout: (layout: OverviewLayout) => void; onGrab: (event: ReactPointerEvent<HTMLButtonElement>) => void }

function FigureCard({ id, figure, tools }: { id: FigureId; figure: { value: string; note: string }; tools: WidgetTools }) {
  return (
    <section className={tools.over ? 'card overview-figure over' : 'card overview-figure'} data-widget={id} aria-label={WIDGET_TITLES[id]}>
      <div className="overview-widget-head">
        {tools.editing && <Grip id={id} tools={tools} />}
        <span className="kpi-label">{WIDGET_TITLES[id]}</span>
        <WidgetMenu id={id} tools={tools} />
      </div>
      <span className="kpi-value tabular">{figure.value}</span>
      <span className="overview-note">{figure.note}</span>
    </section>
  )
}

function ChartCard({ id, note, tools, children }: { id: ChartId; note: string | null; tools: WidgetTools; children: ReactNode }) {
  return (
    <section className={tools.over ? 'card overview-chart over' : 'card overview-chart'} data-widget={id} aria-label={WIDGET_TITLES[id]}>
      <div className="overview-widget-head">
        {tools.editing && <Grip id={id} tools={tools} />}
        <h2 className="overview-chart-title">{WIDGET_TITLES[id]}</h2>
        {note && <span className="overview-note">{note}</span>}
        <WidgetMenu id={id} tools={tools} />
      </div>
      {children}
    </section>
  )
}

function Grip({ id, tools }: { id: WidgetId; tools: WidgetTools }) {
  return (
    <button
      type="button"
      className="overview-grip"
      aria-label={`Move ${WIDGET_TITLES[id]}: drag, or press the arrow keys`}
      title="Drag onto another to move it there"
      onPointerDown={tools.onGrab}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0
        if (step === 0) return
        event.preventDefault()
        tools.onLayout(moveWidget(tools.layout, id, step))
      }}
    >
      <GripVertical size={14} />
    </button>
  )
}

const MENU_WIDTH = 240

/** A widget's ⋯: change it to another of its kind (those on the page greyed), or take it off. */
function WidgetMenu({ id, tools }: { id: WidgetId; tools: WidgetTools }) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }
  const act = (layout: OverviewLayout) => {
    close()
    tools.onLayout(layout)
  }
  const kin: readonly WidgetId[] = isFigureId(id) ? FIGURE_IDS : CHART_IDS
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-button overview-more"
        aria-label={`${WIDGET_TITLES[id]} options`}
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: Math.max(8, box.right - MENU_WIDTH), y: box.bottom + 4 })
        }}
      >
        <MoreHorizontal size={16} />
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label={WIDGET_TITLES[id]} width={MENU_WIDTH} onClose={close}>
          <span className="menu-head">Change to</span>
          {kin.map((other) => {
            const Icon = WIDGET_ICONS[other]
            const here = onPage(tools.layout, other)
            return (
              <button
                key={other}
                type="button"
                role="menuitemradio"
                aria-checked={other === id}
                className="menu-item"
                disabled={here && other !== id}
                title={here && other !== id ? 'Already on the page' : undefined}
                onClick={() => (other === id ? close() : act(replaceWidget(tools.layout, id, other)))}
              >
                <Icon />
                <span className="menu-item-label">{WIDGET_TITLES[other]}</span>
                {other === id && <Check className="menu-item-check" />}
              </button>
            )
          })}
          <span className="menu-head">This widget</span>
          <button type="button" role="menuitem" className="menu-item destructive" onClick={() => act(toggleWidget(tools.layout, id))}>
            <Trash2 />
            <span className="menu-item-label">Remove from the page</span>
          </button>
        </MenuLayer>
      )}
    </>
  )
}

/** Edit page's list beside the widgets: every figure and chart, a click puts it on the page or takes it off. */
function AddList({ layout, onLayout }: { layout: OverviewLayout; onLayout: (layout: OverviewLayout) => void }) {
  const row = (id: WidgetId) => {
    const Icon = WIDGET_ICONS[id]
    const on = onPage(layout, id)
    return (
      <button key={id} type="button" className="overview-add-item" aria-pressed={on} title={on ? 'On the page: click to take it off' : 'Click to add it at the end'} onClick={() => onLayout(toggleWidget(layout, id))}>
        <Icon size={14} className="overview-add-icon" />
        <span className="overview-add-name">{WIDGET_TITLES[id]}</span>
      </button>
    )
  }
  return (
    <aside className="overview-add" aria-label="Add to the page">
      <div className="overview-add-head">
        Add to the page
        <span className="overview-add-sub">Click to add, or to take off</span>
      </div>
      <div role="group" aria-label="Figures" className="overview-add-group">
        <div className="overview-add-group-head">Figures</div>
        {FIGURE_IDS.map(row)}
      </div>
      <div role="group" aria-label="Charts" className="overview-add-group">
        <div className="overview-add-group-head">Charts</div>
        {CHART_IDS.map(row)}
      </div>
    </aside>
  )
}

/** Dragging a grip: the widget under the pointer is where it goes, if it is of the same kind. */
function useWidgetDrag(onDrop: (id: WidgetId, target: WidgetId) => void) {
  const [state, setState] = useState<{ dragging: WidgetId; over: WidgetId | null } | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const drop = useRef(onDrop)
  useEffect(() => {
    drop.current = onDrop
  })
  useEffect(() => () => stop.current?.(), [])
  const widgetAt = (x: number, y: number): WidgetId | null => {
    const name = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-widget]')?.dataset.widget
    return [...FIGURE_IDS, ...CHART_IDS].find((id) => id === name) ?? null
  }
  const start = (id: WidgetId, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    setState({ dragging: id, over: null })
    const move = (moved: PointerEvent) => setState({ dragging: id, over: widgetAt(moved.clientX, moved.clientY) })
    const end = (ended: PointerEvent) => {
      finish()
      const target = widgetAt(ended.clientX, ended.clientY)
      if (target !== null && target !== id) drop.current(id, target)
    }
    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', finish)
      stop.current = null
      setState(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', finish)
    stop.current = finish
  }
  return { dragging: state?.dragging ?? null, over: state?.over ?? null, start }
}

// ── Charts ───────────────────────────────────────────────────────────────

/** What a chart with nothing to draw says, and the one thing that fills it. */
type EmptyHint = { text: string; action: { label: string; run: () => void } | null }

function ChartEmpty({ empty }: { empty: EmptyHint }) {
  return (
    <div className="overview-chart-empty">
      <span>{empty.text}</span>
      {empty.action && (
        <button type="button" className="text-button" onClick={empty.action.run}>
          {empty.action.label}
        </button>
      )}
    </div>
  )
}

/** A hovered mark's tip, beside it in the plot (left of it on the right third). */
function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className={x > 0.66 ? 'menu-flyout overview-tip left' : 'menu-flyout overview-tip'} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} role="status">
      {children}
    </div>
  )
}

/** The value axis's gridlines and labels, under the marks. */
function Grid({ ticks, at }: { ticks: ReadonlyArray<{ value: number; label: string }>; at: (value: number) => number }) {
  return (
    <>
      {ticks.map((tick) => (
        <span key={tick.value} className="overview-grid" style={{ top: `${at(tick.value) * 100}%` }} aria-hidden="true">
          <span className="overview-tick tabular">{tick.label}</span>
        </span>
      ))}
    </>
  )
}

const BUCKET_WORD: Record<TimeBars['unit'], string> = { day: '', week: 'Week of ', month: '' }

/** Time on track per day, week or month: bars from the baseline, the current one in the label colour. */
function TimeBarsChart({ bars, empty }: { bars: TimeBars; empty: EmptyHint }) {
  const [hover, setHover] = useState<number | null>(null)
  if (bars.buckets.every((bucket) => bucket.sessions === 0)) return <ChartEmpty empty={empty} />
  const axis = durationAxis(Math.max(...bars.buckets.map((bucket) => bucket.seconds)))
  const at = (seconds: number) => 1 - seconds / axis.max
  const every = Math.ceil(bars.buckets.length / 6)
  const shown = hover === null ? null : bars.buckets[hover]
  return (
    <div className="overview-plot-frame">
      <div className="overview-plot">
        <Grid ticks={axis.ticks} at={at} />
        <div className="overview-bars">
          {bars.buckets.map((bucket, index) => (
            <button
              key={bucket.from}
              type="button"
              className="overview-bar-slot"
              aria-label={`${BUCKET_WORD[bars.unit]}${bucket.label}: ${formatDuration(bucket.seconds)}`}
              onPointerEnter={() => setHover(index)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
            >
              {bucket.seconds > 0 && <span className={bucket.current ? 'overview-bar current' : 'overview-bar'} style={{ height: `${(1 - at(bucket.seconds)) * 100}%` }} />}
            </button>
          ))}
        </div>
        {shown && hover !== null && (
          <Tip x={(hover + 0.5) / bars.buckets.length} y={at(shown.seconds)}>
            <span className="overview-dim">
              {BUCKET_WORD[bars.unit]}
              {shown.label}
              {shown.current ? ' · so far' : ''}
            </span>
            <span className="overview-tip-value tabular">{formatDuration(shown.seconds)}</span>
            <span className="overview-dim">{shown.sessions === 1 ? '1 session' : `${shown.sessions} sessions`}</span>
          </Tip>
        )}
      </div>
      <div className="overview-x" aria-hidden="true">
        {bars.buckets.map((bucket, index) => (
          <span key={bucket.from} className="overview-x-label">
            {index % every === 0 || index === bars.buckets.length - 1 ? bucket.label : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Your best lap per session at your most-driven car and track, faster higher, against the fastest friend's (dashed). */
function TrendChart({ trend, empty }: { trend: BestTrend | null; empty: EmptyHint }) {
  const [hover, setHover] = useState<number | null>(null)
  if (trend === null) return <ChartEmpty empty={empty} />
  const times = [...trend.points.map((point) => point.seconds), ...(trend.friend ? [trend.friend.seconds] : [])]
  const axis = lapAxis(times)
  // Faster is higher: the axis's minimum at the top.
  const at = (seconds: number) => (seconds - axis.min) / (axis.max - axis.min)
  const count = trend.points.length
  const x = (index: number) => (count === 1 ? 0.5 : index / (count - 1))
  const last = trend.points[count - 1]
  const shown = hover === null ? null : trend.points[hover]
  return (
    <div className="overview-plot-frame">
      <div className="overview-legend" aria-hidden="true">
        <span className="overview-key">
          <span className="overview-swatch you" /> You
        </span>
        {trend.friend && (
          <span className="overview-key">
            <span className="overview-swatch friend" /> {trend.friend.who}
          </span>
        )}
      </div>
      <div className="overview-plot trend">
        <Grid ticks={axis.ticks} at={at} />
        <div className="overview-lines">
          <svg className="overview-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            {trend.friend && <line className="overview-friend-line" x1={0} x2={1000} y1={at(trend.friend.seconds) * 100} y2={at(trend.friend.seconds) * 100} />}
            {count > 1 && <polyline className="overview-line" points={trend.points.map((point, index) => `${x(index) * 1000},${at(point.seconds) * 100}`).join(' ')} />}
          </svg>
          {trend.friend && (
            <span className="overview-direct tabular" style={{ top: `${at(trend.friend.seconds) * 100}%` }}>
              {trend.friend.who.split(' ')[0]} {formatLapSeconds(trend.friend.seconds)}
            </span>
          )}
          {last && (
            <span className="overview-direct strong tabular" style={{ top: `${at(last.seconds) * 100}%` }}>
              You {formatLapSeconds(last.seconds)}
            </span>
          )}
          {trend.points.map((point, index) => (
            <button
              key={point.sessionId}
              type="button"
              className={index === count - 1 ? 'overview-dot last' : 'overview-dot'}
              style={{ left: `${x(index) * 100}%`, top: `${at(point.seconds) * 100}%` }}
              aria-label={`${kindName(point.kind)}, ${trendDay(point.startedAt)}: ${formatLapSeconds(point.seconds)}`}
              onPointerEnter={() => setHover(index)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
            />
          ))}
          {shown && hover !== null && (
            <Tip x={x(hover)} y={at(shown.seconds)}>
              <span className="overview-dim">
                {kindName(shown.kind)} · {trendDay(shown.startedAt)}
              </span>
              <span className="overview-tip-value tabular">{formatLapSeconds(shown.seconds)}</span>
              {trend.friend && (
                <span className="overview-dim tabular">
                  {formatGap(shown.seconds - trend.friend.seconds)} to {trend.friend.who}
                </span>
              )}
            </Tip>
          )}
        </div>
      </div>
      <div className="overview-x trend" aria-hidden="true">
        <span>{trend.points[0] ? trendDay(trend.points[0].startedAt) : ''}</span>
        <span>{last && count > 1 ? trendDay(last.startedAt) : ''}</span>
      </div>
    </div>
  )
}

/** Time per track, longest first; the top one in the label colour. */
function TrackBars({ tracks, empty }: { tracks: readonly TrackTime[]; empty: EmptyHint }) {
  if (tracks.length === 0) return <ChartEmpty empty={empty} />
  const longest = Math.max(...tracks.map((track) => track.seconds), 1)
  return (
    <ul className="overview-hbars" aria-label="Time per track">
      {tracks.map((track, index) => (
        <li key={track.circuitId} className="overview-hbar" title={`${track.track}: ${formatDuration(track.seconds)}, ${track.sessions === 1 ? '1 session' : `${track.sessions} sessions`}`}>
          <TrackName track={track.track} country={track.country} />
          <span className="overview-hbar-track">
            <span className={index === 0 ? 'overview-hbar-fill top' : 'overview-hbar-fill'} style={{ width: `${(track.seconds / longest) * 100}%` }} />
          </span>
          <span className="overview-dim tabular">{formatHours(track.seconds)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Your best per track against the fastest friend there. */
function FriendsTable({ rows, empty }: { rows: readonly FriendGap[]; empty: EmptyHint }) {
  if (rows.length === 0) return <ChartEmpty empty={empty} />
  return (
    <div className="overview-table" role="table" aria-label="Against your friends">
      <div className="overview-trow head" role="row">
        <span role="columnheader">Track</span>
        <span role="columnheader" className="num">
          Your best
        </span>
        <span role="columnheader">Fastest friend</span>
        <span role="columnheader" className="num">
          Gap
        </span>
      </div>
      {rows.map((row) => (
        <div key={row.circuitId} className="overview-trow" role="row" title={row.car}>
          <span role="cell">
            <TrackName track={row.track} country={row.country} />
          </span>
          <span role="cell" className="num tabular">
            {formatLapSeconds(row.yours)}
          </span>
          <span role="cell" className="overview-dim">
            {row.friend}
          </span>
          <span role="cell" className="num tabular">
            {formatGap(row.gap)}
          </span>
        </div>
      ))}
    </div>
  )
}

/** The days driven, a column a week; a darker cell is a longer day. */
function DaysCalendar({ days }: { days: DaysDriven }) {
  const first = days.cells[0]
  return (
    <div className="overview-calendar">
      <div className="overview-calendar-grid" style={{ gridTemplateColumns: `repeat(${days.weeks}, minmax(0, 18px))` }} role="img" aria-label={`Driven on ${days.driven} of ${days.days} days`}>
        {days.cells.map((cell) => (
          <span
            key={cell.day}
            className={cell.level === null ? 'overview-cell future' : `overview-cell l${cell.level}`}
            title={cell.level === null ? undefined : `${calendarDay(cell.day)}: ${cell.sessions === 0 ? 'not driven' : formatDuration(cell.seconds)}`}
          />
        ))}
      </div>
      <div className="overview-calendar-foot overview-dim" aria-hidden="true">
        <span>{first ? monthDay(first.day) : ''}</span>
        <span className="overview-spacer" />
        <span>Less</span>
        {[0, 1, 2, 3].map((level) => (
          <span key={level} className={`overview-cell small l${level}`} />
        ))}
        <span>More</span>
      </div>
    </div>
  )
}

// ── Storage ──────────────────────────────────────────────────────────────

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

/** Keeps the Overview's range and widgets in browser storage, per viewer, as the lap workbook keeps its pages. */
function useStoredOverview(): [OverviewLayout, (layout: OverviewLayout) => void] {
  const [layout, setLayout] = useState<OverviewLayout>(() => parseOverviewLayout(readStored(OVERVIEW_KEY)))
  useEffect(() => {
    try {
      window.localStorage.setItem(OVERVIEW_KEY, JSON.stringify(layout))
    } catch {
      // Storage off (a private profile): the page still works, it just is not remembered.
    }
  }, [layout])
  return [layout, setLayout]
}

const OVERVIEW_KEY = 'sprint.overview.layout'
