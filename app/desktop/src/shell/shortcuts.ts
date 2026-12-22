import type { Platform } from '../platform'
import { primaryNav } from './nav'

/** A UI zoom step, as electron/uiZoom.ts names them. */
export type ZoomStep = 'in' | 'out' | 'reset'

/**
 * The keys App.tsx's one keydown handler binds. Each but `menuBar` and `goPrefix` runs the shell
 * command that carries it (shell/commands.ts); `menuBar` (F10) puts the keyboard on the menu strip,
 * and `goPrefix` (G) makes the next letter go to an area. `index` points into `shell/nav.ts`'s
 * `primaryNav`: `navigate` is Alt+1..7 (⌘1..7), `goTo` G then the area's letter; both go there.
 * `back` is Escape or Alt+← (⌘[); the list keys (`listStep`, `listOpen`, `listFold`) act on the
 * page's list (shell/pageList.ts).
 */
export type ShellShortcut =
  | { kind: 'palette' }
  | { kind: 'navigate'; index: number }
  | { kind: 'goPrefix' }
  | { kind: 'goTo'; index: number }
  | { kind: 'back'; key: 'escape' | 'arrow' }
  | { kind: 'settings' }
  | { kind: 'fullScreen' }
  | { kind: 'hud' }
  | { kind: 'shortcuts' }
  | { kind: 'menuBar' }
  | { kind: 'find' }
  | { kind: 'filter' }
  | { kind: 'display' }
  | { kind: 'addLap' }
  | { kind: 'lapStep'; step: 'before' | 'after' }
  | { kind: 'pageTab'; index: number }
  | { kind: 'listStep'; step: 1 | -1 }
  | { kind: 'listOpen' }
  | { kind: 'listFold' }

/**
 * Every key a menu or the palette shows: the shell's own, plus those something else owns. The main
 * process reads the zoom keys and the debug window's (electron/main.ts), the focused text field
 * takes undo and redo, and Windows itself closes the window on Alt+F4.
 */
export type ShownShortcut =
  | ShellShortcut
  | { kind: 'zoom'; step: ZoomStep }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'exit' }
  | { kind: 'debug' }

/** The parts of a KeyboardEvent the matcher reads. */
export type ShortcutKey = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

// Physical keys, so both the digit row and the numpad work (old app:
// `TryProductionShortcutView` supported both).
const DIGIT_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8']
const NUMPAD_CODES = ['Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad7', 'Numpad8']

const digitIndex = (code: string): number => {
  const index = DIGIT_CODES.indexOf(code)
  return index >= 0 ? index : NUMPAD_CODES.indexOf(code)
}

const PAGE_TAB_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9']

/** How long after G its letter still counts (G then S goes to Sessions). */
export const GO_TO_MS = 1500

/**
 * Which shell shortcut a key press is on this platform, or null when it is none of them. `afterG`:
 * G was pressed just before (`GO_TO_MS`), so an area's letter goes there. Keys on their own — F
 * and D (Filter, Display), [ and ] (the lap before and after), 1–9 (a page tab of the lap detail),
 * G and its letter, ↑ ↓ or J K (the next row), Enter (open it), T (fold its group) and Escape (up a
 * level) — belong to whatever has the keyboard first (`targetKeeps`).
 */
export function matchShortcut(platform: Platform, event: ShortcutKey, afterG = false): ShellShortcut | null {
  if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase()
    if (afterG) {
      const area = primaryNav.findIndex((item) => item.goKey === key)
      if (area >= 0) return { kind: 'goTo', index: area }
    }
    switch (key) {
      case 'f':
        return { kind: 'filter' }
      case 'd':
        return { kind: 'display' }
      case 'g':
        return { kind: 'goPrefix' }
      case 'j':
      case 'arrowdown':
        return { kind: 'listStep', step: 1 }
      case 'k':
      case 'arrowup':
        return { kind: 'listStep', step: -1 }
      case 'enter':
        return { kind: 'listOpen' }
      case 't':
        return { kind: 'listFold' }
      case 'escape':
        return { kind: 'back', key: 'escape' }
      case '[':
        return { kind: 'lapStep', step: 'before' }
      case ']':
        return { kind: 'lapStep', step: 'after' }
    }
    // Where [ and ] need AltGr or Option (German: AltGr+8, Option+5), the keys in their place step too.
    if (event.code === 'BracketLeft') return { kind: 'lapStep', step: 'before' }
    if (event.code === 'BracketRight') return { kind: 'lapStep', step: 'after' }
    const tab = PAGE_TAB_CODES.indexOf(event.code)
    if (tab >= 0) return { kind: 'pageTab', index: tab }
  }
  return platform === 'mac' ? matchMac(event) : matchWindows(event)
}

/** A shortcut that is a key on its own, which belongs to a text field while one has the keyboard. */
export const isBareKey = (shortcut: ShellShortcut): boolean => {
  switch (shortcut.kind) {
    case 'filter':
    case 'display':
    case 'lapStep':
    case 'pageTab':
    case 'goPrefix':
    case 'goTo':
    case 'listStep':
    case 'listOpen':
    case 'listFold':
      return true
    case 'back':
      return shortcut.key === 'escape'
    default:
      return false
  }
}

/**
 * What has the keyboard when a key is pressed: a text field, or anything inside an open dialog or
 * menu (`field`); a control that answers the arrows itself, such as a tab, a radio or a slider
 * (`arrows`); one that answers Enter, such as a button or a link (`control`); or the page itself.
 */
export type KeyTarget = 'field' | 'arrows' | 'control' | 'page'

/** Whether a key on its own stays with what has the keyboard rather than running the shell's shortcut. */
export function targetKeeps(shortcut: ShellShortcut, target: KeyTarget): boolean {
  if (!isBareKey(shortcut)) return false
  switch (target) {
    case 'field':
      return true
    case 'arrows':
      return shortcut.kind === 'listStep' || shortcut.kind === 'listOpen'
    case 'control':
      return shortcut.kind === 'listOpen'
    case 'page':
      return false
  }
}

// ⌘ alone, the macOS app-command modifier, plus ⌃⌘F for full screen. Control+K is a text-editing
// key on macOS (kill to end of line) and Option+digit types a character, so neither is claimed.
// ⌘H hides the app on macOS, so the HUD has no key there. `/` is Shift+7 on German and other
// layouts, so ⌘/ takes Shift either way. ⌘L adds a lap to compare. F10 reaches the menu strip as on Windows.
function matchMac(event: ShortcutKey): ShellShortcut | null {
  if (event.key === 'F10' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) return { kind: 'menuBar' }
  if (event.metaKey && event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') return { kind: 'fullScreen' }
  if (event.metaKey && !event.ctrlKey && !event.altKey && event.key === '/') return { kind: 'shortcuts' }
  if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  const key = event.key.toLowerCase()
  if (key === 'k') return { kind: 'palette' }
  if (key === 'l') return { kind: 'addLap' }
  if (key === 'f') return { kind: 'find' }
  if (key === ',') return { kind: 'settings' }
  if (event.key === '[' || event.code === 'BracketLeft') return { kind: 'back', key: 'arrow' }
  const index = digitIndex(event.code)
  return index >= 0 ? { kind: 'navigate', index } : null
}

// Ctrl+K, Ctrl+H, Ctrl+L, Ctrl+F, Ctrl+, and Ctrl+/ (Meta is accepted too, as before), Alt+1..8,
// Alt+Left, F11 and F10 — the Windows shell's bindings. Ctrl+/ takes Shift either way, as `/` is
// Shift+7 on German and other layouts.
function matchWindows(event: ShortcutKey): ShellShortcut | null {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === '/') return { kind: 'shortcuts' }
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
    switch (event.key.toLowerCase()) {
      case 'k':
        return { kind: 'palette' }
      case 'h':
        return { kind: 'hud' }
      case 'l':
        return { kind: 'addLap' }
      case 'f':
        return { kind: 'find' }
      case ',':
        return { kind: 'settings' }
    }
  }
  if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.key === 'ArrowLeft') return { kind: 'back', key: 'arrow' }
    const index = digitIndex(event.code)
    if (index >= 0) return { kind: 'navigate', index }
  }
  if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (event.key === 'F11') return { kind: 'fullScreen' }
    if (event.key === 'F10') return { kind: 'menuBar' }
  }
  return null
}

/**
 * Whether a command's shortcut is the one a key press matched. An area shows G and its letter and
 * also goes there on Alt+digit (⌘digit); Back shows Escape and also runs on Alt+← (⌘[).
 */
export function sameShortcut(shown: ShownShortcut | null, pressed: ShellShortcut): boolean {
  if (shown === null) return false
  if (shown.kind === 'goTo') return (pressed.kind === 'goTo' || pressed.kind === 'navigate') && shown.index === pressed.index
  if (shown.kind !== pressed.kind) return false
  if (shown.kind === 'navigate') return pressed.kind === 'navigate' && shown.index === pressed.index
  if (shown.kind === 'pageTab') return pressed.kind === 'pageTab' && shown.index === pressed.index
  if (shown.kind === 'lapStep') return pressed.kind === 'lapStep' && shown.step === pressed.step
  if (shown.kind === 'listStep') return pressed.kind === 'listStep' && shown.step === pressed.step
  return true
}

/**
 * What a tooltip, menu or help text shows for a shortcut: "Ctrl+K" / "⌘K". The HUD has no key on
 * macOS (see `matchMac`), so nothing shows its empty label.
 */
export function shortcutLabel(platform: Platform, shortcut: ShownShortcut): string {
  const mac = platform === 'mac'
  switch (shortcut.kind) {
    case 'palette':
      return mac ? '⌘K' : 'Ctrl+K'
    case 'navigate':
      return mac ? `⌘${shortcut.index + 1}` : `Alt+${shortcut.index + 1}`
    case 'goPrefix':
      return 'G'
    case 'goTo':
      return `G ${(primaryNav[shortcut.index]?.goKey ?? '').toUpperCase()}`
    case 'back':
      return shortcut.key === 'escape' ? 'Esc' : mac ? '⌘[' : 'Alt+←'
    case 'settings':
      return mac ? '⌘,' : 'Ctrl+,'
    case 'fullScreen':
      return mac ? '⌃⌘F' : 'F11'
    case 'hud':
      return mac ? '' : 'Ctrl+H'
    case 'shortcuts':
      return mac ? '⌘/' : 'Ctrl+/'
    case 'menuBar':
      return 'F10'
    case 'find':
      return mac ? '⌘F' : 'Ctrl+F'
    case 'filter':
      return 'F'
    case 'display':
      return 'D'
    case 'addLap':
      return mac ? '⌘L' : 'Ctrl+L'
    case 'lapStep':
      return shortcut.step === 'before' ? '[' : ']'
    case 'pageTab':
      return String(shortcut.index + 1)
    case 'listStep':
      return shortcut.step === 1 ? '↓' : '↑'
    case 'listOpen':
      return 'Enter'
    case 'listFold':
      return 'T'
    case 'zoom':
      return `${mac ? '⌘' : 'Ctrl+'}${shortcut.step === 'in' ? '=' : shortcut.step === 'out' ? '−' : '0'}`
    case 'undo':
      return mac ? '⌘Z' : 'Ctrl+Z'
    case 'redo':
      return mac ? '⇧⌘Z' : 'Ctrl+Y'
    case 'exit':
      return mac ? '⌘Q' : 'Alt+F4'
    case 'debug':
      return mac ? '⌥⇧⌘D' : 'Ctrl+Alt+Shift+D'
  }
}

/** The same shortcut as an `aria-keyshortcuts` value, which spells keys by their KeyboardEvent.key names. */
export function shortcutAria(platform: Platform, shortcut: ShellShortcut): string {
  const mac = platform === 'mac'
  switch (shortcut.kind) {
    case 'palette':
      return mac ? 'Meta+K' : 'Control+K'
    case 'navigate':
      return mac ? `Meta+${shortcut.index + 1}` : `Alt+${shortcut.index + 1}`
    case 'goPrefix':
      return 'G'
    case 'goTo':
      return `G ${(primaryNav[shortcut.index]?.goKey ?? '').toUpperCase()}`
    case 'back':
      return shortcut.key === 'escape' ? 'Escape' : mac ? 'Meta+[' : 'Alt+ArrowLeft'
    case 'settings':
      return mac ? 'Meta+,' : 'Control+,'
    case 'fullScreen':
      return mac ? 'Control+Meta+F' : 'F11'
    case 'hud':
      return mac ? '' : 'Control+H'
    case 'shortcuts':
      return mac ? 'Meta+/' : 'Control+/'
    case 'menuBar':
      return 'F10'
    case 'find':
      return mac ? 'Meta+F' : 'Control+F'
    case 'filter':
      return 'F'
    case 'display':
      return 'D'
    case 'addLap':
      return mac ? 'Meta+L' : 'Control+L'
    case 'lapStep':
      return shortcut.step === 'before' ? '[' : ']'
    case 'pageTab':
      return String(shortcut.index + 1)
    case 'listStep':
      return shortcut.step === 1 ? 'ArrowDown' : 'ArrowUp'
    case 'listOpen':
      return 'Enter'
    case 'listFold':
      return 'T'
  }
}
