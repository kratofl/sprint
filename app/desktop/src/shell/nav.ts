import { BarChart3, CircleHelp, Cpu, House, LayoutDashboard, ListChecks, Radio, Settings, SlidersHorizontal } from 'lucide-react'
import type { AppView } from '../bridge'

export type NavIcon = typeof House

/** The rail's groups, parted by space, not headings: Overview | driving | the rig | the team. */
export type RailGroup = 'home' | 'drive' | 'rig' | 'team'

/** One page: its name (the rail's tooltip, the toolbar, the palette) and its icon. */
export type NavItem = { view: AppView; label: string; icon: NavIcon }

/** A page on the rail, with the group it sits in and the letter that goes there after G (G then S: Sessions). */
export type RailItem = NavItem & { group: RailGroup; goKey: string }

// Rail order, which is also the Alt+1..7 / ⌘1..7 order. Settings and Help are pinned to the foot
// of the rail separately. Where two names share a first letter, the later one takes another of its own
// (setUps, Wheels and screens for Devices).
export const primaryNav: RailItem[] = [
  { view: 'Home', label: 'Overview', icon: House, group: 'home', goKey: 'o' },
  { view: 'Analysis', label: 'Sessions', icon: BarChart3, group: 'drive', goKey: 's' },
  { view: 'SessionPlanner', label: 'Plans', icon: ListChecks, group: 'drive', goKey: 'p' },
  { view: 'Setups', label: 'Setups', icon: SlidersHorizontal, group: 'drive', goKey: 'u' },
  { view: 'Dashes', label: 'Dashes', icon: LayoutDashboard, group: 'rig', goKey: 'd' },
  { view: 'Devices', label: 'Devices', icon: Cpu, group: 'rig', goKey: 'w' },
  { view: 'RaceEngineer', label: 'Race engineer', icon: Radio, group: 'team', goKey: 'r' },
]

export const footerNav: NavItem[] = [
  { view: 'Settings', label: 'Settings', icon: Settings },
  { view: 'Help', label: 'Help & diagnostics', icon: CircleHelp },
]

/**
 * Whether a page has an explorer, the area's own sidebar beside the rail (shell/Explorer.tsx):
 * Settings and Help (each a one-sheet page whose sidebar is its index), Devices (the devices
 * themselves), Dashes (its categories), Setups and Sessions (their cars; an opened setup or
 * weekend leaves it empty, and an empty explorer folds away: styles.css). Every other page takes
 * the full width.
 */
export const hasExplorer = (view: AppView): boolean =>
  view === 'Settings' || view === 'Help' || view === 'Devices' || view === 'Dashes' || view === 'Setups' || view === 'Analysis'

/** The row that stands for a page. */
export const navItemFor = (view: AppView): NavItem | undefined => [...primaryNav, ...footerNav].find((item) => item.view === view)

/** The name a page goes by on the rail, in the palette and in the toolbar. */
export const viewLabel = (view: AppView): string => navItemFor(view)?.label ?? view
