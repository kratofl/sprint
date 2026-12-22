import {
  AppWindow,
  ArrowDown,
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  Bug,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  ClipboardPaste,
  Copy,
  CornerDownLeft,
  Crosshair,
  Download,
  Flag,
  FoldVertical,
  FolderInput,
  FolderOpen,
  Fuel,
  Keyboard,
  ListFilter,
  ListPlus,
  LocateFixed,
  LogOut,
  Maximize,
  Minus,
  Monitor,
  Move,
  PanelTop,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Scaling,
  Scissors,
  Search,
  Settings2,
  Share2,
  SlidersHorizontal,
  SquareDashed,
  SquarePlus,
  SquareSlash,
  Timer,
  Undo2,
  UserPlus,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react'
import type { AppView, EditAction, SprintCommand, WindowAction } from '../bridge'
import type { Platform } from '../platform'
import { buildHudArrange } from '../views/HudDomain'
import type { PlanControl } from '../views/SessionPlannerDomain'
import { footerNav, primaryNav, viewLabel } from './nav'
import type { PageList } from './pageList'
import type { PageUp } from './pageUp'
import type { PageTools } from './pageTools'
import type { SessionActions } from './sessionActions'
import type { ShownShortcut } from './shortcuts'

/**
 * One thing the shell can do, as every surface shows it: the menu strip (shell/menus.ts arranges
 * them) and the command palette. Its key runs it through App.tsx's one
 * keydown handler (`sameShortcut`).
 */
export type ShellCommand = {
  id: string
  /** As a menu says it. */
  label: string
  /** Beside its label in a menu. */
  icon: LucideIcon
  /** As the palette says it, where the menu's wording leans on its menu ("Overview" under Go to). */
  paletteLabel: string
  keywords: string
  shortcut: ShownShortcut | null
  /** False while it does not apply: menus grey it, the palette and its key leave it be. */
  enabled: boolean
  /** A checkbox item's state; null for a plain command. */
  checked: boolean | null
  /** False for what only makes sense from a menu: the clipboard, and the palette itself. */
  palette: boolean
  run: () => void
}

/** What has the keyboard as a menu opens: the Edit menu acts on a text field, and copies a selection. */
export type EditFocus = { field: boolean; selection: boolean }

export const NO_EDIT_FOCUS: EditFocus = { field: false, selection: false }

export type ShellCommandContext = {
  /** Picks the shortcuts (Ctrl or ⌘; macOS keeps ⌘H for Hide, so the HUD has no key there). */
  platform: Platform
  navigate: (view: AppView) => void
  send: (command: SprintCommand) => Promise<void>
  openPalette: () => void
  checkForUpdates: () => void
  /** Opens the Dashes page with its New dash dialog, the same one the page's button opens. */
  newDash: () => void
  /** Opens Plans with its New plan dialog, the same one the page's button opens. */
  newPlan: () => void
  /** Opens Plans with the fuel calculator, which saves nothing. */
  fuelCalculator: () => void
  /** Opens Setups with its file picker, then the import review, the same as the page's +. */
  importSetups: () => void
  /** The current page's Filter, Display, Find, Edit page and its reset (shell/pageTools.ts); null where it has none. */
  pageTools: PageTools
  /** The current page's list, for the list keys (shell/pageList.ts). */
  list: PageList
  /** Opens Help on its keyboard shortcuts. */
  openShortcuts: () => void
  /** Opens the results import dialog; absent when the game has no results archive. */
  importResults?: () => void
  /** Opens Sessions with its lap file picker, for a lap a friend sent. */
  importLap: () => void
  /** What the Session menu can do on the page showing (shell/sessionActions.ts). */
  session: SessionActions
  /** Opens the HUD settings dialog (App.tsx). */
  hudSettings: () => void
  /** Opens the debug window; dev builds only, absent everywhere else. */
  openDebugWindow?: () => void
  openPitWall: () => void
  /** Text editing, zoom, full screen and close, on this window (electron/main.ts). */
  windowAction: (action: WindowAction) => void
  /** The page above this one (shell/pageUp.ts), where Back goes; null on a top-level page. */
  up: PageUp | null
  /** The training HUD (state.compare): on, being arranged, and whether a lap to drive against is picked. */
  hud: { open: boolean; arranging: boolean; target: boolean }
  /** No live link under way, so Share your driving can start one. */
  linkOff: boolean
  /** What the driver can do to the plan the game is or could be following (`activePlanControl`); null without one. */
  plan: PlanControl | null
  edit: EditFocus
}

type CommandSpec = Pick<ShellCommand, 'id' | 'label' | 'icon' | 'run'> & Partial<Omit<ShellCommand, 'id' | 'label' | 'icon' | 'run'>>

const command = (spec: CommandSpec): ShellCommand => ({
  paletteLabel: spec.label,
  keywords: '',
  shortcut: null,
  enabled: true,
  checked: null,
  palette: true,
  ...spec,
})

/**
 * The registry: every command the shell can run today, navigation first in rail order (the
 * palette lists them in this order). What does not apply right now is disabled, not left out;
 * only the debug window depends on the build (dev builds), and nothing on the platform but the keys.
 *
 * `dash.create` opens the Dashes page's own New dash dialog through the shell's one-time "open this"
 * hand-off (`NavigationTarget`), so the menus, the palette and the page create dashes the same way;
 * `plan.create` and `plan.fuelCalculator` open Plans' dialogs the same way, `setups.import` the
 * Setups page's file picker. `view.filter` and
 * `view.display` open the page's own Filter and Display, greyed on a page without them.
 * `laps.importFile` opens Sessions' lap file picker the same way. The Session menu's commands run
 * what the open page registered (`session`); `session.page.N` are the lap detail's 1–9 keys, in no
 * menu, and `list.*` the list keys (↑ ↓ J K, Enter, T) of the page's list, in no menu either.
 * `compare.hud` starts or stops training; a lap to drive
 * against has to be picked first (Session › Drive against this lap), and should the host refuse
 * anyway it opens Sessions. `link.invite` starts sharing and shows the Race engineer page, where the
 * invite appears. `plan.follow`, `plan.decline` and `plan.finish` act on the plan the game is or
 * could be following, the same as its page's Follow this plan, Not this one and Finish, each greyed
 * while it does not apply (`planControl`).
 */
export function buildShellCommands(context: ShellCommandContext): ShellCommand[] {
  const mac = context.platform === 'mac'
  const { plan } = context
  const planCommand = (kind: PlanControl['kind']) => (plan?.kind === kind ? plan.command : null)
  const navCommands = primaryNav.map((item, index) =>
    command({
      id: `nav.${item.view.toLowerCase()}`,
      label: item.label,
      icon: item.icon,
      paletteLabel: `Go to ${item.label}`,
      keywords: item.label.toLowerCase(),
      shortcut: { kind: 'goTo', index },
      run: () => context.navigate(item.view),
    }),
  )
  const footIcon = (view: AppView): LucideIcon => footerNav.find((item) => item.view === view)?.icon ?? Settings2
  const edit = (action: EditAction, label: string, icon: LucideIcon, enabled: boolean, shortcut: ShownShortcut | null = null) =>
    command({ id: `edit.${action}`, label, icon, shortcut, enabled, palette: false, run: () => context.windowAction(action) })
  const { field, selection } = context.edit
  const { list } = context

  return [
    ...navCommands,
    command({
      id: 'nav.settings',
      label: viewLabel('Settings'),
      icon: footIcon('Settings'),
      paletteLabel: `Go to ${viewLabel('Settings')}`,
      keywords: 'preferences profile updates',
      shortcut: { kind: 'settings' },
      run: () => context.navigate('Settings'),
    }),
    command({
      id: 'nav.help',
      label: viewLabel('Help'),
      icon: footIcon('Help'),
      paletteLabel: `Go to ${viewLabel('Help')}`,
      keywords: 'reference diagnostics',
      run: () => context.navigate('Help'),
    }),
    command({
      id: 'nav.back',
      label: 'Back',
      icon: ArrowLeft,
      paletteLabel: context.up ? `Back to ${context.up.label}` : 'Back',
      keywords: 'up level parent',
      shortcut: { kind: 'back', key: 'escape' },
      enabled: context.up !== null,
      run: () => context.up?.go(),
    }),
    command({ id: 'shell.palette', label: 'Command menu', icon: SquareSlash, shortcut: { kind: 'palette' }, palette: false, run: context.openPalette }),
    command({
      id: 'view.filter',
      label: 'Filter…',
      icon: ListFilter,
      keywords: 'narrow list',
      shortcut: { kind: 'filter' },
      enabled: context.pageTools.filter !== null,
      run: () => context.pageTools.filter?.(),
    }),
    command({
      id: 'view.display',
      label: 'Display…',
      icon: SlidersHorizontal,
      keywords: 'group order columns properties layout view',
      shortcut: { kind: 'display' },
      enabled: context.pageTools.display !== null,
      run: () => context.pageTools.display?.(),
    }),
    command({
      id: 'view.editPage',
      label: 'Edit page',
      icon: Pencil,
      keywords: 'arrange widgets charts customise layout',
      enabled: context.pageTools.edit !== null,
      run: () => context.pageTools.edit?.(),
    }),
    command({
      id: 'view.resetLayout',
      label: 'Reset to Sprint’s layout',
      icon: RotateCcw,
      keywords: 'default page layout widgets charts',
      enabled: context.pageTools.reset !== null,
      run: () => context.pageTools.reset?.(),
    }),
    command({ id: 'view.zoomIn', label: 'Zoom in', icon: ZoomIn, keywords: 'bigger larger', shortcut: { kind: 'zoom', step: 'in' }, run: () => context.windowAction('zoomIn') }),
    command({ id: 'view.zoomOut', label: 'Zoom out', icon: ZoomOut, keywords: 'smaller', shortcut: { kind: 'zoom', step: 'out' }, run: () => context.windowAction('zoomOut') }),
    command({ id: 'view.zoomReset', label: 'Actual size', icon: Scaling, keywords: 'zoom reset 100', shortcut: { kind: 'zoom', step: 'reset' }, run: () => context.windowAction('zoomReset') }),
    command({ id: 'view.fullScreen', label: 'Full screen', icon: Maximize, keywords: 'window maximise', shortcut: { kind: 'fullScreen' }, run: () => context.windowAction('fullScreen') }),
    command({ id: 'plan.create', label: 'New plan…', icon: ListPlus, keywords: 'create session race weekend fuel target', run: context.newPlan }),
    command({ id: 'dash.create', label: 'New dash…', icon: SquarePlus, keywords: 'create layout dashboard', run: context.newDash }),
    command({ id: 'plan.fuelCalculator', label: 'Fuel calculator…', icon: Fuel, keywords: 'fuel energy race stints litres', run: context.fuelCalculator }),
    command({
      id: 'results.import',
      label: 'Import the game’s results…',
      icon: Download,
      keywords: 'race results archive sessions laps history le mans ultimate',
      enabled: context.importResults !== undefined,
      run: () => context.importResults?.(),
    }),
    command({ id: 'setups.import', label: 'Import setups…', icon: FolderInput, keywords: 'setup svm zip add shop files', run: context.importSetups }),
    command({ id: 'laps.importFile', label: 'Import a friend’s lap…', icon: FolderOpen, keywords: 'shared lap file sprintlap open friend', run: context.importLap }),
    command({
      id: 'laps.share',
      label: 'Share this lap…',
      icon: Share2,
      keywords: 'lap file sprintlap save send friend export',
      enabled: context.session.shareLap !== null,
      run: () => context.session.shareLap?.(),
    }),
    command({
      id: 'session.openBestLap',
      label: 'Open best lap',
      icon: Timer,
      keywords: 'fastest lap weekend session',
      enabled: context.session.openBestLap !== null,
      run: () => context.session.openBestLap?.(),
    }),
    command({
      id: 'session.lapBefore',
      label: 'Lap before',
      icon: ChevronLeft,
      keywords: 'previous lap step',
      shortcut: { kind: 'lapStep', step: 'before' },
      enabled: context.session.lapBefore !== null,
      run: () => context.session.lapBefore?.(),
    }),
    command({
      id: 'session.lapAfter',
      label: 'Lap after',
      icon: ChevronRight,
      keywords: 'next lap step',
      shortcut: { kind: 'lapStep', step: 'after' },
      enabled: context.session.lapAfter !== null,
      run: () => context.session.lapAfter?.(),
    }),
    command({
      id: 'session.fastestLap',
      label: 'Fastest lap',
      icon: Zap,
      keywords: 'best lap of the session step',
      enabled: context.session.fastestLap !== null,
      run: () => context.session.fastestLap?.(),
    }),
    command({
      id: 'session.addLap',
      label: 'Add a lap to compare…',
      icon: Plus,
      keywords: 'compare set overlay friend lap',
      shortcut: { kind: 'addLap' },
      enabled: context.session.addLap !== null,
      run: () => context.session.addLap?.(),
    }),
    command({
      id: 'session.removeFromCompare',
      label: 'Remove from compare',
      icon: Minus,
      keywords: 'compare set take off last lap',
      enabled: context.session.removeFromCompare !== null,
      run: () => context.session.removeFromCompare?.(),
    }),
    command({
      id: 'session.driveAgainst',
      label: 'Drive against this lap',
      icon: Crosshair,
      keywords: 'hud training target chase lap live compare',
      enabled: context.session.driveAgainst !== null,
      run: () => context.session.driveAgainst?.(),
    }),
    command({
      id: 'session.nextPage',
      label: 'Next page',
      icon: ArrowRightToLine,
      keywords: 'workbook tab sheet',
      enabled: context.session.nextPage !== null,
      run: () => context.session.nextPage?.(),
    }),
    command({
      id: 'session.previousPage',
      label: 'Previous page',
      icon: ArrowLeftToLine,
      keywords: 'workbook tab sheet',
      enabled: context.session.previousPage !== null,
      run: () => context.session.previousPage?.(),
    }),
    command({
      id: 'plan.follow',
      label: 'Follow this plan',
      icon: LocateFixed,
      keywords: 'plan draft arm pick follow undo not this one',
      enabled: planCommand('follow') !== null,
      run: () => {
        const sent = planCommand('follow')
        if (sent) void context.send(sent)
      },
    }),
    command({
      id: 'plan.decline',
      label: 'Not this one',
      icon: CircleSlash,
      paletteLabel: 'Not this plan',
      keywords: 'plan armed wrong decline disarm put back',
      enabled: planCommand('decline') !== null,
      run: () => {
        const sent = planCommand('decline')
        if (sent) void context.send(sent)
      },
    }),
    command({
      id: 'plan.finish',
      label: 'Finish',
      icon: Flag,
      paletteLabel: 'Finish the plan',
      keywords: 'plan tracking end stop race done',
      enabled: planCommand('finish') !== null,
      run: () => {
        const sent = planCommand('finish')
        if (sent) void context.send(sent)
      },
    }),
    // The lap detail's page tabs by number (1–9): keys only, the tabs and Next/Previous page show them.
    ...PAGE_TABS.map((index) =>
      command({
        id: `session.page.${index + 1}`,
        label: `Page ${index + 1}`,
        icon: PanelTop,
        shortcut: { kind: 'pageTab', index },
        enabled: context.session.showPage !== null && index < context.session.pageCount,
        palette: false,
        run: () => context.session.showPage?.(index),
      }),
    ),
    // The list keys: in no menu, as the rows themselves show where they go.
    command({ id: 'list.down', label: 'Next row', icon: ArrowDown, shortcut: { kind: 'listStep', step: 1 }, enabled: list.move !== null, palette: false, run: () => list.move?.(1) }),
    command({ id: 'list.up', label: 'Row before', icon: ArrowUp, shortcut: { kind: 'listStep', step: -1 }, enabled: list.move !== null, palette: false, run: () => list.move?.(-1) }),
    command({ id: 'list.open', label: 'Open', icon: CornerDownLeft, shortcut: { kind: 'listOpen' }, enabled: list.open !== null, palette: false, run: () => list.open?.() }),
    command({ id: 'list.fold', label: 'Fold the group', icon: FoldVertical, shortcut: { kind: 'listFold' }, enabled: list.fold !== null, palette: false, run: () => list.fold?.() }),
    command({
      id: 'compare.hud',
      label: 'HUD while driving',
      icon: Monitor,
      keywords: 'training start stop overlay live compare on track target lap',
      shortcut: mac ? null : { kind: 'hud' },
      enabled: context.hud.open || context.hud.target,
      checked: context.hud.open,
      run: () => {
        void context.send({ type: 'compare.hud.toggle' }).catch(() => context.navigate('Analysis'))
      },
    }),
    command({
      id: 'compare.arrange',
      label: 'Arrange HUD',
      icon: Move,
      keywords: 'training overlay move windows monitor',
      enabled: !context.hud.arranging,
      run: () => void context.send(buildHudArrange(true)),
    }),
    command({ id: 'compare.settings', label: 'HUD settings…', icon: Settings2, keywords: 'training overlay range ahead behind target lap', run: context.hudSettings }),
    command({ id: 'pitwall.open', label: 'Open the pit wall', icon: AppWindow, keywords: 'race engineer monitors tiles', run: context.openPitWall }),
    command({
      id: 'link.invite',
      label: 'Share your driving…',
      icon: UserPlus,
      keywords: 'race engineer live link invite telemetry',
      enabled: context.linkOff,
      run: () => {
        void context.send({ type: 'link.invite' })
        context.navigate('RaceEngineer')
      },
    }),
    command({ id: 'help.shortcuts', label: 'Keyboard shortcuts', icon: Keyboard, keywords: 'keys commands help', shortcut: { kind: 'shortcuts' }, run: context.openShortcuts }),
    ...(context.openDebugWindow
      ? [
          command({
            id: 'dev.debug',
            label: 'Open debug window',
            icon: Bug,
            keywords: 'developer telemetry screens fps diagnostics always on top',
            shortcut: { kind: 'debug' },
            run: context.openDebugWindow,
          }),
        ]
      : []),
    command({ id: 'updates.check', label: 'Check for updates…', icon: RefreshCw, keywords: 'release version', run: context.checkForUpdates }),
    command({ id: 'app.exit', label: 'Exit', icon: LogOut, keywords: 'quit close', shortcut: { kind: 'exit' }, run: () => context.windowAction('close') }),
    edit('undo', 'Undo', Undo2, field, { kind: 'undo' }),
    edit('redo', 'Redo', Redo2, field, { kind: 'redo' }),
    edit('cut', 'Cut', Scissors, field && selection),
    edit('copy', 'Copy', Copy, selection),
    edit('paste', 'Paste', ClipboardPaste, field),
    edit('selectAll', 'Select all', SquareDashed, field),
    command({
      id: 'edit.find',
      label: 'Find…',
      icon: Search,
      keywords: 'search list sidebar',
      shortcut: { kind: 'find' },
      enabled: context.pageTools.find !== null,
      run: () => context.pageTools.find?.(),
    }),
  ]
}

const PAGE_TABS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const

/** The palette's list: every command that can run right now and makes sense outside a menu. */
export const paletteCommands = (commands: ShellCommand[]): ShellCommand[] => commands.filter((command) => command.palette && command.enabled)

export const filterCommands = (commands: ShellCommand[], query: string): ShellCommand[] => {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) return commands
  return commands.filter((command) => `${command.paletteLabel} ${command.keywords}`.toLowerCase().includes(trimmed))
}
