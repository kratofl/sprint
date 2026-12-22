import { Compass, type LucideIcon } from 'lucide-react'
import { primaryNav } from './nav'
import type { ShellCommand } from './commands'

// The six menus, the same on every page and every OS, arranged from the shell's commands
// (shell/commands.ts) for the menu strip (MenuStrip.tsx). What does not apply right now stays, greyed.
// A small head names each group; there are no separator lines.

export type MenuId = 'file' | 'edit' | 'view' | 'session' | 'tools' | 'help'

export type MenuEntry =
  | { kind: 'command'; command: ShellCommand }
  | { kind: 'submenu'; label: string; icon: LucideIcon; entries: MenuEntry[] }
  | { kind: 'head'; label: string }

export type ShellMenu = { id: MenuId; label: string; entries: MenuEntry[] }

/** A slot in a menu: a command's id, or a submenu of groups of ids. Ids with no command are skipped. */
type Slot = string | { submenu: string; icon: LucideIcon; groups: Group[] }

/** A group of slots under its head; a group whose commands are all missing is left out, head and all. */
type Group = { head: string; slots: Slot[] }

const LAYOUT: ReadonlyArray<{ id: MenuId; label: string; groups: Group[] }> = [
  {
    id: 'file',
    label: 'File',
    groups: [
      { head: 'New', slots: ['plan.create', 'dash.create'] },
      { head: 'Import and share', slots: ['results.import', 'setups.import', 'laps.importFile', 'laps.share'] },
      { head: 'Sprint', slots: ['nav.settings', 'app.exit'] },
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    groups: [
      { head: 'History', slots: ['edit.undo', 'edit.redo'] },
      { head: 'Clipboard', slots: ['edit.cut', 'edit.copy', 'edit.paste', 'edit.selectAll'] },
      { head: 'Search', slots: ['edit.find'] },
    ],
  },
  {
    id: 'view',
    label: 'View',
    groups: [
      {
        head: 'Navigate',
        slots: [
          {
            submenu: 'Go to',
            icon: Compass,
            groups: [
              { head: 'Areas', slots: primaryNav.map((item) => `nav.${item.view.toLowerCase()}`) },
              { head: 'Sprint', slots: ['nav.settings', 'nav.help'] },
            ],
          },
          'nav.back',
          'shell.palette',
        ],
      },
      { head: 'Page', slots: ['view.filter', 'view.display', 'view.editPage', 'view.resetLayout'] },
      { head: 'Window', slots: ['view.zoomIn', 'view.zoomOut', 'view.zoomReset', 'view.fullScreen'] },
    ],
  },
  {
    id: 'session',
    label: 'Session',
    groups: [
      { head: 'Lap', slots: ['session.openBestLap', 'session.lapBefore', 'session.lapAfter', 'session.fastestLap'] },
      { head: 'Compare', slots: ['session.addLap', 'session.removeFromCompare', 'session.driveAgainst'] },
      { head: 'Page', slots: ['session.nextPage', 'session.previousPage'] },
      { head: 'Plan', slots: ['plan.follow', 'plan.decline', 'plan.finish'] },
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    groups: [
      { head: 'Plan', slots: ['plan.fuelCalculator'] },
      { head: 'HUD', slots: ['compare.hud', 'compare.arrange', 'compare.settings'] },
      { head: 'Race engineer', slots: ['pitwall.open', 'link.invite'] },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    groups: [
      { head: 'Learn', slots: ['help.shortcuts', 'nav.help'] },
      { head: 'Sprint', slots: ['dev.debug', 'updates.check'] },
    ],
  },
]

/** The menus, filled from `commands`. */
export function buildMenus(commands: ShellCommand[]): ShellMenu[] {
  const byId = new Map(commands.map((command) => [command.id, command]))
  const entriesOf = (groups: Group[]): MenuEntry[] =>
    groups.flatMap((group): MenuEntry[] => {
      const entries = group.slots.flatMap((slot): MenuEntry[] => {
        if (typeof slot !== 'string') {
          const inner = entriesOf(slot.groups)
          return inner.length > 0 ? [{ kind: 'submenu', label: slot.submenu, icon: slot.icon, entries: inner }] : []
        }
        const command = byId.get(slot)
        return command ? [{ kind: 'command', command }] : []
      })
      return entries.length > 0 ? [{ kind: 'head', label: group.head }, ...entries] : []
    })
  return LAYOUT.map((menu) => ({ id: menu.id, label: menu.label, entries: entriesOf(menu.groups) }))
}

/** Whether an entry can be picked: an enabled command, or a submenu holding one. */
export const entryEnabled = (entry: MenuEntry): boolean =>
  entry.kind === 'command' ? entry.command.enabled : entry.kind === 'submenu' ? entry.entries.some(entryEnabled) : false

/**
 * Whether a menu can open: one with nothing in it yet stands greyed. A menu whose items are all
 * greyed still opens (the Edit menu with no field focused), so it shows what it will offer.
 */
export const menuEnabled = (menu: ShellMenu): boolean => menu.entries.length > 0

// ── The strip's keyboard ────────────────────────────────────────────────────

/**
 * Where the menu strip's keyboard and pointer are. `focused`: the keyboard is on a menu's title,
 * nothing open (Alt or F10). `open`: that menu is open, `item` the highlighted entry (none yet when
 * the pointer opened it), and `submenu` open beside the item, with its own highlighted entry.
 * Indexes count every entry, group heads included, and only ever point at one that can be picked.
 */
export type StripState =
  | { kind: 'closed' }
  | { kind: 'focused'; menu: number }
  | { kind: 'open'; menu: number; item: number | null; submenu: { item: number | null } | null; via: 'pointer' | 'keyboard' }

export const STRIP_CLOSED: StripState = { kind: 'closed' }

/** What a key does to the strip: its next state, and the command to run once it is closed. */
export type StripStep = { state: StripState; run: ShellCommand | null }

/** The next index after `from` (or the first from the start or end when null) that `can` take, wrapping. */
function nextIndex(count: number, from: number | null, direction: 1 | -1, can: (index: number) => boolean): number | null {
  const start = from ?? (direction === 1 ? -1 : count)
  for (let step = 1; step <= count; step += 1) {
    const index = (((start + direction * step) % count) + count) % count
    if (can(index)) return index
  }
  return null
}

const nextEntry = (entries: MenuEntry[], from: number | null, direction: 1 | -1): number | null =>
  nextIndex(entries.length, from, direction, (index) => {
    const entry = entries[index]
    return entry !== undefined && entryEnabled(entry)
  })

/** The menu `direction` from `from` that can be opened; `from` itself when it is the only one. */
export const nextMenu = (menus: ShellMenu[], from: number | null, direction: 1 | -1): number | null =>
  nextIndex(menus.length, from, direction, (index) => {
    const menu = menus[index]
    return menu !== undefined && menuEnabled(menu)
  })

const openAt = (menus: ShellMenu[], menu: number, at: 'first' | 'last', via: 'pointer' | 'keyboard'): StripState => ({
  kind: 'open',
  menu,
  item: nextEntry(menus[menu]?.entries ?? [], null, at === 'first' ? 1 : -1),
  submenu: null,
  via,
})

const step = (state: StripState, run: ShellCommand | null = null): StripStep => ({ state, run })

/**
 * One key on the strip (a menu bar's keys: Left/Right between menus, Down or Enter opens, Up/Down,
 * Home/End inside, Right/Left into and out of a submenu, Enter runs, Escape backs out a level).
 * Null when the key is not the strip's, so it goes on to the page and the shell's shortcuts.
 */
export function stripKey(menus: ShellMenu[], state: StripState, key: string): StripStep | null {
  if (state.kind === 'closed') return null
  if (key === 'Tab') return step(STRIP_CLOSED)

  if (state.kind === 'focused') {
    switch (key) {
      case 'ArrowRight':
      case 'ArrowLeft':
        return step({ kind: 'focused', menu: nextMenu(menus, state.menu, key === 'ArrowRight' ? 1 : -1) ?? state.menu })
      case 'Home':
      case 'End':
        return step({ kind: 'focused', menu: nextMenu(menus, null, key === 'Home' ? 1 : -1) ?? state.menu })
      case 'ArrowDown':
      case 'Enter':
      case ' ':
        return step(openAt(menus, state.menu, 'first', 'keyboard'))
      case 'ArrowUp':
        return step(openAt(menus, state.menu, 'last', 'keyboard'))
      case 'Escape':
        return step(STRIP_CLOSED)
      default:
        return null
    }
  }

  const entries = menus[state.menu]?.entries ?? []
  const current = state.item === null ? undefined : entries[state.item]
  const sub = current?.kind === 'submenu' ? current : null
  // The keyboard is inside the submenu once one of its entries is highlighted.
  const subItem = sub !== null && state.submenu !== null ? state.submenu.item : null
  const switchMenu = (direction: 1 | -1): StripStep => step(openAt(menus, nextMenu(menus, state.menu, direction) ?? state.menu, 'first', 'keyboard'))

  switch (key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const direction = key === 'ArrowDown' ? 1 : -1
      if (sub && subItem !== null) return step({ ...state, submenu: { item: nextEntry(sub.entries, subItem, direction) } })
      return step({ ...state, item: nextEntry(entries, state.item, direction), submenu: null })
    }
    case 'Home':
    case 'End': {
      const direction = key === 'Home' ? 1 : -1
      if (sub && subItem !== null) return step({ ...state, submenu: { item: nextEntry(sub.entries, null, direction) } })
      return step({ ...state, item: nextEntry(entries, null, direction), submenu: null })
    }
    case 'ArrowRight':
      if (sub && subItem === null) return step({ ...state, submenu: { item: nextEntry(sub.entries, null, 1) } })
      return switchMenu(1)
    case 'ArrowLeft':
      if (subItem !== null) return step({ ...state, submenu: null })
      return switchMenu(-1)
    case 'Enter':
    case ' ': {
      const picked = sub && subItem !== null ? sub.entries[subItem] : current
      if (picked?.kind === 'submenu') return step({ ...state, submenu: { item: nextEntry(picked.entries, null, 1) } })
      if (picked?.kind === 'command' && picked.command.enabled) return step(STRIP_CLOSED, picked.command)
      return step(state)
    }
    case 'Escape':
      if (state.submenu !== null) return step({ ...state, submenu: null })
      return step(state.via === 'keyboard' ? { kind: 'focused', menu: state.menu } : STRIP_CLOSED)
    default:
      return null
  }
}
