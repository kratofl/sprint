import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  Ban,
  Car,
  ChevronDown,
  ChevronRight,
  ChevronsUp,
  CircleDot,
  CircleGauge,
  Cog,
  Disc,
  Flame,
  Fuel,
  Gauge,
  GripVertical,
  Layers,
  Map as MapIcon,
  MoreHorizontal,
  MoveVertical,
  OctagonMinus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RotateCw,
  SlidersHorizontal,
  Spline,
  Thermometer,
  WavesVertical,
  Weight,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import type { LapChannelTrace } from './AnalysisDomain'
import { chartRecorded } from './AnalysisLapCharts'
import { LAP_CHART_GROUPS, applyDrop, dropCheck, foldGroup, grabbedChannels, isChartId, moveGroup, onPage, removeGroup, renameGroup, toggleChannel, ungroup } from './AnalysisLapLayout'
import type { Drop, Grab, LapChartId, LapLayout, PageGroup } from './AnalysisLapLayout'

/**
 * Arranging the lap page by hand: a chart, a channel or a group is dragged by its handle (a grip,
 * a row of the channel list, a channel's name in a shared chart's legend) and dropped next to a
 * chart, on it (drawn there too), along its foot (grouped with it), into a group, or back on the
 * channel list (off the page). While a drag is on, every chart that cannot take what is dragged
 * is greyed; the one under the pointer says why. There is no edit mode: the handles are always
 * there, and every move has a keyboard way too (the grips' arrow keys, each ⋯ menu).
 */

/** A drag under way: what it carries, where the pointer is, where it would land and why it cannot. */
export type Dragging = { grab: Grab; label: string; carried: LapChartId[]; x: number; y: number; drop: Drop | null; refused: string | null }

/** How far a press moves before it is a drag rather than a click. */
const DRAG_THRESHOLD_PX = 4
/** The band along a chart's top that puts a drop before it, and along its foot that groups. */
const EDGE_PX = 14
const FOOT_PX = 40

/** The chart a panel draws (`data-chart`, its channels), and the one to anchor a drop on: one the drag does not carry. */
function panelAnchor(panel: HTMLElement, carried: readonly LapChartId[]): { draws: LapChartId[]; anchor: LapChartId } | null {
  const draws = (panel.dataset.chart ?? '').split(',').filter(isChartId)
  const anchor = draws.find((id) => !carried.includes(id)) ?? draws[0]
  return anchor ? { draws, anchor } : null
}

/** Where a drop at a point in the window lands, or null where nothing would take it. */
function dropAt(x: number, y: number, grab: Grab, layout: LapLayout): Drop | null {
  const element = document.elementFromPoint(x, y)
  if (!element) return null
  const carried = grabbedChannels(layout, grab)
  if (element.closest('.analysis-channels')) return grab.kind !== 'group' && carried.some((id) => onPage(layout).includes(id)) ? { kind: 'off' } : null
  const head = element.closest<HTMLElement>('[data-group-head]')
  const group = head?.dataset.groupHead
  if (group) return grab.kind === 'group' ? { kind: 'before', anchor: { group } } : { kind: 'into', group }
  const column = element.closest('.analysis-telemetry-card')
  if (!column) return null
  const panel = element.closest<HTMLElement>('[data-chart]')
  if (panel) {
    const found = panelAnchor(panel, carried)
    if (!found) return null
    const box = panel.getBoundingClientRect()
    const chart = { chart: found.anchor }
    if (grab.kind === 'group') return { kind: y < box.top + box.height / 2 ? 'before' : 'after', anchor: chart }
    if (y < box.top + EDGE_PX) return { kind: 'before', anchor: chart }
    if (y > box.bottom - FOOT_PX) return { kind: 'group', chart: found.anchor }
    return { kind: 'on', chart: found.anchor }
  }
  // Between charts, or past them: next to the nearest.
  const panels = [...column.querySelectorAll<HTMLElement>('[data-chart]')]
  const below = panels.find((candidate) => {
    const box = candidate.getBoundingClientRect()
    return y < box.top + box.height / 2
  })
  const near = below ?? panels[panels.length - 1]
  const found = near ? panelAnchor(near, carried) : null
  if (!found) return { kind: 'end' }
  return { kind: below ? 'before' : 'after', anchor: { chart: found.anchor } }
}

/**
 * The drag of the lap page: `start` on a handle's pointerdown; the drag begins once the pointer
 * moves, follows it over the page, and lands (or not) on release. Escape calls it off. A press
 * that never moved stays a click.
 */
export function useArrange(layout: LapLayout, onLayout: (layout: LapLayout) => void) {
  const [dragging, setDragging] = useState<Dragging | null>(null)
  const latest = useRef({ layout, onLayout })
  latest.current = { layout, onLayout }
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const start = (grab: Grab, label: string, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    stop.current?.()
    const from = { x: event.clientX, y: event.clientY }
    let live = false
    const at = (x: number, y: number): Dragging => {
      const current = latest.current.layout
      const drop = dropAt(x, y, grab, current)
      return { grab, label, carried: grabbedChannels(current, grab), x, y, drop, refused: drop ? dropCheck(current, grab, drop) : null }
    }
    const move = (moved: PointerEvent) => {
      if (!live && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < DRAG_THRESHOLD_PX) return
      if (!live) window.getSelection()?.removeAllRanges()
      live = true
      setDragging(at(moved.clientX, moved.clientY))
    }
    const end = (released: PointerEvent) => {
      cleanup()
      if (!live) return
      const landed = at(released.clientX, released.clientY)
      setDragging(null)
      // The click that ends a drag is not a click on what it started from.
      const swallow = (click: MouseEvent) => {
        click.stopPropagation()
        click.preventDefault()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
      if (landed.drop && landed.refused === null) latest.current.onLayout(applyDrop(latest.current.layout, grab, landed.drop))
    }
    const key = (pressed: KeyboardEvent) => {
      if (pressed.key !== 'Escape') return
      cleanup()
      setDragging(null)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key)
      stop.current = null
    }
    const cancel = () => {
      cleanup()
      setDragging(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key)
    stop.current = cancel
  }

  return { dragging, start }
}

export type Arrange = ReturnType<typeof useArrange>

/** What is being dragged, under the pointer: its name, struck through where it cannot land. */
export function DragGhost({ dragging }: { dragging: Dragging }) {
  return (
    <div className={dragging.refused ? 'analysis-drag-ghost refused' : 'analysis-drag-ghost'} style={{ left: dragging.x + 14, top: dragging.y + 10 }} aria-hidden="true">
      {dragging.refused && <Ban size={13} />}
      {dragging.label}
    </div>
  )
}

/** A grip that moves what it belongs to: dragged with the pointer, or one place with ↑ ↓. */
export function Grip({ label, onPointerDown, onMove }: { label: string; onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void; onMove: (direction: -1 | 1) => void }) {
  return (
    <button
      type="button"
      className="analysis-grip analysis-chart-control"
      aria-label={`Move ${label}: drag, or press up and down`}
      title="Drag to move, or onto another chart"
      onPointerDown={onPointerDown}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        onMove(event.key === 'ArrowUp' ? -1 : 1)
      }}
    >
      <GripVertical size={14} />
    </button>
  )
}

/** The handle along a chart's foot that sets its height: dragged, or 8 px a step with ↑ ↓; a double-click goes back to its own. */
export function HeightHandle({ label, height, onSizing, onHeight }: { label: string; height: number; onSizing: (height: number | null) => void; onHeight: (height: number | null) => void }) {
  // Ends a drag still running when the handle goes away (its chart removed mid-drag).
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const start = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const from = event.clientY
    let latest = height
    const move = (moved: PointerEvent) => {
      latest = height + moved.clientY - from
      onSizing(latest)
    }
    const finish = (keep: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', cancel)
      stop.current = null
      onSizing(null)
      if (keep && latest !== height) onHeight(latest)
    }
    const end = () => finish(true)
    // A cancelled pointer (the system took it) keeps the height the chart had.
    const cancel = () => finish(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', cancel)
    stop.current = cancel
  }
  const key = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    onHeight(height + (event.key === 'ArrowDown' ? 8 : -8))
  }
  return (
    <div
      className="analysis-height-handle analysis-chart-control"
      role="separator"
      aria-orientation="horizontal"
      aria-label={`${label} height`}
      aria-valuenow={Math.round(height)}
      tabIndex={0}
      title="Drag to set the height; double-click for its own"
      onPointerDown={start}
      onKeyDown={key}
      onDoubleClick={() => onHeight(null)}
    />
  )
}

/**
 * The channel list beside the charts: every channel by part of the car, ticked while on the page.
 * A click puts one on the page as its own chart (or takes it off); a drag takes it onto a chart,
 * beside one, or into a group. The cards beside the charts close the list. Folded, it is a rail.
 */
export function ChannelList({
  trace,
  hasMap,
  layout,
  onLayout,
  arrange,
}: {
  trace: LapChannelTrace
  hasMap: boolean
  layout: LapLayout
  onLayout: (layout: LapLayout) => void
  arrange: Arrange
}) {
  if (!layout.channels) {
    return (
      <aside className="analysis-channels folded" aria-label="Channels">
        <button type="button" className="icon-button" aria-label="Show channels" title="Show channels" onClick={() => onLayout({ ...layout, channels: true })}>
          <PanelLeftOpen size={16} />
        </button>
      </aside>
    )
  }
  const shown = new Set(onPage(layout))
  // A channel is a chip to pick up; one already on the page stays, muted, to drag again or click off.
  const row = (id: LapChartId, name: string) => {
    const on = shown.has(id)
    const recorded = chartRecorded(id, trace)
    const Icon = CHANNEL_ICONS[id]
    return (
      <button
        key={id}
        type="button"
        className="analysis-channel"
        aria-pressed={on}
        disabled={!on && !recorded}
        title={!on && !recorded ? 'Not recorded for this lap' : on ? 'On the page: drag onto a chart, or click to take it off' : 'Drag onto a chart, or click to add it at the end'}
        onPointerDown={(event) => (on || recorded) && arrange.start({ kind: 'channel', id }, name, event)}
        onClick={() => onLayout(toggleChannel(layout, id))}
      >
        <GripVertical size={12} className="analysis-channel-grip" />
        <Icon size={14} className="analysis-channel-icon" />
        <span className="analysis-channel-name">{name}</span>
      </button>
    )
  }
  const card = (name: string, Icon: LucideIcon, on: boolean, available: boolean, toggle: () => void) => (
    <button
      key={name}
      type="button"
      className="analysis-channel beside"
      aria-pressed={on}
      disabled={!on && !available}
      title={!available ? 'This lap has no positions to draw' : on ? 'Beside the charts: click to hide it' : 'Click to show it beside the charts'}
      onClick={toggle}
    >
      <Icon size={14} className="analysis-channel-icon" />
      <span className="analysis-channel-name">{name}</span>
    </button>
  )

  return (
    <aside className="analysis-channels" aria-label="Channels">
      <div className="analysis-channels-head">
        <span className="analysis-channels-title">
          Channels
          <span className="analysis-channels-sub">Drag onto a chart</span>
        </span>
        <button type="button" className="icon-button" aria-label="Hide channels" title="Hide channels" onClick={() => onLayout({ ...layout, channels: false })}>
          <PanelLeftClose size={16} />
        </button>
      </div>
      {LAP_CHART_GROUPS.map((group) => (
        <div key={group.title} role="group" aria-label={group.title} className="analysis-channel-group">
          <div className="analysis-channel-group-head">{group.title}</div>
          {group.charts.map((chart) => row(chart.id, chart.name))}
        </div>
      ))}
      <div role="group" aria-label="Beside the charts" className="analysis-channel-group">
        <div className="analysis-channel-group-head">Beside the charts</div>
        {card('Track map', MapIcon, layout.map && hasMap, hasMap, () => onLayout({ ...layout, map: !layout.map }))}
        {card('Car', Car, layout.car, true, () => onLayout({ ...layout, car: !layout.car }))}
      </div>
    </aside>
  )
}

/** What each channel is, at a glance in the list. */
const CHANNEL_ICONS: Record<LapChartId, LucideIcon> = {
  speed: Gauge,
  throttle: ChevronsUp,
  brake: OctagonMinus,
  steering: RotateCw,
  gear: Cog,
  settings: SlidersHorizontal,
  rpm: CircleGauge,
  fuel: Fuel,
  energy: Zap,
  tyreTemp: Thermometer,
  tyrePressure: CircleDot,
  tyreWear: Disc,
  brakeTemp: Flame,
  rideHeight: MoveVertical,
  suspension: WavesVertical,
  wheelLoad: Weight,
  wheelSlip: Spline,
}

const MENU_WIDTH = 230

/**
 * A group's head: its grip, a fold, its name (a double-click or the pencil renames it), how many
 * charts it holds, and its ⋯ (rename, move, ungroup, remove). While a chart is dragged over it,
 * it takes it in.
 */
export function GroupHead({ group, layout, onLayout, arrange }: { group: PageGroup; layout: LapLayout; onLayout: (layout: LapLayout) => void; arrange: Arrange }) {
  const [renaming, setRenaming] = useState(false)
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const more = useRef<HTMLButtonElement | null>(null)
  const drop = arrange.dragging?.drop
  const into = drop?.kind === 'into' && drop.group === group.id
  const before = drop?.kind === 'before' && 'group' in drop.anchor && drop.anchor.group === group.id && arrange.dragging?.grab.kind === 'group' && arrange.dragging.grab.group !== group.id
  const count = group.charts.length
  const close = () => {
    setMenuAt(null)
    more.current?.focus()
  }
  const act = (next: LapLayout) => {
    close()
    onLayout(next)
  }
  const at = layout.items.indexOf(group)

  return (
    <div
      className={['analysis-group-head', group.folded ? 'folded' : '', into ? 'drop-into' : '', before ? 'drop-before' : ''].filter(Boolean).join(' ')}
      data-group-head={group.id}
      role="group"
      aria-label={`Group ${group.name}`}
    >
      <Grip label={`the ${group.name} group`} onPointerDown={(event) => arrange.start({ kind: 'group', group: group.id }, group.name, event)} onMove={(direction) => onLayout(moveGroup(layout, group.id, direction))} />
      <button
        type="button"
        className="icon-button analysis-group-fold"
        aria-expanded={!group.folded}
        aria-label={group.folded ? `Open ${group.name}` : `Fold ${group.name}`}
        title={group.folded ? 'Open' : 'Fold'}
        onClick={() => onLayout(foldGroup(layout, group.id, !group.folded))}
      >
        {group.folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </button>
      <Layers size={14} className="analysis-group-icon" />
      {renaming ? (
        <input
          className="analysis-group-rename"
          aria-label="Group name"
          defaultValue={group.name}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            setRenaming(false)
            onLayout(renameGroup(layout, group.id, event.currentTarget.value))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              event.currentTarget.value = group.name
              event.currentTarget.blur()
            }
          }}
        />
      ) : (
        <span className="analysis-group-name" onDoubleClick={() => setRenaming(true)}>
          {group.name}
        </span>
      )}
      {!renaming && (
        <button type="button" className="icon-button analysis-group-pencil" aria-label={`Rename ${group.name}`} title="Rename" onClick={() => setRenaming(true)}>
          <Pencil size={12} />
        </button>
      )}
      <span className="analysis-group-count">{count === 1 ? '1 chart' : `${count} charts`}</span>
      {into && <span className="analysis-drop-pill">Add to {group.name}</span>}
      <span className="analysis-spacer" />
      <button
        ref={more}
        type="button"
        className="icon-button analysis-chart-more"
        aria-label={`${group.name} options`}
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
        <MenuLayer anchor={menuAt} label={group.name} width={MENU_WIDTH} onClose={close}>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close()
              setRenaming(true)
            }}
          >
            Rename
          </button>
          <button type="button" role="menuitem" className="menu-item" disabled={at <= 0} onClick={() => act(moveGroup(layout, group.id, -1))}>
            Move up
          </button>
          <button type="button" role="menuitem" className="menu-item" disabled={at < 0 || at >= layout.items.length - 1} onClick={() => act(moveGroup(layout, group.id, 1))}>
            Move down
          </button>
          <button type="button" role="menuitem" className="menu-item analysis-menu-split" onClick={() => act(ungroup(layout, group.id))}>
            Ungroup
          </button>
          <button type="button" role="menuitem" className="menu-item destructive" onClick={() => act(removeGroup(layout, group.id))}>
            Remove group and its charts
          </button>
        </MenuLayer>
      )}
    </div>
  )
}
