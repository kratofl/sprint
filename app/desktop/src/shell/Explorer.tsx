import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AppView } from '../bridge'
import { hasExplorer, viewLabel } from './nav'

/** The explorer's body, which the page's list renders into; null while there is none (a page without an explorer, or not mounted yet). */
export const ExplorerContext = createContext<HTMLElement | null>(null)

/**
 * A page's list in the explorer, left of the page: what `children` is goes there, through a portal
 * into the shell's explorer (`ExplorerPane`). Renders nothing until the pane is mounted. Only
 * Settings has an explorer (`hasExplorer`); every other page carries its own way around.
 *
 *   <Explorer label="Settings">
 *     <ExplorerGroup title="Driver" />
 *     <ExplorerRow selected={…} title="Profile" onClick={…} />
 *     …
 *   </Explorer>
 */
export function Explorer({ label, children }: { label: string; children: ReactNode }) {
  const slot = useContext(ExplorerContext)
  if (!slot) return null
  return createPortal(
    <div className="explorer-list" role="navigation" aria-label={label}>
      {children}
    </div>,
    slot,
  )
}

/**
 * The explorer column (App.tsx): the body the page fills. The toolbar already names the page, so
 * the column carries no title; a page may start its list with an `.explorer-band` (a search),
 * level with the toolbar. Only for a page with an explorer (`hasExplorer`, today Settings).
 */
export function ExplorerPane({ view, bodyRef }: { view: AppView; bodyRef: (element: HTMLElement | null) => void }) {
  if (!hasExplorer(view)) return null
  return (
    <aside className="explorer" aria-label={viewLabel(view)}>
      <div ref={bodyRef} className="explorer-body" />
    </aside>
  )
}

/** A quiet heading over a run of rows. */
export function ExplorerGroup({ title }: { title: string }) {
  return (
    <h3 className="explorer-group">
      <span>{title}</span>
    </h3>
  )
}

/**
 * One row: `lead` (an icon) before the title and `meta` at the end (a value, a count, a status).
 */
export function ExplorerRow({
  title,
  lead,
  meta,
  selected = false,
  onClick,
}: {
  title: ReactNode
  lead?: ReactNode
  meta?: ReactNode
  selected?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className={selected ? 'list-row explorer-row selected' : 'list-row explorer-row'} aria-current={selected ? 'true' : undefined} onClick={onClick}>
      {lead}
      <span className="explorer-row-text">
        <span className="explorer-row-title">{title}</span>
      </span>
      {meta !== undefined && <span className="explorer-row-meta tabular">{meta}</span>}
    </button>
  )
}
