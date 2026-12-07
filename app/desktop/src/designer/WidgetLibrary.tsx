import { useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import { Layers, type LucideIcon } from 'lucide-react'
import { isLapReviewWidgetType } from '@sprint/dashboard'
import type { DashWidgetType } from '@sprint/dashboard'
import { SearchField } from '../shell/SearchField'
import { ALL_WIDGET_TYPES, widgetDefinition, widgetDisplayName } from '../views/DashesDomain'
import { layerTabAt, relativePointerPos, type DragState, type LibraryItem, type PointerPos } from './DesignerCanvas'
import type { StackTab } from './groupOps'
import { WIDGET_CATEGORIES, WIDGET_CATEGORY } from './widgetCategories'
import { widgetIcon } from './widgetIcons'

/**
 * The widget library, always open in the left pane of the Layout section (under `head`, the page
 * picker): with `layoutItems`, a Layout section first (Stack), then every widget type in its
 * section (`WIDGET_CATEGORY`), A to Z, with a filter. Every item is both click-to-add (the
 * keyboard's way in: it goes into the first free cells) and drag-to-place: a pointer-down
 * captures the pointer on the item, follows it over the canvas (the spots that take it light up,
 * and a stack's layer tabs under it, `layerTabAt`) and drops onto the cell under it on release —
 * or adds it like a click if the pointer never reached the canvas. The idle page takes idle-capable widgets only. `off` says why nothing can be
 * added (the full-screen pit limiter): the items are then out of reach and the line says so. `hint`
 * replaces the foot line's usual advice (where a click puts the widget, while a stack takes it).
 */
export function WidgetLibrary({
  isIdlePage,
  canvasRef,
  canvasWidth,
  canvasHeight,
  dragState,
  setDragState,
  onAdd,
  onDrop,
  off,
  head,
  hint,
  layoutItems = false,
  lapReview = false,
}: {
  isIdlePage: boolean
  canvasRef: RefObject<HTMLDivElement | null>
  canvasWidth: number
  canvasHeight: number
  dragState: DragState
  setDragState: (state: DragState) => void
  onAdd: (item: LibraryItem) => void
  /** Dropped over the canvas at `pointer`; `tab`: a stack's layer tab under it. */
  onDrop: (item: LibraryItem, pointer: PointerPos, tab: StackTab | null) => void
  off?: string
  /** What heads the pane above the library: the Layout section's page picker. */
  head?: ReactNode
  hint?: string
  /** Offer the Layout section (Stack) above the widgets: a page's, not an overlay's. */
  layoutItems?: boolean
  /** Offer the lap review's own widgets instead of a page's (the Lap review section). */
  lapReview?: boolean
}) {
  const [filter, setFilter] = useState('')
  const needle = filter.trim().toLowerCase()
  // The lap review's own widgets in its section only, and only there.
  const types = ALL_WIDGET_TYPES.filter(
    (type) =>
      isLapReviewWidgetType(type) === lapReview &&
      (!isIdlePage || widgetDefinition(type)?.idleCapable) &&
      (needle === '' || widgetDisplayName(type).toLowerCase().includes(needle)),
  )
  const sections = WIDGET_CATEGORIES.map((category) => ({
    category,
    types: types.filter((type) => WIDGET_CATEGORY[type] === category).sort((a, b) => widgetDisplayName(a).localeCompare(widgetDisplayName(b), undefined, { numeric: true })),
  })).filter((section) => section.types.length > 0)
  const stackShown = layoutItems && (needle === '' || 'stack'.includes(needle))
  const isOverCanvas = (pointer: PointerPos): boolean => pointer.x >= 0 && pointer.y >= 0 && pointer.x <= canvasWidth && pointer.y <= canvasHeight

  const onPointerDown = (item: LibraryItem, event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragState({ kind: 'placing', item, pointer: null, tab: null })
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (dragState.kind !== 'placing' || !canvasRef.current) return
    const pointer = relativePointerPos(event, canvasRef.current)
    // A stack's tabs can stand above the canvas: over one, the pointer still counts.
    const tab = dragState.item.kind === 'widget' ? layerTabAt(event.clientX, event.clientY) : null
    setDragState({ ...dragState, pointer: isOverCanvas(pointer) || tab ? pointer : null, tab })
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (dragState.kind !== 'placing') return
    const { item, pointer, tab } = dragState
    setDragState({ kind: 'idle' })
    event.currentTarget.releasePointerCapture(event.pointerId)
    if (pointer) onDrop(item, pointer, tab)
    else onAdd(item)
  }

  /** One library item: dragged onto the dash, or clicked (or Enter) to add. */
  const itemButton = (key: string, item: LibraryItem, Icon: LucideIcon, name: string) => (
    <button
      key={key}
      type="button"
      className="designer-library-item"
      title={`Drag onto the dash, or click to add ${item.kind === 'stack' ? 'a stack' : name}`}
      onPointerDown={(event) => onPointerDown(item, event)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      // The browser took the pointer away: drop the drag, adding nothing.
      onPointerCancel={() => {
        if (dragState.kind === 'placing') setDragState({ kind: 'idle' })
      }}
      // A pointer is handled by the sequence above; a keyboard activation (Enter/Space)
      // fires a `click` with `detail === 0`, which never comes from a mouse.
      onClick={(event) => {
        if (event.detail === 0) onAdd(item)
      }}
    >
      <Icon size={14} className="designer-node-icon" aria-hidden="true" />
      <span className="designer-row-label">{name}</span>
    </button>
  )

  return (
    <aside className={off ? 'designer-pane designer-sidebar designer-library is-off' : 'designer-pane designer-sidebar designer-library'} aria-label="Widget library">
      {head}
      <div className="designer-sidebar-head">
        <span className="designer-sidebar-page">Widgets</span>
        {isIdlePage && <span className="muted">idle page</span>}
      </div>
      <div className="designer-library-search" inert={off !== undefined}>
        <SearchField placeholder="Find a widget" value={filter} onChange={setFilter} />
      </div>
      <div className="designer-sidebar-body" inert={off !== undefined}>
        {sections.length === 0 && !stackShown && <p className="field-hint designer-sidebar-empty">No widget is called that.</p>}
        {stackShown && (
          <section className="designer-library-section" aria-label="Layout">
            <h3 className="designer-library-head">Layout</h3>
            {itemButton('stack', { kind: 'stack' }, Layers, 'Stack')}
          </section>
        )}
        {sections.map((section) => (
          <section key={section.category} className="designer-library-section" aria-label={section.category}>
            <h3 className="designer-library-head">{section.category}</h3>
            {section.types.map((type) => itemButton(type, { kind: 'widget', type }, widgetIcon(type), widgetDisplayName(type)))}
          </section>
        ))}
      </div>
      <p className="field-hint designer-sidebar-foot">{off ?? hint ?? (isIdlePage ? 'The idle page takes widgets that work without a session.' : 'Drag onto free space, or click to add.')}</p>
    </aside>
  )
}
