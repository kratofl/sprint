import { useEffect, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { Check, FileOutput, FileUp, FolderOpen, Plus, SlidersVertical, Trash2, X } from 'lucide-react'
import { bridge, type SprintCommand } from '../bridge'
import { Explorer, ExplorerGroup, ExplorerRow, ExplorerSearch } from '../shell/Explorer'
import { FilterButton, FilterSentences, type FilterModel } from '../shell/FilterBar'
import { DisplayButton } from '../shell/DisplayButton'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { PropertyGroup, PropertyPanel, PropertyRow } from '../shell/PropertyPanel'
import { applyFilters, displayChanged, toggleShown, type FilterSentence } from '../shell/listView'
import { usePageTools } from '../shell/pageTools'
import { stepKey, useFolds, usePageList } from '../shell/pageList'
import { GroupHead } from '../shell/GroupHead'
import { platform } from '../platform'
import {
  SETUP_COLUMNS,
  SETUP_FILTERS,
  SETUP_ORDERS,
  SPRINT_SETUPS_DISPLAY,
  VARIANTS,
  againstVariants,
  buildNewVariant,
  buildRestoreSetup,
  buildTagSetup,
  dateTime,
  groupSetups,
  lapTime,
  lapsText,
  missingVariants,
  searchSetupItems,
  setupCars,
  setupOrigin,
  shortDate,
  variantText,
} from './SetupsDomain'
import type { SetupColumn, SetupGroup, SetupImportResult, SetupImportReview, SetupItem, SetupLaps, SetupTag, SetupTrackRow, SetupsDisplay, Variant } from './SetupsDomain'
import { classSections } from './AnalysisBrowseDomain'
import { Flag, MakerLogo } from './CarBadges'
import { SessionChip } from './SessionChip'
import { SetupImportDialog } from './SetupImportDialog'
import { SetupPage } from './SetupsPages'
import { SetupTagRows } from './SetupTagPickers'
import { SetupWhere } from './SetupWhere'
import { useSetupLibrary } from './useSetups'
import './SetupsView.css'
import './SetupsPage.css'

/** What the last action said, at the top of the list until dismissed. */
type SetupsNotice = { tone: 'success' | 'error'; title: string; message: string }

/** Which menu is open: a setup's right-click menu, or a row's + (the variants its track lacks). */
type SetupsMenu = { kind: 'setup' | 'variants'; setupId: string; anchor: MenuAnchor; origin: HTMLElement }

/** How long the Undo bar stays after a delete. */
const UNDO_MS = 10_000

const UNDO_KEY = platform === 'mac' ? '⌘Z' : 'Ctrl+Z'

/**
 * Setups: the setups Le Mans Ultimate stores, kept in step with its setup folder by the host
 * (SetupLibrary in Core). Two pages: the list (the sidebar's cars, the picked car's setups by
 * category with a row per track and its variants as pills, the picked setup in the property
 * panel) and one setup opened full width (SetupsPages.tsx). Adding files (dropped on the page, the
 * sidebar's +, New setup, File › Import setups…) goes through a review dialog; a delete goes to the
 * recycle bin at once with Undo at the foot. Everything that changes a setup is a command the host
 * runs; the list is fetched again on a visit, after each command, and when the game's folder
 * changed (`revision`).
 */
export function SetupsView({ send, revision, openImport }: { send: (command: SprintCommand) => Promise<void>; revision: number; openImport: boolean }) {
  const [opened, setOpened] = useState<{ id: string; version: string | null } | null>(null)
  const [shown, setShown] = useState(0)
  const [carKey, setCarKey] = useState<string | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sentences, setSentences] = useState<FilterSentence[]>([])
  // Display lasts while Sprint runs: settings have no place for a list's view yet.
  const [display, setDisplay] = useState<SetupsDisplay>(SPRINT_SETUPS_DISPLAY)
  const [menu, setMenu] = useState<SetupsMenu | null>(null)
  const [review, setReview] = useState<SetupImportReview | null>(null)
  const [notice, setNotice] = useState<SetupsNotice | null>(null)
  const [deleted, setDeleted] = useState<{ id: string; name: string } | null>(null)
  const [dropping, setDropping] = useState(false)
  const folds = useFolds()
  // Both only ever count up, so their sum moves whenever either does.
  const refresh = shown + revision
  const library = useSetupLibrary(refresh)
  const again = () => setShown((count) => count + 1)
  const tools = usePageTools({ filter: opened === null, display: opened === null })

  const failed = (title: string) => (error: unknown) => setNotice({ tone: 'error', title, message: error instanceof Error ? error.message : 'Sprint could not do that just now.' })
  const run = (command: SprintCommand, title: string): Promise<boolean> => {
    setNotice(null)
    return send(command).then(
      () => {
        again()
        return true
      },
      (error: unknown) => {
        failed(title)(error)
        return false
      },
    )
  }

  const showReview = (result: SetupImportResult) => {
    if (result.outcome === 'review') setReview(result.review)
    else if (result.outcome === 'failed') setNotice({ tone: 'error', title: 'Setups not added', message: result.error })
  }
  const pickFiles = () => {
    setNotice(null)
    void bridge.pickSetupImport().then(showReview)
  }

  // File › Import setups… opens the picker once on arrival (App.tsx clears the hand-off right after).
  useEffect(() => {
    if (openImport) pickFiles()
  }, [openImport])

  const remove = async (setup: SetupItem) => {
    setNotice(null)
    setMenu(null)
    const result = await bridge.deleteSetup(setup.id)
    if (result.outcome === 'failed') {
      setNotice({ tone: 'error', title: 'Setup not deleted', message: result.error })
      return
    }
    setDeleted({ id: setup.id, name: setup.name })
    if (opened?.id === setup.id) setOpened(null)
    again()
  }
  const undo = () => {
    if (!deleted) return
    setDeleted(null)
    void run(buildRestoreSetup(deleted.id), 'Setup not brought back')
  }

  // The Undo bar goes after a while; Ctrl+Z (⌘Z) undoes the delete while it shows, outside a text field.
  useEffect(() => {
    if (!deleted) return
    const timer = window.setTimeout(() => setDeleted(null), UNDO_MS)
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]') !== null
      if (!typing && (platform === 'mac' ? event.metaKey : event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey)
    }
  })

  const setups = library.kind === 'ready' ? library.setups : []
  const driven = library.kind === 'ready' ? library.driven : new Map<string, SetupLaps>()
  const tag = (setupId: string, value: SetupTag) => void run(buildTagSetup(setupId, value), 'Not tagged')
  const newVariant = (setupId: string, variant: Variant) => {
    setMenu(null)
    void run(buildNewVariant(setupId, variant), 'Variant not made')
  }
  const exportSetup = async (setupId: string, version: string | null) => {
    setMenu(null)
    setNotice(null)
    const result = await bridge.exportSetup(setupId, version ?? '')
    if (result.outcome === 'saved') setNotice({ tone: 'success', title: 'Setup exported', message: `Saved as ${result.fileName}.` })
    else if (result.outcome === 'failed') setNotice({ tone: 'error', title: 'Setup not exported', message: result.error })
  }

  const noticeBar = notice && (
    <div className={`infobar ${notice.tone} setups-notice`} role={notice.tone === 'error' ? 'alert' : 'status'}>
      <span className="infobar-icon">{notice.tone === 'error' ? '!' : '✓'}</span>
      <strong className="infobar-title">{notice.title}</strong>
      <span className="infobar-message">{notice.message}</span>
      <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setNotice(null)}>
        <X size={14} />
      </button>
    </div>
  )
  const undoBar = deleted && (
    <div className="setups-undo" role="status">
      <span className="setups-undo-text">
        <strong>{deleted.name} deleted</strong>
        <span className="setups-dim"> · moved to the recycle bin</span>
      </span>
      <button type="button" className="button" onClick={undo}>
        Undo
      </button>
      <kbd className="kbd">{UNDO_KEY}</kbd>
    </div>
  )
  const importDialog = review && (
    <SetupImportDialog
      review={review}
      onCancel={() => setReview(null)}
      onAdd={async (command, count) => {
        // A failure rejects into the dialog, which says what was not added; the list shows what was.
        // Success means every file was written (the host fails the import otherwise).
        setNotice(null)
        try {
          await send(command)
        } finally {
          again()
        }
        setReview(null)
        setNotice({ tone: 'success', title: count === 1 ? 'Setup added' : `${count} setups added`, message: 'They are in the game’s setup folder now.' })
      }}
    />
  )

  // The sidebar: the cars the search leaves, by class.
  const searched = searchSetupItems(setups, query)
  const cars = setupCars(searched)
  const car = cars.find((candidate) => candidate.key === carKey) ?? cars[0] ?? null
  const filtered = applyFilters(car?.setups ?? [], SETUP_FILTERS, sentences)
  const groups = groupSetups(filtered, display.order)
  const rows = groups.flatMap((group) => group.rows)
  const picked = filtered.find((setup) => setup.id === pickedId) ?? rows[0]?.pills[0]?.setup ?? null
  const pickedRow = picked ? (rows.find((row) => row.pills.some((pill) => pill.setup.id === picked.id)) ?? null) : null

  // The list keys move from track row to track row, picking each row's first variant.
  const shownRows = groups.filter((group) => !folds.folded.has(group.key)).flatMap((group) => group.rows)
  const pickedGroup = pickedRow ? groups.find((group) => group.rows.includes(pickedRow)) : undefined
  const listing = opened === null && shownRows.length > 0
  usePageList(
    {
      move: listing
        ? (step) => {
            const key = stepKey(
              shownRows.map((row) => row.key),
              pickedRow?.key ?? null,
              step,
            )
            const setup = shownRows.find((row) => row.key === key)?.pills[0]?.setup
            if (setup) setPickedId(setup.id)
          }
        : null,
      open: listing && picked ? () => setOpened({ id: picked.id, version: null }) : null,
      fold: listing && pickedGroup ? () => folds.toggle(pickedGroup.key) : null,
    },
    '.setups-track-row.selected',
  )

  if (opened) {
    const item = setups.find((setup) => setup.id === opened.id)
    const row = item ? rowOf(item, setups) : null
    return (
      <>
        <SetupPage
          key={opened.id}
          setupId={opened.id}
          version={opened.version}
          item={item ?? null}
          others={row && item ? againstVariants(row, item, driven) : []}
          laps={driven.get(opened.id) ?? null}
          refresh={refresh}
          notice={noticeBar}
          send={send}
          onSaved={again}
          onTag={(value) => tag(opened.id, value)}
          onVersion={(version) => setOpened({ id: opened.id, version })}
          onExport={(version) => void exportSetup(opened.id, version)}
          onBack={() => {
            setOpened(null)
            again()
          }}
        />
        {undoBar}
      </>
    )
  }

  const filterModel: FilterModel<SetupItem> = {
    items: car?.setups ?? [],
    properties: SETUP_FILTERS,
    sentences,
    onChange: setSentences,
    valueIcon: (property, value) => (property === 'track' ? <Flag country={setups.find((setup) => setup.trackName === value)?.country ?? null} /> : null),
  }
  const menuSetup = menu ? (setups.find((setup) => setup.id === menu.setupId) ?? null) : null
  const menuRow = menuSetup ? rowOf(menuSetup, setups) : null

  const openMenu = (kind: SetupsMenu['kind'], setup: SetupItem, event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault()
    if (kind === 'setup') setPickedId(setup.id)
    const box = event.currentTarget.getBoundingClientRect()
    const anchor = kind === 'setup' && (event.clientX > 0 || event.clientY > 0) ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom + 4 }
    setMenu({ kind, setupId: setup.id, anchor, origin: event.currentTarget })
  }

  // Files dragged in from Explorer: the whole page takes the drop.
  const hasFiles = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes('Files')
  const dropHandlers = {
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setDropping(true)
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (event.relatedTarget === null || !event.currentTarget.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) setDropping(false)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDropping(false)
      setNotice(null)
      void bridge.reviewSetupImport([...event.dataTransfer.files]).then(showReview)
    },
  }

  return (
    <>
      <Explorer
        label="Setups"
        actions={
          <button type="button" className="icon-button" aria-label="Add setups" title="Add setups (.svm files or a zip)" onClick={pickFiles}>
            <Plus size={16} />
          </button>
        }
      >
        {setups.length > 0 && <ExplorerSearch placeholder="Search setups" value={query} onChange={setQuery} />}
        {classSections(cars, (each) => each.setups.length).map((section) => (
          <ExplorerGroup key={section.tag} title={section.name} meta={section.cars.reduce((sum, each) => sum + each.setups.length, 0)}>
            {section.cars.map((each) => (
              <ExplorerRow
                key={each.key}
                lead={<MakerLogo make={each.make} small />}
                title={each.car}
                meta={each.setups.length}
                selected={each.key === car?.key}
                onClick={() => {
                  setCarKey(each.key)
                  setSentences([])
                }}
              />
            ))}
          </ExplorerGroup>
        ))}
        {setups.length > 0 && cars.length === 0 && <p className="explorer-none">No setups match.</p>}
      </Explorer>

      <div className={dropping ? 'setups dropping' : 'setups'} aria-busy={library.kind === 'loading'} {...dropHandlers}>
        <PageHeader title="Setups">
          {car && (
            <>
              <FilterButton open={tools.open === 'filter'} onOpenChange={(open) => tools.setOpen(open ? 'filter' : null)} model={filterModel} />
              <DisplayButton
                open={tools.open === 'display'}
                onOpenChange={(open) => tools.setOpen(open ? 'display' : null)}
                rows={[{ label: 'Ordering', value: display.order, options: SETUP_ORDERS, onChange: (id) => setDisplay({ ...display, order: SETUP_ORDERS.find((option) => option.id === id)?.id ?? display.order }) }]}
                properties={{
                  items: SETUP_COLUMNS.map((column) => ({ ...column, on: display.shown.includes(column.id) })),
                  onToggle: (id) => {
                    const column = SETUP_COLUMNS.find((candidate) => candidate.id === id)
                    if (column) setDisplay({ ...display, shown: toggleShown(display.shown, column.id, COLUMN_ORDER) })
                  },
                }}
                changed={displayChanged(display, SPRINT_SETUPS_DISPLAY)}
                onReset={() => setDisplay(SPRINT_SETUPS_DISPLAY)}
              />
            </>
          )}
          <button type="button" className="button primary" disabled={library.kind !== 'ready'} title="Add .svm files or a setup shop’s zip to the game" onClick={pickFiles}>
            <Plus /> New setup
          </button>
        </PageHeader>
        {car && (
          <PageCrumbs
            root={{
              label: car.car,
            }}
            trail={[]}
          />
        )}
        {car && <FilterSentences model={filterModel} count={`${filtered.length} of ${plural(car.setups.length, 'setup', 'setups')}`} />}

        {library.kind === 'loading' ? null : library.kind === 'unavailable' ? (
          <div className="empty-state">
            <SlidersVertical size={28} strokeWidth={1.5} />
            <h2>No Le Mans Ultimate setups found</h2>
            <p>Sprint looks for the game in your Steam libraries and keeps in step with the setups saved in its garage.</p>
          </div>
        ) : library.kind === 'failed' ? (
          <div className="empty-state">
            <SlidersVertical size={28} strokeWidth={1.5} />
            <h2>The setups could not be read</h2>
            <p>Sprint could not reach the game’s setup folder just now.</p>
            <button type="button" className="button" onClick={again}>
              Try again
            </button>
          </div>
        ) : car === null ? (
          <>
            {noticeBar}
            <div className="empty-state">
              <FileUp size={28} strokeWidth={1.5} />
              <h2>{setups.length === 0 ? 'No setups yet' : 'No setups match'}</h2>
              <p>{setups.length === 0 ? 'Save a setup in the game’s garage, or drop .svm files or a setup shop’s zip here.' : 'Try another search.'}</p>
            </div>
          </>
        ) : (
          <div className="property-split">
            <div className="property-split-main">
              {noticeBar}
              <p className="setups-count setups-dim">{plural(car.setups.length, 'setup', 'setups')} · in step with Le Mans Ultimate</p>
              {groups.length === 0 ? (
                <p className="muted setups-none">No setups match.</p>
              ) : (
                <SetupList
                  groups={groups}
                  shown={display.shown}
                  driven={driven}
                  pickedId={picked?.id ?? null}
                  menuOpen={menu}
                  folded={folds.folded}
                  onFold={folds.toggle}
                  onPick={setPickedId}
                  onOpen={(id) => setOpened({ id, version: null })}
                  onDelete={(setup) => void remove(setup)}
                  onMenu={openMenu}
                />
              )}
            </div>
            {picked && (
              <ListPanel
                setup={picked}
                laps={driven.get(picked.id) ?? null}
                others={pickedRow ? againstVariants(pickedRow, picked, driven) : []}
                onTag={(value) => tag(picked.id, value)}
                onOpen={() => setOpened({ id: picked.id, version: null })}
              />
            )}
          </div>
        )}
        {dropping && (
          <div className="setups-drop" aria-hidden="true">
            <FileUp size={24} strokeWidth={1.5} />
            <span>Drop .svm files or a zip to add them</span>
          </div>
        )}
        {undoBar}
      </div>

      {menu && menuSetup && menuRow && (
        <MenuLayer
          anchor={menu.anchor}
          label={menu.kind === 'variants' ? `New variant of ${menuSetup.name}` : menuSetup.name}
          width={240}
          onClose={() => {
            menu.origin.focus()
            setMenu(null)
          }}
        >
          {menu.kind === 'setup' && (
            <>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setMenu(null)
                  setOpened({ id: menuSetup.id, version: null })
                }}
              >
                <FolderOpen />
                <span className="menu-item-label">Open setup</span>
                <kbd className="kbd">Enter</kbd>
              </button>
              <span className="menu-head">New variant from this</span>
              {missingVariants(menuRow).map((variant) => (
                <button key={variantText(variant)} type="button" className="menu-item" onClick={() => newVariant(menuSetup.id, variant)}>
                  <Plus />
                  <span className="menu-item-label">{variantText(variant)}</span>
                </button>
              ))}
              {missingVariants(menuRow).length === 0 && (
                <button type="button" className="menu-item" disabled>
                  <Check />
                  <span className="menu-item-label">This track has every variant</span>
                </button>
              )}
              <span className="menu-head">This setup</span>
              <button type="button" className="menu-item" onClick={() => void exportSetup(menuSetup.id, null)}>
                <FileOutput />
                <span className="menu-item-label">Export…</span>
              </button>
              <button type="button" className="menu-item destructive" onClick={() => void remove(menuSetup)}>
                <Trash2 />
                <span className="menu-item-label">Delete</span>
                <kbd className="kbd">Del</kbd>
              </button>
            </>
          )}
          {menu.kind === 'variants' && (
            <>
              <span className="menu-head">New variant of {menuSetup.name}</span>
              {VARIANTS.map((variant) => {
                const has = menuRow.pills.find((pill) => pill.setup.conditions === variant.conditions && pill.setup.style === variant.style)
                return has ? (
                  <button key={variantText(variant)} type="button" className="menu-item" disabled>
                    <Check />
                    <span className="menu-item-label">{variantText(variant)}</span>
                    {has.setup.id === menuSetup.id && <span className="menu-item-shortcut">this</span>}
                  </button>
                ) : (
                  <button key={variantText(variant)} type="button" className="menu-item" onClick={() => newVariant(menuSetup.id, variant)}>
                    <Plus />
                    <span className="menu-item-label">{variantText(variant)}</span>
                  </button>
                )
              })}
            </>
          )}
        </MenuLayer>
      )}
      {importDialog}
    </>
  )
}

const COLUMN_ORDER: readonly SetupColumn[] = SETUP_COLUMNS.map((column) => column.id)

const COLUMN_WIDTHS: Readonly<Record<SetupColumn, string>> = { laps: '72px', best: '80px', saved: '64px' }

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`

/** The row a setup sits in among all of its car's setups, whatever the list's filters leave. */
function rowOf(setup: SetupItem, setups: readonly SetupItem[]): SetupTrackRow | null {
  const sameCar = setups.filter((other) => other.car === setup.car && other.classTag === setup.classTag)
  return (
    groupSetups(sameCar, 'newest')
      .flatMap((group) => group.rows)
      .find((row) => row.pills.some((pill) => pill.setup.id === setup.id)) ?? null
  )
}

/**
 * The picked car's setups: a group per category under its head, which folds it away, a row per
 * track with its variants as pills. A pill picks its setup for the panel and the row's figures;
 * Enter or a double-click opens it, Delete deletes it, right-click is its menu. The + after the
 * pills offers the variants the track lacks.
 */
function SetupList({
  groups,
  shown,
  driven,
  pickedId,
  menuOpen,
  folded,
  onFold,
  onPick,
  onOpen,
  onDelete,
  onMenu,
}: {
  groups: readonly SetupGroup[]
  shown: readonly SetupColumn[]
  driven: ReadonlyMap<string, SetupLaps>
  pickedId: string | null
  menuOpen: SetupsMenu | null
  /** The groups folded away, by key. */
  folded: ReadonlySet<string>
  onFold: (groupKey: string) => void
  onPick: (id: string) => void
  onOpen: (id: string) => void
  onDelete: (setup: SetupItem) => void
  onMenu: (kind: SetupsMenu['kind'], setup: SetupItem, event: ReactMouseEvent<HTMLElement>) => void
}) {
  const columns = SETUP_COLUMNS.map((column) => column.id).filter((column) => shown.includes(column))
  const grid = { gridTemplateColumns: ['200px', 'minmax(0, 1fr)', ...columns.map((column) => COLUMN_WIDTHS[column])].join(' ') }
  const cell = (setup: SetupItem, column: SetupColumn) => {
    const laps = driven.get(setup.id)
    switch (column) {
      case 'laps':
        return <span className="setups-dim">{lapsText(laps?.laps ?? 0)}</span>
      case 'best':
        return laps?.bestLapSeconds ? lapTime(laps.bestLapSeconds) : '—'
      case 'saved':
        return <span className="setups-dim">{shortDate(setup.savedAt)}</span>
    }
  }

  return (
    <div className="setups-list" role="grid" aria-label="Setups">
      {groups.map((group) => (
        <div key={group.key} role="rowgroup" aria-label={group.title}>
          <GroupHead folded={folded.has(group.key)} onToggle={() => onFold(group.key)}>
            {group.key !== 'none' && <SessionChip kind={group.key} />}
            {group.title} <span className="group-head-count tabular">{group.count}</span>
          </GroupHead>
          {!folded.has(group.key) && (
          <div className="flat-rows">
            {group.rows.map((row) => {
              const rowPicked = row.pills.find((pill) => pill.setup.id === pickedId)
              const front = rowPicked?.setup ?? row.pills[0]?.setup
              if (!front) return null
              return (
                <div key={row.key} role="row" className={rowPicked ? 'list-row setups-track-row selected' : 'list-row setups-track-row'} style={grid} aria-selected={rowPicked !== undefined}>
                  <span className="setups-track-cell" role="gridcell" onClick={() => onPick(front.id)}>
                    <Flag country={row.country} />
                    <span className="setups-track-name">{row.trackName}</span>
                  </span>
                  <span className="setups-pills" role="gridcell">
                    {row.pills.map((pill) => (
                      <button
                        key={pill.setup.id}
                        type="button"
                        className={pill.setup.id === front.id ? 'setups-pill on' : 'setups-pill'}
                        aria-pressed={pill.setup.id === front.id}
                        title={`${pill.setup.name} · Enter opens it`}
                        onClick={() => onPick(pill.setup.id)}
                        onDoubleClick={() => onOpen(pill.setup.id)}
                        onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            onOpen(pill.setup.id)
                          } else if (event.key === 'Delete') {
                            event.preventDefault()
                            onDelete(pill.setup)
                          }
                        }}
                        onContextMenu={(event) => onMenu('setup', pill.setup, event)}
                      >
                        {pill.label}
                      </button>
                    ))}
                    {missingVariants(row).length > 0 && (
                      <button
                        type="button"
                        className="setups-pill add"
                        aria-label={`New variant of ${front.name}`}
                        title="New variant"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen?.kind === 'variants' && menuOpen.setupId === front.id}
                        onClick={(event) => onMenu('variants', front, event)}
                      >
                        <Plus />
                      </button>
                    )}
                  </span>
                  {columns.map((column) => (
                    <span key={column} role="gridcell" className="setups-figure tabular" onClick={() => onPick(front.id)}>
                      {cell(front, column)}
                    </span>
                  ))}
                </div>
              )
            })}
          </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** The picked setup: what it is, how it drove, its tag as pickers, how it drove against its track's other variants. */
function ListPanel({
  setup,
  laps,
  others,
  onTag,
  onOpen,
}: {
  setup: SetupItem
  laps: SetupLaps | null
  others: ReturnType<typeof againstVariants>
  onTag: (tag: SetupTag) => void
  onOpen: () => void
}) {
  return (
    <PropertyPanel
      label={setup.name}
      origin={setupOrigin(setup)}
      title={setup.name}
      meta={<SetupWhere setup={setup} />}
      figures={[
        { label: 'Best lap', value: lapTime(laps?.bestLapSeconds ?? null) },
        { label: 'Median', value: lapTime(laps?.medianLapSeconds ?? null) },
        { label: 'Laps', value: laps?.laps ?? 0 },
      ]}
      foot={
        <button type="button" className="button" onClick={onOpen}>
          Open setup
        </button>
      }
    >
      <PropertyGroup title="Properties">
        <SetupTagRows setup={setup} onTag={onTag} />
        <PropertyRow label="In the game">
          <span title={setup.name}>Saved {dateTime(setup.savedAt)}</span>
        </PropertyRow>
      </PropertyGroup>
      {others.length > 0 && (
        <PropertyGroup title="Against the other variants">
          {others.map((other) => (
            <PropertyRow key={other.setup.id} label={other.label}>
              <span className="setups-against">
                <span className="setups-dim">{other.laps === 0 ? 'no laps' : lapsText(other.laps)}</span>
                <span className="tabular">{other.bestGap ?? '—'}</span>
              </span>
            </PropertyRow>
          ))}
        </PropertyGroup>
      )}
    </PropertyPanel>
  )
}
