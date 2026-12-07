import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawnWidgets, pageTree, type DashLayout, type DashPage, type DashWidget, type DashWidgetGroup } from '@sprint/dashboard'
import {
  addLayer,
  addStack,
  addTarget,
  addToStack,
  arrangedLayers,
  clickTarget,
  deleteNodes,
  duplicateNodes,
  groupNodes,
  moveIntoStack,
  moveNode,
  moveOutOfStack,
  setNodeRect,
  hiddenWidgets,
  shownStacks,
  stackAtCell,
  stackDrop,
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

test('a library widget goes into a stack layer where there is room, else into a new layer of its own', () => {
  const withEmpty = addLayer(dash, 'p', 'right')
  assert.ok(withEmpty)
  const filled = addToStack(withEmpty.layout, 'p', 'right', withEmpty.layerId, 'speed')
  assert.ok(filled)
  assert.equal(filled.widget.group, withEmpty.layerId)
  assert.deepEqual(rectOf(pageOf(filled.layout).widgets.find((item) => item.id === filled.widget.id)), CELL, 'an empty layer: it fills the cell')

  assert.equal(addToStack(dash, 'p', 'right', 'tyres', 'speed'), null, 'Temps fills Tyres')
  const layered = addToStack(dash, 'p', 'right', null, 'speed')
  assert.ok(layered)
  const stack = pageTree(pageOf(layered.layout)).find((node) => node.id === 'right')
  assert.deepEqual(stack?.kind === 'group' ? stack.children.map((child) => child.id) : [], ['timing', 'tyres', layered.layerId], 'a new layer')
  assert.equal(groupOf(layered.layout, layered.layerId)?.name, 'Layer 3')
  assert.deepEqual(rectOf(pageOf(layered.layout).widgets.find((item) => item.id === layered.widget.id)), CELL)
})

test('a library widget dropped in a stack cell joins the innermost stack there, despite the overlap', () => {
  const tree = pageTree(page)
  const stacks = shownStacks(tree, arrangedLayers(tree, [], new Map()))
  assert.deepEqual(stacks.map((stack) => stack.id), ['right'])
  assert.equal(stackAtCell(stacks, 11, 5)?.id, 'right')
  assert.equal(stackAtCell(stacks, 0, 4), null)
  const arranged = arrangedLayers(tree, [], new Map())
  assert.deepEqual(stackDrop(stacks, arranged, { col: 11, row: 5 }, null, 'delta'), { stack: stacks[0], layer: 'timing', onTab: false })
  assert.equal(stackDrop(stacks, arranged, { col: 11, row: 5 }, null, 'temps'), null, 'it is in the stack already: it moves as usual')
  assert.equal(stackDrop(stacks, arranged, { col: 0, row: 0 }, { stack: 'right', layer: null }, null)?.layer, null, 'over the New layer tab')
})

// A stack from the library at (12, 6), five cells by four: clear of everything on the page.
const STACK_CELL = { col: 12, row: 6, colSpan: 5, rowSpan: 4 }
const withStack = (): { layout: DashLayout; stackId: string; layerId: string } => {
  const made = addStack(dash, 'p', { col: 12, row: 6 }, null)
  assert.ok(made)
  const layer = pageOf(made.layout).groups?.find((group) => group.parent === made.stackId)
  assert.ok(layer)
  return { layout: made.layout, stackId: made.stackId, layerId: layer.id }
}
const cellOf = (layout: DashLayout | null, id: string): unknown => {
  const group = groupOf(layout, id)
  return group && { col: group.col, row: group.row, colSpan: group.colSpan, rowSpan: group.rowSpan }
}

test('a stack from the library has a cell of its own and one empty layer, and nothing else may use the cell', () => {
  const { layout, stackId, layerId } = withStack()
  assert.equal(groupOf(layout, stackId)?.mode, 'oneAtATime')
  assert.deepEqual(cellOf(layout, stackId), STACK_CELL)
  assert.deepEqual([groupOf(layout, layerId)?.name, pageOf(layout).widgets.length], ['Layer 1', 5])
  assert.equal(addStack(dash, 'p', { col: 1, row: 5 }, null), null, 'dropped on Delta')
  assert.deepEqual(cellOf(addStack(dash, 'p', null, null)?.layout ?? null, 'stack'), { col: 4, row: 0, colSpan: 5, rowSpan: 4 }, 'added with a click: the first free spot')
  // The empty cell is taken: Delta may not move into it.
  assert.equal(setNodeRect(layout, 'p', 'delta', { col: 12, row: 6, colSpan: 2, rowSpan: 2 }), null)
})

test('an empty stack with a cell stays when its last widget goes; one without a cell is removed', () => {
  const { layout, stackId, layerId } = withStack()
  const filled = moveIntoStack(layout, 'p', 'delta', stackId, layerId)
  assert.ok(filled)
  assert.deepEqual(rectOf(pageOf(filled.layout).widgets.find((item) => item.id === 'delta')), STACK_CELL, 'an empty layer: it fills the cell')
  const emptied = deleteNodes(filled.layout, 'p', ['delta'])
  assert.deepEqual(pageOf(emptied).groups?.map((group) => group.id), ['top', 'right', 'timing', 'tyres', stackId, layerId])

  // An older stack, without a cell: deleting its widgets, or moving its last one out, drops it.
  assert.deepEqual(pageOf(deleteNodes(dash, 'p', ['sectors', 'temps'])).groups?.map((group) => group.id), ['top'])
  const lastOne = deleteNodes(dash, 'p', ['temps'])
  assert.ok(lastOne)
  assert.deepEqual(pageOf(moveNode(lastOne, 'p', 'sectors', null, null)).groups?.map((group) => group.id), ['top'])
})

test('a widget dragged into a stack lands in a free spot of a layer, or in a new layer, and leaves its group', () => {
  const { layout, stackId, layerId } = withStack()
  const first = moveIntoStack(layout, 'p', 'tc', stackId, layerId)
  const half = first && setNodeRect(first.layout, 'p', 'tc', { col: 12, row: 6, colSpan: 5, rowSpan: 2 })
  assert.ok(half)
  assert.equal(pageOf(half).widgets.find((item) => item.id === 'tc')?.group, layerId, 'out of the top bar')

  assert.equal(moveIntoStack(half, 'p', 'abs', stackId, layerId, { col: 12, row: 6, colSpan: 2, rowSpan: 2 }), null, 'onto TC')
  const below = moveIntoStack(half, 'p', 'abs', stackId, layerId, { col: 15, row: 9, colSpan: 2, rowSpan: 2 })
  const abs = pageOf(below?.layout).widgets.find((item) => item.id === 'abs')
  assert.deepEqual([rectOf(abs), abs?.group], [{ col: 15, row: 8, colSpan: 2, rowSpan: 2 }, layerId], 'pulled into the cell')
  // Dropped on the layer's tab: the first free spot at its size.
  assert.deepEqual(rectOf(pageOf(moveIntoStack(half, 'p', 'abs', stackId, layerId)?.layout).widgets.find((item) => item.id === 'abs')), { col: 12, row: 8, colSpan: 2, rowSpan: 2 })

  const fresh = moveIntoStack(half, 'p', 'abs', stackId, null)
  assert.ok(fresh)
  assert.deepEqual([groupOf(fresh.layout, fresh.layerId)?.parent, groupOf(fresh.layout, fresh.layerId)?.name], [stackId, 'Layer 2'])
  assert.deepEqual(rectOf(pageOf(fresh.layout).widgets.find((item) => item.id === 'abs')), STACK_CELL, 'a new layer: it fills the cell')
  // In the stack, it stays inside the cell.
  assert.equal(translateNodes(half, 'p', ['tc'], 0, -1), null)
})

test('a widget dragged out of a stack lands on free space at its size and leaves the stack, which keeps its cell', () => {
  const { layout, stackId, layerId } = withStack()
  const inside = moveIntoStack(layout, 'p', 'tc', stackId, layerId)
  assert.ok(inside)
  const out = moveOutOfStack(inside.layout, 'p', 'tc', { col: 4, row: 8, colSpan: 2, rowSpan: 2 })
  const tc = pageOf(out).widgets.find((item) => item.id === 'tc')
  assert.deepEqual([rectOf(tc), tc?.group], [{ col: 4, row: 8, colSpan: 2, rowSpan: 2 }, undefined])
  assert.deepEqual([cellOf(out, stackId), groupOf(out, layerId)?.parent], [STACK_CELL, stackId], 'the stack and its now empty layer stay')
  assert.equal(moveOutOfStack(inside.layout, 'p', 'tc', { col: 0, row: 4, colSpan: 2, rowSpan: 2 }), null, 'onto Delta')
  assert.equal(moveOutOfStack(layout, 'p', 'delta', { col: 4, row: 8, colSpan: 2, rowSpan: 2 }), null, 'in no stack')
})

test('moving or resizing a stack moves its cell with its widgets, even while empty', () => {
  const { layout, stackId } = withStack()
  assert.deepEqual(cellOf(translateNodes(layout, 'p', [stackId], -1, 1), stackId), { col: 11, row: 7, colSpan: 5, rowSpan: 4 })
  assert.deepEqual(cellOf(setNodeRect(layout, 'p', stackId, { col: 12, row: 6, colSpan: 8, rowSpan: 6 }), stackId), { col: 12, row: 6, colSpan: 8, rowSpan: 6 })

  // An older stack gets its cell on the first move.
  const moved = translateNodes(dash, 'p', ['right'], 0, 2)
  assert.deepEqual(cellOf(moved, 'right'), { col: 10, row: 6, colSpan: 2, rowSpan: 2 })
})

test('a stack around the selection', () => {
  const stacked = groupNodes(dash, 'p', ['delta'], 'oneAtATime')
  assert.equal(groupOf(stacked?.layout, stacked?.groupId ?? '')?.mode, 'oneAtATime')
  assert.deepEqual(cellOf(stacked?.layout ?? null, stacked?.groupId ?? ''), { col: 0, row: 4, colSpan: 2, rowSpan: 2 })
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
