import { lapReviewCells, lapReviewWidgets } from '@sprint/dashboard'
import type { DashLayout, DashPage } from '@sprint/dashboard'
import type { Mutate } from './useDesignerDoc'

/**
 * The lap review's edits (the Lap review section). Its widgets are placed, moved and sized with
 * the Layout section's tools, as the pit limiter's are: those work on a page, so the review is
 * handed to them as a one-page layout (`lapReviewView`) and every edit they make is written back
 * into `lapReview` (`onLapReview`). A dash that never laid its review out starts from the default
 * widgets its six cells make (`lapReviewWidgets`), the ones the wheel draws, so the first edit
 * keeps what it showed.
 * Same contract as the other designer ops: a new layout, or null when the edit is not possible.
 */

/** The id of the page the review is edited as. */
export const LAP_REVIEW_PAGE_ID = 'lap-review'

/** The review as a one-page layout for the Layout tools: its widgets and groups on the dash's grid. */
export function lapReviewView(layout: DashLayout): DashLayout {
  const page: DashPage = { id: LAP_REVIEW_PAGE_ID, name: 'Lap review', widgets: lapReviewWidgets(layout.lapReview, layout) }
  const groups = layout.lapReview?.groups
  if (groups && groups.length > 0) page.groups = groups
  return { ...layout, pages: [page], idlePage: null }
}

/** A Layout edit made on the review's view, as an edit of the layout: its widgets and groups become the review's own. */
export const onLapReview =
  (mutate: Mutate): Mutate =>
  (current) => {
    const next = mutate(lapReviewView(current))
    const page = next?.pages.find((candidate) => candidate.id === LAP_REVIEW_PAGE_ID)
    if (!page) return null
    // The cells stay for a Sprint that does not know the widgets yet.
    const lapReview: DashLayout['lapReview'] = { cells: lapReviewCells(current.lapReview), widgets: page.widgets }
    if (page.groups && page.groups.length > 0) lapReview.groups = page.groups
    return { ...current, lapReview }
  }

/** Whether the dash sets its own lap review, rather than showing the default one. */
export const hasOwnLapReview = (layout: DashLayout): boolean => layout.lapReview !== undefined

/** Back to the default lap review; null when the dash already shows it. */
export function resetLapReview(layout: DashLayout): DashLayout | null {
  if (!hasOwnLapReview(layout)) return null
  const { lapReview: _dropped, ...rest } = layout
  return rest
}
