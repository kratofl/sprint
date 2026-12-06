// The lap review: the full-screen alert the dash shows after each timed lap (`lap_summary`). A dash
// that laid it out in the designer keeps its own widgets on its grid (`lapReview.widgets`, each a
// `review_` type: the lap time, the delta to the best, or a field), placed and sized like a page's.
// One that did not shows its six cells (`lapReview.cells`) under the lap time and the delta, as
// the widgets `lapReviewWidgets` places; the designer starts the first edit from those. The Rust
// renderer (renderer/src/lap_summary.rs, overlays.rs) places them the same way, captures the lap
// and draws it; this is what the editor offers.

import type { DashWidget, DashWidgetGroup } from './index'
import type { LayoutGrid } from './grid'

/**
 * Every lap review field, by its wire id. `none` is an empty cell. A renderer test checks this
 * set and order against the Rust list.
 */
export type DashLapReviewField =
  | 'sector1' | 'sector2' | 'sector3' | 'sector1_delta' | 'sector2_delta' | 'sector3_delta' | 'target' | 'best_lap'
  | 'validity' | 'position' | 'gap_ahead' | 'lap' | 'top_speed' | 'fuel_used' | 'fuel_left' | 'energy_used' | 'energy_left'
  | 'fuel_energy_used' | 'tyre_wear' | 'none'

/** The fields an editor offers for a cell, in order, with their driver-facing names. */
export const dashLapReviewFields: readonly { id: DashLapReviewField; label: string }[] = [
  { id: 'sector1', label: 'Sector 1' },
  { id: 'sector2', label: 'Sector 2' },
  { id: 'sector3', label: 'Sector 3' },
  { id: 'sector1_delta', label: 'Sector 1 delta' },
  { id: 'sector2_delta', label: 'Sector 2 delta' },
  { id: 'sector3_delta', label: 'Sector 3 delta' },
  { id: 'target', label: 'Lap time target' },
  { id: 'best_lap', label: 'Best lap' },
  { id: 'validity', label: 'Lap validity' },
  { id: 'position', label: 'Position' },
  { id: 'gap_ahead', label: 'Gap ahead' },
  { id: 'lap', label: 'Lap' },
  { id: 'top_speed', label: 'Top speed' },
  { id: 'fuel_used', label: 'Fuel used' },
  { id: 'fuel_left', label: 'Fuel left (laps)' },
  { id: 'energy_used', label: 'VE used' },
  { id: 'energy_left', label: 'VE left (laps)' },
  { id: 'fuel_energy_used', label: 'Fuel + VE used' },
  { id: 'tyre_wear', label: 'Tyre wear' },
  { id: 'none', label: 'Empty' },
]

export const isDashLapReviewField = (value: unknown): value is DashLapReviewField => dashLapReviewFields.some((field) => field.id === value)

/** The cells of a layout that sets none, like an F1 lap recap: rows 2 and 3, left to right. */
export const DEFAULT_LAP_REVIEW_CELLS: readonly DashLapReviewField[] = ['sector1', 'sector2', 'sector3', 'position', 'fuel_used', 'target']

/**
 * The share of the screen's height the default review gives the lap time and the delta; the six
 * cells share the rest in two rows of three. The renderer's `REVIEW_TOP_SHARE` (lap_summary.rs; a
 * test checks they match).
 */
export const LAP_REVIEW_TOP_SHARE = 0.56

/**
 * The layout's lap review (`DashLayout.lapReview`): six field ids, rows 2 and 3 left to right, and,
 * once laid out in the designer, its own widgets (and groups) on the dash's grid, which then win.
 * Stored JSON, so read it with `lapReviewCells` / `lapReviewWidgets`.
 */
export interface DashLapReview { cells: string[]; widgets?: DashWidget[]; groups?: DashWidgetGroup[] }

/** A lap review widget's type: the lap time, the delta to the best, or a field (`review_` and its id). */
export type DashLapReviewWidgetType = 'review_lap_time' | 'review_delta' | `review_${Exclude<DashLapReviewField, 'none'>}`

/** The lap review widget for a field. */
export const reviewWidgetType = (field: Exclude<DashLapReviewField, 'none'>): DashLapReviewWidgetType => `review_${field}`

/** Whether a widget type is one of the lap review's own (offered only in the designer's Lap review section). */
export const isLapReviewWidgetType = (type: string): boolean => type.startsWith('review_')

/**
 * The lap review's widgets: its own when the designer laid it out, else the default review on the
 * dash's grid: the lap time over the delta in the top `LAP_REVIEW_TOP_SHARE`, the six cells in
 * thirds, two rows under them; an empty cell places none. Each split is the grid line nearest it,
 * so on a dash's own track sizes the review keeps its shape. A grid under 3 x 4 has room only for
 * the lap time. The renderer draws a review without widgets from the same (`review_widgets` in
 * lap_summary.rs; tests on both sides pin the same spans).
 */
export function lapReviewWidgets(review: DashLapReview | undefined, grid: LayoutGrid): DashWidget[] {
  if (review?.widgets) return review.widgets
  const { gridCols: cols, gridRows: rows } = grid
  if (cols < 3 || rows < 4) return [{ id: 'review-lap-time', type: 'review_lap_time', col: 0, row: 0, colSpan: cols, rowSpan: rows }]
  const across = gridLines(cols, grid.colSizes)
  const down = gridLines(rows, grid.rowSizes)
  const top = nearestLine(down, LAP_REVIEW_TOP_SHARE, 2, rows - 2)
  const delta = nearestLine(down, down[top] * 0.55, 1, top - 1)
  const middle = nearestLine(down, (down[top] + 1) / 2, top + 1, rows - 1)
  const third = nearestLine(across, 1 / 3, 1, cols - 2)
  const colLines = [0, third, nearestLine(across, 2 / 3, third + 1, cols - 1), cols]
  const rowLines = [top, middle, rows]
  const widgets: DashWidget[] = [
    { id: 'review-lap-time', type: 'review_lap_time', col: 0, row: 0, colSpan: cols, rowSpan: delta },
    { id: 'review-delta', type: 'review_delta', col: 0, row: delta, colSpan: cols, rowSpan: top - delta },
  ]
  lapReviewCells(review).forEach((field, index) => {
    if (field === 'none') return
    const [column, line] = [index % 3, Math.floor(index / 3)]
    const [col, row] = [colLines[column], rowLines[line]]
    widgets.push({ id: `review-${index + 1}`, type: reviewWidgetType(field), col, row, colSpan: colLines[column + 1] - col, rowSpan: rowLines[line + 1] - row })
  })
  return widgets
}

/** Where a grid's `count` + 1 lines sit, 0 to 1 across it: after tracks of `sizes`, or even without them. */
function gridLines(count: number, sizes: readonly number[] | undefined): number[] {
  const tracks = sizes ?? Array.from({ length: count }, () => 1)
  const total = tracks.reduce((sum, size) => sum + size, 0)
  const lines = [0]
  for (const size of tracks) lines.push(lines[lines.length - 1] + size / total)
  return lines
}

/** The line from `from` to `to` nearest `share` of the way across; on a tie, the first. */
function nearestLine(lines: readonly number[], share: number, from: number, to: number): number {
  let best = from
  for (let line = from + 1; line <= to; line++) {
    if (Math.abs(lines[line] - share) < Math.abs(lines[best] - share) - 1e-9) best = line
  }
  return best
}

/**
 * The six cells the renderer draws for `review`: a cell that is missing or names no known field
 * is the default's cell in that place, and entries past the sixth are ignored.
 */
export function lapReviewCells(review: DashLapReview | undefined): DashLapReviewField[] {
  return DEFAULT_LAP_REVIEW_CELLS.map((fallback, i) => {
    const cell = review?.cells[i]
    return isDashLapReviewField(cell) ? cell : fallback
  })
}
