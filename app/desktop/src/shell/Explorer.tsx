import { createContext, useContext, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import type { AppView } from '../bridge'
import { platform } from '../platform'
import { viewLabel } from './nav'
import { usePageFind } from './pageTools'
import { SearchField } from './SearchField'
import { shortcutLabel } from './shortcuts'

/** The explorer's body, which the page's list renders into; null while there is none (a page without an explorer, or not mounted yet). */
export const ExplorerContext = createContext<HTMLElement | null>(null)

/**
 * A page's list in the explorer, left of the page: the area's name (`label`) at the top, level
 * with the toolbar, with `actions` (icon buttons such as + Add) at its right end, then what
 * `children` is, through a portal into the shell's explorer (`ExplorerPane`). Renders nothing
 * until the pane is mounted. Only pages with `hasExplorer` have one; every other page carries its
 * own way around.
 *
 *   <Explorer label="Settings">
 *     <ExplorerSearch placeholder="Search settings" value={…} onChange={…} />
 *     <ExplorerGroup title="You">
 *       <ExplorerRow selected={…} title="Driver" onClick={…} />
 *       …
 *     </ExplorerGroup>
 *     <div className="explorer-foot">…</div>
 *   </Explorer>
 */
export function Explorer({ label, actions, children }: { label: string; actions?: ReactNode; children: ReactNode }) {
  const slot = useContext(ExplorerContext)
  if (!slot) return null
  return createPortal(
    <div className="explorer-list" role="navigation" aria-label={label}>
      <div className="explorer-head">
        <span className="explorer-head-title">{label}</span>
        {actions}
      </div>
      {children}
    </div>,
    slot,
  )
}

/** The explorer column (App.tsx): the body the page fills. App shows it only for a page with an explorer (`hasExplorer`). */
export function ExplorerPane({ view, bodyRef }: { view: AppView; bodyRef: (element: HTMLElement | null) => void }) {
  return (
    <aside className="explorer" aria-label={viewLabel(view)}>
      <div ref={bodyRef} className="explorer-body" />
    </aside>
  )
}

const FIND_SHORTCUT = shortcutLabel(platform, { kind: 'find' })

/**
 * The area's search under its name: it is the page's Find (Edit › Find…, Ctrl+F or ⌘F), which puts
 * the keyboard in it; Escape clears it.
 */
export function ExplorerSearch({ placeholder, value, onChange }: { placeholder: string; value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  usePageFind(() => {
    input.current?.focus()
    input.current?.select()
  })
  return (
    <div className="explorer-search">
      <SearchField inputRef={input} placeholder={placeholder} value={value} onChange={onChange} trailing={!value && <kbd className="kbd">{FIND_SHORTCUT}</kbd>} />
    </div>
  )
}

/**
 * A quiet heading over a run of rows (`children`), with `meta` (a count) at its right. A click on it
 * folds the rows away or brings them back. It keeps that to itself unless the page holds it
 * (`fold`), as Devices does, whose list keys fold the picked device's group with T.
 */
export function ExplorerGroup({
  title,
  meta,
  fold,
  children,
}: {
  title: string
  meta?: ReactNode
  fold?: { folded: boolean; onToggle: () => void }
  children?: ReactNode
}) {
  const [ownFolded, setOwnFolded] = useState(false)
  const folded = fold ? fold.folded : ownFolded
  return (
    <div className="explorer-group-rows">
      <h3 className="explorer-group">
        <button type="button" className="explorer-group-head" aria-expanded={!folded} onClick={() => (fold ? fold.onToggle() : setOwnFolded(!ownFolded))}>
          <ChevronDown className={folded ? 'explorer-group-chevron folded' : 'explorer-group-chevron'} aria-hidden="true" />
          <span className="explorer-group-title">{title}</span>
          {meta !== undefined && <span className="explorer-group-meta tabular">{meta}</span>}
        </button>
      </h3>
      {!folded && children}
    </div>
  )
}

/**
 * One row: `lead` (a 16px icon, or a picture) before the title, `detail` as a second line under
 * it (a status), and `meta` at the end (a value, a count, a status). `onContextMenu` is the row's
 * right-click menu.
 */
export function ExplorerRow({
  title,
  lead,
  detail,
  meta,
  selected = false,
  className,
  onClick,
  onContextMenu,
}: {
  title: ReactNode
  lead?: ReactNode
  detail?: ReactNode
  meta?: ReactNode
  selected?: boolean
  className?: string
  onClick: () => void
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const classes = ['list-row', 'explorer-row', detail !== undefined ? 'two-line' : null, selected ? 'selected' : null, className ?? null].filter(Boolean).join(' ')
  return (
    <button type="button" className={classes} aria-current={selected ? 'true' : undefined} onClick={onClick} onContextMenu={onContextMenu}>
      {lead}
      <span className="explorer-row-text">
        <span className="explorer-row-title">{title}</span>
        {detail !== undefined && <span className="explorer-row-detail">{detail}</span>}
      </span>
      {meta !== undefined && <span className="explorer-row-meta tabular">{meta}</span>}
    </button>
  )
}
