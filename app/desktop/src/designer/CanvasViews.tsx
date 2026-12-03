import type { CSSProperties } from 'react'
import { drawnWidgets, gridLines, layoutRect, nodeWidgets, pageTree, type DashLayout, type DashPage, type GridSpan } from '@sprint/dashboard'
import { widgetName } from '../views/DashesDomain'
import { flattenTree, nodeRect } from './groupOps'
import { emptyCells } from './layoutOps'
import { widgetIcon } from './widgetIcons'

/**
 * How the Layout section shows the dash it edits on: its outline (the default), the real dash faded
 * back with each widget named (labels), or the real dash with a name tag on each widget (preview).
 * The toolbar switches it (`ViewTools`).
 */
export type CanvasView = 'outline' | 'labels' | 'preview'

export const CANVAS_VIEWS: ReadonlyArray<{ value: CanvasView; label: string }> = [
  { value: 'outline', label: 'Outline' },
  { value: 'labels', label: 'Labels' },
  { value: 'preview', label: 'Preview' },
]

type LayerProps = { layout: DashLayout; page: DashPage; width: number; height: number }

const boxOf = (layout: DashLayout, page: DashPage, width: number, height: number) => (span: GridSpan): CSSProperties => {
  const rect = layoutRect(layout, width, height, span)
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

/** A narrow column (a bar down the side): too narrow for a name across it. */
const isUpright = (layout: DashLayout, page: DashPage, width: number, height: number, span: GridSpan): boolean => layoutRect(layout, width, height, span).width < 50




/** Free space as a dot on every corner of each free cell, where its grid lines cross, in every view. */
function FreeCells({ layout, page, width, height }: LayerProps) {
  const lines = gridLines(layout, width, height)
  // Neighbouring free cells share corners: one dot per crossing.
  const corners = new Map<string, { x: number; y: number }>()
  for (const cell of emptyCells(layout, page)) {
    for (const col of [cell.col, cell.col + 1]) {
      for (const row of [cell.row, cell.row + 1]) corners.set(`${col}:${row}`, { x: lines.cols[col] ?? 0, y: lines.rows[row] ?? 0 })
    }
  }
  return (
    <>
      {[...corners].map(([key, corner]) => (
        <span key={key} className="designer-free-corner" style={{ left: corner.x, top: corner.y }} />
      ))}
    </>
  )
}

/**
 * The outline, in place of the dash: every widget a hairline region with its icon, name and size
 * in cells, groups dashed round their widgets, free
 * cells dotted. The app's own look, so nobody takes it for the dash's design.
 */
export function DashOutline({ layout, page, width, height }: LayerProps) {
  const box = boxOf(layout, page, width, height)
  // A group is framed while one of its widgets is drawn; a stack's layers are named by its tabs instead.
  const drawn = drawnWidgets(page)
  const stackIds = new Set((page.groups ?? []).filter((group) => group.mode === 'oneAtATime').map((group) => group.id))
  const groups = flattenTree(pageTree(page)).flatMap((node) => {
    if (node.kind !== 'group' || node.group.mode !== 'together') return []
    if (node.group.parent !== undefined && stackIds.has(node.group.parent)) return []
    if (!nodeWidgets(node).some((widget) => drawn.includes(widget))) return []
    const rect = nodeRect(node)
    return rect ? [{ id: node.id, name: node.group.name, rect }] : []
  })
  return (
    <div className="designer-canvas-layer designer-outline" style={{ width, height }} aria-hidden="true">
      <FreeCells layout={layout} page={page} width={width} height={height} />
      {drawn.map((widget) => {
        const Icon = widgetIcon(widget.type)
        const upright = isUpright(layout, page, width, height, widget)
        // A region one short row high (the top row) has no room for its size.
        const low = layoutRect(layout, width, height, widget).height < 44
        return (
          <span key={widget.id} className={upright ? 'designer-region is-upright' : 'designer-region'} style={box(widget)}>
            <span className="designer-region-head">
              <Icon size={13} aria-hidden="true" />
              <span className="designer-region-name">{widgetName(widget)}</span>
            </span>
            {!upright && !low && <span className="designer-region-size">{`${widget.colSpan} × ${widget.rowSpan}`}</span>}
          </span>
        )
      })}
      {groups.map((group) => (
        <span key={group.id} className="designer-region-group" style={box(group.rect)}>
          <span className="designer-region-group-name">{group.name}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * Over the real dash: in the labels view (the dash faded back by the canvas) a glass chip with its
 * icon and name in the middle of each widget, in the preview a dashed hairline round each and a
 * name tag in its corner. Free cells are dotted in both.
 */
export function DashLabels({ view, layout, page, width, height }: LayerProps & { view: 'labels' | 'preview' }) {
  const box = boxOf(layout, page, width, height)
  return (
    <div className={`designer-canvas-layer designer-labels is-${view}`} style={{ width, height }} aria-hidden="true">
      <FreeCells layout={layout} page={page} width={width} height={height} />
      {drawnWidgets(page).map((widget) => {
        const Icon = widgetIcon(widget.type)
        const upright = isUpright(layout, page, width, height, widget)
        return (
          <span key={widget.id} className="designer-label-cell" style={box(widget)}>
            {view === 'labels' ? (
              <span className={upright ? 'designer-chip is-upright' : 'designer-chip'}>
                <Icon size={13} aria-hidden="true" />
                {!upright && <span className="designer-chip-name">{widgetName(widget)}</span>}
              </span>
            ) : (
              !upright && <span className="designer-tag">{widgetName(widget)}</span>
            )}
          </span>
        )
      })}
    </div>
  )
}
