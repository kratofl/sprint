import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DashLayout } from '@sprint/dashboard'
import { emptyCells, movePage } from './layoutOps'
import { LAP_REVIEW_PAGE_ID, lapReviewView, onLapReview, resetLapReview } from './lapReviewOps'

const layout: DashLayout = {
  id: 'dash',
  name: 'Dash',
  mode: 'basic',
  gridCols: 20,
  gridRows: 12,
  pages: [
    { id: 'a', name: 'A', widgets: [{ id: 'tc', type: 'tc', col: 0, row: 0, colSpan: 3, rowSpan: 2 }, { id: 'abs', type: 'abs', col: 3, row: 0, colSpan: 3, rowSpan: 2 }] },
    { id: 'b', name: 'B', widgets: [] },
    { id: 'c', name: 'C', widgets: [] },
  ],
  alerts: [],
}

test('a lap review is edited as a page: its six boxes become widgets, an edit keeps them, a reset brings the default back', () => {
  // Never laid out: the default review, the lap time, the delta and the six boxes, as widgets where they draw.
  const view = lapReviewView({ ...layout, lapReview: { cells: ['sector1', 'none', 'sector3', 'position', 'fuel_used', 'target'] } })
  const widgets = view.pages[0].widgets
  assert.deepEqual([view.pages.length, view.pages[0].id], [1, LAP_REVIEW_PAGE_ID])
  assert.deepEqual(
    widgets.map((widget) => widget.type),
    ['review_lap_time', 'review_delta', 'review_sector1', 'review_sector3', 'review_position', 'review_fuel_used', 'review_target'],
    'an empty box places nothing',
  )
  assert.deepEqual(widgets.slice(0, 2).map(({ col, row, colSpan, rowSpan }) => [col, row, colSpan, rowSpan]), [[0, 0, 20, 4], [0, 4, 20, 3]])
  assert.deepEqual(widgets.slice(2).map(({ col, row, colSpan }) => [col, row, colSpan]), [[0, 7, 7], [13, 7, 7], [0, 9, 7], [7, 9, 6], [13, 9, 7]])

  // An edit on the view lands in the review's own widgets; the boxes stay for an older Sprint.
  const moved = onLapReview((current) => ({ ...current, pages: [{ ...current.pages[0], widgets: current.pages[0].widgets.slice(1) }] }))(layout)
  assert.deepEqual(moved?.lapReview?.widgets?.map((widget) => widget.type)[0], 'review_delta')
  assert.deepEqual(moved?.lapReview?.cells, ['sector1', 'sector2', 'sector3', 'position', 'fuel_used', 'target'])
  assert.equal(onLapReview(() => null)(layout), null, 'a refused edit is none')

  assert.equal(moved && resetLapReview(moved)?.lapReview, undefined)
  assert.equal(resetLapReview(layout), null)
})

test('a page moves to a place in the order, never past the ends or onto its own', () => {
  assert.deepEqual(movePage(layout, 'b', 0)?.pages.map((page) => page.id), ['b', 'a', 'c'])
  assert.deepEqual(movePage(layout, 'a', 2)?.pages.map((page) => page.id), ['b', 'c', 'a'])
  assert.equal(movePage(layout, 'a', -1), null)
  assert.equal(movePage(layout, 'c', 3), null)
  assert.equal(movePage(layout, 'b', 1), null, 'where it already is: no edit, so no undo step')
  assert.equal(movePage(layout, 'idle', 1), null)
})

const tracked: DashLayout = { ...layout, gridCols: 10, gridRows: 9, colSizes: [40, 90, 90, 90, 90, 90, 90, 90, 90, 40], rowSizes: [36, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5, 55.5] }

test('the free cells are every cell no widget takes', () => {
  assert.equal(emptyCells(layout, layout.pages[0]).length, 20 * 12 - 12)
  assert.equal(emptyCells(tracked, { id: 'z', name: 'Z', widgets: [{ id: 'gear', type: 'gear', col: 4, row: 1, colSpan: 2, rowSpan: 3 }] }).length, 90 - 6)
})

