import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { DashColoursContext, defaultDashColours } from '@sprint/dashboard'
import { useColourTheme } from '../shell/useColourTheme'
import { parseSettings } from '../views/SettingsDomain'
import { bridge, type LiveLink, type SprintCommand, type SprintState } from '../bridge'
import { ConfirmDialog } from '../shell/ContentDialog'
import { addPage, deletePage, duplicatePage, findTile, movePage, nextPageName, renamePage, setDetached, shownPage, withLiveWindows } from './layoutOps'
import { emptyHistory, record, redo, undo, type History } from './history'
import { withMoves, type PitWallLayout, type PitWallMoves } from './pitWallData'
import type { PitWallRoute } from './route'
import type { TileData, WallActions } from './tileFrame'
import { KIND_LABEL } from './tileFrame'
import { OwnWindowBar, PitWallBar, PitWallStatus, RenameDialog, type PageAction } from './PitWallBar'
import { PitWallGrid } from './PitWallGrid'
import { PitWallSlot } from './PitWallSlot'
import { SessionStrip } from './tiles/RaceTiles'
import { useMoves } from './useMoves'
import { waiting } from './waiting'
import './PitWall.css'
// The class colours the wall's bars and dots wear (classMark).
import '../views/CarBadges.css'

/** How long a saved layout is shown before the host's copy is trusted again, if the two never match. */
const PENDING_MS = 3000
/** How long "Layout saved" shows in the status bar after a save. */
const SAVED_MS = 2000

const newId = (): string => crypto.randomUUID()

/** Whether this PC is the linked engineer, the only side with a pit wall to show. */
const isEngineer = (link: LiveLink): link is Extract<LiveLink, { phase: 'Connected' | 'Interrupted' }> =>
  (link.phase === 'Connected' || link.phase === 'Interrupted') && link.role === 'Engineer'

/**
 * The board with the newest moves laid over it, the newest sample, the link's health and the radio,
 * for the tiles; empty unless this PC is the linked engineer.
 */
const tileData = (link: LiveLink, moves: PitWallMoves, actions: WallActions): TileData =>
  isEngineer(link)
    ? { pitWall: link.pitWall && withMoves(link.pitWall, moves), latest: link.latest, health: link.health, radio: link.radio?.side === 'Engineer' ? link.radio : null, actions }
    : { pitWall: null, latest: null, health: null, radio: null, actions }

const send = async (command: SprintCommand): Promise<void> => {
  await bridge.sendCommand(command)
}

/**
 * A pit wall window's page (`?pitwall=main|page:<id>|tile:<id>`, electron/pitWallWindows.ts): the
 * wall itself, one page in its own window, or one tile in its own window. Like the dash designer
 * it keeps its own state subscription. Every change saves at once; a saved layout shows at once
 * and until the host's state carries it (or a moment passes), so an edit never flickers back.
 * Ctrl+Z undoes this window's arranging, Ctrl+Shift+Z or Ctrl+Y redoes it.
 */
export function PitWallRoot({ route }: { route: PitWallRoute }) {
  const [sprint, setSprint] = useState<SprintState | null>(null)
  const [pending, setPending] = useState<{ layout: PitWallLayout; at: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const history = useRef<History<PitWallLayout>>(emptyHistory())

  useEffect(() => {
    bridge
      .getState()
      .then((state) => setSprint((current) => current ?? state))
      .catch((failure: unknown) => console.error('Initial state load failed', failure))
    return bridge.subscribe(setSprint)
  }, [])

  // The tyres colour by the driver's Colours setting: limits from the context, theme on <html>.
  const colours = sprint ? parseSettings(sprint.settings).colours : defaultDashColours
  useColourTheme(colours.theme)

  const hostLayout = sprint?.pitWallLayout ?? null
  useEffect(() => {
    if (!pending) return
    if (hostLayout && JSON.stringify(hostLayout) === JSON.stringify(pending.layout)) setPending(null)
    else if (Date.now() - pending.at > PENDING_MS) setPending(null)
  }, [hostLayout, pending])

  // "Layout saved" goes again a moment after the last save.
  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(false), SAVED_MS)
    return () => window.clearTimeout(timer)
  }, [saved])

  const save = useCallback((layout: PitWallLayout) => {
    setPending({ layout, at: Date.now() })
    setError(null)
    setSaved(false)
    bridge
      .sendCommand({ type: 'pitwall.saveLayout', layout })
      .then(() => setSaved(true))
      .catch((failure: unknown) => {
        setPending(null)
        setError(failure instanceof Error ? failure.message : 'The layout could not be saved.')
      })
  }, [])

  const layout = pending?.layout ?? hostLayout
  const latest = useRef(layout)
  latest.current = layout

  // An arranging edit: saved, and the layout it replaces kept for undo.
  const arrange = useCallback(
    (next: PitWallLayout) => {
      if (latest.current) history.current = record(history.current, latest.current)
      save(next)
    },
    [save],
  )

  // An edit applied to the newest layout at the moment it is made, not the one a render saw, so a
  // window closing never brings back what another window changed in the meantime.
  const change = useCallback(
    (edit: Edit): boolean => {
      const next = latest.current ? edit(latest.current) : null
      if (next) save(next)
      return next !== null
    },
    [save],
  )

  // Undo and redo restore pages, tiles and layers; which pages and tiles are in their own windows,
  // and where those sit, stay as they are now. Typing in a field keeps its own undo.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextEntry(event.target)) return
      const key = event.key.toLowerCase()
      const step = key === 'z' ? (event.shiftKey ? redo : undo) : key === 'y' && !event.shiftKey ? redo : null
      const current = latest.current
      if (!step || !current) return
      event.preventDefault()
      const result = step(history.current, current)
      if (!result) return
      history.current = result.history
      save(withLiveWindows(result.layout, current))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

  useEffect(() => {
    if (!layout) return
    const name = route.kind === 'page' ? layout.pages.find((page) => page.id === route.id)?.name : route.kind === 'tile' ? tileName(layout, route.id) : null
    document.title = name ? `Pit wall · ${name}` : 'Pit wall'
  }, [layout, route])

  // The map and the tyres move between the state polls.
  const moves = useMoves(sprint !== null && isEngineer(sprint.link))

  if (!sprint || !layout) return <div className="pw-root" />
  // Windows a tile opens or puts back save at once, from any window, like a page's ↗.
  const data = tileData(sprint.link, moves, { send, layout, place: (target, out) => void change((latestLayout) => setDetached(latestLayout, target, out)) })
  const props = { layout, link: sprint.link, data, saved, arrange, change }
  return (
    <DashColoursContext value={colours}>
      {route.kind === 'main' ? (
        <MainWall {...props} error={error} onDismissError={() => setError(null)} />
      ) : route.kind === 'page' ? (
        <PageWindow {...props} pageId={route.id} />
      ) : (
        <TileWindow {...props} tileId={route.id} />
      )}
    </DashColoursContext>
  )
}

/** Whether a key goes to a text field (which keeps its own undo). */
const isTextEntry = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type)))

const tileName = (layout: PitWallLayout, tileId: string): string | null => {
  const found = findTile(layout, tileId)
  return found ? found.tile.layers.map((kind) => KIND_LABEL[kind]).join(' · ') : null
}

/**
 * A page or tile window that is closed while the layout still has it out puts it back on the
 * wall first (Electron cancels a close whose `beforeunload` is prevented, without asking).
 * Windows the wall itself destroys never ask.
 */
function useBackOnClose(stillOut: boolean, putBack: () => void): void {
  const closing = useRef(false)
  const latest = useRef({ stillOut, putBack })
  latest.current = { stillOut, putBack }
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (closing.current || !latest.current.stillOut) return
      closing.current = true
      event.preventDefault()
      event.returnValue = ''
      latest.current.putBack()
      window.setTimeout(() => window.close(), 300)
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
}

type Edit = (layout: PitWallLayout) => PitWallLayout | null

type WindowProps = {
  layout: PitWallLayout
  link: LiveLink
  data: TileData
  /** Whether "Layout saved" shows in the status bar. */
  saved: boolean
  /** Saves an arranging edit (undoable). */
  arrange: (layout: PitWallLayout) => void
  /** Saves an edit of the newest layout (windows opening and closing). */
  change: (edit: Edit) => boolean
}

/** The wall: a tab per page, the shown page's tiles (arranged in place), the tray and the status bar. */
function MainWall({ layout, link, data, saved, arrange, change, error, onDismissError }: WindowProps & { error: string | null; onDismissError: () => void }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [tray, setTray] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const page = shownPage(layout, chosen)

  const commit = (next: PitWallLayout | null, refusal: string): boolean => {
    if (!next) {
      setNotice(refusal)
      return false
    }
    setNotice(null)
    arrange(next)
    return true
  }

  // Opening a page or tile in its own window, or putting it back, applies to the newest layout.
  const place = (target: { kind: 'page' | 'tile'; id: string }, out: boolean, refusal: string): void => {
    setNotice(null)
    if (!change((latestLayout) => setDetached(latestLayout, target, out))) setNotice(refusal)
  }

  const onPageAction = (action: PageAction, pageId: string): void => {
    switch (action) {
      case 'tiles':
        setChosen(pageId)
        setTray(true)
        return
      case 'detach':
        place({ kind: 'page', id: pageId }, true, 'That page is already in its own window.')
        return
      case 'rename':
        setRenaming(pageId)
        return
      case 'duplicate': {
        const id = newId()
        if (commit(duplicatePage(layout, pageId, id, newId), 'A pit wall holds at most 12 pages.')) setChosen(id)
        return
      }
      case 'delete': {
        // An empty page goes at once; one with tiles asks first.
        const target = layout.pages.find((candidate) => candidate.id === pageId)
        if (target && target.tiles.length > 0) setDeleting(pageId)
        else commit(deletePage(layout, pageId), 'The pit wall keeps at least one page.')
        return
      }
    }
  }

  const onAddPage = (): void => {
    const id = newId()
    if (commit(addPage(layout, id, nextPageName(layout)), 'A pit wall holds at most 12 pages.')) setChosen(id)
  }

  const renamingPage = renaming ? layout.pages.find((candidate) => candidate.id === renaming) : undefined
  const deletingPage = deleting ? layout.pages.find((candidate) => candidate.id === deleting) : undefined

  return (
    <div className="pw-root">
      <PitWallBar
        layout={layout}
        shownPageId={page?.id ?? null}
        onChoose={(pageId) => {
          const target = layout.pages.find((candidate) => candidate.id === pageId)
          if (target?.detached) void bridge.openPitWall({ kind: 'page', id: pageId })
          else setChosen(pageId)
        }}
        onAddPage={onAddPage}
        onPageAction={onPageAction}
        onMovePage={(pageId, toIndex) => commit(movePage(layout, pageId, toIndex), 'That page is already there.')}
      />
      <SessionStrip pitWall={data.pitWall} />
      <WaitingBar link={link} />
      {(error || notice) && (
        <div className="infobar warning pw-notice" role="status">
          <span className="infobar-icon" aria-hidden="true">
            !
          </span>
          <span className="infobar-message">{error ?? notice}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={() => {
              setNotice(null)
              onDismissError()
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {page ? (
        <PitWallGrid
          key={page.id}
          layout={layout}
          page={page}
          data={data}
          tray={tray}
          onChange={(next, refusal) => commit(next, refusal)}
          onPopOut={(tileId) => place({ kind: 'tile', id: tileId }, true, 'That tile is already in its own window.')}
          onPutBack={(tileId) => place({ kind: 'tile', id: tileId }, false, 'That tile is already on the page.')}
          onTray={setTray}
        />
      ) : (
        <div className="empty-state pw-all-out">
          <h2>Every page is in its own window</h2>
          <p>Pick a page tab to bring its window to the front, or add a page here.</p>
        </div>
      )}
      <PitWallStatus link={link} saved={saved} />
      {renamingPage && (
        <RenameDialog
          name={renamingPage.name}
          onCancel={() => setRenaming(null)}
          onRename={(name) => {
            commit(renamePage(layout, renamingPage.id, name), 'A page name is 1 to 40 characters.')
            setRenaming(null)
          }}
        />
      )}
      {deletingPage && (
        <ConfirmDialog
          title={`Delete “${deletingPage.name}”?`}
          message={`Its ${deletingPage.tiles.length === 1 ? 'tile goes' : `${deletingPage.tiles.length} tiles go`} with it.`}
          confirmLabel="Delete page"
          destructive
          onConfirm={() => {
            commit(deletePage(layout, deletingPage.id), 'The pit wall keeps at least one page.')
            setDeleting(null)
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

/** One page in its own window: its tiles, arranged in place, and the way back onto the wall. */
function PageWindow({ layout, pageId, link, data, saved, arrange, change }: WindowProps & { pageId: string }) {
  const page = layout.pages.find((candidate) => candidate.id === pageId) ?? null
  const putBack = () => void change((latestLayout) => setDetached(latestLayout, { kind: 'page', id: pageId }, false))
  useBackOnClose(page?.detached === true, putBack)
  return (
    <div className="pw-root">
      <OwnWindowBar title={page?.name ?? 'Page'} onBack={putBack} />
      <SessionStrip pitWall={data.pitWall} />
      <WaitingBar link={link} />
      {page ? (
        <PitWallGrid
          layout={layout}
          page={page}
          data={data}
          tray={false}
          onChange={(next) => {
            if (next) arrange(next)
            return next !== null
          }}
          onPopOut={(tileId) => void change((latestLayout) => setDetached(latestLayout, { kind: 'tile', id: tileId }, true))}
          onPutBack={(tileId) => void change((latestLayout) => setDetached(latestLayout, { kind: 'tile', id: tileId }, false))}
          onTray={null}
        />
      ) : (
        <div className="empty-state pw-all-out">
          <h2>This page is gone</h2>
          <p>It was deleted on the pit wall. Close this window.</p>
        </div>
      )}
      <PitWallStatus link={link} saved={saved} />
    </div>
  )
}

/** One tile in its own window, filling it. */
function TileWindow({ layout, tileId, link, data, saved, change }: WindowProps & { tileId: string }) {
  const found = findTile(layout, tileId)
  const putBack = () => void change((latestLayout) => setDetached(latestLayout, { kind: 'tile', id: tileId }, false))
  useBackOnClose(found?.tile.detached === true, putBack)
  const tile = found?.tile ?? null
  return (
    <div className="pw-root">
      <OwnWindowBar title={tileName(layout, tileId) ?? 'Tile'} onBack={putBack} />
      <WaitingBar link={link} />
      {tile ? (
        <div className="pw-single">
          <section className="pw-tile">
            <PitWallSlot tile={tile} data={data} tools={null} onPopOut={null} />
          </section>
        </div>
      ) : (
        <div className="empty-state pw-all-out">
          <h2>This tile is gone</h2>
          <p>It was removed on the pit wall. Close this window.</p>
        </div>
      )}
      <PitWallStatus link={link} saved={saved} />
    </div>
  )
}

/** Said once for the whole wall while there is no board; the tiles below stay empty. */
function WaitingBar({ link }: { link: LiveLink }) {
  const notice = waiting(link)
  if (!notice) return null
  return (
    <div className={`infobar ${notice.tone} pw-notice`} role="status">
      <span className="infobar-icon" aria-hidden="true">
        {notice.tone === 'warning' ? '!' : 'i'}
      </span>
      <strong className="infobar-title">{notice.title}</strong>
      <span className="infobar-message">{notice.reason}</span>
    </div>
  )
}
