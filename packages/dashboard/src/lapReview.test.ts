import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LAP_REVIEW_CELLS, lapReviewCells, lapReviewWidgets } from './lapReview'

test('a lap review cell that is missing or unknown reads as the default in its place, as the renderer draws it', () => {
  assert.deepEqual(lapReviewCells(undefined), DEFAULT_LAP_REVIEW_CELLS)
  assert.deepEqual(lapReviewCells({ cells: ['lap', 'rpm', 'none'] }), ['lap', 'sector2', 'none', 'position', 'fuel_used', 'target'])
  assert.deepEqual(lapReviewCells({ cells: ['none', 'none', 'none', 'none', 'none', 'none', 'lap'] }), ['none', 'none', 'none', 'none', 'none', 'none'])
})

// The renderer's `review_widgets` test (lap_summary.rs) pins the same spans.
test('a review without widgets is laid out on the grid lines nearest its shares, on tracks and on an even grid', () => {
  const spans = (grid: Parameters<typeof lapReviewWidgets>[1]) => lapReviewWidgets(undefined, grid).map(({ col, row, colSpan, rowSpan }) => [col, row, colSpan, rowSpan])
  // The presets' tracks at 800 x 480: the top block ends at 258 px (56 % is 269), the centre column is wider.
  const tracks = { gridCols: 12, gridRows: 9, colSizes: [40, 68, 68, 68, 68, 88, 88, 68, 68, 68, 68, 40], rowSizes: [36, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5] }
  assert.deepEqual(spans(tracks), [[0, 0, 12, 3], [0, 3, 12, 2], [0, 5, 4, 2], [4, 5, 4, 2], [8, 5, 4, 2], [0, 7, 4, 2], [4, 7, 4, 2], [8, 7, 4, 2]])
  assert.deepEqual(spans({ gridCols: 20, gridRows: 12 }), [[0, 0, 20, 4], [0, 4, 20, 3], [0, 7, 7, 2], [7, 7, 6, 2], [13, 7, 7, 2], [0, 9, 7, 3], [7, 9, 6, 3], [13, 9, 7, 3]])
  assert.deepEqual(spans({ gridCols: 2, gridRows: 9 }), [[0, 0, 2, 9]], 'too small for cells: the lap time alone')
  const own = [{ id: 'w', type: 'review_lap', col: 1, row: 1, colSpan: 2, rowSpan: 2 }]
  assert.equal(lapReviewWidgets({ cells: [], widgets: own }, tracks), own, 'its own widgets win')
})
