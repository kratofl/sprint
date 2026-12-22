import type { MenuItemConstructorOptions } from 'electron'
import type { ZoomStep } from './uiZoom.js'

/** Dev-only shortcut that opens the debug window (electron/debugWindow.ts), handled in `main.ts`. */
export const OPEN_DEBUG_ACCELERATOR = 'CmdOrCtrl+Alt+Shift+D'

/**
 * What the renderer asks of its own window (`sprint:window-action`): text editing on the focused
 * field, a UI zoom step, full screen, or closing it. The menu strip's Edit and View items and Exit.
 */
const WINDOW_ACTIONS = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'zoomIn', 'zoomOut', 'zoomReset', 'fullScreen', 'close'] as const
export type WindowAction = (typeof WINDOW_ACTIONS)[number]

/** The zoom step a window action takes, or null when it is not a zoom. */
export const zoomStepOf = (action: WindowAction): ZoomStep | null =>
  action === 'zoomIn' ? 'in' : action === 'zoomOut' ? 'out' : action === 'zoomReset' ? 'reset' : null

export const readWindowAction = (value: unknown): WindowAction | null => WINDOW_ACTIONS.find((action) => action === value) ?? null

/**
 * The macOS menu bar. macOS routes ⌘Q, ⌘H, ⌘M, ⌘W and the text-editing keys (⌘C/⌘V/⌘X/⌘A/⌘Z)
 * through the application menu (⌘W lives in the File menu's Close Window), so a null menu would
 * leave inputs without copy/paste and the app without Quit. Only standard roles: the app's own
 * menus are the menu strip in every window (src/shell/MenuStrip.tsx), on every OS, and the app's
 * own keys (⌘K, ⌘1…8, ⌘[, zoom) belong to the renderer and `main.ts`, so none is claimed here.
 * Windows and Linux keep no menu bar.
 *
 * Dev builds add a Developer menu. `main.ts` reads its debug window key in the main window itself,
 * so it works on Windows too, which has no menu; in another window on macOS the menu runs it.
 */
export function macMenuTemplate({ packaged, onOpenDebug }: { packaged: boolean; onOpenDebug: () => void }): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [{ role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]
  if (!packaged) {
    template.push({
      label: 'Developer',
      submenu: [{ role: 'toggleDevTools' }, { label: 'Open Debug Window', accelerator: OPEN_DEBUG_ACCELERATOR, click: onOpenDebug }],
    })
  }
  return template
}
