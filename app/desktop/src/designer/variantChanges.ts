import { groupParents, mayOverlap, stackCell, stackLayers } from '@sprint/dashboard'
import { breaksCellOf, breaksStackCell } from '../views/DashesDomain'
import type { DashLayout, DashPage, DashPageChanges, DashVariantChanges, DashWidget, DashWidgetGroup } from '@sprint/dashboard'

/**
 * A dash version as the difference from what its scope inherits (host `DashVariantDiff`, which
 * must agree with this file exactly; `app/Sprint.Desktop.Tests/Fixtures/dash-variant-changes.json`
 * pins both). Pure: no I/O.
 *
 * Applying a version's changes: removed ids go, a changed item replaces the one with its id where
 * it sat, an added one comes last, and page settings, added and removed pages and the orders
 * apply. A changed or added item whose id is gone stays as the version's own; a removed id that is
 * gone is ignored. The version's own items win: an inherited stack whose own cell clashes with one
 * of them loses its cell and spans its widgets (`yieldCells`). Then an inherited widget that
 * overlaps one of the version's own (as the page's no-overlap rule says; layers of one stack may
 * overlap), and any widget that breaks a stack's own cell, an empty one too (`breaksStackCell`), is
 * left out: it doesn't fit there.
 */

/** What a version's changes apply to and give back: what the designer's sections draw, but the grid. */
export type DashContent = Pick<DashLayout, 'pages' | 'idlePage' | 'lapReview' | 'pitLimiter'>

/** A widget left out of a version's page because it doesn't fit there, at the place it wants. */
export type DashConflict = { pageId: string; widget: DashWidget }

/** Per page id, the ids left out for not fitting: never visible, so their absence is no removal. */
export type LeftOut = ReadonlyMap<string, ReadonlySet<string>>

const NONE: ReadonlySet<string> = new Set()

/** The layout's content. */
export const contentOf = (layout: DashLayout): DashContent => ({ pages: layout.pages, idlePage: layout.idlePage ?? null, lapReview: layout.lapReview, pitLimiter: layout.pitLimiter })

/** `dash` drawing `content` in place of its own; everything else stays. */
export function withContent(dash: DashLayout, content: DashContent): DashLayout {
  const { lapReview: _lapReview, pitLimiter: _pitLimiter, idlePage: _idlePage, ...rest } = dash
  const next: DashLayout = { ...rest, pages: content.pages }
  if (content.idlePage) next.idlePage = content.idlePage
  if (content.lapReview) next.lapReview = content.lapReview
  if (content.pitLimiter) next.pitLimiter = content.pitLimiter
  return next
}

/** A value with its keys sorted and its null or absent fields dropped, so two copies compare by content. */
function canonical(value: unknown): unknown {
  if (value === null) return undefined
  if (Array.isArray(value)) return value.map((item) => canonical(item) ?? null)
  if (typeof value !== 'object') return value
  const entries = Object.entries(value as Record<string, unknown>)
    .map(([key, item]): [string, unknown] => [key, canonical(item)])
    .filter((entry) => entry[1] !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries)
}

/** Whether two values hold the same, whatever their key order; null and absent count the same. */
export const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))

const rectsMeet = (a: DashWidget, b: DashWidget): boolean => a.col < b.col + b.colSpan && b.col < a.col + a.colSpan && a.row < b.row + b.rowSpan && b.row < a.row + a.rowSpan

/** `items` in `order`'s order; one it does not name keeps its place after those it does. */
function ordered<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const index = new Map(order.map((id, at) => [id, at]))
  const rank = (item: T): number => index.get(item.id) ?? Number.MAX_SAFE_INTEGER
  return [...items].sort((a, b) => rank(a) - rank(b))
}

/** `inherited` with the version's `own` items in place of theirs (by id, of either kind) and the rest after; `removed` dropped. */
function merge<T extends { id: string }>(inherited: readonly T[], own: readonly T[], otherKind: ReadonlySet<string>, removed: ReadonlySet<string>): T[] {
  const mine = new Map(own.map((item) => [item.id, item]))
  const placed = new Set<string>()
  const result: T[] = []
  for (const item of inherited) {
    if (removed.has(item.id) || otherKind.has(item.id) || placed.has(item.id)) continue
    const replaced = mine.get(item.id)
    result.push(replaced ?? item)
    if (replaced) placed.add(item.id)
  }
  for (const item of own) {
    if (!placed.has(item.id)) {
      result.push(item)
      placed.add(item.id)
    }
  }
  return result
}

/**
 * Mends what the inherited layout changed under the version: a group's parent or a widget's group
 * that no longer exists goes (the item sits on the page), and so does each parent link of a cycle.
 */
function mend(widgets: DashWidget[], groups: DashWidgetGroup[]): { widgets: DashWidget[]; groups: DashWidgetGroup[] } {
  const ids = new Set(groups.map((group) => group.id))
  let mended: DashWidgetGroup[] = groups.map((group) => {
    if (group.parent === undefined || ids.has(group.parent)) return group
    const { parent: _parent, ...loose } = group
    return loose
  })
  const parents = new Map(mended.map((group) => [group.id, group.parent]))
  const inCycle = (id: string): boolean => {
    const seen = new Set<string>()
    for (let at = parents.get(id); at !== undefined; at = parents.get(at)) {
      if (at === id) return true
      if (seen.has(at)) return false
      seen.add(at)
    }
    return false
  }
  const cycling = new Set(mended.filter((group) => inCycle(group.id)).map((group) => group.id))
  mended = mended.map((group) => {
    if (!cycling.has(group.id)) return group
    const { parent: _parent, ...loose } = group
    return loose
  })
  const widgetsMended: DashWidget[] = widgets.map((widget) => {
    if (widget.group === undefined || ids.has(widget.group)) return widget
    const { group: _group, ...loose } = widget
    return loose
  })
  return { widgets: widgetsMended, groups: mended }
}

/** A stack without its own cell: it spans its widgets, as stacks did before they had one. */
function withoutCell(group: DashWidgetGroup): DashWidgetGroup {
  const { col: _col, row: _row, colSpan: _colSpan, rowSpan: _rowSpan, ...loose } = group
  return loose
}

/**
 * `page`'s groups, each inherited stack whose cell clashes with an item in `own` (a widget, or a
 * stack's cell: either way round) without its cell. Its widgets that still clash are left out after.
 */
function yieldCells(page: DashPage, own: ReadonlySet<string>, parents: Map<string, string | null>): DashWidgetGroup[] {
  const groups = page.groups ?? []
  const ownItems = [
    ...page.widgets.filter((widget) => own.has(widget.id)).map((widget) => ({ id: widget.id, rect: widget, stack: null, layers: stackLayers(page, widget.group ?? null, widget.id, parents) })),
    ...groups.flatMap((group) => {
      const cell = own.has(group.id) ? stackCell(group) : null
      return cell ? [{ id: group.id, rect: cell, stack: group, layers: stackLayers(page, group.parent ?? null, group.id, parents) }] : []
    }),
  ]
  return groups.map((group) => {
    const cell = own.has(group.id) ? null : stackCell(group)
    if (!cell) return group
    const layers = stackLayers(page, group.parent ?? null, group.id, parents)
    const clashes = ownItems.some(
      (item) => breaksCellOf(page, group, cell, item.rect, item.id, item.layers, parents) || (item.stack !== null && breaksCellOf(page, item.stack, item.rect, cell, group.id, layers, parents)),
    )
    return clashes ? withoutCell(group) : group
  })
}

/** One page the version changes, as it shows; with the widgets left out for not fitting. */
function applyPage(page: DashPage, changes: DashPageChanges): { page: DashPage; leftOut: DashWidget[] } {
  const removed = new Set(changes.removed ?? [])
  const ownWidgets = changes.widgets ?? []
  const ownGroups = changes.groups ?? []
  let widgets = merge(page.widgets, ownWidgets, new Set(ownGroups.map((group) => group.id)), removed)
  let groups = merge(page.groups ?? [], ownGroups, new Set(ownWidgets.map((widget) => widget.id)), removed)
  if (changes.order) {
    widgets = ordered(widgets, changes.order)
    groups = ordered(groups, changes.order)
  }
  const mended = mend(widgets, groups)

  const next: DashPage = { ...page, widgets: mended.widgets }
  if (page.groups !== undefined || mended.groups.length > 0) next.groups = mended.groups
  if (changes.name !== undefined) next.name = changes.name
  if (changes.showIn !== undefined) {
    if (changes.showIn.length > 0) next.showIn = changes.showIn
    else delete next.showIn
  }
  if (changes.jump !== undefined) {
    if (changes.jump === 'never') delete next.jump
    else next.jump = changes.jump
  }

  // The version's own items win over the cells of stacks it inherits. Then stacks claim their own
  // cells and the version's own widgets theirs, before what it inherits; a widget in the way is left out.
  const own = new Set(ownWidgets.map((widget) => widget.id))
  const parents = groupParents(next)
  if (next.groups) next.groups = yieldCells(next, new Set([...own, ...ownGroups.map((group) => group.id)]), parents)
  const kept: Array<{ widget: DashWidget; layers: Map<string, string> }> = []
  const leftOut: DashWidget[] = []
  for (const widget of [...next.widgets.filter((item) => own.has(item.id)), ...next.widgets.filter((item) => !own.has(item.id))]) {
    const layers = stackLayers(next, widget.group ?? null, widget.id, parents)
    if (kept.some((other) => rectsMeet(other.widget, widget) && !mayOverlap(layers, other.layers)) || breaksStackCell(next, widget, widget.id, layers, parents)) leftOut.push(widget)
    else kept.push({ widget, layers })
  }
  if (leftOut.length > 0) next.widgets = next.widgets.filter((widget) => !leftOut.includes(widget))
  return { page: next, leftOut }
}

/** `base` with a version's `changes` applied, and what doesn't fit, per page. */
export function applyChanges(base: DashContent, changes: DashVariantChanges): { content: DashContent; conflicts: DashConflict[] } {
  const conflicts: DashConflict[] = []
  const removedPages = new Set(changes.removedPages ?? [])
  const added = changes.addedPages ?? []
  const addedIds = new Set(added.map((page) => page.id))
  const changed = (page: DashPage): DashPage => {
    const pageChanges = changes.pages?.[page.id]
    if (!pageChanges) return page
    const applied = applyPage(page, pageChanges)
    conflicts.push(...applied.leftOut.map((widget) => ({ pageId: page.id, widget })))
    return applied.page
  }

  let pages = [...base.pages.filter((page) => !removedPages.has(page.id) && !addedIds.has(page.id)).map(changed), ...added]
  if (changes.pageOrder) pages = ordered(pages, changes.pageOrder)

  const inheritedIdle = base.idlePage ?? null
  const idlePage = changes.idlePage ?? (inheritedIdle === null || removedPages.has(inheritedIdle.id) ? null : changed(inheritedIdle))
  return {
    content: {
      pages,
      idlePage,
      lapReview: changes.lapReview === undefined ? base.lapReview : (changes.lapReview ?? undefined),
      pitLimiter: changes.pitLimiter === undefined ? base.pitLimiter : (changes.pitLimiter ?? undefined),
    },
    conflicts,
  }
}

const itemIds = (page: DashPage): string[] => [...page.widgets.map((widget) => widget.id), ...(page.groups ?? []).map((group) => group.id)]

/** Whether `items`, kept to the ids both share, run in the same order as `wanted`. */
function sameOrder(items: readonly string[], wanted: readonly string[]): boolean {
  const both = new Set(items.filter((id) => wanted.includes(id)))
  const a = items.filter((id) => both.has(id))
  const b = wanted.filter((id) => both.has(id))
  return a.every((id, at) => b[at] === id)
}

/** What `shown` changes of `inherited`, one page; `leftOut` ids are no removals. */
function diffPage(inherited: DashPage, shown: DashPage, leftOut: ReadonlySet<string>): DashPageChanges {
  const changes: DashPageChanges = {}
  const shownIds = new Set(itemIds(shown))
  const removed = itemIds(inherited).filter((id) => !shownIds.has(id) && !leftOut.has(id))
  if (removed.length > 0) changes.removed = removed
  const widgets = shown.widgets.filter((widget) => {
    const was = inherited.widgets.find((item) => item.id === widget.id)
    return !was || !sameValue(was, widget)
  })
  if (widgets.length > 0) changes.widgets = widgets
  const groups = (shown.groups ?? []).filter((group) => {
    const was = (inherited.groups ?? []).find((item) => item.id === group.id)
    // Without its cell it is as `yieldCells` showed it, no change of the version's.
    return !was || !(sameValue(was, group) || sameValue(withoutCell(was), group))
  })
  if (groups.length > 0) changes.groups = groups

  const applied = applyPage(inherited, changes).page
  if (!sameOrder(shown.widgets.map((widget) => widget.id), applied.widgets.map((widget) => widget.id)) || !sameOrder((shown.groups ?? []).map((group) => group.id), (applied.groups ?? []).map((group) => group.id))) {
    changes.order = itemIds(shown)
  }

  if (shown.name !== inherited.name) changes.name = shown.name
  if (!sameValue(inherited.showIn ?? [], shown.showIn ?? [])) changes.showIn = shown.showIn ?? []
  if ((inherited.jump ?? 'never') !== (shown.jump ?? 'never')) changes.jump = shown.jump ?? 'never'
  return changes
}

/** Whether a page's changes change nothing. */
const emptyPage = (changes: DashPageChanges): boolean => Object.values(changes).every((value) => value === undefined)

/**
 * The changes that make `inherited` show as `shown`: only what differs. `leftOut` names, per page,
 * the ids the version left out for not fitting, which `shown` lacks without the driver removing them.
 */
export function diffChanges(inherited: DashContent, shown: DashContent, leftOut: LeftOut = new Map()): DashVariantChanges {
  const changes: DashVariantChanges = {}
  const shownIds = new Set(shown.pages.map((page) => page.id))
  const inheritedPages = new Map(inherited.pages.map((page) => [page.id, page]))
  const removedPages = inherited.pages.filter((page) => !shownIds.has(page.id)).map((page) => page.id)
  const addedPages = shown.pages.filter((page) => !inheritedPages.has(page.id))
  const pages: Record<string, DashPageChanges> = {}
  for (const page of shown.pages) {
    const was = inheritedPages.get(page.id)
    const pageChanges = was ? diffPage(was, page, leftOut.get(page.id) ?? NONE) : null
    if (pageChanges && !emptyPage(pageChanges)) pages[page.id] = pageChanges
  }

  const inheritedIdle = inherited.idlePage ?? null
  const shownIdle = shown.idlePage ?? null
  if (inheritedIdle && !shownIdle) removedPages.push(inheritedIdle.id)
  if (shownIdle && (!inheritedIdle || inheritedIdle.id !== shownIdle.id)) changes.idlePage = shownIdle
  else if (shownIdle && inheritedIdle) {
    const idleChanges = diffPage(inheritedIdle, shownIdle, leftOut.get(shownIdle.id) ?? NONE)
    if (!emptyPage(idleChanges)) pages[shownIdle.id] = idleChanges
  }

  if (Object.keys(pages).length > 0) changes.pages = pages
  if (addedPages.length > 0) changes.addedPages = addedPages
  if (removedPages.length > 0) changes.removedPages = removedPages
  const expected = [...inherited.pages.filter((page) => shownIds.has(page.id)), ...addedPages].map((page) => page.id)
  if (!sameOrder(shown.pages.map((page) => page.id), expected)) changes.pageOrder = shown.pages.map((page) => page.id)
  if (!sameValue(inherited.lapReview, shown.lapReview)) changes.lapReview = shown.lapReview ?? null
  if (!sameValue(inherited.pitLimiter, shown.pitLimiter)) changes.pitLimiter = shown.pitLimiter ?? null
  return changes
}

/** Whether a version changes nothing. */
export const isEmptyChanges = (changes: DashVariantChanges): boolean => Object.values(changes).every((value) => value === undefined)

/**
 * How many changes a version makes, as the title bar counts them: each removed, changed or added
 * item, each changed page setting and item order, and each added or removed page, page order,
 * idle page, lap review and pit limiter of its own.
 */
export function changeCount(changes: DashVariantChanges): number {
  const pageCount = Object.values(changes.pages ?? {}).reduce(
    (sum, page) =>
      sum +
      (page.removed?.length ?? 0) +
      (page.widgets?.length ?? 0) +
      (page.groups?.length ?? 0) +
      [page.order, page.name, page.showIn, page.jump].filter((value) => value !== undefined).length,
    0,
  )
  const rest = [changes.pageOrder, changes.idlePage, changes.lapReview, changes.pitLimiter].filter((value) => value !== undefined).length
  return pageCount + (changes.addedPages?.length ?? 0) + (changes.removedPages?.length ?? 0) + rest
}
