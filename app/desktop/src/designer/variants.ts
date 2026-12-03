import type { DashLayout, DashPage, DashPageChanges, DashVariant, DashVariantChanges, DashVariantScope, DashWidget } from '@sprint/dashboard'
import { withIdsInUse } from '../views/DashesDomain'
import type { DashScope } from './dashScope'
import { applyChanges, contentOf, diffChanges, isEmptyChanges, sameValue, withContent, type DashConflict, type DashContent } from './variantChanges'

/**
 * A dash's versions per scope (host `DashVariants`), as the designer edits them. A version keeps
 * only what it changes of what its scope inherits (variantChanges.ts): the scope shows the dash
 * with every version that applies to it laid on, least specific first, so a car's version sits on
 * its class's, which sits on the dash, and a later change to the dash shows up in all of them.
 * Nothing picked is the dash itself. The first edit in a scope with no version of its own makes
 * one there (`editAt`), so picking a scope alone changes nothing, and a version left with no
 * changes goes. A version is part of its dash, never a dash of its own. Pure: no I/O.
 */

const LEVELS = ['device', 'game', 'carClass', 'car'] as const

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The designer's scope as a variant's: only its picked levels. */
export function variantScopeOf(scope: DashScope): DashVariantScope {
  const variantScope: DashVariantScope = {}
  for (const level of LEVELS) {
    const value = scope[level]
    if (value !== null) variantScope[level] = value
  }
  return variantScope
}

/** A variant's scope as the designer's. */
export const scopeOfVariant = (scope: DashVariantScope): DashScope => ({ device: scope.device ?? null, game: scope.game ?? null, carClass: scope.carClass ?? null, car: scope.car ?? null })

/** Whether a scope is the dash itself: nothing picked at any level. */
export const isDashItself = (scope: DashScope): boolean => LEVELS.every((level) => scope[level] === null)

const sameScope = (a: DashVariantScope, b: DashVariantScope): boolean =>
  LEVELS.every((level) => {
    const left = a[level]
    const right = b[level]
    return left === undefined || right === undefined ? left === right : same(left, right)
  })

// Mirrors the host's ranking: a car before its class before its game; at the same level, one for a device first, then the one naming more levels.
function rank(scope: DashVariantScope): number {
  const level = scope.car !== undefined ? 3 : scope.carClass !== undefined ? 2 : scope.game !== undefined ? 1 : 0
  const named = [scope.game, scope.carClass, scope.car].filter((value) => value !== undefined).length
  return level * 100 + (scope.device !== undefined ? 10 : 0) + named + 1
}

/** Whether a variant applies to the scope: the scope picked every level it names. */
const appliesTo = (variant: DashVariant, scope: DashScope): boolean =>
  LEVELS.every((level) => {
    const wanted = variant.scope[level]
    const picked = scope[level]
    return wanted === undefined || (picked !== null && same(wanted, picked))
  })

/** The variants a scope shows, least specific first (the host's order: by rank, then as listed). */
const chain = (dash: DashLayout, scope: DashScope): DashVariant[] =>
  (dash.variants ?? [])
    .map((variant, index) => ({ variant, index }))
    .filter(({ variant }) => appliesTo(variant, scope))
    .sort((a, b) => rank(a.variant.scope) - rank(b.variant.scope) || a.index - b.index)
    .map(({ variant }) => variant)

/** The scope's own variant: the one for exactly its levels. */
export function ownVariant(dash: DashLayout, scope: DashScope): DashVariant | null {
  const wanted = variantScopeOf(scope)
  return (dash.variants ?? []).find((variant) => sameScope(variant.scope, wanted)) ?? null
}

/** The most specific variant the scope shows (its own when it has one); null is the dash itself. */
export function shownVariant(dash: DashLayout, scope: DashScope): DashVariant | null {
  return chain(dash, scope).at(-1) ?? null
}

/** What a scope shows and where it comes from. */
export type ScopeView = {
  /** What the scope shows without its own version: the dash with the broader versions laid on. */
  inherited: DashContent
  /** What it shows. */
  shown: DashContent
  /** Its own version, when it has one. */
  own: DashVariant | null
  /** The inherited widgets its own version leaves no room for. */
  conflicts: DashConflict[]
}

/** What the scope shows, laid on version by version, and what its own version changes. */
export function scopeView(dash: DashLayout, scope: DashScope): ScopeView {
  const own = isDashItself(scope) ? null : ownVariant(dash, scope)
  let inherited = contentOf(dash)
  for (const variant of chain(dash, scope)) {
    if (variant !== own) inherited = applyChanges(inherited, variant.changes).content
  }
  if (!own) return { inherited, shown: inherited, own, conflicts: [] }
  const { content, conflicts } = applyChanges(inherited, own.changes)
  return { inherited, shown: content, own, conflicts }
}

/** The dash as the scope shows it: its name, category, screen, alerts, theme and variants stay. */
export const shownLayout = (dash: DashLayout, scope: DashScope): DashLayout => (isDashItself(scope) ? dash : withContent(dash, scopeView(dash, scope).shown))

/** Every page id and, per page, every widget and group id the dash and its versions use. */
function idsInUse(dash: DashLayout): { items: (pageId: string, id: string) => boolean; pages: (id: string) => boolean } {
  const items = new Map<string, Set<string>>()
  const pages = new Set<string>()
  const note = (page: DashPage): void => {
    pages.add(page.id)
    const ids = items.get(page.id) ?? new Set<string>()
    for (const widget of page.widgets) ids.add(widget.id)
    for (const group of page.groups ?? []) ids.add(group.id)
    items.set(page.id, ids)
  }
  for (const page of dash.idlePage ? [dash.idlePage, ...dash.pages] : dash.pages) note(page)
  for (const { changes } of dash.variants ?? []) {
    for (const page of [...(changes.addedPages ?? []), ...(changes.idlePage ? [changes.idlePage] : [])]) note(page)
    for (const id of changes.removedPages ?? []) pages.add(id)
    for (const [pageId, page] of Object.entries(changes.pages ?? {})) {
      pages.add(pageId)
      const ids = items.get(pageId) ?? new Set<string>()
      for (const id of [...(page.removed ?? []), ...(page.widgets ?? []).map((widget) => widget.id), ...(page.groups ?? []).map((group) => group.id)]) ids.add(id)
      items.set(pageId, ids)
    }
  }
  return { items: (pageId, id) => items.get(pageId)?.has(id) ?? false, pages: (id) => pages.has(id) }
}

/** `dash` with the scope's own variant holding `changes`: made when it had none, gone when they are empty. */
function withChanges(dash: DashLayout, scope: DashScope, changes: DashVariantChanges): DashLayout {
  const own = ownVariant(dash, scope)
  const { variants: _variants, ...rest } = dash
  const others = (dash.variants ?? []).filter((variant) => variant !== own)
  if (isEmptyChanges(changes)) return others.length > 0 ? { ...rest, variants: others } : rest
  const variant: DashVariant = { scope: variantScopeOf(scope), changes }
  return { ...rest, variants: own ? (dash.variants ?? []).map((candidate) => (candidate === own ? variant : candidate)) : [...others, variant] }
}

/** Per page, the ids of the conflicts: left out, so their absence after an edit is no removal. */
const leftOutOf = (conflicts: readonly DashConflict[]): Map<string, Set<string>> => {
  const leftOut = new Map<string, Set<string>>()
  for (const { pageId, widget } of conflicts) leftOut.set(pageId, (leftOut.get(pageId) ?? new Set()).add(widget.id))
  return leftOut
}

/**
 * Applies an edit to what the scope shows. With nothing picked it edits the dash itself. In a
 * scope, the scope's own version becomes the difference between what it inherits and the edited
 * layout (made now when it had none; gone when nothing differs); what the edit changed of the dash
 * as a whole (its name, say) goes to the dash. A widget left out for not fitting was never shown,
 * so the edit does not remove it. A new widget, group or page takes an id no page of the dash or
 * its versions uses. Null when `mutate` refused it.
 */
export function editAt(dash: DashLayout, scope: DashScope, mutate: (layout: DashLayout) => DashLayout | null): DashLayout | null {
  const inUse = idsInUse(dash)
  if (isDashItself(scope)) return withIdsInUse(inUse, () => mutate(dash))
  const view = scopeView(dash, scope)
  const next = withIdsInUse(inUse, () => mutate(withContent(dash, view.shown)))
  if (next === null) return null
  const whole = withContent({ ...next, variants: dash.variants }, contentOf(dash))
  if (!whole.variants) delete whole.variants
  return withChanges(whole, scope, diffChanges(view.inherited, contentOf(next), leftOutOf(view.conflicts)))
}

/** The dash without the scope's own variant: the scope shows what it inherits again. */
export function dropVariant(dash: DashLayout, scope: DashScope): DashLayout {
  return ownVariant(dash, scope) ? withChanges(dash, scope, {}) : dash
}

/** A page's changes without empty lists (an empty `showIn` is a change: every session). */
function tidy(page: DashPageChanges): DashPageChanges {
  const { removed, widgets, groups, ...rest } = page
  return { ...rest, ...(removed?.length ? { removed } : {}), ...(widgets?.length ? { widgets } : {}), ...(groups?.length ? { groups } : {}) }
}

/** `dash` with the scope's own changes to page `pageId` edited by `edit`; unchanged when it has none. */
function editOwnPage(dash: DashLayout, scope: DashScope, pageId: string, edit: (page: DashPageChanges) => DashPageChanges): DashLayout {
  const own = ownVariant(dash, scope)
  if (!own) return dash
  const pages = { ...(own.changes.pages ?? {}) }
  const page = tidy(edit(pages[pageId] ?? {}))
  if (Object.values(page).every((value) => value === undefined)) delete pages[pageId]
  else pages[pageId] = page
  const { pages: _pages, ...rest } = own.changes
  return withChanges(dash, scope, Object.keys(pages).length > 0 ? { ...rest, pages } : rest)
}

/** "Leave out": an inherited widget that doesn't fit is removed in the scope's version, so it shows as removed. */
export const leaveOut = (dash: DashLayout, scope: DashScope, pageId: string, id: string): DashLayout =>
  editOwnPage(dash, scope, pageId, (page) => ({ ...page, removed: [...(page.removed ?? []).filter((removed) => removed !== id), id] }))

/** "Bring back": a removed inherited item shows in the scope again. */
export const bringBack = (dash: DashLayout, scope: DashScope, pageId: string, id: string): DashLayout =>
  editOwnPage(dash, scope, pageId, (page) => ({ ...page, removed: (page.removed ?? []).filter((removed) => removed !== id) }))

/** "Back to …": the scope's change to an item goes, so it shows as inherited again. */
export const backToInherited = (dash: DashLayout, scope: DashScope, pageId: string, id: string): DashLayout =>
  editOwnPage(dash, scope, pageId, (page) => ({
    ...page,
    widgets: (page.widgets ?? []).filter((widget) => widget.id !== id),
    groups: (page.groups ?? []).filter((group) => group.id !== id),
  }))

/** How an item on a page the scope inherits stands in its own version. */
export type ItemChange = 'changed' | 'added' | 'removed'

/** Per id, how the scope's own version treats the items of page `pageId`; empty without a version. */
export function itemChanges(view: ScopeView, pageId: string): ReadonlyMap<string, ItemChange> {
  const page = view.own?.changes.pages?.[pageId]
  const result = new Map<string, ItemChange>()
  if (!page) return result
  const inherited = [...view.inherited.pages, ...(view.inherited.idlePage ? [view.inherited.idlePage] : [])].find((candidate) => candidate.id === pageId)
  const had = new Set(inherited ? [...inherited.widgets.map((widget) => widget.id), ...(inherited.groups ?? []).map((group) => group.id)] : [])
  for (const id of page.removed ?? []) if (had.has(id)) result.set(id, 'removed')
  for (const item of [...(page.widgets ?? []), ...(page.groups ?? [])]) result.set(item.id, had.has(item.id) ? 'changed' : 'added')
  return result
}

/** The inherited widgets of page `pageId` the scope's own version removed, where they sat. */
export function removedWidgets(view: ScopeView, pageId: string): DashWidget[] {
  const removed = new Set(view.own?.changes.pages?.[pageId]?.removed ?? [])
  const inherited = [...view.inherited.pages, ...(view.inherited.idlePage ? [view.inherited.idlePage] : [])].find((candidate) => candidate.id === pageId)
  return (inherited?.widgets ?? []).filter((widget) => removed.has(widget.id))
}

const contentKey = (layout: DashLayout): string => JSON.stringify(contentOf(layout))

/**
 * The one scope an undo or redo changed, so the designer can show it: a variant's own scope when
 * only that variant differs, the dash itself when only its own content does. Null when nothing
 * or several did.
 */
export function changedScope(before: DashLayout, after: DashLayout): DashScope | null {
  const own = (dash: DashLayout, scope: DashVariantScope): DashVariant | undefined => (dash.variants ?? []).find((variant) => sameScope(variant.scope, scope))
  const scopes = [...(before.variants ?? []), ...(after.variants ?? [])].map((variant) => variant.scope)
  const changed = scopes.filter((scope, index) => scopes.findIndex((other) => sameScope(other, scope)) === index).filter((scope) => {
    const was = own(before, scope)
    const is = own(after, scope)
    return !was || !is || !sameValue(was.changes, is.changes)
  })
  const itself = contentKey(before) !== contentKey(after)
  if (itself && changed.length === 0) return { device: null, game: null, carClass: null, car: null }
  if (!itself && changed.length === 1) return scopeOfVariant(changed[0])
  return null
}

/** Whether `scope` shows the same before and after a change. */
export const looksSame = (before: DashLayout, after: DashLayout, scope: DashScope): boolean => sameValue(contentOf(shownLayout(before, scope)), contentOf(shownLayout(after, scope)))
