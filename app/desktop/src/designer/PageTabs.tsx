import { useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Eraser, Moon, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { DashLayout, DashPage } from '@sprint/dashboard'
import type { DashMode } from '../bridge'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { tabDropIndex } from '../pitwall/layoutOps'
import { addIdlePage, addPage, clearPage, deletePage, removeIdlePage, renamePage } from '../views/DashesDomain'
import { movePage } from './layoutOps'
import { SESSIONS, showsEverywhere } from './pageModes'
import type { Mutate } from './useDesignerDoc'
// The tabs wear the pit wall's look (.pw-tabs, .pw-tab, …).
import '../pitwall/PitWall.css'

type Apply = (mutate: Mutate, group?: string) => boolean

/** How far a tab moves before a press becomes a drag. */
const DRAG_START_PX = 5

/** A page tab being dragged along the strip: the press, the regular tabs' centres then, and how far it has gone. */
type TabDrag = { pageId: string; from: number; startX: number; centres: number[]; dx: number; moved: boolean }

/** Where a page shows, in words: "Every session", "Qualifying, Race", or the idle page's place. */
export function pageShowsIn(page: DashPage, isIdle: boolean, modes: readonly DashMode[]): string {
  if (isIdle) return 'Menus and garage'
  if (showsEverywhere(page)) return 'Every session'
  const names = new Map<string, string>([...SESSIONS.map((session): [string, string] => [session.id, session.label]), ...modes.map((mode): [string, string] => [mode.id, mode.name])])
  return (page.showIn ?? []).map((id) => names.get(id) ?? id).join(', ')
}

/**
 * The Layout section's pages as tabs over the library, canvas and inspector, as the pit wall has
 * them: the idle page first (a moon), then the pages in the order the wheel cycles them, + at the
 * end (a page, or the idle page). ⋯ and × show on the shown tab and on one under the pointer: ⋯ is
 * the page's menu (rename, move a place, clear, delete), × deletes it (removes the idle page; a
 * dash keeps at least one page). Undo brings back what they take away. Drag a tab along the strip
 * to move it; double-click renames it in place; Left/Right move along the tabs, Shift+F10 or the
 * menu key opens a tab's menu. Where the page shows and its jump stay in the inspector.
 */
export function PageTabs({
  layout,
  pageId,
  onSelectPage,
  apply,
  modes,
}: {
  layout: DashLayout
  /** The shown page. */
  pageId: string
  onSelectPage: (pageId: string) => void
  apply: Apply
  modes: readonly DashMode[]
}) {
  const [menu, setMenu] = useState<{ pageId: string; anchor: MenuAnchor } | null>(null)
  const [addMenu, setAddMenu] = useState<MenuAnchor | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [drag, setDrag] = useState<TabDrag | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  // A drag ends in a click on the tab it started on; that click is not a choice.
  const dragged = useRef(false)
  const pages: DashPage[] = layout.idlePage ? [layout.idlePage, ...layout.pages] : layout.pages
  const isIdle = (page: DashPage): boolean => page.id === layout.idlePage?.id
  const lastPage = layout.pages.length <= 1

  const tabButton = (id: string): HTMLButtonElement | null => strip.current?.querySelector<HTMLButtonElement>(`[data-page-id="${CSS.escape(id)}"] [role="tab"]`) ?? null
  // A closed menu or a moved tab hands the keyboard back to the tab (after the move has rendered).
  const refocus = (id: string): void => {
    requestAnimationFrame(() => tabButton(id)?.focus())
  }
  const openMenu = (id: string, element: HTMLElement): void => {
    const box = element.getBoundingClientRect()
    setMenu({ pageId: id, anchor: { x: box.left, y: box.bottom + 4 } })
  }
  const move = (id: string, to: number): void => {
    if (apply((current) => movePage(current, id, to))) refocus(id)
  }
  const remove = (page: DashPage): void => {
    apply((current) => (isIdle(page) ? removeIdlePage(current) : deletePage(current, page.id)))
  }

  // Left/Right move along the tabs (WAI-ARIA tabs); Shift+F10 or the menu key opens a tab's menu.
  const onTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string): void => {
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      event.preventDefault()
      openMenu(id, event.currentTarget)
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const tabs = [...(strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
    const at = tabs.indexOf(event.currentTarget)
    tabs[(at + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]?.focus()
  }

  const onTabDown = (event: ReactPointerEvent<HTMLButtonElement>, page: DashPage): void => {
    // The idle page has no place in the order, so it does not drag.
    if (event.button !== 0 || isIdle(page)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const centres = [...(strip.current?.querySelectorAll<HTMLElement>('.pw-tab[data-order]') ?? [])].map((tab) => {
      const box = tab.getBoundingClientRect()
      return box.left + box.width / 2
    })
    dragged.current = false
    setDrag({ pageId: page.id, from: layout.pages.findIndex((candidate) => candidate.id === page.id), startX: event.clientX, centres, dx: 0, moved: false })
  }

  const onTabMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!drag) return
    const dx = event.clientX - drag.startX
    setDrag({ ...drag, dx, moved: drag.moved || Math.abs(dx) > DRAG_START_PX })
  }

  const onTabUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!drag) return
    setDrag(null)
    if (!drag.moved) return
    dragged.current = true
    apply((current) => movePage(current, drag.pageId, tabDropIndex(drag.centres, drag.from, event.clientX)))
  }

  const menuPage = menu ? pages.find((page) => page.id === menu.pageId) : undefined
  const menuIndex = menuPage ? layout.pages.findIndex((page) => page.id === menuPage.id) : -1
  const closeMenu = (): void => {
    if (menu) refocus(menu.pageId)
    setMenu(null)
  }
  const run = (action: () => void) => () => {
    setMenu(null)
    action()
  }

  return (
    <div ref={strip} className="pw-tabs designer-page-tabs" role="tablist" aria-label="Pages">
      {pages.map((page) => {
        const selected = page.id === pageId
        const moving = drag?.pageId === page.id && drag.moved ? drag : null
        const order = layout.pages.findIndex((candidate) => candidate.id === page.id)
        const classes = ['pw-tab', selected ? 'selected' : '', moving ? 'dragging' : '']
        return (
          <div
            key={page.id}
            className={classes.filter(Boolean).join(' ')}
            data-page-id={page.id}
            data-order={order >= 0 ? order : undefined}
            style={moving ? { transform: `translateX(${moving.dx}px)` } : undefined}
          >
            {renaming === page.id ? (
              <input
                className="designer-tab-field"
                aria-label="Page name"
                defaultValue={page.name}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    event.currentTarget.value = page.name
                    event.currentTarget.blur()
                  }
                }}
                onBlur={(event) => {
                  const name = event.currentTarget.value.trim()
                  setRenaming(null)
                  if (name && name !== page.name) apply((current) => renamePage(current, page.id, name))
                  refocus(page.id)
                }}
              />
            ) : (
              <button
                type="button"
                role="tab"
                className="pw-tab-main"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={`${page.name} · ${pageShowsIn(page, isIdle(page), modes)}`}
                onClick={() => {
                  if (dragged.current) {
                    dragged.current = false
                    return
                  }
                  onSelectPage(page.id)
                }}
                onDoubleClick={() => setRenaming(page.id)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ pageId: page.id, anchor: { x: event.clientX, y: event.clientY } })
                }}
                onKeyDown={(event) => onTabKey(event, page.id)}
                onPointerDown={(event) => onTabDown(event, page)}
                onPointerMove={onTabMove}
                onPointerUp={onTabUp}
                onPointerCancel={() => setDrag(null)}
              >
                {isIdle(page) && <Moon size={13} className="designer-tab-idle" aria-hidden="true" />}
                <span className="pw-tab-name">{page.name}</span>
              </button>
            )}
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
              aria-label={isIdle(page) ? 'Remove idle page' : `Delete ${page.name}`}
              title={isIdle(page) ? 'Remove idle page' : lastPage ? 'A dash keeps at least one page' : 'Delete page'}
              disabled={!isIdle(page) && lastPage}
              onClick={() => remove(page)}
            >
              <X size={12} />
            </button>
          </div>
        )
      })}
      <button
        ref={addRef}
        type="button"
        className="pw-tab-add"
        aria-label="Add page"
        title="Add page"
        aria-haspopup="menu"
        onClick={() => {
          const box = addRef.current?.getBoundingClientRect()
          if (box) setAddMenu({ x: box.left, y: box.bottom + 4 })
        }}
      >
        <Plus size={15} />
      </button>

      {menu && menuPage && (
        <MenuLayer anchor={menu.anchor} label={`${menuPage.name}: page`} width={220} onClose={closeMenu}>
          <button type="button" role="menuitem" className="menu-item" onClick={run(() => setRenaming(menuPage.id))}>
            <Pencil />
            <span className="menu-item-label">Rename</span>
          </button>
          {!isIdle(menuPage) && (
            <>
              <button type="button" role="menuitem" className="menu-item" disabled={menuIndex <= 0} onClick={run(() => move(menuPage.id, menuIndex - 1))}>
                <ArrowLeft />
                <span className="menu-item-label">Move left</span>
              </button>
              <button type="button" role="menuitem" className="menu-item" disabled={menuIndex >= layout.pages.length - 1} onClick={run(() => move(menuPage.id, menuIndex + 1))}>
                <ArrowRight />
                <span className="menu-item-label">Move right</span>
              </button>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={menuPage.widgets.length === 0 && (menuPage.groups ?? []).length === 0}
            onClick={run(() => {
              apply((current) => clearPage(current, menuPage.id))
              refocus(menuPage.id)
            })}
          >
            <Eraser />
            <span className="menu-item-label">Clear page</span>
          </button>
          <button type="button" role="menuitem" className="menu-item destructive" disabled={!isIdle(menuPage) && lastPage} onClick={run(() => remove(menuPage))}>
            <Trash2 />
            <span className="menu-item-label">{isIdle(menuPage) ? 'Remove idle page' : 'Delete page'}</span>
          </button>
        </MenuLayer>
      )}

      {addMenu && (
        <MenuLayer
          anchor={addMenu}
          label="Add page"
          width={200}
          onClose={() => {
            setAddMenu(null)
            addRef.current?.focus()
          }}
        >
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setAddMenu(null)
              // Made inside the edit, so its id is free across the dash's versions too.
              const made: { id?: string } = {}
              const done = apply((current) => {
                const result = addPage(current, 'Page')
                made.id = result.page.id
                return result.layout
              })
              if (done && made.id) onSelectPage(made.id)
            }}
          >
            <Plus />
            <span className="menu-item-label">Page</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={Boolean(layout.idlePage)}
            onClick={() => {
              setAddMenu(null)
              // Made inside the edit, from the layout as it is then, as a page is.
              const made: { id?: string } = {}
              const done = apply((current) => {
                const result = addIdlePage(current)
                made.id = result?.idlePage?.id
                return result
              })
              if (done && made.id) onSelectPage(made.id)
            }}
          >
            <Moon />
            <span className="menu-item-label">Idle page</span>
          </button>
        </MenuLayer>
      )}
    </div>
  )
}
