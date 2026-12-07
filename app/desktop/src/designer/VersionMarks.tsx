import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { AlertTriangle, Undo2 } from 'lucide-react'
import { cellAt, layoutRect, type DashLayout, type DashWidget, type GridSpan } from '@sprint/dashboard'
import { rectsIntersect, widgetName, type GridRect } from '../views/DashesDomain'

/** What a picked scope's own version does on the page the designer shows (variants.ts `scopeView`). */
export type VersionMarksData = {
  /** What the scope inherits from: the dash, or a broader scope's version, by name. */
  inheritedName: string
  /** Inherited widgets the version removed, where they sat. */
  removed: readonly DashWidget[]
  /** Ids of the version's own widgets on the page, changed or added. */
  own: ReadonlySet<string>
  /** Inherited widgets left out because the version's own take their place, where they want to be. */
  conflicts: readonly DashWidget[]
  onBringBack: (id: string) => void
  onLeaveOut: (id: string) => void
  /** Whether a widget that didn't fit may sit at `rect` in the version. */
  canPlace: (widget: DashWidget, rect: GridRect) => boolean
  /** Puts it there, as the version's own. */
  onPlace: (widget: DashWidget, rect: GridRect) => void
}

/**
 * The version's marks over the designer's canvas, at the canvas size: an inherited widget the
 * version removed as a dashed ghost with "Bring back" (only where its cells are still free — a ghost
 * is opaque and would hide a widget drawn there), a blue dot on each widget of its own, and an
 * amber edge round each inherited widget that doesn't fit, with a bar to place it or leave it out.
 * "Place it" carries the widget with the pointer; a click on free cells puts it there, Esc lets go.
 */
export function VersionMarks({
  data,
  layout,
  widgets,
  width,
  height,
}: {
  data: VersionMarksData
  layout: DashLayout
  /** The widgets the canvas draws, for the dots. */
  widgets: readonly DashWidget[]
  width: number
  height: number
}) {
  const [placing, setPlacing] = useState<{ widget: DashWidget; rect: GridRect | null } | null>(null)
  const box = (span: GridSpan): CSSProperties => {
    const rect = layoutRect(layout, width, height, span)
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  }

  useEffect(() => {
    if (!placing) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setPlacing(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [placing])

  // The widget's own size with its top-left on the cell under the pointer, kept on the grid.
  const placeAt = (event: PointerEvent<HTMLDivElement>, widget: DashWidget): GridRect => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const cell = cellAt(layout, width, height, event.clientX - bounds.left, event.clientY - bounds.top)
    const col = Math.max(0, Math.min(cell.col, layout.gridCols - widget.colSpan))
    const row = Math.max(0, Math.min(cell.row, layout.gridRows - widget.rowSpan))
    return { col, row, colSpan: widget.colSpan, rowSpan: widget.rowSpan }
  }

  const first = data.conflicts[0]
  const valid = placing?.rect ? data.canPlace(placing.widget, placing.rect) : false

  return (
    <div className="designer-version" style={{ width, height }}>
      {data.removed
        .filter((ghost) => !widgets.some((widget) => rectsIntersect(widget, ghost)))
        .map((widget) => (
        <div key={`removed:${widget.id}`} className="designer-version-removed" style={box(widget)}>
          <span className="designer-version-removed-name">{`${widgetName(widget)} · removed`}</span>
          <button type="button" className="icon-button" aria-label="Bring back" title={`Bring back: show it as in ${data.inheritedName} again`} onClick={() => data.onBringBack(widget.id)}>
            <Undo2 size={16} />
          </button>
        </div>
      ))}
      {widgets
        .filter((widget) => data.own.has(widget.id))
        .map((widget) => (
          <span key={`own:${widget.id}`} className="designer-version-dot-box" style={box(widget)}>
            <span className="designer-version-dot" title="Changed in this version" />
          </span>
        ))}
      {data.conflicts.map((widget) => (
        <span key={`conflict:${widget.id}`} className="designer-version-conflict" style={box(widget)}>
          <AlertTriangle size={12} aria-hidden="true" />
          {`${widgetName(widget)} · doesn't fit here`}
        </span>
      ))}

      {placing && (
        <div
          className="designer-version-placing"
          onPointerMove={(event) => setPlacing({ widget: placing.widget, rect: placeAt(event, placing.widget) })}
          onPointerLeave={() => setPlacing({ widget: placing.widget, rect: null })}
          onClick={() => {
            if (!placing.rect || !valid) return
            data.onPlace(placing.widget, placing.rect)
            setPlacing(null)
          }}
        >
          {placing.rect && (
            <div className={valid ? 'designer-ghost' : 'designer-ghost is-invalid'} style={box(placing.rect)}>
              {valid && <span className="designer-ghost-label">{widgetName(placing.widget)}</span>}
            </div>
          )}
        </div>
      )}

      {first && (
        <div className="designer-glass designer-version-bar" role="status">
          <AlertTriangle size={14} className="designer-version-warn" aria-hidden="true" />
          {placing ? (
            <span>
              Click where <strong>{widgetName(placing.widget)}</strong> should go. Esc cancels.
            </span>
          ) : (
            <>
              <span>
                <strong>{widgetName(first)}</strong>
                {`, from ${data.inheritedName}, doesn't fit here`}
                {data.conflicts.length > 1 ? ` (and ${data.conflicts.length - 1} more).` : '.'}
              </span>
              <button type="button" className="button small" onClick={() => setPlacing({ widget: first, rect: null })}>
                Place it
              </button>
              <button type="button" className="button small subtle" onClick={() => data.onLeaveOut(first.id)}>
                Leave out
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
