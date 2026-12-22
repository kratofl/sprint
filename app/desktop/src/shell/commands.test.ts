import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildShellCommands, filterCommands, NO_EDIT_FOCUS, paletteCommands, type ShellCommandContext } from './commands'
import { primaryNav } from './nav'
import { NO_PAGE_LIST } from './pageList'
import { NO_PAGE_TOOLS } from './pageTools'
import { NO_SESSION_ACTIONS } from './sessionActions'
import { shortcutLabel } from './shortcuts'
import type { PlanControl } from '../views/SessionPlannerDomain'

const noopContext = (): ShellCommandContext => ({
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
})

const find = (context: ShellCommandContext, id: string) => buildShellCommands(context).find((command) => command.id === id)

test('the first commands are navigation, one per primaryNav entry in order, each showing G and its letter', () => {
  const navCommands = buildShellCommands(noopContext()).slice(0, primaryNav.length)
  assert.deepEqual(
    navCommands.map((command) => (command.shortcut ? shortcutLabel('windows', command.shortcut) : null)),
    ['G O', 'G S', 'G P', 'G U', 'G D', 'G W', 'G R'],
  )
  assert.deepEqual(
    navCommands.map((command) => command.paletteLabel),
    primaryNav.map((item) => `Go to ${item.label}`),
  )
  // Under View › Go to the page's own name is enough.
  assert.deepEqual(
    navCommands.map((command) => command.label),
    primaryNav.map((item) => item.label),
  )
})

test('running a nav command navigates to its view', () => {
  const navigated: string[] = []
  find({ ...noopContext(), navigate: (view) => navigated.push(view) }, 'nav.analysis')?.run()
  assert.deepEqual(navigated, ['Analysis'])
})

test('dash.create opens the New dash dialog instead of creating a dash itself', () => {
  const sent: unknown[] = []
  let opened = 0
  find(
    {
      ...noopContext(),
      send: async (command) => {
        sent.push(command)
      },
      newDash: () => {
        opened += 1
      },
    },
    'dash.create',
  )?.run()
  assert.equal(opened, 1)
  assert.deepEqual(sent, [])
})

test('what does not apply is greyed, not left out: Back on a top-level page, the results import without an archive', () => {
  assert.equal(find(noopContext(), 'nav.back')?.enabled, false)
  assert.equal(find(noopContext(), 'results.import')?.enabled, false)
  let went = 0
  const back = find({ ...noopContext(), up: { label: 'All laps', go: () => (went += 1) } }, 'nav.back')
  assert.equal(back?.enabled, true)
  assert.equal(back?.paletteLabel, 'Back to All laps')
  back?.run()
  assert.equal(went, 1)
})

test('the HUD item is ticked while it is up, and greyed until there is a lap to chase', () => {
  assert.deepEqual(
    [find(noopContext(), 'compare.hud')?.enabled, find(noopContext(), 'compare.hud')?.checked],
    [false, false],
  )
  const picked = find({ ...noopContext(), hud: { open: false, arranging: false, target: true } }, 'compare.hud')
  assert.deepEqual([picked?.enabled, picked?.checked], [true, false])
  const up = find({ ...noopContext(), hud: { open: true, arranging: false, target: true } }, 'compare.hud')
  assert.deepEqual([up?.enabled, up?.checked], [true, true])
  assert.equal(find({ ...noopContext(), hud: { open: true, arranging: true, target: true } }, 'compare.arrange')?.enabled, false)
})

test('Follow this plan, Not this one and Finish act on the plan the game is or could be following, each greyed unless it applies', () => {
  const ids = ['plan.follow', 'plan.decline', 'plan.finish']
  const enabled = (context: ShellCommandContext) => ids.map((id) => find(context, id)?.enabled)
  assert.deepEqual(enabled(noopContext()), [false, false, false])
  const sent: unknown[] = []
  const control: PlanControl = { kind: 'decline', label: 'Not this one', title: '', command: { type: 'plan.disarm', planId: 'p' } }
  const armed = { ...noopContext(), send: async (command: unknown) => void sent.push(command), plan: control }
  assert.deepEqual(enabled(armed), [false, true, false])
  for (const id of ids) find(armed, id)?.run()
  assert.deepEqual(sent, [{ type: 'plan.disarm', planId: 'p' }])
  const follow: PlanControl = { kind: 'follow', label: 'Follow this plan', title: '', command: { type: 'plan.arm', planId: 'p' } }
  const draft = { ...armed, plan: follow }
  assert.deepEqual(enabled(draft), [true, false, false])
  find(draft, 'plan.follow')?.run()
  assert.deepEqual(sent, [{ type: 'plan.disarm', planId: 'p' }, { type: 'plan.arm', planId: 'p' }])
})

test('the Session items run what the open page registered, greyed where it has none', () => {
  assert.deepEqual([find(noopContext(), 'session.openBestLap')?.enabled, find(noopContext(), 'session.driveAgainst')?.enabled], [false, false])
  const ran: string[] = []
  const context = { ...noopContext(), session: { ...NO_SESSION_ACTIONS, openBestLap: () => ran.push('best'), showPage: (index: number) => ran.push(`page ${index + 1}`), pageCount: 5 } }
  find(context, 'session.openBestLap')?.run()
  assert.equal(find(context, 'session.driveAgainst')?.enabled, false)
  // The 1–9 keys reach the pages there are, and are in no palette.
  find(context, 'session.page.2')?.run()
  assert.deepEqual([find(context, 'session.page.5')?.enabled, find(context, 'session.page.6')?.enabled, find(context, 'session.page.1')?.palette], [true, false, false])
  assert.deepEqual(ran, ['best', 'page 2'])
})

test('the Edit items follow what has the keyboard: a field takes paste, a selection takes copy, cut needs both', () => {
  const enabled = (edit: ShellCommandContext['edit']) =>
    buildShellCommands({ ...noopContext(), edit })
      .filter((command) => command.id.startsWith('edit.') && command.id !== 'edit.find')
      .map((command) => `${command.id}:${command.enabled}`)
  assert.deepEqual(enabled(NO_EDIT_FOCUS), ['edit.undo:false', 'edit.redo:false', 'edit.cut:false', 'edit.copy:false', 'edit.paste:false', 'edit.selectAll:false'])
  assert.deepEqual(enabled({ field: false, selection: true }), ['edit.undo:false', 'edit.redo:false', 'edit.cut:false', 'edit.copy:true', 'edit.paste:false', 'edit.selectAll:false'])
  assert.deepEqual(enabled({ field: true, selection: true }), ['edit.undo:true', 'edit.redo:true', 'edit.cut:true', 'edit.copy:true', 'edit.paste:true', 'edit.selectAll:true'])
})

test('macOS has the same commands, but no HUD key (⌘H hides the app)', () => {
  const mac: ShellCommandContext = { ...noopContext(), platform: 'mac' }
  assert.deepEqual(
    buildShellCommands(mac).map((command) => command.id),
    buildShellCommands(noopContext()).map((command) => command.id),
  )
  assert.equal(find(mac, 'compare.hud')?.shortcut, null)
  assert.equal(find(noopContext(), 'compare.hud')?.shortcut?.kind, 'hud')
})

test('the palette lists what can run now and makes sense outside a menu', () => {
  const ids = paletteCommands(buildShellCommands(noopContext())).map((command) => command.id)
  assert.ok(ids.includes('nav.settings'))
  assert.ok(!ids.includes('nav.back'), 'greyed')
  assert.ok(!ids.includes('edit.copy'), 'menu only')
  assert.ok(!ids.includes('shell.palette'), 'menu only')
})

test('filterCommands matches on the palette label and keywords, case-insensitively', () => {
  const commands = buildShellCommands(noopContext())
  assert.ok(filterCommands(commands, 'DASH').some((command) => command.id === 'nav.dashes'))
  assert.ok(filterCommands(commands, 'preferences').some((command) => command.id === 'nav.settings'))
  assert.ok(filterCommands(commands, 'go to overview').some((command) => command.id === 'nav.home'))
  assert.equal(filterCommands(commands, 'no such command').length, 0)
  assert.equal(filterCommands(commands, '   ').length, commands.length)
})

test('Filter… and Display… open the page’s own, greyed on a page without them', () => {
  assert.equal(find(noopContext(), 'view.filter')?.enabled, false)
  assert.equal(find(noopContext(), 'view.display')?.enabled, false)
  const opened: string[] = []
  const context = { ...noopContext(), pageTools: { ...NO_PAGE_TOOLS, filter: () => opened.push('filter') } }
  assert.equal(find(context, 'view.filter')?.enabled, true)
  assert.equal(find(context, 'view.display')?.enabled, false)
  find(context, 'view.filter')?.run()
  assert.deepEqual(opened, ['filter'])
})

test('Edit page, Reset to Sprint’s layout and Find… run the page’s own, greyed where it has none', () => {
  assert.deepEqual(
    ['view.editPage', 'view.resetLayout', 'edit.find'].map((id) => find(noopContext(), id)?.enabled),
    [false, false, false],
  )
  const ran: string[] = []
  const context = { ...noopContext(), pageTools: { ...NO_PAGE_TOOLS, edit: () => ran.push('edit'), find: () => ran.push('find') } }
  find(context, 'view.editPage')?.run()
  find(context, 'edit.find')?.run()
  assert.equal(find(context, 'view.resetLayout')?.enabled, false, 'the page is as Sprint ships it')
  assert.deepEqual(ran, ['edit', 'find'])
})

test('the list keys move, open and fold the page’s list, and are in no palette', () => {
  const ran: string[] = []
  const context = { ...noopContext(), list: { move: (step: 1 | -1) => ran.push(`move ${step}`), open: null, fold: () => ran.push('fold') } }
  find(context, 'list.down')?.run()
  find(context, 'list.up')?.run()
  find(context, 'list.fold')?.run()
  assert.equal(find(context, 'list.open')?.enabled, false)
  assert.deepEqual(ran, ['move 1', 'move -1', 'fold'])
  assert.ok(!paletteCommands(buildShellCommands(context)).some((command) => command.id.startsWith('list.')))
})

test('Keyboard shortcuts opens Help on its shortcuts; Share this lap waits for an open lap', () => {
  let opened = 0
  find({ ...noopContext(), openShortcuts: () => (opened += 1) }, 'help.shortcuts')?.run()
  assert.equal(opened, 1)
  assert.equal(find(noopContext(), 'laps.share')?.enabled, false)
  assert.equal(find({ ...noopContext(), session: { ...NO_SESSION_ACTIONS, shareLap: () => undefined } }, 'laps.share')?.enabled, true)
})
