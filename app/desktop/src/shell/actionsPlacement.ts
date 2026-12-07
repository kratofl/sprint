/** Where a page's actions render: in the toolbar, or as a row at the top of the content. */
export type ActionsPlacement = 'toolbar' | 'content'

/**
 * Extra room evicted actions need before they move back into the toolbar after a resize. Without
 * it a window resized to exactly the actions' width would bounce them in and out on every pixel.
 * One toolbar icon button wide.
 */
const RETURN_MARGIN = 32

/**
 * Decides where a page's actions go, given the toolbar's free width and the width the actions
 * take in the toolbar (both in px). Actions leave the toolbar as soon as they would not fit (they
 * are never clipped). Once the toolbar was `resized` since they left, they return only when they
 * fit with `RETURN_MARGIN` to spare; when it was not, the room changed with the page (the back
 * button going as the driver goes up a level), and they return as soon as they fit.
 */
export const actionsPlacement = ({
  available,
  needed,
  current,
  resized,
}: {
  available: number
  needed: number
  current: ActionsPlacement
  resized: boolean
}): ActionsPlacement => {
  if (current === 'toolbar') return needed <= available ? 'toolbar' : 'content'
  return needed + (resized ? RETURN_MARGIN : 0) <= available ? 'toolbar' : 'content'
}
