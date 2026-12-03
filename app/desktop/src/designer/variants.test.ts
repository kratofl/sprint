import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { DashLayout, DashPage, DashWidget } from '@sprint/dashboard'
import type { DashScope } from './dashScope'
import { diffChanges, sameValue } from './variantChanges'
import { backToInherited, bringBack, changedScope, dropVariant, editAt, itemChanges, leaveOut, ownVariant, scopeOfVariant, scopeView, shownLayout, shownVariant } from './variants'

const page = (name: string): DashPage => ({ id: 'p', name, widgets: [] })
const dash: DashLayout = { id: 'd', name: 'Race', mode: 'basic', gridCols: 10, gridRows: 9, alerts: [], pages: [page('Base')] }
const scope = (levels: Partial<DashScope>): DashScope => ({ device: null, game: null, carClass: null, car: null, ...levels })
const rename = (name: string) => (layout: DashLayout): DashLayout => ({ ...layout, pages: [{ ...layout.pages[0], name }] })

const LMU = scope({ game: 'LeMansUltimate' })
const HYPERCAR = scope({ game: 'LeMansUltimate', carClass: 'Hypercar' })
const BMW = scope({ game: 'LeMansUltimate', carClass: 'Hypercar', car: 'Hypercar BMW' })

const widget = (id: string, type: string, col: number, row: number, colSpan = 2, rowSpan = 2): DashWidget => ({ id, type, col, row, colSpan, rowSpan })
/** A one-page dash on the fixed grid with TC, ABS and a fuel bar in its top row. */
const race: DashLayout = {
  id: 'race',
  name: 'Race',
  mode: 'basic',
  gridCols: 12,
  gridRows: 9,
  alerts: [],
  pages: [{ id: 'driving', name: 'Driving', widgets: [widget('tc', 'tc', 0, 0), widget('abs', 'abs', 2, 0), widget('fuel', 'fuel_bar', 4, 0)], groups: [] }],
}
const onPage = (layout: DashLayout, edit: (widgets: DashWidget[]) => DashWidget[]): DashLayout => ({ ...layout, pages: [{ ...layout.pages[0], widgets: edit(layout.pages[0].widgets) }] })
const ids = (layout: DashLayout): string[] => layout.pages[0].widgets.map((item) => item.id)

test('the first change in a scope makes its version; the dash and the other scopes keep theirs', () => {
  const edited = editAt(dash, HYPERCAR, rename('Hypercar'))
  assert.ok(edited)
  assert.equal(edited.pages[0].name, 'Base')
  assert.equal(edited.variants?.length, 1)
  assert.equal(shownLayout(edited, HYPERCAR).pages[0].name, 'Hypercar')
  assert.equal(shownLayout(edited, BMW).pages[0].name, 'Hypercar', 'a narrower scope inherits it')
  assert.equal(shownLayout(edited, LMU).pages[0].name, 'Base')

  const again = editAt(edited, HYPERCAR, rename('Hypercar 2'))
  assert.equal(again?.variants?.length, 1, 'a second change edits the same version')
  assert.equal(again && shownLayout(again, HYPERCAR).pages[0].name, 'Hypercar 2')
})

test('with nothing picked the dash itself changes, and a change to the dash as a whole makes no version', () => {
  assert.equal(editAt(dash, scope({}), rename('All'))?.pages[0].name, 'All')
  assert.equal(editAt(dash, scope({}), rename('All'))?.variants, undefined)

  const renamed = editAt(dash, HYPERCAR, (layout) => ({ ...layout, name: 'Sprint race' }))
  assert.equal(renamed?.name, 'Sprint race')
  assert.equal(renamed?.variants, undefined)
})

test('the most specific version wins, one for a device before one for every device at the same level', () => {
  const both = editAt(editAt(dash, HYPERCAR, rename('Class')) ?? dash, { ...HYPERCAR, device: 'wheel' }, rename('Wheel class')) ?? dash
  assert.equal(shownLayout(both, { ...BMW, device: 'wheel' }).pages[0].name, 'Wheel class')
  assert.equal(shownLayout(both, { ...BMW, device: 'box' }).pages[0].name, 'Class')
  assert.equal(shownVariant(both, scope({ carClass: 'Hypercar' })), null, 'a version naming the game needs it picked')
})

test('dropping a version shows what the scope inherits again', () => {
  const edited = editAt(dash, HYPERCAR, rename('Hypercar')) ?? dash
  const dropped = dropVariant(edited, HYPERCAR)
  assert.equal(dropped.variants, undefined)
  assert.equal(shownLayout(dropped, HYPERCAR).pages[0].name, 'Base')
  assert.equal(dropVariant(edited, BMW), edited, 'a scope with no version of its own has nothing to drop')
})

test('an undo names the one scope it changed, so the designer can show it', () => {
  const edited = editAt(dash, HYPERCAR, rename('Hypercar')) ?? dash
  assert.deepEqual(changedScope(edited, dash), HYPERCAR)
  assert.deepEqual(changedScope(dash, editAt(dash, scope({}), rename('All')) ?? dash), scope({}))
  assert.equal(changedScope(dash, dash), null)
})

test('a version keeps only what it changes, and a later change to the dash shows up in it', () => {
  const hypercar = editAt(race, HYPERCAR, (layout) =>
    onPage(layout, (widgets) => widgets.filter((item) => item.id !== 'abs').map((item) => (item.id === 'fuel' ? { ...item, type: 'battery_bar' } : item))),
  )
  assert.ok(hypercar)
  assert.deepEqual(ownVariant(hypercar, HYPERCAR)?.changes, { pages: { driving: { removed: ['abs'], widgets: [{ ...widget('fuel', 'fuel_bar', 4, 0), type: 'battery_bar' }] } } })

  // A position widget added to the dash itself reaches the version too.
  const grown = editAt(hypercar, scope({}), (layout) => onPage(layout, (widgets) => [...widgets, widget('position', 'position', 8, 0)])) ?? hypercar
  assert.deepEqual(ids(shownLayout(grown, HYPERCAR)), ['tc', 'fuel', 'position'])
  assert.deepEqual(new Map(itemChanges(scopeView(grown, HYPERCAR), 'driving')), new Map([['abs', 'removed'], ['fuel', 'changed']]))
})

test("a widget from the dash that doesn't fit the version is left out, listed, and never taken as removed", () => {
  // The version widens its fuel bar into the cells a new spotter on the dash then wants.
  const wide = editAt(race, HYPERCAR, (layout) => onPage(layout, (widgets) => widgets.map((item) => (item.id === 'fuel' ? { ...item, colSpan: 4 } : item)))) ?? race
  const crowded = editAt(wide, scope({}), (layout) => onPage(layout, (widgets) => [...widgets, widget('spotter', 'spotter_bar', 6, 0)])) ?? wide
  const view = scopeView(crowded, HYPERCAR)
  assert.deepEqual(view.conflicts.map((conflict) => conflict.widget.id), ['spotter'])
  assert.ok(!ids(shownLayout(crowded, HYPERCAR)).includes('spotter'), 'the wheel does not draw it')
  assert.ok(ids(shownLayout(crowded, scope({}))).includes('spotter'), 'the dash keeps it')

  // An unrelated edit in the version does not record the left-out spotter as removed.
  const renamed = editAt(crowded, HYPERCAR, rename('Hypercar')) ?? crowded
  assert.equal(ownVariant(renamed, HYPERCAR)?.changes.pages?.driving.removed, undefined)

  // Leave out turns it into a removal of the version's; Bring back makes it a conflict again.
  const left = leaveOut(crowded, HYPERCAR, 'driving', 'spotter')
  assert.deepEqual(ownVariant(left, HYPERCAR)?.changes.pages?.driving.removed, ['spotter'])
  assert.deepEqual(scopeView(left, HYPERCAR).conflicts, [])
  assert.deepEqual(scopeView(bringBack(left, HYPERCAR, 'driving', 'spotter'), HYPERCAR).conflicts.map((conflict) => conflict.widget.id), ['spotter'])

  // Back to the dash drops the version's wider fuel bar, so the spotter fits again and the version goes.
  const back = backToInherited(crowded, HYPERCAR, 'driving', 'fuel')
  assert.equal(ownVariant(back, HYPERCAR), null)
  assert.deepEqual(ids(shownLayout(back, HYPERCAR)), ['tc', 'abs', 'fuel', 'spotter'])
})

// The same fixture DashVariantTests reads, so the designer and the host lay versions on alike.
type Fixture = {
  dash: DashLayout
  shows: Array<Record<'device' | 'game' | 'carClass' | 'car', string> & { pages: DashPage[]; idlePage: DashPage }>
  conflicts: Array<{ variant: number; pageId: string; ids: string[] }>
}
const fixture: Fixture = JSON.parse(readFileSync(new URL('../../../Sprint.Desktop.Tests/Fixtures/dash-variant-changes.json', import.meta.url), 'utf8'))

test('the shared fixture shows exactly what the host shows', () => {
  for (const expected of fixture.shows) {
    const shown = shownLayout(fixture.dash, scope({ device: expected.device, game: expected.game, carClass: expected.carClass, car: expected.car }))
    assert.ok(sameValue(shown.pages, expected.pages), JSON.stringify(shown.pages))
    assert.ok(sameValue(shown.idlePage, expected.idlePage), JSON.stringify(shown.idlePage))
  }
  for (const expected of fixture.conflicts) {
    const variant = (fixture.dash.variants ?? [])[expected.variant]
    const view = scopeView(fixture.dash, scopeOfVariant(variant.scope))
    assert.deepEqual(view.conflicts.filter((conflict) => conflict.pageId === expected.pageId).map((conflict) => conflict.widget.id), expected.ids)
    const leftOut = new Map([[expected.pageId, new Set(expected.ids)]])
    assert.ok(sameValue(diffChanges(view.inherited, view.shown, leftOut), variant.changes), 'each version stores exactly its difference')
  }
})
