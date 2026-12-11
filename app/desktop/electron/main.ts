import { app, BrowserWindow, dialog, ipcMain, type BrowserWindowConstructorOptions, Menu, nativeTheme, screen, shell, type IpcMainInvokeEvent, type IpcMainEvent, type WebContents } from 'electron'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isRecord } from './frames.js'
import { NativeHost } from './native-host.js'
import { replaceFile, resolvedDestination } from './exportFile.js'
import { hudRouteFor, TrainingHud } from './hud.js'
import { HUD_CLOSED, readHudWanted } from './hudFeed.js'
import { macMenuTemplate } from './appMenu.js'
import { DEFAULT_DEBUG_PREFS, DebugWindow, readDebugWindowPrefs, type DebugWindowPrefs } from './debugWindow.js'
import { TRANSPARENT, windowChrome, windowLook, type WindowChrome } from './windowChrome.js'
import { DashDesigners } from './designerWindows.js'
import { readDashIds, readDesignerDashId } from './designerRoute.js'
import { PitWallWindows } from './pitWallWindows.js'
import { pitWallQuery, readPitWallTarget, readPitWallWindows, readTraceLap } from './pitWallRoute.js'
import { Updates } from './updates.js'
import { nextZoomFactor, readUiZoom, zoomStepFor, type ZoomStep } from './uiZoom.js'
import { iconFile, readLogo, type BuildMark } from './appLogo.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(__dirname, '..')

// A dev build is its own app to Windows: its own taskbar entry (app id), name and the red icon, so it
// is never mistaken for, or grouped with, the installed Sprint (orange; a beta is green, scripts/package.mjs).
const devBuild = !app.isPackaged
const APP_NAME = devBuild ? 'Sprint Dev' : 'Sprint'
// The build's own mark: red for a dev run, green for a beta (a version with a suffix), orange for a release.
const BUILD_MARK: BuildMark = devBuild ? 'dev' : app.getVersion().includes('-') ? 'beta' : 'stable'
/** The windows' icon: the build's mark until Settings › Appearance picks another (`applyLogo`). */
let appIcon = path.join(desktopRoot, 'resources', iconFile(null, BUILD_MARK))
const hostProject = path.resolve(desktopRoot, '..', 'Sprint.Desktop.Host', 'Sprint.Desktop.Host.csproj')
const STATE_POLL_INTERVAL_MS = 250
const X86_DOTNET = 'C:\\Program Files (x86)\\dotnet\\dotnet.exe'

/**
 * A bare `dotnet` on this machine can resolve to a runtime-only install with
 * no SDK, which makes `dotnet run` fail. Prefer an explicit override, then
 * verify the default actually resolves an SDK before trusting it, falling
 * back to the known x86 SDK install used elsewhere in this repo (Windows only).
 */
function resolveDotnetCommand(): string {
  const override = process.env.SPRINT_DOTNET_EXE
  if (override) return override
  const probe = spawnSync('dotnet', ['--list-sdks'], { windowsHide: true, encoding: 'utf8' })
  if (probe.status === 0 && probe.stdout.trim().length > 0) return 'dotnet'
  return process.platform === 'win32' && existsSync(X86_DOTNET) ? X86_DOTNET : 'dotnet'
}

const nativeHost = new NativeHost()
let hostStartError: string | undefined

/**
 * An installed build runs the host published into its resources (`make build-app`); a dev run
 * builds and runs it from source.
 */
async function startNativeHost(): Promise<void> {
  try {
    if (app.isPackaged) {
      const hostDir = path.join(process.resourcesPath, 'host')
      const hostExe = path.join(hostDir, process.platform === 'win32' ? 'Sprint.Desktop.Host.exe' : 'Sprint.Desktop.Host')
      await nativeHost.start(hostExe, [], hostDir)
      return
    }
    await nativeHost.start(resolveDotnetCommand(), ['run', '--project', hostProject], path.dirname(hostProject))
  } catch (error) {
    hostStartError = error instanceof Error ? error.message : String(error)
    console.error('[sprint] native host failed to start:', error)
  }
}

let shutdownPromise: Promise<void> | undefined

/** Idempotent: safe to call from both window-all-closed and before-quit. */
function shutdown(): Promise<void> {
  if (!shutdownPromise) {
    polling = false
    if (pollTimer !== undefined) { clearTimeout(pollTimer); pollTimer = undefined }
    hud?.close()
    hud = undefined
    shutdownPromise = nativeHost.stop().catch((error: unknown) => {
      console.error('[sprint] native host stop failed:', error)
    })
  }
  return shutdownPromise
}

// Renderers subscribed to state updates, polled at a modest rate and pushed
// over IPC. Polling stops entirely once nobody is listening.
const subscribers = new Set<WebContents>()
let pollTimer: ReturnType<typeof setTimeout> | undefined
let polling = false
let hud: TrainingHud | undefined

function rendererBaseUrl(): string {
  const devServerUrl = process.env.SPRINT_DESKTOP_DEV_SERVER_URL
  if (devServerUrl) return devServerUrl
  return pathToFileURL(path.join(desktopRoot, 'dist', 'index.html')).href
}

function scheduleNextPoll(): void {
  pollTimer = setTimeout(() => { void pollTick() }, STATE_POLL_INTERVAL_MS)
}

async function pollTick(): Promise<void> {
  if (!polling) { pollTimer = undefined; return }
  try {
    const started = performance.now()
    const state = await nativeHost.state()
    // The dev debug window shows how long this poll took, next to the host's own timings.
    if (debugWindow?.isOpen) void debugWindow.feed(performance.now() - started)
    for (const contents of subscribers) {
      if (!contents.isDestroyed()) contents.send('sprint:state', state)
    }
    // Click-through while driving and only stopped from the app; without the main window
    // nothing could turn it off, so it only shows while that window exists.
    hud?.reconcile(mainWindow ? readHudWanted(state) : HUD_CLOSED)
    // A deleted dash takes its designer window with it.
    designers.reconcile(readDashIds(state))
    // Pages and tiles the engineer put in their own windows open and close with the layout.
    pitWall.reconcile(readPitWallWindows(state))
    updates.reconcile(state)
    applyLogo(readLogo(state))
    applyZoom(readUiZoom(state))
  } catch (error) {
    console.error('[sprint] state poll failed:', error)
  }
  scheduleNextPoll()
}

/** Puts the picked logo on every app window, as its window and taskbar icon (Windows and Linux; macOS keeps its Dock icon). */
function applyLogo(logo: ReturnType<typeof readLogo>): void {
  // Window icons exist on Windows and Linux only (BrowserWindow.setIcon).
  if (isMac) return
  const next = path.join(desktopRoot, 'resources', iconFile(logo, BUILD_MARK))
  if (next === appIcon) return
  appIcon = next
  for (const window of appWindows) window.setIcon(appIcon)
}

function ensurePolling(): void {
  if (pollTimer === undefined && polling) scheduleNextPoll()
}

ipcMain.handle('sprint:get-state', () => nativeHost.state())

ipcMain.handle('sprint:analysis-trace', (_event: IpcMainInvokeEvent, sessionId: unknown, lapNumber: unknown) => {
  if (typeof sessionId !== 'string' || typeof lapNumber !== 'number' || !Number.isFinite(lapNumber)) {
    throw new Error('A session id and lap number are required.')
  }
  return nativeHost.analysisTrace(sessionId, lapNumber)
})

ipcMain.handle('sprint:diagnostics-logs', (_event: IpcMainInvokeEvent, minLevel: unknown, text: unknown) => {
  return nativeHost.diagnosticsLogs(typeof minLevel === 'string' ? minLevel : '', typeof text === 'string' ? text : '')
})

ipcMain.handle('sprint:plan-context', () => nativeHost.planContext())
ipcMain.handle('sprint:plan-targets', (_event, planId: unknown, kind: unknown) =>
  typeof planId === 'string' ? nativeHost.planTargets(planId, kind === 'Qualifying' || kind === 'Race' ? kind : undefined) : null,
)
/** The host validates the figures (PlanLimits); this only makes sure an object goes through. */
ipcMain.handle('sprint:plan-fuel-estimate', (_event: IpcMainInvokeEvent, request: unknown) => {
  if (!isRecord(request)) throw new Error('A fuel estimate request is required.')
  return nativeHost.planFuelEstimate(request)
})

ipcMain.handle('sprint:setups', () => nativeHost.setups())

/** Setup and version ids are opaque keys the host listed itself; it answers 404 for any other. */
ipcMain.handle('sprint:setup-sheet', (_event: IpcMainInvokeEvent, id: unknown, version: unknown) => {
  if (typeof id !== 'string' || id.length === 0 || (version !== null && typeof version !== 'string')) {
    throw new Error('A setup id is required.')
  }
  return nativeHost.setupSheet(id, version)
})

ipcMain.handle('sprint:setup-driven', (_event: IpcMainInvokeEvent, id: unknown) => {
  if (typeof id !== 'string' || id.length === 0) throw new Error('A setup id is required.')
  return nativeHost.setupDriven(id)
})

/** Archive entry ids are opaque keys the host listed itself; the host re-checks them against its listing. */
const readEntryIds = (ids: unknown): string[] => {
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
    throw new Error('An array of entry ids is required.')
  }
  return ids
}

ipcMain.handle('sprint:results-import-scan', (_event: IpcMainInvokeEvent, includeDeclined: unknown) => {
  return nativeHost.resultsImportScan(includeDeclined === true)
})

ipcMain.handle('sprint:results-import', (_event: IpcMainInvokeEvent, ids: unknown) => {
  return nativeHost.resultsImport(readEntryIds(ids))
})

ipcMain.handle('sprint:results-import-decline', (_event: IpcMainInvokeEvent, ids: unknown) => {
  return nativeHost.resultsImportDecline(readEntryIds(ids))
})

ipcMain.handle('sprint:account-sign-in', (_event: IpcMainInvokeEvent, serverUrl: unknown, email: unknown, password: unknown, createAccount: unknown) => {
  if (typeof serverUrl !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    throw new Error('A server address, email and password are required.')
  }
  return nativeHost.accountSignIn(serverUrl, email, password, createAccount === true)
})

ipcMain.handle('sprint:cloud-server-info', (_event: IpcMainInvokeEvent, serverUrl: unknown) => {
  if (typeof serverUrl !== 'string') throw new Error('A server address is required.')
  return nativeHost.serverInfo(serverUrl)
})

/**
 * Discord sign-in: the host builds the server's Discord URL (with its own loopback callback and a
 * nonce), this process opens it in the system browser — never in an Electron window, so the driver
 * signs in where their Discord session already is — and then waits for the host to report how it
 * ended. Sprint comes back to the front once signed in.
 */
ipcMain.handle('sprint:account-discord', async (_event: IpcMainInvokeEvent, serverUrl: unknown) => {
  if (typeof serverUrl !== 'string') throw new Error('A server address is required.')
  const started = await nativeHost.discordStart(serverUrl)
  if (!isRecord(started) || typeof started.authorizeUrl !== 'string') return started
  const url = new URL(started.authorizeUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    await nativeHost.discordCancel()
    return { outcome: 'Failed', error: 'The server returned an unexpected sign-in address.' }
  }
  try {
    await shell.openExternal(url.href)
  } catch {
    await nativeHost.discordCancel()
    return { outcome: 'Failed', error: 'Sprint could not open your browser.' }
  }
  const result = await nativeHost.discordWait()
  if (isRecord(result) && result.outcome === 'SignedIn') bringToFront()
  return result
})

ipcMain.handle('sprint:account-discord-cancel', () => nativeHost.discordCancel())
ipcMain.handle('sprint:account-sign-out', () => nativeHost.accountSignOut())
ipcMain.handle('sprint:cloud-discover', () => nativeHost.cloudDiscover())
ipcMain.handle('sprint:cloud-push', () => nativeHost.cloudPush())
ipcMain.handle('sprint:cloud-pull', () => nativeHost.cloudPull())

// Only an installed Windows build updates itself (the NSIS installer is the update).
// Before installing, the designers close first: the host must outlive a designer's last save.
const updates = new Updates(app.isPackaged && process.platform === 'win32', async () => {
  await designers.closeAll()
  await shutdown()
})

ipcMain.on('sprint:updates-subscribe', (event: IpcMainEvent) => updates.subscribe(event.sender))
ipcMain.handle('sprint:updates-check', () => updates.check())
ipcMain.handle('sprint:updates-install', () => updates.install())

/** The lap file filter for both dialogs. The extension matches `SharedLapFile.Extension`. */
const LAP_FILE_FILTERS = [{ name: 'Sprint lap', extensions: ['sprintlap'] }]
const MAX_LAP_FILE_BYTES = 32 * 1024 * 1024

/** Saves a lap as a .sprintlap wherever the driver picks; the host only produces the bytes. */
ipcMain.handle('sprint:lap-export', async (event: IpcMainInvokeEvent, sessionId: unknown, lapNumber: unknown) => {
  if (typeof sessionId !== 'string' || typeof lapNumber !== 'number' || !Number.isInteger(lapNumber)) {
    throw new Error('A session id and lap number are required.')
  }
  const file = await nativeHost.lapFile(sessionId, lapNumber)
  if (!file.ok) return { outcome: 'failed', error: file.error }
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = {
    // The host's suggestion is a name only, never a path.
    defaultPath: path.join(app.getPath('downloads'), path.basename(file.fileName)),
    filters: LAP_FILE_FILTERS,
  }
  const choice = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { outcome: 'cancelled' }
  try {
    await writeFile(choice.filePath, file.bytes)
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The file could not be written.' }
  }
  return { outcome: 'saved', fileName: path.basename(choice.filePath) }
})

/**
 * A lap file opened to be imported, waiting for the driver to confirm it (#198: never silently).
 * Its bytes stay here, where the disk was read, so Add files exactly what the dialog showed.
 * One at a time: opening another forgets it.
 */
let openedLapFile: { token: string; bytes: Uint8Array<ArrayBuffer> } | undefined

/** Opens a .sprintlap a friend sent and has the host read it, without filing it yet. */
ipcMain.handle('sprint:lap-open', async (event: IpcMainInvokeEvent) => {
  openedLapFile = undefined
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = { properties: ['openFile' as const], filters: LAP_FILE_FILTERS }
  const choice = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  const filePath = choice.filePaths[0]
  if (choice.canceled || !filePath) return { outcome: 'cancelled' }
  try {
    if ((await stat(filePath)).size > MAX_LAP_FILE_BYTES) return { outcome: 'failed', error: 'That file is far too large to be a Sprint lap file.' }
    const bytes = Uint8Array.from(await readFile(filePath))
    const preview = await nativeHost.previewLap(bytes)
    if (!isRecord(preview) || preview.outcome !== 'Ready') return preview
    const token = randomUUID()
    openedLapFile = { token, bytes }
    return { ...preview, token }
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The file could not be read.' }
  }
})

/** The driver confirmed: files the opened lap into the corpus. */
ipcMain.handle('sprint:lap-import', async (_event: IpcMainInvokeEvent, token: unknown) => {
  const opened = openedLapFile
  if (!opened || opened.token !== token) return { outcome: 'failed', error: 'That lap file is no longer open. Open it again.' }
  openedLapFile = undefined
  try {
    return await nativeHost.importLap(opened.bytes)
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The lap could not be added.' }
  }
})

/** The driver cancelled: forgets the opened lap file. */
ipcMain.handle('sprint:lap-discard', (_event: IpcMainInvokeEvent, token: unknown) => {
  if (openedLapFile?.token === token) openedLapFile = undefined
})

/** The dash file filter for both dialogs; the host names the file. */
const DASH_FILE_FILTERS = [{ name: 'Sprint dash', extensions: ['sprintdash'] }]
const MAX_DASH_FILE_BYTES = 2 * 1024 * 1024

/** Saves a dash as a .sprintdash wherever the driver picks; the host only produces the text. */
ipcMain.handle('sprint:dash-export', async (event: IpcMainInvokeEvent, dashId: unknown) => {
  if (typeof dashId !== 'string' || dashId.length === 0) throw new Error('A dash id is required.')
  const file = await nativeHost.dashFile(dashId)
  if (!file.ok) return { outcome: 'failed', error: file.error }
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = { defaultPath: path.join(app.getPath('downloads'), path.basename(file.fileName)), filters: DASH_FILE_FILTERS }
  const choice = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { outcome: 'cancelled' }
  try {
    await writeFile(choice.filePath, file.text, 'utf8')
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The file could not be written.' }
  }
  return { outcome: 'saved', fileName: path.basename(choice.filePath) }
})

/** Opens a .sprintdash and has the host add it as a dash of its own (it never replaces one). */
ipcMain.handle('sprint:dash-import', async (event: IpcMainInvokeEvent) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = { properties: ['openFile' as const], filters: DASH_FILE_FILTERS }
  const choice = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  const filePath = choice.filePaths[0]
  if (choice.canceled || !filePath) return { outcome: 'cancelled' }
  try {
    if ((await stat(filePath)).size > MAX_DASH_FILE_BYTES) return { outcome: 'failed', error: 'That file is far too large to be a Sprint dash.' }
    const result = await nativeHost.importDash(await readFile(filePath, 'utf8'))
    if (isRecord(result) && result.outcome === 'Imported' && typeof result.name === 'string') return { outcome: 'imported', name: result.name }
    return { outcome: 'failed', error: isRecord(result) && typeof result.error === 'string' ? result.error : 'The dash could not be added.' }
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The file could not be read.' }
  }
})

/**
 * Saves a setup version as the game's own file wherever the driver picks, except the game's folder:
 * the host produces the bytes and checks the chosen place before anything is written (#190).
 */
ipcMain.handle('sprint:setup-export', async (event: IpcMainInvokeEvent, setupId: unknown, versionId: unknown) => {
  if (typeof setupId !== 'string' || setupId.length === 0 || typeof versionId !== 'string' || versionId.length === 0) {
    throw new Error('A setup id and version are required.')
  }
  const file = await nativeHost.setupFile(setupId, versionId)
  if (!file.ok) return { outcome: 'failed', error: file.error }
  const owner = BrowserWindow.fromWebContents(event.sender)
  const fileName = path.basename(file.fileName)
  const options = {
    defaultPath: path.join(app.getPath('downloads'), fileName),
    filters: [{ name: 'Setup', extensions: [path.extname(fileName).slice(1) || 'svm'] }],
  }
  const choice = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options)
  if (choice.canceled || !choice.filePath) return { outcome: 'cancelled' }
  try {
    // Checked and written as the disk resolves it, so a junction or symlink cannot slip past the check.
    const target = await resolvedDestination(choice.filePath)
    const destination = await nativeHost.setupExportDestination(target)
    if (!destination.ok) return { outcome: 'failed', error: destination.error }
    await replaceFile(target, file.bytes)
  } catch (error) {
    return { outcome: 'failed', error: error instanceof Error ? error.message : 'The file could not be written.' }
  }
  return { outcome: 'saved', fileName: path.basename(choice.filePath) }
})

/** A folder picker (the first-run setup's game folder): the chosen path, or null when cancelled. */
ipcMain.handle('sprint:pick-folder', async (event: IpcMainInvokeEvent, title: unknown) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  const options = { title: typeof title === 'string' ? title : undefined, properties: ['openDirectory' as const] }
  const choice = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
  return choice.canceled ? null : (choice.filePaths[0] ?? null)
})

ipcMain.handle('sprint:send-command', (_event: IpcMainInvokeEvent, command: unknown) => {
  if (!isRecord(command)) throw new Error('A command object is required.')
  return nativeHost.command(command)
})

/** The Dashes page opens a dash in its own designer window, or brings that window forward. */
ipcMain.handle('sprint:open-dash-designer', (_event: IpcMainInvokeEvent, dashId: unknown) => {
  designers.open(readDesignerDashId(dashId))
})

/** A designer's "Alerts and Ack": the main window comes forward (never in a hidden agent run) on Dashes > Settings. */
ipcMain.handle('sprint:open-dash-settings', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!agentRun) bringToFront()
  mainWindow.webContents.send('sprint:open-dash-settings')
})

/** The Race engineer page opens the pit wall; a page tab marked ↗ brings that page's window forward. */
ipcMain.handle('sprint:open-pit-wall', (_event: IpcMainInvokeEvent, target: unknown) => {
  pitWall.open(readPitWallTarget(target))
})

/** A lap of the linked driver's, for the pit wall's traces (too large for the polled state). */
ipcMain.handle('sprint:pitwall-trace', (_event: IpcMainInvokeEvent, lap: unknown) => nativeHost.pitWallTrace(readTraceLap(lap)))

/** What moved since the newest pit wall board, for the map and tyres between the state polls. */
ipcMain.handle('sprint:pitwall-moves', () => nativeHost.pitWallMoves())

ipcMain.on('sprint:subscribe', (event: IpcMainEvent) => {
  subscribers.add(event.sender)
  event.sender.once('destroyed', () => subscribers.delete(event.sender))
  ensurePolling()
})

ipcMain.on('sprint:unsubscribe', (event: IpcMainEvent) => {
  subscribers.delete(event.sender)
})

ipcMain.on('sprint:hud-subscribe', (event: IpcMainEvent) => {
  hud?.resend(event.sender)
})

ipcMain.on('sprint:hud-resize', (event: IpcMainEvent, width: unknown, height: unknown, done: unknown) => {
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height)) return
  hud?.resize(event.sender, width, height, done === true)
})

const isMac = process.platform === 'darwin'
// SPRINT_DESKTOP_HIDDEN=1 (scripts/agent-app.mjs): a hidden run an agent drives over CDP. Never in a packaged build.
const agentRun = !app.isPackaged && process.env.SPRINT_DESKTOP_HIDDEN === '1'
/** The look the main window wears. Follows the OS, except after the dev toggle (`toggleLook`). */
let look = windowLook(process.platform)
let mainWindow: BrowserWindow | undefined

/** After a browser sign-in: the browser has focus, and the result is in Sprint. */
function bringToFront(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  if (isMac) app.focus({ steal: true })
}

function currentChrome(): WindowChrome {
  const dark = nativeTheme.shouldUseDarkColors
  const reducedTransparency = nativeTheme.prefersReducedTransparency
  return look === 'mac'
    ? windowChrome({ look, dark, reducedTransparency, vibrancySupported: isMac })
    : windowChrome({ look, dark })
}

/**
 * Dev only: reopen the main window in the other look (brand or macOS), so both can be checked on
 * one machine. A reopen rather than a restyle, because the caption buttons, traffic
 * lights and backdrop are fixed when a window is created. The new window opens
 * before the old one closes, so `window-all-closed` never stops the host.
 */
function toggleLook(): void {
  const previous = mainWindow
  look = look === 'mac' ? 'windows' : 'mac'
  const next = createWindow()
  if (previous) {
    next.setBounds(previous.getBounds())
    previous.destroy()
  }
}

/** ⌘⌥⇧L on macOS, Ctrl+Alt+Shift+L elsewhere: `TOGGLE_LOOK_ACCELERATOR` in appMenu.ts. */
function isToggleLookKey(input: Electron.Input): boolean {
  return input.type === 'keyDown' && input.key.toLowerCase() === 'l' && input.alt && input.shift && (isMac ? input.meta : input.control)
}

/** ⌘⌥⇧D on macOS, Ctrl+Alt+Shift+D elsewhere: `OPEN_DEBUG_ACCELERATOR` in appMenu.ts. */
function isOpenDebugKey(input: Electron.Input): boolean {
  return input.type === 'keyDown' && input.key.toLowerCase() === 'd' && input.alt && input.shift && (isMac ? input.meta : input.control)
}

/** Every window `createAppWindow` made and still open: they share one zoom. */
const appWindows = new Set<BrowserWindow>()

/**
 * The UI zoom, kept in the host's settings (`settings.uiZoom`), saved there the moment it changes.
 * Chromium remembers a zoom per page too, but writes it to its profile late: an update quits into
 * the installer before it does, so a reset to 100% was lost and an old zoom came back. Every page
 * load sets this one instead (`createAppWindow`); the state poll keeps it current.
 */
let uiZoom = 1
// The zoom the host's settings last held. Only a change there counts: a poll already on its way
// when a zoom key went down still carries the old value, and must not undo the new one.
let settingsZoom = 1

/** Takes the zoom the host's settings hold and puts it on every app window when it changed there. */
function applyZoom(factor: number): void {
  if (factor === settingsZoom) return
  settingsZoom = factor
  if (factor === uiZoom) return
  uiZoom = factor
  for (const window of appWindows) {
    window.webContents.setZoomFactor(uiZoom)
    fitCaptionButtons(window)
  }
}

/**
 * One zoom step for the app windows: see `createAppWindow`. Chromium zooms every one of them (same
 * origin), so each one's caption buttons follow their toolbar. The new zoom is saved at once.
 */
function zoomUi(contents: WebContents, step: ZoomStep): void {
  uiZoom = nextZoomFactor(contents.getZoomFactor(), step)
  contents.setZoomFactor(uiZoom)
  void nativeHost.command({ type: 'settings.update', uiZoom }).catch((error: unknown) => console.error('[sprint] could not save the UI zoom:', error))
  for (const window of appWindows) fitCaptionButtons(window)
}

/**
 * The OS caption buttons (Windows overlay, macOS traffic lights) are sized in screen pixels, the
 * toolbar in page pixels: at another zoom they are moved to match it.
 */
function fitCaptionButtons(window: BrowserWindow): void {
  const factor = window.webContents.getZoomFactor()
  const band = titleBands.get(window) ?? APP_TITLE_BAND
  if (isMac) window.setWindowButtonPosition(trafficLightPosition(factor, band.mac))
  else window.setTitleBarOverlay({ height: captionButtonsHeight(factor, band.windows) })
}

/**
 * Height of a window's title bar in page pixels, including its 1px bottom edge, per look: the app's
 * toolbar (styles.css `.titlebar`), or the pit wall's thinner tab bar (PitWall.css `.pw-bar`).
 */
type TitleBand = { windows: number; mac: number }
const APP_TITLE_BAND: TitleBand = { windows: 48, mac: 52 }
const PIT_WALL_TITLE_BAND: TitleBand = { windows: 32, mac: 32 }
/** Each app window's title band, where it is not the app's. */
const titleBands = new WeakMap<BrowserWindow, TitleBand>()

/**
 * Height of the caption buttons' overlay. One pixel short of the toolbar: the overlay paints its own
 * background over the page, and at full height it would hide the toolbar's bottom edge beneath it.
 */
const captionButtonsHeight = (zoom: number, band: number): number => Math.round(band * zoom) - 1

/**
 * macOS traffic lights, as the top-left of the close button. The renderer's
 * toolbar band is 52px tall (the pit wall's 32px) and the rail's top band, 80px
 * wide, holds the buttons. Each button is a 14px square, so y = (band - 14) / 2
 * centres them on the band. The buttons sit 23px apart on macOS 26+ (20px
 * before), so x = 16 ends the zoom button at 76px, inside the 80px.
 */
const trafficLightPosition = (zoom: number, band: number): { x: number; y: number } => ({ x: Math.round(16 * zoom), y: Math.round((band * zoom - 14) / 2) })

/** BrowserWindow options that differ between the brand and macOS looks. */
function chromeOptions(chrome: WindowChrome, band: TitleBand): BrowserWindowConstructorOptions {
  switch (chrome.kind) {
    case 'solid':
      return {
        // The brand background, so nothing flashes before the renderer paints the same colour.
        backgroundColor: chrome.background,
        // The app's 48px toolbar is the window title bar. Hiding the OS one but keeping
        // its caption buttons as an overlay retains the real Windows minimise,
        // snap/maximise and close — including the Snap Layouts flyout, which a drawn
        // HTML button cannot offer.
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: chrome.caption, symbolColor: chrome.symbol, height: captionButtonsHeight(1, band.windows) },
      }
    case 'vibrancy':
    case 'opaque':
      return {
        // The renderer paints its content opaque and leaves the rail transparent,
        // so the rail shows the vibrancy material — or, with Reduce Transparency,
        // the solid sidebar colour drawn here.
        backgroundColor: chrome.kind === 'vibrancy' ? TRANSPARENT : chrome.background,
        ...(chrome.kind === 'vibrancy' ? { vibrancy: 'sidebar' as const, visualEffectState: 'followWindow' as const } : {}),
        // No OS title bar: the real traffic lights float over the rail's top band,
        // and the renderer's toolbar is the drag region.
        titleBarStyle: 'hidden',
        trafficLightPosition: trafficLightPosition(1, band.mac),
      }
  }
}

/** Live counterpart of `chromeOptions` for an already open window. */
function applyChrome(window: BrowserWindow, chrome: WindowChrome): void {
  switch (chrome.kind) {
    case 'solid':
      window.setBackgroundColor(chrome.background)
      // Windows/Linux only; macOS reaches this in the dev look toggle.
      if (!isMac) window.setTitleBarOverlay({ color: chrome.caption, symbolColor: chrome.symbol, height: captionButtonsHeight(window.webContents.getZoomFactor(), (titleBands.get(window) ?? APP_TITLE_BAND).windows) })
      return
    case 'vibrancy':
      window.setVibrancy('sidebar')
      window.setBackgroundColor(TRANSPARENT)
      return
    case 'opaque':
      if (isMac) window.setVibrancy(null)
      window.setBackgroundColor(chrome.background)
      return
  }
}

/**
 * The splash (`?splash=1`, splash/SplashWindow.tsx): a small frameless window at launch, no caption
 * buttons, in the brand's background so nothing flashes before the page paints. Only an installed
 * Windows build shows it.
 */
function createSplashWindow(): BrowserWindow {
  const chrome = currentChrome()
  const window = new BrowserWindow({
    width: 440,
    height: 300,
    center: true,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    // Closing it would quit Sprint halfway through its launch.
    closable: false,
    show: false,
    title: APP_NAME,
    backgroundColor: chrome.kind === 'vibrancy' ? TRANSPARENT : chrome.background,
    icon: appIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.once('ready-to-show', () => window.show())
  void window.loadFile(path.join(desktopRoot, 'dist', 'index.html'), { query: { splash: '1', platform: look } })
  return window
}

/** What differs between the main window and a dash designer window; the chrome is the same. */
type AppWindowOptions = {
  size: { width: number; height: number; minWidth: number; minHeight: number }
  title: string
  /** The renderer query: `platform` always, plus what picks the surface. */
  query: Record<string, string>
  /** Its title bar's height, where it is not the app toolbar's. */
  titleBand?: TitleBand
}

/**
 * A window on the renderer, in the current look: frameless with the OS caption buttons (or traffic
 * lights), the same preload, links to the system browser, and its backdrop following the OS theme.
 */
function createAppWindow({ size, title, query, titleBand = APP_TITLE_BAND }: AppWindowOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...size,
    title,
    ...chromeOptions(currentChrome(), titleBand),
    icon: appIcon,
    // An agent run never appears on screen; it is driven and captured over CDP. A merely hidden
    // window paints nothing, so it renders offscreen instead.
    show: !agentRun,
    webPreferences: {
      offscreen: agentRun,
      // Sandboxed preloads must be CommonJS (Electron rejects an ES-module preload
      // there), hence the .cts source compiled to preload.cjs.
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  // The Windows look on a Mac (dev toggle): the traffic lights would sit on its title
  // and icon, so hide them. ⌘W and ⌘Q still close the window.
  if (isMac && look === 'windows') window.setWindowButtonVisibility(false)
  // Views link out with plain `target="_blank"` anchors (e.g. Settings/Help's "View
  // release"). Without a handler, Electron opens those in a second frameless Electron
  // window instead of the system browser. Deny every new-window request and hand
  // http(s) URLs to the OS browser instead; anything else (file:, javascript:, custom
  // schemes) is dropped rather than opened.
  window.webContents.setWindowOpenHandler(({ url }) => {
    let parsed: URL | undefined
    try {
      parsed = new URL(url)
    } catch {
      parsed = undefined
    }
    if (parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // Ctrl/⌘ +, − and 0 zoom the UI like a browser. Windows has no menu to carry them, so the keys
  // are read here on every platform. Chromium keeps one zoom per origin, so every app window
  // (main, designers, pit wall) shares it; the HUD opts out (hud.ts).
  window.webContents.on('before-input-event', (event, input) => {
    const step = zoomStepFor(input, isMac)
    if (!step) return
    event.preventDefault()
    zoomUi(window.webContents, step)
  })
  // Every page load takes Sprint's saved zoom, whatever Chromium remembered; its caption buttons follow.
  appWindows.add(window)
  if (titleBand !== APP_TITLE_BAND) titleBands.set(window, titleBand)
  window.once('closed', () => appWindows.delete(window))
  window.webContents.on('did-finish-load', () => {
    window.webContents.setZoomFactor(uiZoom)
    fitCaptionButtons(window)
  })

  // The background and caption buttons follow the OS light/dark switch, and the macOS
  // vibrancy follows "Reduce transparency", live.
  const onThemeUpdated = (): void => applyChrome(window, currentChrome())
  nativeTheme.on('updated', onThemeUpdated)
  window.once('closed', () => nativeTheme.off('updated', onThemeUpdated))

  const devServerUrl = process.env.SPRINT_DESKTOP_DEV_SERVER_URL
  if (devServerUrl) {
    const url = new URL(devServerUrl)
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
    void window.loadURL(url.toString())
  } else {
    void window.loadFile(path.join(desktopRoot, 'dist', 'index.html'), { query })
  }
  return window
}

function createWindow(): BrowserWindow {
  // `?backdrop=window` tells the renderer it is the main window, drawn over the
  // backdrop above (the other windows and the preview harness are not).
  // `?platform=` picks the look the chrome above was built for.
  const window = createAppWindow({
    size: { width: 1440, height: 900, minWidth: 1040, minHeight: 680 },
    title: APP_NAME,
    query: { backdrop: 'window', platform: look },
  })
  mainWindow = window
  window.once('closed', () => {
    if (mainWindow !== window) return
    mainWindow = undefined
    hud?.close()
    // The designers belong to the app, not to a window of their own: Sprint is done with them too.
    void designers.closeAll()
    pitWall.closeAll()
    debugWindow?.close()
  })
  if (!app.isPackaged) {
    window.webContents.on('before-input-event', (event, input) => {
      if (isToggleLookKey(input)) {
        event.preventDefault()
        toggleLook()
      } else if (isOpenDebugKey(input)) {
        event.preventDefault()
        debugWindow?.open()
      }
    })
  }
  return window
}

/**
 * One dash's designer (`?designer=<dashId>`): the same renderer without the shell. The page sets
 * its title to the dash name, which Electron shows as the window title.
 */
const designers = new DashDesigners((dashId) =>
  createAppWindow({
    size: { width: 1440, height: 900, minWidth: 960, minHeight: 640 },
    title: APP_NAME,
    query: { designer: dashId, platform: look },
  }),
)

/**
 * The engineer's pit wall (`?pitwall=main|page:<id>|tile:<id>`): the wall maximised, and each page
 * or tile in its own window where the layout puts one. Each window's place goes back to the host.
 */
const pitWall = new PitWallWindows({
  create: (key, bounds) => {
    const window = createAppWindow({
      size: { width: key.kind === 'tile' ? 720 : 1440, height: key.kind === 'tile' ? 480 : 900, minWidth: key.kind === 'tile' ? 320 : 960, minHeight: key.kind === 'tile' ? 240 : 600 },
      title: 'Pit wall',
      query: { pitwall: pitWallQuery(key), platform: look },
      titleBand: PIT_WALL_TITLE_BAND,
    })
    if (bounds) window.setBounds(bounds)
    return window
  },
  place: (key, bounds) => {
    const command = key.kind === 'main' ? { type: 'pitwall.placeWindow', kind: 'main', bounds } : { type: 'pitwall.placeWindow', kind: key.kind, id: key.id, bounds }
    nativeHost.command(command).catch((error: unknown) => console.error('[sprint] saving a pit wall window place failed:', error))
  },
  displays: () => screen.getAllDisplays().map((display) => display.workArea),
})

app.setName(APP_NAME)
// A dev run (scripts/dev.mjs) keeps the browser profile with the host's data in its own checkout,
// away from the installed app's. The host reads the same variable.
const dataRoot = process.env.SPRINT_DESKTOP_DATA_ROOT
if (dataRoot) app.setPath('userData', dataRoot)

/**
 * The debug window (`?debug=1`): dev runs only, so a packaged build has no window, IPC, menu item
 * or shortcut for it. It remembers its place and toggle only in a dev run's own data folder, never
 * in the installed app's.
 */
const debugPrefsFile = dataRoot ? path.join(dataRoot, 'debug-window.json') : null
const debugWindow = app.isPackaged
  ? undefined
  : new DebugWindow({
      create: (bounds) => {
        const window = createAppWindow({
          size: { width: 460, height: 880, minWidth: 360, minHeight: 360 },
          title: 'Sprint debug',
          query: { debug: '1', platform: look },
        })
        if (bounds) window.setBounds(bounds)
        return window
      },
      displays: () => screen.getAllDisplays().map((display) => display.workArea),
      snapshot: () => nativeHost.debug(),
      load: (): DebugWindowPrefs => {
        if (!debugPrefsFile) return DEFAULT_DEBUG_PREFS
        try {
          return readDebugWindowPrefs(JSON.parse(readFileSync(debugPrefsFile, 'utf8')))
        } catch {
          return DEFAULT_DEBUG_PREFS
        }
      },
      save: (prefs) => {
        if (!debugPrefsFile) return
        writeFile(debugPrefsFile, JSON.stringify(prefs)).catch((error: unknown) => console.error('[sprint] saving the debug window failed:', error))
      },
    })

if (debugWindow) {
  /** The command palette's "Open debug window" (dev builds list it). */
  ipcMain.handle('sprint:open-debug', () => debugWindow.open())
  /** The window's own Keep on top switch. */
  ipcMain.on('sprint:debug-on-top', (_event: IpcMainEvent, onTop: unknown) => {
    if (typeof onTop === 'boolean') debugWindow.setOnTop(onTop)
  })
}
// An agent run (scripts/agent-app.mjs), dev builds only: every window stays hidden and Chromium
// opens a DevTools port of its own choosing, written to <userData>/DevToolsActivePort.
if (agentRun) app.commandLine.appendSwitch('remote-debugging-port', '0')
// Windows groups taskbar entries and resolves their icon by this id; without it
// a dev run is filed under Electron's own identity and icon. A dev build has its own.
if (process.platform === 'win32') app.setAppUserModelId(devBuild ? 'com.sprint.desktop.dev' : 'com.sprint.desktop')

async function bootstrap(): Promise<void> {
  await app.whenReady()
  // No OS menu bar on Windows: every command this app has lives in its own UI.
  // macOS needs the standard menu for Quit, Hide, window keys and text editing.
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate(macMenuTemplate({ packaged: app.isPackaged, onToggleLook: toggleLook, onOpenDebug: () => debugWindow?.open(), onZoom: (step) => { const focused = BrowserWindow.getFocusedWindow(); if (focused) zoomUi(focused.webContents, step) } })) : null)
  // A packaged build gets its icon from the bundle. A dev run may be Electron's own
  // bundle (`pnpm start`), so set it here; the Dock shows this image unmasked, hence
  // the version already shaped and inset to Apple's icon grid.
  if (isMac && !app.isPackaged) app.dock?.setIcon(path.join(desktopRoot, 'resources', 'icon-mac.png'))
  // An installed build shows the splash while the host starts and, with automatic installs on,
  // while it looks for an update and installs one. Installing quits into the installer instead.
  const splash = updates.supported ? createSplashWindow() : null
  await startNativeHost()
  const launchState = await nativeHost.state().catch(() => null)
  if (splash && (await updates.atLaunch(launchState))) return
  // The first window opens at the saved zoom, before the first poll has read it.
  applyZoom(readUiZoom(launchState))
  const baseUrl = rendererBaseUrl()
  hud = new TrainingHud(
    (windowId) => hudRouteFor(baseUrl, windowId),
    path.join(__dirname, 'preload.cjs'),
    {
      windows: (displays) => nativeHost.hudWindows(displays),
      frame: () => nativeHost.compareFrame(),
      command: (command) => nativeHost.command(command),
    },
  )
  polling = true
  ensurePolling()
  const window = createWindow()
  // Closed only now: with no window open, Sprint would quit (window-all-closed).
  splash?.destroy()
  updates.startChecking()
  if (hostStartError) {
    const message = `Sprint native host failed to start: ${hostStartError}`
    window.webContents.once('did-finish-load', () => {
      void window.webContents.executeJavaScript(`console.error(${JSON.stringify(message)})`)
    })
  }
}

app.on('window-all-closed', () => { void shutdown().finally(() => app.quit()) })
app.on('before-quit', (event) => {
  // Destroyed rather than closed: a page window would otherwise put itself back on the wall.
  pitWall.closeAll()
  debugWindow?.close()
  // An open designer may still be saving its last edit, and the host must outlive that save:
  // close the designers first, then quit for real.
  if (designers.count > 0) {
    event.preventDefault()
    void designers.closeAll().then(() => app.quit())
    return
  }
  void shutdown()
})

void bootstrap()
