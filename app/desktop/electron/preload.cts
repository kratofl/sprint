import { contextBridge, ipcRenderer, webUtils } from 'electron'

/**
 * The entire renderer-facing surface. Sandboxed, context-isolated renderers
 * only ever see these methods on `window.sprint` — no ipcRenderer, no
 * Node globals, and no path to the bearer token guarding the native host.
 */
contextBridge.exposeInMainWorld('sprint', {
  getState: (): Promise<unknown> => ipcRenderer.invoke('sprint:get-state'),
  sendCommand: (command: unknown): Promise<unknown> => ipcRenderer.invoke('sprint:send-command', command),
  analysisTrace: (sessionId: string, lapNumber: number): Promise<unknown> => ipcRenderer.invoke('sprint:analysis-trace', sessionId, lapNumber),
  exportLap: (sessionId: string, lapNumber: number): Promise<unknown> => ipcRenderer.invoke('sprint:lap-export', sessionId, lapNumber),
  /** A lap file in two steps: open it (the host reads it, nothing is filed), then import or discard it. */
  openLapFile: (): Promise<unknown> => ipcRenderer.invoke('sprint:lap-open'),
  importLapFile: (token: string): Promise<unknown> => ipcRenderer.invoke('sprint:lap-import', token),
  discardLapFile: (token: string): Promise<unknown> => ipcRenderer.invoke('sprint:lap-discard', token),
  /** A dash as a .sprintdash file, and one back as a dash of its own. */
  exportDash: (dashId: string): Promise<unknown> => ipcRenderer.invoke('sprint:dash-export', dashId),
  importDash: (): Promise<unknown> => ipcRenderer.invoke('sprint:dash-import'),
  pickFolder: (title: string): Promise<unknown> => ipcRenderer.invoke('sprint:pick-folder', title),
  diagnosticsLogs: (minLevel: string, text: string): Promise<unknown> => ipcRenderer.invoke('sprint:diagnostics-logs', minLevel, text),
  planContext: (): Promise<unknown> => ipcRenderer.invoke('sprint:plan-context'),
  planTargets: (planId: string, kind?: string): Promise<unknown> => ipcRenderer.invoke('sprint:plan-targets', planId, kind),
  planFuelEstimate: (request: unknown): Promise<unknown> => ipcRenderer.invoke('sprint:plan-fuel-estimate', request),
  setups: (): Promise<unknown> => ipcRenderer.invoke('sprint:setups'),
  setupSheet: (id: string, version: string | null): Promise<unknown> => ipcRenderer.invoke('sprint:setup-sheet', id, version),
  setupDriven: (id: string): Promise<unknown> => ipcRenderer.invoke('sprint:setup-driven', id),
  /** A setup version as the game's file, saved wherever the driver picks except the game's folder. */
  exportSetup: (id: string, version: string): Promise<unknown> => ipcRenderer.invoke('sprint:setup-export', id, version),
  /** Setup files or zips dropped on the Setups page, read by the host for the import dialog; only their paths cross. */
  reviewSetupImport: (files: readonly File[]): Promise<unknown> =>
    ipcRenderer.invoke('sprint:setup-import-review', files.map((file) => webUtils.getPathForFile(file)).filter((path) => path.length > 0)),
  /** The same, from an open dialog (File › Import setups…, the Setups sidebar's +). */
  pickSetupImport: (): Promise<unknown> => ipcRenderer.invoke('sprint:setup-import-pick'),
  /** Puts a setup's file in the OS's recycle bin; Sprint keeps its versions. */
  deleteSetup: (id: string): Promise<unknown> => ipcRenderer.invoke('sprint:setup-delete', id),
  resultsImportScan: (includeDeclined: boolean): Promise<unknown> => ipcRenderer.invoke('sprint:results-import-scan', includeDeclined),
  resultsImport: (ids: readonly string[]): Promise<unknown> => ipcRenderer.invoke('sprint:results-import', ids),
  resultsImportDecline: (ids: readonly string[]): Promise<unknown> => ipcRenderer.invoke('sprint:results-import-decline', ids),
  /** Self-update (electron/updates.ts): the status now, then every change. */
  subscribeUpdates: (listener: (status: unknown) => void): (() => void) => {
    const onStatus = (_event: Electron.IpcRendererEvent, status: unknown): void => listener(status)
    ipcRenderer.on('sprint:updates', onStatus)
    ipcRenderer.send('sprint:updates-subscribe')
    return () => { ipcRenderer.removeListener('sprint:updates', onStatus) }
  },
  checkUpdates: (): Promise<unknown> => ipcRenderer.invoke('sprint:updates-check'),
  installUpdate: (): Promise<unknown> => ipcRenderer.invoke('sprint:updates-install'),
  signIn: (serverUrl: string, email: string, password: string, createAccount: boolean): Promise<unknown> =>
    ipcRenderer.invoke('sprint:account-sign-in', serverUrl, email, password, createAccount),
  signInWithDiscord: (serverUrl: string): Promise<unknown> => ipcRenderer.invoke('sprint:account-discord', serverUrl),
  cancelDiscordSignIn: (): Promise<unknown> => ipcRenderer.invoke('sprint:account-discord-cancel'),
  serverInfo: (serverUrl: string): Promise<unknown> => ipcRenderer.invoke('sprint:cloud-server-info', serverUrl),
  signOut: (): Promise<unknown> => ipcRenderer.invoke('sprint:account-sign-out'),
  discoverServers: (): Promise<unknown> => ipcRenderer.invoke('sprint:cloud-discover'),
  syncUp: (): Promise<unknown> => ipcRenderer.invoke('sprint:cloud-push'),
  syncDown: (): Promise<unknown> => ipcRenderer.invoke('sprint:cloud-pull'),
  /** Opens a dash in its own designer window, or brings that window forward (electron/designerWindows.ts). */
  openDashDesigner: (dashId: string): Promise<unknown> => ipcRenderer.invoke('sprint:open-dash-designer', dashId),
  /** A designer's "Alerts and Ack": brings the main window forward on Dashes > Settings. */
  openDashSettings: (): Promise<unknown> => ipcRenderer.invoke('sprint:open-dash-settings'),
  /** The main window hears that request here. */
  subscribeOpenDashSettings: (listener: () => void): (() => void) => {
    const onOpen = (): void => listener()
    ipcRenderer.on('sprint:open-dash-settings', onOpen)
    return () => { ipcRenderer.removeListener('sprint:open-dash-settings', onOpen) }
  },
  /** Opens the pit wall, or brings it (or a page's or tile's own window) forward (electron/pitWallWindows.ts). */
  openPitWall: (target?: { kind: 'page' | 'tile'; id: string }): Promise<unknown> => ipcRenderer.invoke('sprint:open-pit-wall', target),
  /** Dev runs only (electron/debugWindow.ts): opens the debug window, or brings it forward. */
  openDebugWindow: (): Promise<unknown> => ipcRenderer.invoke('sprint:open-debug'),
  /** The debug window's feed: the host's debug snapshot on every state poll. */
  subscribeDebug: (listener: (message: unknown) => void): (() => void) => {
    const onMessage = (_event: Electron.IpcRendererEvent, message: unknown): void => listener(message)
    ipcRenderer.on('sprint:debug', onMessage)
    return () => { ipcRenderer.removeListener('sprint:debug', onMessage) }
  },
  /** The debug window's Keep on top switch. */
  setDebugOnTop: (onTop: boolean): void => ipcRenderer.send('sprint:debug-on-top', onTop),
  /** Text editing, zoom, full screen or close, on this window: the menu strip's Edit and View items and Exit. */
  windowAction: (action: string): void => ipcRenderer.send('sprint:window-action', action),
  /** A lap of the linked driver's for the pit wall's traces: current, last, best or target. */
  pitWallTrace: (lap: string): Promise<unknown> => ipcRenderer.invoke('sprint:pitwall-trace', lap),
  /** What moved since the newest pit wall board: every car's place and our tyres. */
  pitWallMoves: (): Promise<unknown> => ipcRenderer.invoke('sprint:pitwall-moves'),
  /** A training HUD window's feed (electron/hud.ts): its own part of each frame. */
  subscribeHud: (listener: (message: unknown) => void): (() => void) => {
    const onMessage = (_event: Electron.IpcRendererEvent, message: unknown): void => listener(message)
    ipcRenderer.on('sprint:hud', onMessage)
    ipcRenderer.send('sprint:hud-subscribe')
    return () => { ipcRenderer.removeListener('sprint:hud', onMessage) }
  },
  /** A HUD window's corner grip: the size it wants, and whether the drag has ended. */
  resizeHud: (width: number, height: number, done: boolean): void => ipcRenderer.send('sprint:hud-resize', width, height, done),
  subscribe: (listener: (state: unknown) => void): (() => void) => {
    const onState = (_event: Electron.IpcRendererEvent, state: unknown): void => listener(state)
    ipcRenderer.on('sprint:state', onState)
    ipcRenderer.send('sprint:subscribe')
    return () => {
      ipcRenderer.removeListener('sprint:state', onState)
      ipcRenderer.send('sprint:unsubscribe')
    }
  },
})
