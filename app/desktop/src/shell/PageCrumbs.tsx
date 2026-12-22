import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight } from 'lucide-react'

/** The toolbar's slot for a page's path (TitleBar.tsx); null until the toolbar has mounted. */
export const ToolbarCrumbsContext = createContext<HTMLElement | null>(null)

/** One level of the path. With `go` it is a link back to that level; the last one has none, but where it stands alone as the way back (the lap detail's "‹ Practice"). */
export type Crumb = { label: string; go?: () => void }

/**
 * Where you are below a page's top level, shown in the toolbar in place of the page's name:
 * "Analysis › Practice · 20:02", the page's name a link back to its list. `trail` are the levels
 * under it, the last being the open item; `switcher` sits beside that last one (a menu of its
 * siblings, e.g. the other sessions of this car here). A page renders this only while an item is
 * open; on its top level the toolbar shows the page's name alone. A page whose sidebar names the
 * area names what the panel shows instead, a root alone without `go` (the picked device).
 *
 *   <PageCrumbs root={{ label: 'Analysis', go: openList }} trail={[{ label: session.label }]} switcher={…} />
 *   <PageCrumbs root={{ label: device.name }} trail={[]} />
 */
export function PageCrumbs({ root, trail, switcher }: { root: Crumb; trail: readonly Crumb[]; switcher?: ReactNode }) {
  const slot = useContext(ToolbarCrumbsContext)
  if (!slot) return null
  const levels: Crumb[] = [root, ...trail]
  return createPortal(
    <nav className="titlebar-path" aria-label="Where you are">
      {levels.map((level, index) => {
        const last = index === levels.length - 1
        return (
          <span key={`${index}-${level.label}`} className="titlebar-path-level">
            {index > 0 ? <ChevronRight className="titlebar-path-sep" aria-hidden="true" /> : null}
            {!level.go ? (
              <span className={last ? 'titlebar-title' : 'titlebar-path-crumb'} aria-current={last ? 'page' : undefined}>
                {level.label}
              </span>
            ) : (
              <button type="button" className="titlebar-path-crumb" onClick={level.go}>
                {level.label}
              </button>
            )}
          </span>
        )
      })}
      {switcher}
    </nav>,
    slot,
  )
}
