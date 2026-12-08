import { useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, Copy, ExternalLink, LayoutGrid, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { LiveLink } from '../bridge'
import { ContentDialog } from '../shell/ContentDialog'
import { MenuLayer } from '../shell/Menu'
import { Status } from '../shell/Status'
import { MAX_PAGE_NAME, MAX_PAGES, tabDropIndex } from './layoutOps'
import type { PitWallLayout } from './pitWallData'
import { linkStatus } from './status'

export type PageAction = 'tiles' | 'detach' | 'rename' | 'duplicate' | 'delete'

/** How far a tab moves before a press becomes a drag. */
const DRAG_START_PX = 5
/** How far below the bar a tab must be let go (or anywhere out of the window) to open in its own window. */
const TEAR_OFF_PX = 40

/** A tab being dragged: where the press began, the tabs' centres then, and how far it has gone. */
type TabDrag = { pageId: string; from: number; startX: number; startY: number; centres: number[]; dx: number; dy: number; moved: boolean; off: boolean }

/**
 * The wall's bar, used like a browser's; it is the window's title bar (its empty space drags the
 * window, and its right end is the OS caption buttons', whose × closes the wall). A tab per page,
 * each with ⋯ for the page's menu (Add tiles, its own window, rename, duplicate, delete) and × to
 * delete it (asking first when it has tiles); both show on the shown tab and on another under the
 * pointer. + adds a page. A page in its own window is marked ↗, and its tab brings that window
 * forward. Drag a tab along the strip to move it, or let it go well below the bar or out of the
 * window to open the page in its own window; double-click renames; right-click, Shift+F10 or the
 * menu key also opens the page's menu.
 */
export function PitWallBar({
  layout,
  shownPageId,
  onChoose,
  onAddPage,
  onPageAction,
  onMovePage,
}: {
  layout: PitWallLayout
  shownPageId: string | null
  onChoose: (pageId: string) => void
  onAddPage: () => void
  onPageAction: (action: PageAction, pageId: string) => void
  onMovePage: (pageId: string, toIndex: number) => void
}) {
  const [menu, setMenu] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<TabDrag | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  // A drag ends in a click on the tab it started on; that click is not a choice.
  const dragged = useRef(false)
  const lastPage = layout.pages.length <= 1

  const openMenu = (pageId: string, element: HTMLElement) => {
    const box = element.getBoundingClientRect()
    setMenu({ pageId, x: box.left, y: box.bottom + 4 })
  }

  // Left/Right move along the tabs (WAI-ARIA tabs); Shift+F10 or the menu key opens a tab's menu.
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, pageId: string) => {
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      event.preventDefault()
      openMenu(pageId, event.currentTarget)
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const tabs = [...(strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
    const at = tabs.indexOf(event.currentTarget)
    tabs[(at + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]?.focus()
  }

  const onTabDown = (event: ReactPointerEvent<HTMLButtonElement>, pageId: string, from: number) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const centres = [...(strip.current?.querySelectorAll<HTMLElement>('.pw-tab') ?? [])].map((tab) => {
      const box = tab.getBoundingClientRect()
      return box.left + box.width / 2
    })
    dragged.current = false
    setDrag({ pageId, from, startX: event.clientX, startY: event.clientY, centres, dx: 0, dy: 0, moved: false, off: false })
  }

  const onTabMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    const moved = drag.moved || Math.hypot(dx, dy) > DRAG_START_PX
    // Off the strip: well below the bar, or out of the window altogether.
    const bottom = bar.current?.getBoundingClientRect().bottom ?? 0
    const outside = event.clientY > bottom + TEAR_OFF_PX || event.clientY < 0 || event.clientX < 0 || event.clientX > window.innerWidth
    setDrag({ ...drag, dx, dy, moved, off: moved && outside })
  }

  const onTabUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag) return
    setDrag(null)
    if (!drag.moved) return
    dragged.current = true
    if (drag.off) {
      if (!layout.pages[drag.from]?.detached) onPageAction('detach', drag.pageId)
      return
    }
    const to = tabDropIndex(drag.centres, drag.from, event.clientX)
    if (to !== drag.from) onMovePage(drag.pageId, to)
  }

  return (
    <div ref={bar} className="pw-bar">
      <div ref={strip} className="pw-tabs" role="tablist" aria-label="Pages">
        {layout.pages.map((page, index) => {
          const selected = page.id === shownPageId
          const moving = drag?.pageId === page.id && drag.moved ? drag : null
          const classes = ['pw-tab', selected ? 'selected' : '', page.detached ? 'away' : '', moving ? 'dragging' : '', moving?.off ? 'off' : '']
          return (
            <div
              key={page.id}
              className={classes.filter(Boolean).join(' ')}
              style={moving ? { transform: `translate(${moving.dx}px, ${moving.off ? moving.dy : 0}px)` } : undefined}
            >
              <button
                type="button"
                role="tab"
                className="pw-tab-main"
                aria-selected={selected}
                tabIndex={selected || (shownPageId === null && index === 0) ? 0 : -1}
                title={moving?.off ? 'Let go to open it in its own window' : page.detached ? `${page.name}: in its own window, bring it to the front` : page.name}
                onClick={() => {
                  if (dragged.current) {
                    dragged.current = false
                    return
                  }
                  onChoose(page.id)
                }}
                onDoubleClick={() => onPageAction('rename', page.id)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ pageId: page.id, x: event.clientX, y: event.clientY })
                }}
                onKeyDown={(event) => onTabKey(event, page.id)}
                onPointerDown={(event) => onTabDown(event, page.id, index)}
                onPointerMove={onTabMove}
                onPointerUp={onTabUp}
                onPointerCancel={() => setDrag(null)}
              >
                <span className="pw-tab-name">{page.name}</span>
                {page.detached && <ExternalLink size={12} className="pw-tab-away" aria-label="in its own window" />}
              </button>
              <button
                type="button"
                className="pw-tab-tool"
                tabIndex={-1}
                aria-label={`${page.name}: page menu`}
                aria-haspopup="menu"
                title="Page menu"
                onClick={(event) => openMenu(page.id, event.currentTarget)}
              >
                <MoreHorizontal size={14} />
              </button>
              <button
                type="button"
                className="pw-tab-tool pw-tab-close"
                tabIndex={-1}
                aria-label={`Delete ${page.name}`}
                title={lastPage ? 'The pit wall keeps at least one page' : 'Delete page'}
                disabled={lastPage}
                onClick={() => onPageAction('delete', page.id)}
              >
                <X size={12} />
              </button>
            </div>
          )
        })}
        <button type="button" className="pw-tab-add" aria-label="Add a page" title="Add a page" disabled={layout.pages.length >= MAX_PAGES} onClick={onAddPage}>
          <Plus size={15} />
        </button>
      </div>
      {menu && (
        <PageMenu
          x={menu.x}
          y={menu.y}
          canArrange={!layout.pages.find((page) => page.id === menu.pageId)?.detached}
          canDuplicate={layout.pages.length < MAX_PAGES}
          canDelete={!lastPage}
          onAction={(action) => {
            setMenu(null)
            onPageAction(action, menu.pageId)
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

/** The bar of a page's or a tile's own window: its name and the way back. */
export function OwnWindowBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="pw-bar">
      <span className="pw-bar-title">Pit wall · {title}</span>
      <span className="muted pw-own-hint">its own window</span>
      <span className="pw-bar-right">
        <button type="button" className="button subtle" onClick={onBack}>
          Back into the pit wall
        </button>
      </span>
    </div>
  )
}

/**
 * The 24px bar along the foot of every pit wall window: the link (linked to whom, reconnecting or
 * not linked), its round trip and telemetry frames per second while linked, whether the driver
 * shares a plan, and, for a moment after a save, "Layout saved".
 */
export function PitWallStatus({ link, saved }: { link: LiveLink; saved: boolean }) {
  const status = linkStatus(link)
  return (
    <footer className="statusbar pw-status">
      <span className="statusbar-item static">
        <Status tone={status.tone} quiet>
          {status.label}
        </Status>
      </span>
      {status.roundTrip && (
        <span className="statusbar-item static tabular" title="Round trip to the driver’s PC">
          {status.roundTrip}
        </span>
      )}
      {status.tfps && (
        <span className="statusbar-item static tabular" title="Telemetry frames per second">
          {status.tfps}
        </span>
      )}
      {status.planShared && <span className="statusbar-item static">Plan shared</span>}
      <span className="statusbar-spacer" />
      {saved && (
        <span className="statusbar-item static" role="status">
          <Check size={12} /> Layout saved
        </span>
      )}
    </footer>
  )
}

/**
 * A page's menu, at the tab: most used first, Delete last in danger text. Arrow keys move, Escape
 * closes. Add tiles and its own window are for a page still in the wall (`canArrange`).
 */
function PageMenu({
  x,
  y,
  canArrange,
  canDuplicate,
  canDelete,
  onAction,
  onClose,
}: {
  x: number
  y: number
  canArrange: boolean
  canDuplicate: boolean
  canDelete: boolean
  onAction: (action: PageAction) => void
  onClose: () => void
}) {
  return (
    <MenuLayer anchor={{ x, y }} label="Page" width={240} onClose={onClose}>
      <button type="button" role="menuitem" className="menu-item" disabled={!canArrange} onClick={() => onAction('tiles')}>
        <LayoutGrid />
        <span className="menu-item-label">Add tiles</span>
      </button>
      <button type="button" role="menuitem" className="menu-item" disabled={!canArrange} onClick={() => onAction('detach')}>
        <ExternalLink />
        <span className="menu-item-label">Open in its own window</span>
      </button>
      <button type="button" role="menuitem" className="menu-item" onClick={() => onAction('rename')}>
        <Pencil />
        <span className="menu-item-label">Rename</span>
      </button>
      <button type="button" role="menuitem" className="menu-item" disabled={!canDuplicate} onClick={() => onAction('duplicate')}>
        <Copy />
        <span className="menu-item-label">Duplicate</span>
      </button>
      <div className="menu-separator" role="separator" />
      <button type="button" role="menuitem" className="menu-item destructive" disabled={!canDelete} onClick={() => onAction('delete')}>
        <Trash2 />
        <span className="menu-item-label">Delete page</span>
      </button>
    </MenuLayer>
  )
}

/** Renames a page: 1 to 40 characters; Enter saves. */
export function RenameDialog({ name, onRename, onCancel }: { name: string; onRename: (name: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(name)
  const id = useId()
  const clean = draft.trim()
  const valid = clean.length >= 1 && clean.length <= MAX_PAGE_NAME
  return (
    <ContentDialog
      title="Rename page"
      onCancel={onCancel}
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) onRename(clean)
      }}
      footer={
        <>
          <button type="submit" className="button primary" disabled={!valid}>
            Rename
          </button>
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor={id}>Name</label>
        <input id={id} value={draft} maxLength={MAX_PAGE_NAME} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setDraft(event.target.value)} />
      </div>
    </ContentDialog>
  )
}
