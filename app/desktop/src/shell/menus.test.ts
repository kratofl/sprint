import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildShellCommands, NO_EDIT_FOCUS, type ShellCommandContext } from './commands'
import { buildMenus, menuEnabled, STRIP_CLOSED, stripKey, type MenuEntry, type ShellMenu, type StripState } from './menus'
import { primaryNav } from './nav'
import { NO_PAGE_LIST } from './pageList'
import { NO_PAGE_TOOLS } from './pageTools'
import { NO_SESSION_ACTIONS } from './sessionActions'

const context = (overrides: Partial<ShellCommandContext> = {}): ShellCommandContext => ({
  platform: 'windows',
  navigate: () => undefined,
  send: async () => undefined,
  openPalette: () => undefined,
  checkForUpdates: () => undefined,
  newDash: () => undefined,
  newPlan: () => undefined,
  fuelCalculator: () => undefined,
  importSetups: () => undefined,
  pageTools: NO_PAGE_TOOLS,
  list: NO_PAGE_LIST,
  openShortcuts: () => undefined,
  importLap: () => undefined,
  session: NO_SESSION_ACTIONS,
  hudSettings: () => undefined,
  openPitWall: () => undefined,
  windowAction: () => undefined,
  up: null,
  hud: { open: false, arranging: false, target: false },
  linkOff: true,
  plan: null,
  edit: NO_EDIT_FOCUS,
  ...overrides,
})

/** A menu as its labels, a group's head as "# Head" and a submenu as "Go to ▸". */
const outline = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => (entry.kind === 'head' ? `# ${entry.label}` : entry.kind === 'submenu' ? `${entry.label} ▸` : entry.command.label))

const menu = (menus: ShellMenu[], id: string) => menus.find((candidate) => candidate.id === id)

test('the same six menus, in order, on every page', () => {
  assert.deepEqual(
    buildMenus(buildShellCommands(context())).map((each) => each.label),
    ['File', 'Edit', 'View', 'Session', 'Tools', 'Help'],
  )
})

test('each menu holds the commands that run today, in the settled order, each group under its head', () => {
  const menus = buildMenus(buildShellCommands(context()))
  assert.deepEqual(outline(menu(menus, 'file')?.entries ?? []), [
    '# New',
    'New plan…',
    'New dash…',
    '# Import and share',
    'Import the game’s results…',
    'Import setups…',
    'Import a friend’s lap…',
    'Share this lap…',
    '# Sprint',
    'Settings',
    'Exit',
  ])
  assert.deepEqual(outline(menu(menus, 'edit')?.entries ?? []), ['# History', 'Undo', 'Redo', '# Clipboard', 'Cut', 'Copy', 'Paste', 'Select all', '# Search', 'Find…'])
  assert.deepEqual(outline(menu(menus, 'view')?.entries ?? []), [
    '# Navigate',
    'Go to ▸',
    'Back',
    'Command menu',
    '# Page',
    'Filter…',
    'Display…',
    'Edit page',
    'Reset to Sprint’s layout',
    '# Window',
    'Zoom in',
    'Zoom out',
    'Actual size',
    'Full screen',
  ])
  assert.deepEqual(outline(menu(menus, 'session')?.entries ?? []), [
    '# Lap',
    'Open best lap',
    'Lap before',
    'Lap after',
    'Fastest lap',
    '# Compare',
    'Add a lap to compare…',
    'Remove from compare',
    'Drive against this lap',
    '# Page',
    'Next page',
    'Previous page',
    '# Plan',
    'Follow this plan',
    'Not this one',
    'Finish',
  ])
  assert.deepEqual(outline(menu(menus, 'tools')?.entries ?? []), [
    '# Plan',
    'Fuel calculator…',
    '# HUD',
    'HUD while driving',
    'Arrange HUD',
    'HUD settings…',
    '# Race engineer',
    'Open the pit wall',
    'Share your driving…',
  ])
  assert.deepEqual(outline(menu(menus, 'help')?.entries ?? []), ['# Learn', 'Keyboard shortcuts', 'Help & diagnostics', '# Sprint', 'Check for updates…'])
})

test('a command is in one menu, but for Settings and Help, which Go to lists too', () => {
  const menus = buildMenus(buildShellCommands(context({ openDebugWindow: () => undefined })))
  const commands = (entries: MenuEntry[]): string[] =>
    entries.flatMap((entry) => (entry.kind === 'command' ? [entry.command.id] : entry.kind === 'submenu' ? commands(entry.entries) : []))
  const listed = menus.flatMap((each) => commands(each.entries))
  assert.deepEqual(
    listed.filter((id, index) => listed.indexOf(id) !== index),
    ['nav.settings', 'nav.help'],
  )
})

test('Go to lists every page, the areas first with their letters, then Settings and Help', () => {
  const goTo = menu(buildMenus(buildShellCommands(context())), 'view')?.entries[1]
  assert.equal(goTo?.kind, 'submenu')
  assert.deepEqual(outline(goTo?.kind === 'submenu' ? goTo.entries : []), ['# Areas', ...primaryNav.map((item) => item.label), '# Sprint', 'Settings', 'Help & diagnostics'])
})

test('a menu with nothing in it stands greyed; one whose items are all greyed still opens', () => {
  const menus = buildMenus(buildShellCommands(context()))
  assert.equal(menuEnabled({ id: 'session', label: 'Session', entries: [] }), false)
  // No field has the keyboard and no session is open, so every Edit and Session item is greyed.
  assert.equal(menuEnabled(menu(menus, 'edit') ?? { id: 'edit', label: '', entries: [] }), true)
  assert.equal(menuEnabled(menu(menus, 'session') ?? { id: 'session', label: '', entries: [] }), true)
})

test('a dev build adds the debug window to Help', () => {
  const dev = buildMenus(buildShellCommands(context({ openDebugWindow: () => undefined })))
  assert.deepEqual(outline(menu(dev, 'help')?.entries ?? []), ['# Learn', 'Keyboard shortcuts', 'Help & diagnostics', '# Sprint', 'Open debug window', 'Check for updates…'])
})

// ── The strip's keyboard ──

const menus = buildMenus(buildShellCommands(context()))
const indexOf = (id: string): number => menus.findIndex((each) => each.id === id)
const press = (state: StripState, ...keys: string[]): StripState =>
  keys.reduce((current, key) => stripKey(menus, current, key)?.state ?? current, state)

test('Left and Right move between menus, wrapping round', () => {
  const view: StripState = { kind: 'focused', menu: indexOf('view') }
  assert.deepEqual(press(view, 'ArrowRight'), { kind: 'focused', menu: indexOf('session') })
  assert.deepEqual(press({ kind: 'focused', menu: indexOf('help') }, 'ArrowRight'), { kind: 'focused', menu: indexOf('file') })
  assert.deepEqual(press({ kind: 'focused', menu: indexOf('file') }, 'ArrowLeft'), { kind: 'focused', menu: indexOf('help') })
})

const itemOf = (state: StripState): number | null => (state.kind === 'open' ? state.item : null)

test('Down opens on the first item that can be picked; Up and Down skip greyed items and heads, wrapping', () => {
  // The File menu without a results archive or an open lap: # New, New plan…, New dash…, # Import and share,
  // the greyed results import, Import setups…, Import a friend’s lap…, the greyed Share this lap…, # Sprint, Settings, Exit.
  const open = press({ kind: 'focused', menu: indexOf('file') }, 'ArrowDown')
  assert.deepEqual(open, { kind: 'open', menu: indexOf('file'), item: 1, submenu: null, via: 'keyboard' })
  assert.equal(itemOf(press(open, 'ArrowDown', 'ArrowDown')), 5)
  assert.equal(itemOf(press(open, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown')), 9)
  assert.equal(itemOf(press(open, 'ArrowUp')), 10)
  assert.equal(itemOf(press(open, 'End')), 10)
  assert.equal(itemOf(press(open, 'End', 'ArrowDown')), 1)
})

test('Enter runs the highlighted command and closes the strip; Escape backs out a level', () => {
  let opened = 0
  const withPlan = buildMenus(buildShellCommands(context({ newPlan: () => (opened += 1) })))
  const open: StripState = { kind: 'open', menu: 0, item: 1, submenu: null, via: 'keyboard' }
  const step = stripKey(withPlan, open, 'Enter')
  assert.equal(step?.state.kind, 'closed')
  step?.run?.run()
  assert.equal(opened, 1)
  assert.deepEqual(press(open, 'Escape'), { kind: 'focused', menu: 0 })
  assert.deepEqual(press({ ...open, via: 'pointer' }, 'Escape'), STRIP_CLOSED)
  assert.equal(stripKey(menus, open, 'a'), null, 'not the strip’s key')
})

test('Right opens the Go to submenu, Left closes it again, Right from inside moves to the next menu', () => {
  const view: StripState = { kind: 'open', menu: indexOf('view'), item: 1, submenu: null, via: 'keyboard' }
  const inside = press(view, 'ArrowRight')
  // Go to's first entry is its head; the first area is the next one.
  assert.deepEqual(inside, { ...view, submenu: { item: 1 } })
  assert.deepEqual(press(inside, 'ArrowDown'), { ...view, submenu: { item: 2 } })
  assert.deepEqual(press(inside, 'ArrowLeft'), view)
  // Session opens with nothing highlighted: no session is open, so its items are greyed.
  assert.deepEqual(press(inside, 'ArrowRight'), { kind: 'open', menu: indexOf('session'), item: null, submenu: null, via: 'keyboard' })
})
