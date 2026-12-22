import type { AppView } from '../bridge'
import { footerNav, primaryNav, type NavItem } from './nav'

/** Lucide's default stroke is heavier than the brand's line icons; 1.6 matches the mockups. */
const ICON_STROKE = 1.6

/**
 * The rail: the app's pages as 56px of icons down the left, under the Sprint mark in the menu
 * strip. Each page's name is its tooltip and accessible name. The groups part by space, not
 * lines (Overview | Sessions, Plans, Setups | Dashes, Devices | Race engineer); Settings, with a
 * dot while an update is out, and Help sit at the foot. Inactive icons are the dimmest; the
 * current page has a neutral fill, never the brand colour. It does not fold: there is nothing to
 * unfold. The area's own navigation is the explorer beside it (shell/Explorer.tsx).
 */
export function Rail({ view, onSelect, updateAvailable }: { view: AppView; onSelect: (view: AppView) => void; updateAvailable: boolean }) {
  const item = (page: NavItem, badge: boolean, spaced: boolean) => {
    const Icon = page.icon
    const current = page.view === view
    const label = badge ? `${page.label} — update available` : page.label
    return (
      <button
        key={page.view}
        type="button"
        className={['app-rail-item', current ? 'current' : '', spaced ? 'spaced' : ''].filter(Boolean).join(' ')}
        aria-current={current ? 'page' : undefined}
        data-view={page.view}
        aria-label={label}
        title={label}
        onClick={() => onSelect(page.view)}
      >
        <Icon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
        {badge ? <span className="app-rail-item-badge" aria-hidden="true" /> : null}
      </button>
    )
  }
  return (
    <nav className="app-rail" aria-label="Main navigation">
      {primaryNav.map((page, index) => item(page, false, index > 0 && page.group !== primaryNav[index - 1]?.group))}
      <div className="app-rail-spacer" />
      {footerNav.map((page) => item(page, page.view === 'Settings' && updateAvailable, false))}
    </nav>
  )
}
