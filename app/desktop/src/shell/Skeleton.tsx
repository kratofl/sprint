import type { CSSProperties, ReactNode } from 'react'

/*
 * Loading placeholders: each page draws its own layout in these static shapes while its data
 * arrives, so the page doesn't jump when it lands. Never animated (no shimmer, no pulse). The
 * shapes are aria-hidden; the page's `SkeletonPage` wrapper says "Loading" once.
 */

/** Name-like widths (%), cycled so rows read as names of different lengths, not a barcode. */
const WIDTHS = [62, 74, 48, 70, 56, 66, 52, 60] as const

/** A width from the cycle for row `index`, scaled by `scale`. */
export const skeletonWidth = (index: number, scale = 1): string => `${Math.round(WIDTHS[index % WIDTHS.length] * scale)}%`

/** A line of text: `size` is a body line, a title, or a big figure (a lap time). */
export function SkeletonBar({ width, size = 'text', style }: { width: string; size?: 'text' | 'title' | 'figure'; style?: CSSProperties }) {
  return <span className={`skeleton-bar ${size}`} style={{ ...style, width }} aria-hidden="true" />
}

/** A round mark: a maker logo or an avatar. */
export function SkeletonDot({ size = 'small' }: { size?: 'small' | 'large' }) {
  return <span className={`skeleton-dot ${size}`} aria-hidden="true" />
}

/** A picture or a control: a thumbnail, a dash still, a chart, a button. */
export function SkeletonBox({ width, height, className }: { width?: string; height: string; className?: string }) {
  return <span className={`skeleton-box ${className ?? ''}`} style={{ width: width ?? '100%', height }} aria-hidden="true" />
}

/**
 * The page's tool row (shell/ListTools.tsx): a search field when `search`, then `chips` filters,
 * or one wide `segmented` "Show" control instead (Devices, Dashes).
 */
export function SkeletonTools({ search = true, chips = 0, segmented = false }: { search?: boolean; chips?: number; segmented?: boolean }) {
  return (
    <div className="list-tools skeleton-tools" aria-hidden="true">
      {search && <SkeletonBox width="240px" height="24px" />}
      {segmented && <SkeletonBox width="360px" height="24px" />}
      {Array.from({ length: chips }, (_, index) => (
        <SkeletonBox key={index} width={`${56 + (index % 3) * 10}px`} height="24px" />
      ))}
    </div>
  )
}

/**
 * `count` list rows: an optional round mark, a name, and trailing `columns` (short bars spread
 * over the row, the way a table's columns sit). `offset` shifts the width cycle between lists.
 */
export function SkeletonRows({ count, mark = false, columns = 0, offset = 0 }: { count: number; mark?: boolean; columns?: number; offset?: number }) {
  return (
    <div className="skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="skeleton-row">
          {mark && <SkeletonDot />}
          <span className="skeleton-row-name">
            <SkeletonBar width={skeletonWidth(index + offset, columns > 0 ? 0.8 : 0.6)} />
          </span>
          {Array.from({ length: columns }, (_, column) => (
            <span key={column} className="skeleton-row-column">
              <SkeletonBar width={skeletonWidth(index + column + offset + 3, 0.9)} />
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

/** A list card (`.card.list-card`): its title, then `rows` placeholder rows (see SkeletonRows). */
export function SkeletonListCard({ rows, mark, columns, offset }: { rows: number; mark?: boolean; columns?: number; offset?: number }) {
  return (
    <section className="card list-card" aria-hidden="true">
      <div className="card-header">
        <SkeletonBar width="96px" size="title" />
      </div>
      <div className="skeleton-list-body">
        <SkeletonRows count={rows} mark={mark} columns={columns} offset={offset} />
      </div>
    </section>
  )
}

/** A chart's card: its title over the chart's plate with gridlines (`.skeleton-chart`), `height` tall. */
export function SkeletonChartCard({ height }: { height: string }) {
  return (
    <section className="card list-card" aria-hidden="true">
      <div className="card-header">
        <SkeletonBar width="96px" size="title" />
      </div>
      <div className="skeleton-list-body">
        <div className="skeleton-chart" style={{ height }} />
      </div>
    </section>
  )
}

/** The loading page: `className` is the page's own, so its layout and spacing hold. */
export function SkeletonPage({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div className={className} aria-busy="true" aria-label="Loading">
      {children}
    </div>
  )
}
