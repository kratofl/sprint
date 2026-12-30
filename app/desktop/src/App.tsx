import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DashColoursContext, DashUnitsContext, defaultDashColours } from '@sprint/dashboard'
import { bridge, type AppView, type ResultsImportOffer, type SprintCommand, type UpdateStatus } from './bridge'
import type { RuntimeState } from './shell/runtime'
import { TitleBar } from './shell/TitleBar'
import { Rail } from './shell/Rail'
import { MenuStrip, type MenuStripHandle } from './shell/MenuStrip'
import { ExplorerContext, ExplorerPane } from './shell/Explorer'
import { StatusBar } from './shell/StatusBar'
import { ViewRouter, type NavigationTarget } from './shell/ViewRouter'
import { CommandPalette } from './shell/CommandPalette'
import { ToastHost } from './shell/ToastHost'
import { ImportResultsDialog } from './shell/ImportResultsDialog'
import { FileUp } from 'lucide-react'
import { sortDrop, useFileDrop } from './shell/fileDrop'
import { FirstRun } from './firstRun/FirstRun'
import type { FirstRunActions } from './firstRun/FirstRun'
import { parseSettings } from './views/SettingsDomain'
import { useColourTheme } from './shell/useColourTheme'
import { AccountDialog } from './shell/AccountDialog'
import { Onboarding } from './onboarding/Onboarding'
import { localCounts } from './onboarding/summary'
import { useToasts } from './shell/useToasts'
import { buildShellCommands, NO_EDIT_FOCUS, paletteCommands, type EditFocus, type ShellCommand } from './shell/commands'
import { buildMenus } from './shell/menus'
import { hasExplorer, viewLabel } from './shell/nav'
import { GO_TO_MS, isBareKey, matchShortcut, sameShortcut, targetKeeps, type KeyTarget } from './shell/shortcuts'
import { NO_PAGE_TOOLS, PageToolsContext, type PageTools } from './shell/pageTools'
import { NO_PAGE_LIST, PageListContext, type PageList } from './shell/pageList'
import { platform } from './platform'
import { PageUpContext, type PageUp } from './shell/pageUp'
import { currentBuild } from './shell/BuildMark'
import { markFor } from './shell/build'
import { ToolbarActionsContext, type ToolbarActions, type ToolbarRoom } from './shell/toolbarActions'
import { ToolbarCrumbsContext } from './shell/PageCrumbs'
import { EMPTY_HUD_STATE, buildHudRange, compareHudOf, parseHudState } from './views/HudDomain'
import { HudSettingsDialog } from './views/HudSettingsDialog'
import { activePlanControl, parsePlans, readGamePlace } from './views/SessionPlannerDomain'
import { describeTelemetry } from './shell/telemetry'
import { NO_SESSION_ACTIONS, SessionActionsContext, type SessionActions } from './shell/sessionActions'

export type { RuntimeState }

/** What has the keyboard, for a key on its own (shell/shortcuts.ts `targetKeeps`). */
function keyTarget(target: EventTarget | null): KeyTarget {
  if (!(target instanceof Element)) return 'page'
  if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="menubar"]')) return 'field'
  if (target.closest('[role="tab"], [role="radio"], [role="slider"], [role="option"], [role="spinbutton"], [role="menuitem"]')) return 'arrows'
  if (target.closest('button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"]')) return 'control'
  return 'page'
}

/**
 * The main window. `mockup` (preview build only, mockup/MockupRoot.tsx) opens on its page and
 * shows its content there in place of the real view; every other page stays the real one.
 */
export function App({ mockup }: { mockup?: { view: AppView; content: ReactNode } } = {}) {
  const [view, setView] = useState<AppView>(mockup?.view ?? 'Home')
  // The page above the current one, registered by the view (shell/pageUp.ts): where
  // Alt+Left / ⌘[ goes. Null on a top-level page.
  const [up, setUp] = useState<PageUp | null>(null)
  // The current page's tools (shell/pageTools.ts): View › Filter…, Display…, Edit page, Reset to
  // Sprint's layout and Edit › Find…, and the keys F, D and Ctrl+F. Each of the page's hooks sets its own.
  const [pageTools, setPageTools] = useState<PageTools>(NO_PAGE_TOOLS)
  const registerPageTools = useCallback((tools: Partial<PageTools>) => setPageTools((current) => ({ ...current, ...tools })), [])
  // The current page's list (shell/pageList.ts): ↑ ↓ J K, Enter and T act on it.
  const [pageList, setPageList] = useState<PageList>(NO_PAGE_LIST)
  // What the Session menu can do on the page showing (shell/sessionActions.ts).
  const [sessionActions, setSessionActions] = useState<SessionActions>(NO_SESSION_ACTIONS)
  // Tools › HUD settings…: the dialog is the shell's, so it opens over any page.
  const [hudSettingsOpen, setHudSettingsOpen] = useState(false)
  // A pending "open this specific item" request from Home (dash card, device
  // row, plan tile). Cleared right after being handed to the target view
  // (below) so it is applied exactly once: the view consumes it on mount to
  // seed its own selection, and a later plain navigation back to the same
  // page (sidebar, palette, Alt shortcut) never re-forces it.
  const [focus, setFocus] = useState<NavigationTarget | null>(null)
  // The explorer's body, which the page's list renders into (shell/Explorer.tsx); null while there is none.
  const [explorerBody, setExplorerBody] = useState<HTMLElement | null>(null)
  const [runtime, setRuntime] = useState<RuntimeState>({ kind: 'loading' })
  const [paletteOpen, setPaletteOpen] = useState(false)
  // What had the keyboard when the menu strip last opened: the Edit menu acts on it.
  const [editFocus, setEditFocus] = useState<EditFocus>(NO_EDIT_FOCUS)
  const strip = useRef<MenuStripHandle>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  // The Sprint web setup: on the first launch, or to connect later (Settings, the account row).
  const [setup, setSetup] = useState<'first-run' | 'connect' | null>(null)
  const firstRunChecked = useRef(false)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ kind: 'idle' })
  // The results import dialog (#185). `offered` is the startup scan's proposal; null means the
  // dialog was opened by hand and searches for itself.
  const [importDialog, setImportDialog] = useState<{ offered: ResultsImportOffer | null } | null>(null)
  const { toasts, leaving, show: showToast, dismiss: dismissToast } = useToasts()

  const navigate = useCallback((next: AppView) => setView(next), [])

  useEffect(() => {
    bridge
      .getState()
      .then((sprint) => setRuntime({ kind: 'ready', sprint }))
      .catch((error: unknown) => console.error('Initial state load failed', error))
    return bridge.subscribe((sprint) => setRuntime({ kind: 'ready', sprint }))
  }, [])

  // Returns the bridge's promise so a view can await and react to a failure
  // (e.g. show a banner). Callers that don't care about the result can still
  // fire-and-forget with `void send(...)` — the failure is never swallowed
  // silently because it is always logged here first.
  const send = useCallback((command: SprintCommand): Promise<void> => {
    const result = bridge.sendCommand(command)
    result.catch((error: unknown) => console.error('Command failed', command, error))
    return result
  }, [])

  // Navigates to a view and asks it to open one specific item, instead of just
  // switching pages (old app: dash card / device row / plan tile opened the
  // item directly). See the `focus` clearing effect below for the "applies once" half.
  const openItem = useCallback((target: NavigationTarget) => {
    navigate(target.view)
    setFocus(target)
  }, [navigate])

  // Hands `focus` off for exactly one render, then clears it. The target view
  // reads it on mount (its own effect, keyed on the id) before this fires, so
  // the hand-off is invisible; anything after — including a remount from
  // navigating away and back — sees `focus: null` and behaves as today.
  useEffect(() => {
    if (focus !== null) setFocus(null)
  }, [focus])

  // The main process checks at launch and every hour after; an update on offer shows as the
  // toolbar's update button, not a toast. A check the driver asked for (the palette, Settings) also
  // answers "up to date" or "couldn't check", and an install the driver started says when it
  // failed; a background check never nags.
  const manualCheck = useRef(false)
  const announcedKind = useRef<UpdateStatus['kind'] | null>(null)
  useEffect(
    () =>
      bridge.subscribeUpdates((status) => {
        setUpdateStatus(status)
        // A resubscribe repeats the current status; only a change is news.
        const previous = announcedKind.current
        if (previous === status.kind) return
        announcedKind.current = status.kind
        const manual = manualCheck.current
        if (status.kind !== 'checking') manualCheck.current = false
        if (status.kind === 'up-to-date' && manual) {
          showToast({ tone: 'info', title: "You're up to date", message: 'Sprint is already on the latest version for your update channel.' })
        } else if (status.kind === 'failed' && manual) {
          showToast({ tone: 'danger', title: 'Could not check for updates', message: 'Try again later.' })
        } else if (status.kind === 'failed' && (previous === 'downloading' || previous === 'installing')) {
          showToast({ tone: 'danger', title: 'Could not update Sprint', message: 'Try again later.' })
        }
      }),
    [showToast],
  )
  const checkForUpdates = useCallback(() => {
    if (updateStatus.kind === 'unsupported') {
      showToast({ tone: 'info', title: 'Updates need the installed app', message: 'This build of Sprint does not update itself.' })
      return
    }
    manualCheck.current = true
    void bridge.checkUpdates()
  }, [updateStatus.kind, showToast])

  // The training HUD (state.compare). On track had a warning for a fullscreen game; with no page
  // of its own the shell says it once, when the HUD is up and a game takes the screen.
  const hud = runtime.kind === 'ready' ? parseHudState(runtime.sprint) : EMPTY_HUD_STATE
  const hudHidden = hud.hudOpen && hud.fullscreen
  useEffect(() => {
    if (hudHidden) showToast({ tone: 'danger', title: 'The HUD is hidden', message: 'The game is in exclusive fullscreen. Switch it to borderless or windowed to see the HUD.' })
  }, [hudHidden, showToast])

  // The startup import offer (old app: `OfferArchivedSessionsAsync`): prompts only when the
  // results archive holds sessions that are neither imported nor previously declined. Nothing is
  // imported without the driver's answer. A dialog the driver already opened by hand wins.
  // Not during the first-run setup, which asks the same question as one of its steps.
  const firstRunDone = runtime.kind === 'ready' && runtime.sprint.firstRun.done
  useEffect(() => {
    if (!firstRunDone) return
    let live = true
    bridge
      .resultsImportScan(false)
      .then((offer) => {
        if (live && offer.entries.length > 0) setImportDialog((current) => current ?? { offered: offer })
      })
      .catch((error: unknown) => console.error('Results import scan failed', error))
    return () => {
      live = false
    }
  }, [firstRunDone])

  // Setups and lap files dropped anywhere on the window open on the page that imports them.
  const draggingFiles = useFileDrop(firstRunDone, (files) => {
    const dropped = sortDrop(files)
    if (dropped.kind === 'setups') openItem({ view: 'Setups', droppedSetups: dropped.files })
    else if (dropped.kind === 'lap') openItem({ view: 'Analysis', droppedLap: dropped.file })
    else showToast({ tone: 'info', title: 'Nothing imported', message: dropped.reason })
  })

  // The manual action re-offers declined sessions: "Not now" silenced a prompt, not the laps.
  const scanForImport = useCallback(() => bridge.resultsImportScan(true), [])
  const importSource = runtime.kind === 'ready' ? runtime.sprint.resultsImport : null
  const openImport = useCallback(() => setImportDialog({ offered: null }), [])
  const importResults = importSource?.available ? openImport : undefined

  // The shell's keys (shell/shortcuts.ts: Ctrl+K / Alt+1..8 / Alt+Left / G then a letter / … on
  // Windows, ⌘K / ⌘1..8 / ⌘[ / … on macOS) each run the command that carries the key, while it
  // applies; F10 or a tap of Alt (Option) alone puts the keyboard on the menu strip. Escape closes
  // the topmost transient surface (palette, then the newest toast), and otherwise goes up a level.
  // Views own their own dialogs, menus and popovers, which take Escape first (the key arrives here
  // handled, `defaultPrevented`); a key on its own stays with a field, a button or a tab that has
  // the keyboard (`targetKeeps`). While a dialog is open, no shortcut of the window's runs.
  const commandsRef = useRef<ShellCommand[]>([])
  useEffect(() => {
    // Alt pressed and let go with nothing else in between: not Alt+1, Alt+Tab or Alt+click.
    let altAlone = false
    // When G was pressed, waiting for an area's letter (0: not waiting).
    let goAt = 0
    const onKeyDown = (event: KeyboardEvent) => {
      altAlone = event.key === 'Alt' && !event.ctrlKey && !event.metaKey && !event.shiftKey
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        if (paletteOpen) {
          setPaletteOpen(false)
          return
        }
        // A field keeps its own Escape (clearing a search, leaving an edit).
        const topmost = toasts[toasts.length - 1]
        if (topmost && keyTarget(event.target) !== 'field') {
          dismissToast(topmost.id)
          return
        }
      }
      const afterG = goAt > 0 && event.timeStamp - goAt < GO_TO_MS
      goAt = 0
      const shortcut = matchShortcut(platform, event, afterG)
      if (!shortcut) return
      // A dialog (the palette too) has the window: its keys are its own, the window's wait.
      if (document.querySelector('[aria-modal="true"]')) return
      // A key on its own belongs to whatever already handled it, or to the field, button or tab with the keyboard.
      if (isBareKey(shortcut) && (event.defaultPrevented || targetKeeps(shortcut, keyTarget(event.target)))) return
      if (shortcut.kind === 'goPrefix') {
        goAt = event.timeStamp
        event.preventDefault()
        return
      }
      const command = commandsRef.current.find((candidate) => sameShortcut(candidate.shortcut, shortcut))
      // A key on its own that nothing here takes ([, ], a digit, an arrow) stays the page's.
      if (isBareKey(shortcut) && !command?.enabled) return
      event.preventDefault()
      if (shortcut.kind === 'menuBar') {
        strip.current?.toggle()
        return
      }
      if (command?.enabled) command.run()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Alt' || !altAlone) return
      altAlone = false
      strip.current?.toggle()
    }
    const forgetAlt = () => {
      altAlone = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerdown', forgetAlt)
    window.addEventListener('blur', forgetAlt)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerdown', forgetAlt)
      window.removeEventListener('blur', forgetAlt)
    }
  }, [paletteOpen, toasts, dismissToast])

  const account = runtime.kind === 'ready' ? runtime.sprint.account : null
  // Every dash picture in the window prints in the driver's units and colours (DashCanvas reads
  // them); the app's own cold-to-hot values take the colour theme from <html data-colours>.
  const appSettings = runtime.kind === 'ready' ? parseSettings(runtime.sprint.settings) : null
  const units = appSettings?.units ?? 'Metric'
  const colours = appSettings?.colours ?? defaultDashColours
  useColourTheme(colours.theme)
  // Off (the shipped default), Sprint web shows nowhere: no setup, no account row, no Settings group.
  const sprintWeb = runtime.kind === 'ready' && runtime.sprint.features.sprintWeb
  const build = currentBuild(runtime.kind === 'ready' ? runtime.sprint : null)

  // Asked once, on the first state that says the setup was never answered.
  useEffect(() => {
    if (runtime.kind !== 'ready' || firstRunChecked.current) return
    firstRunChecked.current = true
    if (runtime.sprint.features.sprintWeb && !runtime.sprint.cloud.setupDone) setSetup('first-run')
  }, [runtime])
  const onboardingActions = useMemo(
    () => ({
      send,
      discover: bridge.discoverServers,
      signIn: bridge.signIn,
      signInWithDiscord: bridge.signInWithDiscord,
      cancelDiscordSignIn: bridge.cancelDiscordSignIn,
      serverInfo: bridge.serverInfo,
      upload: bridge.syncUp,
    }),
    [send],
  )
  const openSetup = useCallback(() => {
    setAccountOpen(false)
    setSetup('connect')
  }, [])
  // One registry: the menu strip, the palette and the keys all run these.
  const commands = buildShellCommands({
    platform,
    navigate,
    send,
    openPalette: () => setPaletteOpen(true),
    checkForUpdates,
    newDash: () => openItem({ view: 'Dashes', newDash: true }),
    newPlan: () => openItem({ view: 'SessionPlanner', dialog: 'create' }),
    fuelCalculator: () => openItem({ view: 'SessionPlanner', dialog: 'calculator' }),
    importSetups: () => openItem({ view: 'Setups', importSetups: true }),
    pageTools,
    list: pageList,
    openShortcuts: () => openItem({ view: 'Help', section: 'shortcuts' }),
    importResults,
    importLap: () => openItem({ view: 'Analysis', importLap: true }),
    session: sessionActions,
    hudSettings: () => setHudSettingsOpen(true),
    // A build-time constant: every build but a dev run drops the command.
    openDebugWindow: import.meta.env.DEV ? () => void bridge.openDebugWindow() : undefined,
    openPitWall: () => void bridge.openPitWall(),
    windowAction: bridge.windowAction,
    up,
    hud: compareHudOf(hud),
    linkOff: runtime.kind === 'ready' && runtime.sprint.link.phase === 'Off',
    plan:
      runtime.kind === 'ready'
        ? activePlanControl(parsePlans(runtime.sprint.plans), readGamePlace(runtime.sprint.settings, describeTelemetry(runtime.sprint.telemetry).tone === 'live'))
        : null,
    edit: editFocus,
  })
  useLayoutEffect(() => {
    commandsRef.current = commands
  })
  const menus = buildMenus(commands)

  // The toolbar slot the page's actions render into, and the room it has for them. Null until
  // the toolbar mounts, so PageHeader keeps its CommandBar in the content until then.
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  // The toolbar slot an open item's path renders into (shell/PageCrumbs.tsx).
  const [crumbsSlot, setCrumbsSlot] = useState<HTMLElement | null>(null)
  const [actionsRoom, setActionsRoom] = useState<{ measure: () => ToolbarRoom } | null>(null)
  const toolbarActions = useMemo<ToolbarActions | null>(
    () => (actionsSlot && actionsRoom ? { slot: actionsSlot, measureRoom: actionsRoom.measure } : null),
    [actionsSlot, actionsRoom],
  )
  const openDiagnostics = useCallback(() => navigate('Help'), [navigate])
  const openDevices = useCallback(() => navigate('Devices'), [navigate])
  const firstRunActions = useMemo<FirstRunActions>(
    () => ({ send, pickFolder: bridge.pickFolder, scan: () => bridge.resultsImportScan(false), runImport: bridge.resultsImport, decline: bridge.resultsImportDecline }),
    [send],
  )

  // Until the first-run setup is done it is the whole window: no shell behind it to reach.
  if (runtime.kind === 'ready' && !runtime.sprint.firstRun.done) {
    const settings = parseSettings(runtime.sprint.settings)
    return (
      <FirstRun
        firstRun={runtime.sprint.firstRun}
        importAvailable={runtime.sprint.resultsImport.available}
        driverName={settings.driverName}
        driverNumber={settings.driverNumber}
        actions={firstRunActions}
      />
    )
  }

  const explorerShown = hasExplorer(view)
  // `ready` once the first state has arrived: the preview stub and capture scripts wait for it.
  const shellClass = ['app', runtime.kind === 'ready' ? 'ready' : '', explorerShown ? 'with-explorer' : ''].filter(Boolean).join(' ')

  return (
    <div className={shellClass}>
      <MenuStrip
        ref={strip}
        menus={menus}
        mark={markFor(build, appSettings?.logo ?? null)}
        onOpen={setEditFocus}
      />
      <Rail view={view} onSelect={navigate} updateAvailable={updateStatus.kind === 'available'} />
      {explorerShown ? <ExplorerPane view={view} bodyRef={setExplorerBody} /> : null}
      <TitleBar
        onOpenPalette={() => setPaletteOpen(true)}
        title={viewLabel(view)}
        up={up}
        onActionsSlot={setActionsSlot}
        onCrumbsSlot={setCrumbsSlot}
        onActionsRoom={setActionsRoom}
        update={updateStatus}
        onInstallUpdate={() => void bridge.installUpdate()}
      />
      <main className="content">
        <ExplorerContext value={explorerShown ? explorerBody : null}>
          <ToolbarCrumbsContext value={crumbsSlot}>
          <ToolbarActionsContext value={toolbarActions}>
            <PageUpContext value={setUp}>
            <PageToolsContext value={registerPageTools}>
            <PageListContext value={setPageList}>
            <SessionActionsContext value={setSessionActions}>
              <DashUnitsContext value={units}>
                <DashColoursContext value={colours}>
                {mockup && view === mockup.view ? (
                  mockup.content
                ) : (
                  <ViewRouter
                    view={view}
                    focus={focus}
                    runtime={runtime}
                    send={send}
                    onNavigate={navigate}
                    onOpenItem={openItem}
                    onImportResults={importResults}
                    onSetUpCloud={openSetup}
                    updateStatus={updateStatus}
                    onCheckUpdates={checkForUpdates}
                    onHudSettings={() => setHudSettingsOpen(true)}
                  />
                )}
                </DashColoursContext>
              </DashUnitsContext>
            </SessionActionsContext>
            </PageListContext>
            </PageToolsContext>
            </PageUpContext>
          </ToolbarActionsContext>
          </ToolbarCrumbsContext>
        </ExplorerContext>
      </main>
      {draggingFiles && (
        <div className="file-drop" aria-hidden="true">
          <FileUp size={24} strokeWidth={1.5} />
          <span>Drop setups (.svm, .zip) or a lap (.sprintlap, .csv) to import</span>
        </div>
      )}
      <StatusBar
        sprint={runtime.kind === 'ready' ? runtime.sprint : null}
        build={build}
        account={sprintWeb ? { account, onOpen: () => (account?.signedIn ? setAccountOpen(true) : openSetup()) } : null}
        onOpenDiagnostics={openDiagnostics}
        onOpenDevices={openDevices}
      />
      {paletteOpen ? <CommandPalette commands={paletteCommands(commands)} onClose={() => setPaletteOpen(false)} /> : null}
      {importDialog ? (
        <ImportResultsDialog
          sourceName={importSource?.available ? importSource.sourceName : 'the results archive'}
          offered={importDialog.offered}
          scan={scanForImport}
          runImport={bridge.resultsImport}
          decline={bridge.resultsImportDecline}
          onClose={() => setImportDialog(null)}
        />
      ) : null}
      {hudSettingsOpen ? (
        <HudSettingsDialog hud={hud} onRange={(behind, ahead) => void send(buildHudRange(behind, ahead))} onClose={() => setHudSettingsOpen(false)} />
      ) : null}
      {sprintWeb && accountOpen && account?.signedIn ? (
        <AccountDialog account={account} signOut={bridge.signOut} onChangeServer={openSetup} onClose={() => setAccountOpen(false)} />
      ) : null}
      {sprintWeb && setup && runtime.kind === 'ready' ? (
        <Onboarding
          entry={setup}
          cloud={runtime.sprint.cloud}
          account={runtime.sprint.account}
          counts={localCounts(runtime.sprint)}
          actions={onboardingActions}
          onClose={() => setSetup(null)}
        />
      ) : null}
      <ToastHost toasts={toasts} leaving={leaving} onDismiss={dismissToast} />
    </div>
  )
}
