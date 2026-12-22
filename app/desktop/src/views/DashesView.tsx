import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { ChevronDown, Download, LayoutDashboard, LayoutGrid, MoreHorizontal, Plus, Settings2, X } from 'lucide-react'
import type { DashAlertSettings, DashLayout } from '@sprint/dashboard'
import { bridge, type ButtonState, type DashCategoryLists, type DashRefitLosses, type SprintCommand, type SprintState } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { ConfirmDialog } from '../shell/ContentDialog'
import { Explorer, ExplorerGroup, ExplorerRow, ExplorerSearch } from '../shell/Explorer'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { DisplayButton } from '../shell/DisplayButton'
import { FilterButton, FilterSentences, type FilterModel } from '../shell/FilterBar'
import { applyFilters, displayChanged, toggleShown, type FilterSentence } from '../shell/listView'
import { usePageTools } from '../shell/pageTools'
import { PageListKeys, stepKey, useFolds, type PageList } from '../shell/pageList'
import { GroupHead } from '../shell/GroupHead'
import { PropertyGroup, PropertyPanel, PropertyRow } from '../shell/PropertyPanel'
import { SkeletonBar, SkeletonBox, SkeletonPage, skeletonWidth } from '../shell/Skeleton'
import {
  ALL_DASHES,
  DASH_PROPERTIES,
  SPRINT_DASHES_DISPLAY,
  arrangeDashGroups,
  buildDashCategoryCreate,
  buildDashCategoryDelete,
  buildDashCategoryRename,
  buildDashCreate,
  buildDashDelete,
  buildDashSetCategory,
  buildDashesViewMode,
  dashCategoryRows,
  dashFilterProperties,
  dashLine,
  dashPageCount,
  dashPageNames,
  dashScreenSize,
  dashSummary,
  formatPageCount,
  groupDashes,
  knownDashCategory,
  layoutScreenProfile,
  newDashCategory,
  parseDashLayouts,
  parseDashesViewMode,
  resolveDashesFilter,
  sameDashesFilter,
  screenChoices,
  searchDashGroups,
  visibleDashGroups,
} from './DashesDomain'
import { parseIncompatibleDashes, type DashProperty, type DashesDisplay, type IncompatibleDash, type DashesFilter, type DashesViewMode } from './DashesDomain'
import { deviceScreenSizes, parseDevices, type Device } from './DevicesDomain'
import { CATEGORY_PICKER_WIDTH, CategoryMenu, CategoryPicker, DashMenu } from './DashesMenus'
import type { MenuAnchor } from '../shell/Menu'
import { CategoryNameDialog, DuplicateDashDialog, NewDashDialog } from './DashesDialogs'
import type { NewDash } from './DashesDialogs'
import { DashStill } from './DashStill'
import { DashSettings } from './DashSettings'
import { openDashDesigner } from './dashDesigner'
import './DashesView.css'

type LoadedState = {
  layouts: DashLayout[]
  categories: DashCategoryLists
  /** The user's screens at their logical (rotated) size, for the New dash and Duplicate dialogs' "Fits …". */
  screens: Array<{ name: string; width: number; height: number }>
  /** Per dash, what each screen size would leave out of a copy (the Duplicate dialog's warning). */
  refitLosses: DashRefitLosses
  viewMode: DashesViewMode
  /** For Dash settings: the devices (Ack buttons, the preview's dash), the alerts and the button state. */
  devices: Device[]
  alerts: DashAlertSettings[]
  buttons: ButtonState
}

const toLoadedState = (sprint: SprintState): LoadedState => ({
  layouts: parseDashLayouts(sprint.dashLayouts),
  categories: sprint.dashCategories,
  screens: deviceScreenSizes(sprint.devices),
  refitLosses: sprint.dashRefitLosses,
  viewMode: parseDashesViewMode(sprint.settings),
  devices: parseDevices(sprint.devices),
  alerts: sprint.dashAlerts,
  buttons: sprint.buttons,
})

/** What the page shows: the dashes of the picked sidebar entry, or Dash settings at its foot. */
type Showing = { kind: 'dashes'; filter: DashesFilter } | { kind: 'settings' }

/** The one dialog open over the page, if any. */
type Dialog =
  | { kind: 'newDash' }
  | { kind: 'duplicateDash'; dashId: string }
  | { kind: 'newCategory'; dashId: string }
  | { kind: 'renameCategory'; name: string }
  | { kind: 'deleteCategory'; name: string }
  | { kind: 'deleteDash'; dashId: string }

type OpenMenu =
  | { kind: 'dash'; dashId: string; anchor: MenuAnchor }
  | { kind: 'category'; name: string; anchor: MenuAnchor }
  | { kind: 'picker'; dashId: string; anchor: MenuAnchor }

// The picture box of a tile, of a row's thumbnail and of the property panel; every screen shape fits inside.
const TILE_STILL = { width: 220, height: 124 }
const ROW_STILL = { width: 56, height: 32 }
const PANEL_STILL = { width: 250, height: 150 }

/**
 * Dashes: the sidebar holds All dashes and the categories with their counts (your own marked
 * "yours"), a search and + (New dash), and Dash settings (DashSettings.tsx, what every dash shares)
 * at its foot. The page shows the picked entry's dashes as stills, narrowed by Filter (screen,
 * category) and arranged by Display (tiles or rows, grouped by category or not, the order, what each
 * says beside its name); the toolbar reads Filter, Display, Import…, New dash. A click picks one for the property panel (its still, screen, category, pages, Duplicate…
 * and Open in the designer), Enter or a double-click opens it in the designer
 * (`openDashDesigner`), a right-click or Shift+F10 opens its menu, and Delete asks to delete it.
 * Nothing here says which device shows a dash — that lives on the Devices page.
 */
export function DashesView({
  runtime = { kind: 'loading' },
  send = () => Promise.resolve(),
  focusDashId,
  openNewDash = false,
  openSettings = false,
}: {
  runtime?: RuntimeState
  send?: (command: SprintCommand) => Promise<void>
  /** A dash to open on mount (Home's dash card), applied once — see the effect below. */
  focusDashId?: string
  /** Opens the New dash dialog on mount (the command palette's "Create dash"), applied once like `focusDashId`. */
  openNewDash?: boolean
  /** Shows Dash settings on mount (the designer's "Alerts and Ack"), applied once like `focusDashId`. */
  openSettings?: boolean
} = {}) {
  const [showing, setShowing] = useState<Showing>(openSettings ? { kind: 'settings' } : { kind: 'dashes', filter: ALL_DASHES })
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sentences, setSentences] = useState<FilterSentence[]>([])
  // Display's choices but the layout, which Settings keeps (`viewMode`); they last while Sprint runs.
  const [display, setDisplay] = useState<Omit<DashesDisplay, 'layout'>>(SPRINT_DASHES_DISPLAY)
  // The saved layout arrives with the next state poll; this shows a click at once meanwhile.
  const [pendingViewMode, setPendingViewMode] = useState<DashesViewMode | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const folds = useFolds()
  // What the last action said: an edit the host refused, or a dash file saved, added or turned away.
  const [notice, setNotice] = useState<DashNoticeShown | null>(null)
  // What raised the open menu; focus returns there when it closes.
  const menuOrigin = useRef<HTMLElement | null>(null)
  // Set right before a create is sent; the effect below opens the dash whose id it does not
  // know once the poll delivers it (dash.create answers with no id of its own).
  const pendingCreateIds = useRef<Set<string> | null>(null)

  const state = runtime.kind === 'ready' ? toLoadedState(runtime.sprint) : null
  const layouts = state?.layouts ?? null
  const listed = showing.kind === 'dashes' && layouts !== null && layouts.length > 0
  const tools = usePageTools({ filter: listed, display: listed })

  // `focusDashId` only ever names a live dash for one render (the shell clears it right
  // after handing it off — see App.tsx), so this opens the dash once; a request for a dash
  // that no longer exists is ignored.
  useEffect(() => {
    if (!focusDashId || !layouts?.some((layout) => layout.id === focusDashId)) return
    setPickedId(focusDashId)
    openDashDesigner(focusDashId)
  }, [focusDashId, layouts])

  useEffect(() => {
    if (openNewDash) setDialog({ kind: 'newDash' })
  }, [openNewDash])

  useEffect(() => {
    if (openSettings) setShowing({ kind: 'settings' })
  }, [openSettings])

  useEffect(() => {
    const known = pendingCreateIds.current
    if (!known || layouts === null) return
    const created = layouts.find((layout) => !known.has(layout.id))
    if (created) {
      pendingCreateIds.current = null
      setPickedId(created.id)
      openDashDesigner(created.id)
    }
  }, [layouts])

  if (state === null || layouts === null) {
    return (
      <SkeletonPage className="dashes">
        <Explorer label="Dashes">{null}</Explorer>
        <PageHeader title="Dashes" />
        <div className="dashes-grid">
          {[0, 1, 2].map((index) => (
            <div key={index} className="card dashes-tile">
              <SkeletonBox height="132px" />
              <span className="dashes-tile-text skeleton-stack">
                <SkeletonBar width={skeletonWidth(index)} />
                <SkeletonBar width={skeletonWidth(index + 3, 0.7)} />
              </span>
            </div>
          ))}
        </div>
      </SkeletonPage>
    )
  }

  const { categories } = state
  const groups = groupDashes(layouts, categories)
  const filter = showing.kind === 'dashes' ? resolveDashesFilter(showing.filter, categories) : ALL_DASHES
  const categoryRows = dashCategoryRows(groups, filter, categories)
  const viewMode = pendingViewMode ?? state.viewMode
  const currentDisplay: DashesDisplay = { ...display, layout: viewMode }
  const filterModel: FilterModel<DashLayout> = {
    items: layouts,
    properties: dashFilterProperties(categories),
    sentences,
    onChange: setSentences,
  }
  const find = (dashId: string): DashLayout | null => layouts.find((layout) => layout.id === dashId) ?? null

  const showDashes = (next: DashesFilter): void => setShowing({ kind: 'dashes', filter: next })
  const isShowing = (row: DashesFilter): boolean => showing.kind === 'dashes' && sameDashesFilter(row, filter)

  const runAction = async (command: SprintCommand): Promise<void> => {
    setNotice(null)
    try {
      await send(command)
    } catch (error) {
      setNotice({ tone: 'error', title: 'Dash not updated', message: error instanceof Error ? error.message : 'The dash could not be updated.' })
    }
  }

  // A dash as a .sprintdash to share, and one back as a dash of its own.
  const exportDash = async (dashId: string): Promise<void> => {
    setNotice(null)
    const result = await bridge.exportDash(dashId)
    if (result.outcome === 'saved') setNotice({ tone: 'success', title: 'Dash exported', message: `Saved as ${result.fileName}.` })
    else if (result.outcome === 'failed') setNotice({ tone: 'error', title: 'Dash not exported', message: result.error })
  }

  const importDash = async (): Promise<void> => {
    setNotice(null)
    const result = await bridge.importDash()
    if (result.outcome === 'imported') setNotice({ tone: 'success', title: 'Dash added', message: `"${result.name}" is in your dashes now.` })
    else if (result.outcome === 'failed') setNotice({ tone: 'error', title: 'Dash not added', message: result.error })
  }

  const chooseViewMode = (mode: DashesViewMode): void => {
    setPendingViewMode(mode)
    void send(buildDashesViewMode(mode)).catch(() => setPendingViewMode(null))
  }

  const createDash = async (dash: NewDash): Promise<void> => {
    setDialog(null)
    setNotice(null)
    pendingCreateIds.current = new Set(layouts.map((layout) => layout.id))
    try {
      await send(buildDashCreate(dash))
    } catch (error) {
      pendingCreateIds.current = null
      setNotice({ tone: 'error', title: 'Dash not created', message: error instanceof Error ? error.message : 'The dash could not be created.' })
    }
  }

  const closeMenu = (): void => {
    setMenu(null)
    menuOrigin.current?.focus()
  }

  // A pointer opens the menu where it is; a keyboard (Shift+F10, the Menu key) or a picker under the control.
  const openMenuAt = (event: ReactMouseEvent<HTMLElement>, below: boolean): MenuAnchor => {
    menuOrigin.current = event.currentTarget
    const box = event.currentTarget.getBoundingClientRect()
    if (below) return { x: box.left, y: box.bottom + 4 }
    return event.clientX > 0 || event.clientY > 0 ? { x: event.clientX, y: event.clientY } : { x: box.left + 16, y: box.top + 16 }
  }

  const dashActions = (layout: DashLayout): Omit<DashItemProps, 'shown'> => ({
    layout,
    picked: false,
    onPick: () => setPickedId(layout.id),
    onOpen: () => openDashDesigner(layout.id),
    onDelete: () => setDialog({ kind: 'deleteDash', dashId: layout.id }),
    onMenu: (event) => {
      event.preventDefault()
      setPickedId(layout.id)
      setMenu({ kind: 'dash', dashId: layout.id, anchor: openMenuAt(event, false) })
    },
  })

  const categoryMenu = (name: string) => (event: ReactMouseEvent<HTMLElement>, below: boolean) => {
    event.preventDefault()
    setMenu({ kind: 'category', name, anchor: openMenuAt(event, below) })
  }

  // Dash files a newer Sprint wrote, left alone on disk: each says which Sprint to update to.
  const incompatible = runtime.kind === 'ready' ? parseIncompatibleDashes(runtime.sprint) : []
  const filtered = applyFilters(layouts, filterModel.properties, sentences)
  const arranged = arrangeDashGroups(searchDashGroups(visibleDashGroups(groupDashes(filtered, categories), filter), query), display)
  const visible = arranged.groups
  const shownDashes = visible.flatMap((group) => group.dashes)
  // The picked dash while it is on the page, else the first one there.
  const picked = shownDashes.find((layout) => layout.id === pickedId) ?? shownDashes[0] ?? null
  // The list keys walk the dashes as shown, tiles too, in reading order; T folds the picked dash's category.
  const unfolded = visible.filter((group) => !(arranged.headed && folds.folded.has(group.title))).flatMap((group) => group.dashes)
  const pickedGroup = picked && arranged.headed ? visible.find((group) => group.dashes.includes(picked)) : undefined
  const listing = showing.kind === 'dashes' && unfolded.length > 0
  const listKeys: PageList = {
    move: listing
      ? (step) =>
          setPickedId(
            stepKey(
              unfolded.map((layout) => layout.id),
              picked?.id ?? null,
              step,
            ),
          )
      : null,
    open: listing && picked ? () => openDashDesigner(picked.id) : null,
    fold: showing.kind === 'dashes' && pickedGroup ? () => folds.toggle(pickedGroup.title) : null,
  }
  const menuDash = menu?.kind === 'dash' || menu?.kind === 'picker' ? find(menu.dashId) : null
  const deletingDash = dialog?.kind === 'deleteDash' ? find(dialog.dashId) : null
  const filingDash = dialog?.kind === 'newCategory' ? find(dialog.dashId) : null
  const copyingDash = dialog?.kind === 'duplicateDash' ? find(dialog.dashId) : null
  const title = filter.kind === 'all' ? 'All dashes' : filter.kind === 'category' ? filter.name : 'Other'
  const notices = (
    <>
      {notice && <DashNotice notice={notice} onDismiss={() => setNotice(null)} />}
      {incompatible.map((dash) => (
        <IncompatibleNotice key={dash.id} dash={dash} />
      ))}
    </>
  )

  return (
    <>
      <PageListKeys list={listKeys} picked=".dashes-tile.picked, .dashes-row.selected" />
      <Explorer
        label="Dashes"
        actions={
          <button type="button" className="icon-button" aria-label="New dash" title="New dash" onClick={() => setDialog({ kind: 'newDash' })}>
            <Plus size={16} />
          </button>
        }
      >
        <ExplorerSearch
          placeholder="Search dashes"
          value={query}
          onChange={(next) => {
            setQuery(next)
            if (showing.kind === 'settings') showDashes(ALL_DASHES)
          }}
        />
        <ExplorerRow lead={<LayoutGrid aria-hidden="true" />} title="All dashes" meta={layouts.length} selected={isShowing(ALL_DASHES)} onClick={() => showDashes(ALL_DASHES)} />
        {categoryRows.length > 0 && (
          <ExplorerGroup title="Categories">
            {categoryRows.map((row) => (
              <ExplorerRow
                key={row.filter.kind === 'category' ? `category:${row.filter.name}` : row.filter.kind}
                lead={<span className="dashes-category-mark" aria-hidden="true" />}
                title={
                  <>
                    {row.title}
                    {row.custom && <span className="explorer-row-tag">yours</span>}
                  </>
                }
                meta={row.count}
                selected={isShowing(row.filter)}
                onClick={() => showDashes(row.filter)}
                onContextMenu={row.custom ? (event) => categoryMenu(row.title)(event, false) : undefined}
              />
            ))}
          </ExplorerGroup>
        )}
        <div className="explorer-foot">
          <ExplorerRow
            className="dashes-settings-open"
            lead={<Settings2 aria-hidden="true" />}
            title="Dash settings"
            selected={showing.kind === 'settings'}
            onClick={() => setShowing({ kind: 'settings' })}
          />
        </div>
      </Explorer>

      {showing.kind === 'settings' ? (
        <DashSettings layouts={layouts} devices={state.devices} alerts={state.alerts} buttons={state.buttons} send={send} />
      ) : (
        <div className="dashes">
          <PageHeader title="Dashes">
            {layouts.length > 0 && (
              <>
                <FilterButton open={tools.open === 'filter'} onOpenChange={(open) => tools.setOpen(open ? 'filter' : null)} model={filterModel} />
                <DisplayButton
                  open={tools.open === 'display'}
                  onOpenChange={(open) => tools.setOpen(open ? 'display' : null)}
                  rows={[
                    { label: 'Layout', value: viewMode, options: DASH_LAYOUTS, onChange: (id) => chooseViewMode(id === 'list' ? 'list' : 'gallery') },
                    { label: 'Grouping', value: display.group, options: DASH_GROUPINGS, onChange: (id) => setDisplay({ ...display, group: id === 'none' ? 'none' : 'category' }) },
                    { label: 'Ordering', value: display.order, options: DASH_ORDERS, onChange: (id) => setDisplay({ ...display, order: id === 'screen' ? 'screen' : 'name' }) },
                  ]}
                  properties={{
                    items: DASH_PROPERTIES.map((property) => ({ ...property, on: display.shown.includes(property.id) })),
                    onToggle: (id) => {
                      const property = DASH_PROPERTIES.find((candidate) => candidate.id === id)
                      if (property) setDisplay({ ...display, shown: toggleShown(display.shown, property.id, DASH_PROPERTY_ORDER) })
                    },
                  }}
                  changed={displayChanged(currentDisplay, SPRINT_DASHES_DISPLAY)}
                  onReset={() => {
                    setDisplay(SPRINT_DASHES_DISPLAY)
                    if (viewMode !== SPRINT_DASHES_DISPLAY.layout) chooseViewMode(SPRINT_DASHES_DISPLAY.layout)
                  }}
                />
              </>
            )}
            <button type="button" className="button subtle" title="Add a dash someone shared as a .sprintdash file" onClick={() => void importDash()}>
              <Download /> Import…
            </button>
            <button type="button" className="button primary" onClick={() => setDialog({ kind: 'newDash' })}>
              <Plus /> New dash
            </button>
          </PageHeader>
          <PageCrumbs root={{ label: title }} trail={[]} />
          <FilterSentences model={filterModel} count={`${filtered.length} of ${layouts.length} dashes`} />

          {layouts.length === 0 ? (
            <>
              {notices}
              <div className="empty-state">
                <LayoutDashboard size={28} strokeWidth={1.5} />
                <h2>No dashes yet</h2>
                <p>Create a dash to design what your wheel screen shows.</p>
              </div>
            </>
          ) : (
            <div className="property-split">
              <div className="property-split-main">
                {notices}
                {visible.length === 0 && <p className="muted dashes-none">{query.trim() !== '' || sentences.length > 0 ? 'No dashes match.' : 'No dashes in this category.'}</p>}
                {visible.map((group) => (
                  <section key={group.title} className="dashes-group" aria-label={group.title}>
                    {arranged.headed && (
                      <GroupHead
                        folded={folds.folded.has(group.title)}
                        onToggle={() => folds.toggle(group.title)}
                        trail={
                          group.custom && (
                            <button
                              type="button"
                              className="icon-button group-head-trail"
                              aria-label={`${group.title} actions`}
                              title="Rename or delete"
                              onClick={(event) => categoryMenu(group.title)(event, true)}
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          )
                        }
                      >
                        {group.title} <span className="group-head-count tabular">{group.dashes.length}</span>
                      </GroupHead>
                    )}
                    {arranged.headed && folds.folded.has(group.title) ? null : viewMode === 'gallery' ? (
                      <div className="dashes-grid">
                        {group.dashes.map((layout) => (
                          <DashTile key={layout.id} {...dashActions(layout)} shown={display.shown} picked={layout.id === picked?.id} />
                        ))}
                      </div>
                    ) : (
                      <div className="flat-rows">
                        {group.dashes.map((layout) => (
                          <DashRow key={layout.id} {...dashActions(layout)} shown={display.shown} picked={layout.id === picked?.id} />
                        ))}
                      </div>
                    )}
                  </section>
                ))}
              </div>
              {picked && (
                <DashPanel
                  layout={picked}
                  category={knownDashCategory(picked, categories)}
                  pickerOpen={menu?.kind === 'picker'}
                  onPickCategory={(event) => {
                    // Under the picker, its right edge on the picker's.
                    const below = openMenuAt(event, true)
                    setMenu({ kind: 'picker', dashId: picked.id, anchor: { x: event.currentTarget.getBoundingClientRect().right - CATEGORY_PICKER_WIDTH, y: below.y } })
                  }}
                  onDuplicate={() => setDialog({ kind: 'duplicateDash', dashId: picked.id })}
                  onOpen={() => openDashDesigner(picked.id)}
                />
              )}
            </div>
          )}
        </div>
      )}

      {menu?.kind === 'dash' && menuDash && (
        <DashMenu
          anchor={menu.anchor}
          dashName={menuDash.name}
          category={knownDashCategory(menuDash, categories)}
          categories={categories}
          onClose={closeMenu}
          onEdit={() => openDashDesigner(menuDash.id)}
          onDuplicate={() => setDialog({ kind: 'duplicateDash', dashId: menuDash.id })}
          onSetCategory={(category) => void runAction(buildDashSetCategory(menuDash.id, category))}
          onNewCategory={() => setDialog({ kind: 'newCategory', dashId: menuDash.id })}
          onExport={() => void exportDash(menuDash.id)}
          onDelete={() => setDialog({ kind: 'deleteDash', dashId: menuDash.id })}
        />
      )}

      {menu?.kind === 'picker' && menuDash && (
        <CategoryPicker
          anchor={menu.anchor}
          category={knownDashCategory(menuDash, categories)}
          categories={categories}
          onClose={closeMenu}
          onSetCategory={(category) => void runAction(buildDashSetCategory(menuDash.id, category))}
          onNewCategory={() => setDialog({ kind: 'newCategory', dashId: menuDash.id })}
        />
      )}

      {menu?.kind === 'category' && (
        <CategoryMenu
          anchor={menu.anchor}
          name={menu.name}
          onClose={closeMenu}
          onRename={() => setDialog({ kind: 'renameCategory', name: menu.name })}
          onDelete={() => setDialog({ kind: 'deleteCategory', name: menu.name })}
        />
      )}

      {dialog?.kind === 'newDash' && (
        <NewDashDialog
          categories={categories}
          screens={screenChoices(state.screens)}
          initialCategory={newDashCategory(filter)}
          onCancel={() => setDialog(null)}
          onCreate={(dash) => void createDash(dash)}
        />
      )}

      {copyingDash && (
        <DuplicateDashDialog
          source={copyingDash}
          losses={state.refitLosses[copyingDash.id] ?? {}}
          categories={categories}
          screens={screenChoices(state.screens)}
          onCancel={() => setDialog(null)}
          onCreate={(dash) => void createDash(dash)}
        />
      )}

      {filingDash && (
        <CategoryNameDialog
          title="New category"
          message={`${filingDash.name} moves into it.`}
          confirmLabel="Create"
          categories={categories}
          onCancel={() => setDialog(null)}
          onConfirm={(name) => {
            setDialog(null)
            void runAction(buildDashCategoryCreate(name, filingDash.id))
          }}
        />
      )}

      {dialog?.kind === 'renameCategory' && (
        <CategoryNameDialog
          title="Rename category"
          confirmLabel="Rename"
          initialName={dialog.name}
          renaming={dialog.name}
          categories={categories}
          onCancel={() => setDialog(null)}
          onConfirm={(newName) => {
            setDialog(null)
            // Keep looking at the category under its new name.
            if (filter.kind === 'category' && filter.name === dialog.name) showDashes({ kind: 'category', name: newName })
            void runAction(buildDashCategoryRename(dialog.name, newName))
          }}
        />
      )}

      {dialog?.kind === 'deleteCategory' && (
        <ConfirmDialog
          title={`Delete ${dialog.name}?`}
          message={deleteCategoryMessage(groups.find((group) => group.custom && group.title === dialog.name)?.dashes.length ?? 0)}
          confirmLabel="Delete"
          destructive
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null)
            void runAction(buildDashCategoryDelete(dialog.name))
          }}
        />
      )}

      {deletingDash && (
        <ConfirmDialog
          title={`Delete ${deletingDash.name}?`}
          message="The dash and all of its pages are removed. This cannot be undone."
          confirmLabel="Delete"
          destructive
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null)
            void runAction(buildDashDelete(deletingDash.id))
          }}
        />
      )}
    </>
  )
}

const DASH_LAYOUTS = [
  { id: 'gallery', label: 'Tiles' },
  { id: 'list', label: 'List' },
]
const DASH_GROUPINGS = [
  { id: 'category', label: 'Category' },
  { id: 'none', label: 'No grouping' },
]
const DASH_ORDERS = [
  { id: 'name', label: 'Name' },
  { id: 'screen', label: 'Screen size' },
]
const DASH_PROPERTY_ORDER: readonly DashProperty[] = DASH_PROPERTIES.map((property) => property.id)

const deleteCategoryMessage = (count: number): string =>
  count === 0 ? 'The category is removed. No dashes are in it.' : `The category is removed; ${count === 1 ? 'its dash moves' : `its ${count} dashes move`} to Other.`

type DashItemProps = {
  layout: DashLayout
  /** What Display shows beside the name. */
  shown: readonly DashProperty[]
  /** Shown in the property panel. */
  picked: boolean
  onPick: () => void
  onOpen: () => void
  onDelete: () => void
  onMenu: (event: ReactMouseEvent<HTMLElement>) => void
}

/** Enter opens a focused dash in the designer and Delete asks to delete it; Space picks it (the button's own click). */
const onItemKeyDown =
  ({ onOpen, onDelete }: Pick<DashItemProps, 'onOpen' | 'onDelete'>) =>
  (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      onOpen()
    } else if (event.key === 'Delete') {
      event.preventDefault()
      onDelete()
    }
  }

function DashTile({ layout, shown, picked, onPick, onOpen, onDelete, onMenu }: DashItemProps) {
  return (
    <button
      type="button"
      className={picked ? 'card dashes-tile picked' : 'card dashes-tile'}
      aria-current={picked ? 'true' : undefined}
      aria-label={`${layout.name}, ${dashSummary(layout)}`}
      onClick={onPick}
      onDoubleClick={onOpen}
      onKeyDown={onItemKeyDown({ onOpen, onDelete })}
      onContextMenu={onMenu}
    >
      <span className="dashes-tile-picture">
        <DashStill layout={layout} maxWidth={TILE_STILL.width} maxHeight={TILE_STILL.height} />
      </span>
      <span className="dashes-tile-text">
        <span className="dashes-name">{layout.name}</span>
        {shown.length > 0 && <span className="muted dashes-line tabular">{dashLine(layout, shown)}</span>}
      </span>
    </button>
  )
}

function DashRow({ layout, shown, picked, onPick, onOpen, onDelete, onMenu }: DashItemProps) {
  return (
    <button
      type="button"
      className={picked ? 'list-row dashes-row selected' : 'list-row dashes-row'}
      aria-current={picked ? 'true' : undefined}
      onClick={onPick}
      onDoubleClick={onOpen}
      onKeyDown={onItemKeyDown({ onOpen, onDelete })}
      onContextMenu={onMenu}
    >
      <span className="dashes-row-picture">
        <DashStill layout={layout} maxWidth={ROW_STILL.width} maxHeight={ROW_STILL.height} />
      </span>
      <span className="dashes-name">{layout.name}</span>
      {shown.includes('screen') && <span className="muted dashes-line tabular">{dashScreenSize(layout)}</span>}
      {shown.includes('pages') && <span className="muted dashes-line tabular">{formatPageCount(dashPageCount(layout))}</span>}
    </button>
  )
}


/** The picked dash in the property panel: its still, screen, category (a picker that applies at once) and pages. */
function DashPanel({
  layout,
  category,
  pickerOpen,
  onPickCategory,
  onDuplicate,
  onOpen,
}: {
  layout: DashLayout
  /** Its category, or null for Other. */
  category: string | null
  pickerOpen: boolean
  onPickCategory: (event: ReactMouseEvent<HTMLElement>) => void
  onDuplicate: () => void
  onOpen: () => void
}) {
  return (
    <PropertyPanel
      label={layout.name}
      picture={<DashStill layout={layout} maxWidth={PANEL_STILL.width} maxHeight={PANEL_STILL.height} />}
      origin="Dash"
      title={layout.name}
      meta={layoutScreenProfile(layout).name}
      foot={
        <>
          <button type="button" className="button" onClick={onDuplicate}>
            Duplicate…
          </button>
          <button type="button" className="button" onClick={onOpen}>
            Open in the designer
          </button>
        </>
      }
    >
      <PropertyGroup title="Properties">
        <PropertyRow label="Category">
          <button type="button" className="property-picker" aria-haspopup="menu" aria-expanded={pickerOpen} aria-label={`Category: ${category ?? 'Other'}`} onClick={onPickCategory}>
            {category ?? 'Other'}
            <ChevronDown aria-hidden="true" />
          </button>
        </PropertyRow>
        <PropertyRow label="Screen">
          <span className="tabular">{dashScreenSize(layout)}</span>
        </PropertyRow>
      </PropertyGroup>
      <PropertyGroup title="Pages">
        {dashPageNames(layout).map((name, index) => (
          <PropertyRow key={`${index}-${name}`} label={<span className="tabular">{index + 1}</span>}>
            {name}
          </PropertyRow>
        ))}
      </PropertyGroup>
    </PropertyPanel>
  )
}

/** What the last action said, at the top of the page until dismissed: a refused edit, or a dash file saved, added or turned away. */
type DashNoticeShown = { tone: 'error' | 'success'; title: string; message: string }

function DashNotice({ notice, onDismiss }: { notice: DashNoticeShown; onDismiss: () => void }) {
  return (
    <div className={`infobar ${notice.tone} dashes-infobar`} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <span className="infobar-icon">{notice.tone === 'error' ? '!' : '✓'}</span>
      <strong className="infobar-title">{notice.title}</strong>
      <span className="infobar-message">{notice.message}</span>
      <button type="button" className="icon-button" aria-label="Dismiss" onClick={onDismiss}>
        <X size={14} />
      </button>
    </div>
  )
}

/** A dash file only a newer Sprint can open: it stays on disk untouched, and this says which Sprint to update to. */
function IncompatibleNotice({ dash }: { dash: IncompatibleDash }) {
  return (
    <div className="infobar warning dashes-infobar" role="status">
      <span className="infobar-icon">!</span>
      <strong className="infobar-title">Needs a newer Sprint</strong>
      <span className="infobar-message">{dash.hint}</span>
    </div>
  )
}
