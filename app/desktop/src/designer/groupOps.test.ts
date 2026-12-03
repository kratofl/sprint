import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawnWidgets, pageTree, type DashLayout, type DashPage, type DashWidget, type DashWidgetGroup } from '@sprint/dashboard'
import {
  addLayer,
  addTarget,
  addToStack,
  arrangedLayers,
  clickTarget,
  deleteNodes,
  duplicateNodes,
  groupNodes,
  moveNode,
  putInLayer,
  setGroupMode,
  setNodeRect,
  hiddenWidgets,
  shownStacks,
  stackAtCell,
  stackOnto,
  takeOutOfGroup,
  translateNodes,
  ungroup,
} from './groupOps'

const widget = (id: string, col: number, row: number, group?: string): DashWidget => ({ id, type: 'text', col, row, colSpan: 2, rowSpan: 2, ...(group ? { group } : {}) })

// The mockup's page in small: a top bar group, a loose widget, and a stack whose two layers
// (Timing, Tyres) sit on the same cells.
const groups: DashWidgetGroup[] = [
  { id: 'top', name: 'Top bar', mode: 'together' },
  { id: 'right', name: 'Right column', mode: 'oneAtATime', shownFirst: 'timing' },
  { id: 'timing', name: 'Timing', mode: 'together', parent: 'right' },
  { id: 'tyres', name: 'Tyres', mode: 'together', parent: 'right' },
]
const page: DashPage = {
  id: 'p',
  name: 'Driving',
  widgets: [widget('tc', 0, 0, 'top'), widget('abs', 2, 0, 'top'), widget('delta', 0, 4), widget('sectors', 10, 4, 'timing'), widget('temps', 10, 4, 'tyres')],
  groups,
}
const dash: DashLayout = { id: 'd', name: 'Dash', mode: 'basic', gridCols: 20, gridRows: 12, pages: [page], alerts: [] }

const pageOf = (layout: DashLayout | null | undefined): DashPage => {
  const found = layout?.pages[0]
  assert.ok(found, 'the edit was refused')
  return found
}
const groupOf = (layout: DashLayout | null | undefined, id: string): DashWidgetGroup | undefined => pageOf(layout).groups?.find((item) => item.id === id)

test('grouping puts the selection in a new group where its first item was, and ungrouping undoes it', () => {
  const grouped = groupNodes(dash, 'p', ['delta', 'top'])
  assert.ok(grouped)
  const tree = pageTree(pageOf(grouped.layout))
  assert.equal(tree[0]?.id, grouped.groupId)
  assert.deepEqual(tree[0]?.kind === 'group' ? tree[0].children.map((child) => child.id) : [], ['top', 'delta'])

  const back = ungroup(grouped.layout, 'p', grouped.groupId)
  assert.deepEqual(pageTree(pageOf(back)).map((node) => node.id), ['top', 'delta', 'right'])
})

test('edits that would leave layers of a stack overlapping are refused', () => {
  assert.equal(ungroup(dash, 'p', 'right'), null, 'its layers would share cells on the page')
  assert.equal(setGroupMode(dash, 'p', 'right', 'together'), null)
  assert.equal(moveNode(dash, 'p', 'tyres', null, null), null, 'a layer taken out of its stack')
  assert.equal(groupNodes(dash, 'p', ['timing', 'tyres']), null, 'two layers merged into one')
  assert.equal(moveNode(dash, 'p', 'right', 'timing', null), null, 'a group inside itself')
  // Moving a widget into a group is fine.
  assert.equal(pageOf(moveNode(dash, 'p', 'delta', 'top', null)).widgets.find((item) => item.id === 'delta')?.group, 'top')
})

test('a stack moves with all its layers, and a resized group scales its widgets', () => {
  const moved = pageOf(translateNodes(dash, 'p', ['right'], -2, 1))
  assert.deepEqual(
    moved.widgets.filter((item) => item.group === 'timing' || item.group === 'tyres').map((item) => [item.col, item.row]),
    [[8, 5], [8, 5]],
  )
  assert.equal(translateNodes(dash, 'p', ['top'], 0, 4), null, 'onto the delta widget')

  const scaled = pageOf(setNodeRect(dash, 'p', 'top', { col: 0, row: 0, colSpan: 8, rowSpan: 2 }))
  assert.deepEqual(scaled.widgets.filter((item) => item.group === 'top').map((item) => [item.col, item.colSpan]), [[0, 4], [4, 4]])
})

test('a copy gets fresh ids, keeps which layer its stack shows, and lands in free space', () => {
  const copied = duplicateNodes(dash, 'p', ['right'])
  assert.ok(copied)
  const [copyId] = copied.ids
  assert.ok(copyId && copyId !== 'right')
  const copy = groupOf(copied.layout, copyId)
  assert.equal(copy?.mode, 'oneAtATime')
  assert.equal(groupOf(copied.layout, copy?.shownFirst ?? '')?.name, 'Timing 2')
  assert.equal(pageOf(copied.layout).widgets.length, 7)
})

test('deleting a group deletes everything in it and its stack forgets it as shown first', () => {
  const after = deleteNodes(dash, 'p', ['timing'])
  assert.deepEqual(pageOf(after).widgets.map((item) => item.id), ['tc', 'abs', 'delta', 'temps'])
  assert.equal(groupOf(after, 'right')?.shownFirst, undefined)
  assert.deepEqual(drawnWidgets(pageOf(after)).map((item) => item.id), ['tc', 'abs', 'delta', 'temps'])
})

test('a click selects the outermost group, then the next level down once inside it', () => {
  const tree = pageTree(page)
  assert.equal(clickTarget(tree, 'tc', []), 'top')
  assert.equal(clickTarget(tree, 'abs', ['tc']), 'abs')
  assert.equal(clickTarget(tree, 'sectors', ['right']), 'right', 'a selected group stays selected, so it can be dragged')
  assert.equal(clickTarget(tree, 'sectors', ['tyres']), 'timing')
  assert.equal(clickTarget(tree, 'delta', ['tc']), 'delta')
})

test('the designer arranges the layer holding the selection, else the picked one; new widgets go to its stack', () => {
  const tree = pageTree(page)
  assert.equal(arrangedLayers(tree, [], new Map()).get('right'), 'timing')
  assert.equal(arrangedLayers(tree, [], new Map([['right', 'tyres']])).get('right'), 'tyres')
  assert.equal(arrangedLayers(tree, ['temps'], new Map([['right', 'timing']])).get('right'), 'tyres')

  const shown = arrangedLayers(tree, ['right'], new Map([['right', 'tyres']]))
  for (const selected of ['right', 'tyres', 'temps']) {
    const target = addTarget(tree, [selected], shown)
    assert.deepEqual(target.kind === 'stack' ? [target.stack.id, target.layer?.id] : target, ['right', 'tyres'], selected)
  }
  assert.deepEqual(addTarget(tree, ['abs'], shown), { kind: 'group', target: { group: 'top', within: { col: 0, row: 0, colSpan: 4, rowSpan: 2 } } })
  assert.deepEqual(addTarget(tree, [], shown), { kind: 'group', target: { group: null } })
})

const CELL = { col: 10, row: 4, colSpan: 2, rowSpan: 2 }
const rectOf = (item: DashWidget | undefined): unknown => item && { col: item.col, row: item.row, colSpan: item.colSpan, rowSpan: item.rowSpan }

test('a widget added to a stack fills its empty layer, else becomes a new layer, in the stack cell', () => {
  const withEmpty = addLayer(dash, 'p', 'right')
  assert.ok(withEmpty)
  const filled = addToStack(withEmpty.layout, 'p', 'right', withEmpty.layerId, 'speed')
  assert.ok(filled)
  assert.equal(filled.widget.group, withEmpty.layerId)
  assert.deepEqual(rectOf(pageOf(filled.layout).widgets.find((item) => item.id === filled.widget.id)), CELL)

  const layered = addToStack(dash, 'p', 'right', 'tyres', 'speed')
  assert.ok(layered)
  const stack = pageTree(pageOf(layered.layout)).find((node) => node.id === 'right')
  assert.deepEqual(stack?.kind === 'group' ? stack.children.map((child) => child.id) : [], ['timing', 'tyres', layered.widget.id], 'a layer of its own')
  assert.deepEqual(rectOf(pageOf(layered.layout).widgets.find((item) => item.id === layered.widget.id)), CELL)
})

test('a library widget dropped in a stack cell joins the innermost stack there, despite the overlap', () => {
  const tree = pageTree(page)
  const stacks = shownStacks(tree, arrangedLayers(tree, [], new Map()))
  assert.deepEqual(stacks.map((stack) => stack.id), ['right'])
  assert.equal(stackAtCell(stacks, 11, 5)?.id, 'right')
  assert.equal(stackAtCell(stacks, 0, 4), null)
  // The same drop as a plain widget overlaps Sectors; into the stack it is a new layer.
  const dropped = addToStack(dash, 'p', 'right', 'timing', 'speed')
  assert.ok(dropped)
  assert.equal(dropped.widget.group, 'right')
})

test('a widget dragged onto an empty layer moves into it and fills the stack cell', () => {
  const withEmpty = addLayer(dash, 'p', 'right')
  assert.ok(withEmpty)
  const moved = pageOf(putInLayer(withEmpty.layout, 'p', 'delta', withEmpty.layerId))
  const delta = moved.widgets.find((item) => item.id === 'delta')
  assert.equal(delta?.group, withEmpty.layerId)
  assert.deepEqual(rectOf(delta), CELL)
  assert.equal(putInLayer(dash, 'p', 'delta', 'tyres'), null, 'Tyres is not empty')
})

test('a stack left without a widget is removed with its empty layers', () => {
  const withEmpty = addLayer(dash, 'p', 'right')
  assert.ok(withEmpty)
  const after = pageOf(deleteNodes(withEmpty.layout, 'p', ['sectors', 'temps']))
  assert.deepEqual(after.groups?.map((group) => group.id), ['top'])
  // One layer gone leaves the stack and its other layers.
  assert.deepEqual(pageOf(deleteNodes(withEmpty.layout, 'p', ['timing'])).groups?.map((group) => group.id), ['top', 'right', 'tyres', withEmpty.layerId])
  // Moving its last widget out does the same.
  const lastOne = deleteNodes(withEmpty.layout, 'p', ['temps'])
  assert.ok(lastOne)
  assert.deepEqual(pageOf(moveNode(lastOne, 'p', 'sectors', null, null)).groups?.map((group) => group.id), ['top'])
})

test('a stack around the selection', () => {
  const stacked = groupNodes(dash, 'p', ['delta'], 'oneAtATime')
  assert.equal(groupOf(stacked?.layout, stacked?.groupId ?? '')?.mode, 'oneAtATime')
})

test('taking a widget out of its group puts it just after the group; a layer of a stack stays', () => {
  const out = takeOutOfGroup(dash, 'p', 'abs')
  assert.deepEqual(pageTree(pageOf(out)).map((node) => node.id), ['top', 'abs', 'delta', 'right'])
  assert.equal(pageOf(out).widgets.find((item) => item.id === 'abs')?.group, undefined)
  assert.equal(takeOutOfGroup(dash, 'p', 'delta'), null, 'in no group')
  assert.equal(takeOutOfGroup(dash, 'p', 'tyres'), null, 'it would overlap the layer the stack shows')
})

test('hidden widgets are those hidden themselves or in a hidden group, never a stack layer it does not show', () => {
  const hiddenPage: DashPage = {
    ...page,
    widgets: page.widgets.map((item) => (item.id === 'delta' ? { ...item, hidden: true } : item)),
    groups: groups.map((item) => (item.id === 'top' ? { ...item, hidden: true } : item)),
  }
  assert.deepEqual(hiddenWidgets(pageTree(hiddenPage)).map((item) => item.id).sort(), ['abs', 'delta', 'tc'])
  const hiddenLayer: DashPage = { ...page, groups: groups.map((item) => (item.id === 'tyres' ? { ...item, hidden: true } : item)) }
  assert.deepEqual(hiddenWidgets(pageTree(hiddenLayer)), [], 'Tyres is not the layer the stack shows')
})

test('a widget dropped onto another on the canvas stacks with it in its cell', () => {
  const stacked = stackOnto(dash, 'p', 'delta', 'tc')
  assert.ok(stacked)
  const stack = groupOf(stacked.layout, stacked.stackId)
  assert.equal(stack?.mode, 'oneAtATime')
  assert.equal(stack?.parent, 'top', 'where TC was')
  const moved = pageOf(stacked.layout).widgets.find((item) => item.id === 'delta')
  assert.deepEqual([moved?.col, moved?.row, moved?.group], [0, 0, stacked.stackId])

  // Onto a widget that is itself a layer: it joins that stack as another layer.
  const layered = stackOnto(dash, 'p', 'tc', 'delta')
  assert.ok(layered)
  const joined = stackOnto(layered.layout, 'p', 'abs', 'tc')
  assert.equal(joined?.stackId, layered.stackId)
  assert.equal(pageOf(joined?.layout).widgets.filter((item) => item.group === layered.stackId).length, 3)
})
