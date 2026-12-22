import type { ReactNode } from 'react'

/** One of the panel's big figures: a quiet label over the value. */
export type PropertyFigure = { label: string; value: ReactNode }

/** At most three figures: more would stop being the few that matter. */
export type PropertyFigures = readonly [PropertyFigure] | readonly [PropertyFigure, PropertyFigure] | readonly [PropertyFigure, PropertyFigure, PropertyFigure]

/**
 * The property panel at the right of a page, for what is picked there (a dash, the live link):
 * its picture, what it is or where it comes from (`origin`) over its name and one line (`meta`),
 * at most three big figures, then groups of facts and related items (`PropertyGroup` of
 * `PropertyRow`s), and the one action at its foot. A view, never a form to save: a picker in it
 * applies at once. It sits beside the page's own column in a `.property-split`
 * (styles.css), each scrolling on its own:
 *
 *   <div className="property-split">
 *     <div className="property-split-main">…the page…</div>
 *     <PropertyPanel label={dash.name} origin="Dash" title={dash.name} foot={…}>
 *       <PropertyGroup title="Properties">
 *         <PropertyRow label="Screen">800 × 480</PropertyRow>
 *       </PropertyGroup>
 *     </PropertyPanel>
 *   </div>
 */
export function PropertyPanel({
  label,
  picture,
  origin,
  title,
  meta,
  figures,
  foot,
  children,
}: {
  /** Its accessible name. */
  label: string
  picture?: ReactNode
  origin: ReactNode
  title: ReactNode
  meta?: ReactNode
  figures?: PropertyFigures
  /** The panel's action (or a pair of them), stretched across its foot. */
  foot?: ReactNode
  children?: ReactNode
}) {
  return (
    <aside className="property-panel" aria-label={label}>
      {picture && <div className="property-panel-picture">{picture}</div>}
      <div className="property-panel-head">
        <span className="property-panel-origin">{origin}</span>
        <h2 className="property-panel-title">{title}</h2>
        {meta !== undefined && <span className="property-panel-meta">{meta}</span>}
      </div>
      {figures && (
        <div className="property-figures">
          {figures.map((figure) => (
            <span key={figure.label} className="property-figure">
              <span className="property-figure-label">{figure.label}</span>
              <span className="property-figure-value tabular">{figure.value}</span>
            </span>
          ))}
        </div>
      )}
      {children}
      {foot && <div className="property-panel-foot">{foot}</div>}
    </aside>
  )
}

/** A group of facts or related items under a small heading. */
export function PropertyGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="property-group" aria-label={title}>
      <h3 className="property-group-title">{title}</h3>
      {children}
    </section>
  )
}

/** One fact: its quiet label at the left, the value (or a picker that applies at once) at the right. */
export function PropertyRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="property-row">
      <span className="property-row-label">{label}</span>
      <span className="property-row-value">{children}</span>
    </div>
  )
}
