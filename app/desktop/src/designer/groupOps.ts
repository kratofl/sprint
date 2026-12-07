import { groupParents, nodeWidgets, pageTree, shownChild, stackCell, stackLayers, type DashGroupNode, type DashNode } from '@sprint/dashboard'
import type { DashGroupMode, DashLayout, DashPage, DashWidget, DashWidgetGroup, DashWidgetType } from '@sprint/dashboard'
import { findPage, isValidRect, newWidget, newWidgetRect, nextId, nextName, pageFits, pageIdTaken, pageOverlaps, type GridRect, type WidgetTarget } from '../views/DashesDomain'

/**
 * The designer's group edits: grouping, ungrouping, moving in the tree, stacks and their layers,
 * and moving, resizing, copying, hiding or deleting a selection as one. Pure, like the
 * `DashesDomain` mutators: each takes the layout and returns a new one, or null when the edit is
 * not possible. An edit that would leave widgets overlapping where they may not (see `groups.ts`
 * in `@sprint/dashboard`) is refused.
 *
 * Tree edits re-arrange `pageTree` and write it back (`writeTree`), which keeps every group's
 * widgets together in `page.widgets` — the order the tree is read from.
 *
 * A stack has a cell of its own (`stackCell`): every edit that makes, moves, resizes or fills a
 * stack writes it, and the stack keeps it while empty, until it is deleted. A stack from an older
 * dash has none until such an edit (its cell is the bounds of its widgets); it is dropped once no
 * layer of it holds a widget (`pruneEmptyStacks`), as the canvas could never reach it again.
 */

/** A node anywhere in the tree, or null. */
export function findNode(nodes: readonly DashNode[], id: string): DashNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    if (node.kind === 'group') {
      const found = findNode(node.children, id)
      if (found) return found
    }
  }
  return null
}

/** The nodes from the top of the tree down to `id` (itself last), or null when it is not there. */
export function nodePath(nodes: readonly DashNode[], id: string): DashNode[] | null {
  for (const node of nodes) {
    if (node.id === id) return [node]
    if (node.kind === 'group') {
      const below = nodePath(node.children, id)
      if (below) return [node, ...below]
    }
  }
  return null
}

/** The group a node sits in, or null on the page. */
export function parentGroup(nodes: readonly DashNode[], id: string): DashGroupNode | null {
  const path = nodePath(nodes, id)
  const parent = path && path.length > 1 ? path[path.length - 2] : null
  return parent?.kind === 'group' ? parent : null
}

/** Every node in sidebar order, depth first. */
export const flattenTree = (nodes: readonly DashNode[]): DashNode[] => nodes.flatMap((node) => (node.kind === 'group' ? [node, ...flattenTree(node.children)] : [node]))

/** The grid rectangle around a set of rectangles (widgets, cells); null for none (an empty group has no place). */
export function boundsOf(rects: readonly GridRect[]): GridRect | null {
  if (rects.length === 0) return null
  const col = Math.min(...rects.map((rect) => rect.col))
  const row = Math.min(...rects.map((rect) => rect.row))
  const right = Math.max(...rects.map((rect) => rect.col + rect.colSpan))
  const bottom = Math.max(...rects.map((rect) => rect.row + rect.rowSpan))
  return { col, row, colSpan: right - col, rowSpan: bottom - row }
}

const isRect = (rect: GridRect | null): rect is GridRect => rect !== null

/** The selected nodes that are not inside another selected node, in sidebar order. */
export function topmost(nodes: readonly DashNode[], ids: readonly string[]): DashNode[] {
  const chosen = new Set(ids)
  const visit = (list: readonly DashNode[]): DashNode[] => list.flatMap((node) => (chosen.has(node.id) ? [node] : node.kind === 'group' ? visit(node.children) : []))
  return visit(nodes)
}

/** The grid rectangle around the selected nodes (a stack by its cell); null when none has a place. */
export const selectionRect = (nodes: readonly DashNode[], ids: readonly string[]): GridRect | null => boundsOf(topmost(nodes, ids).map(nodeRect).filter(isRect))

// ── Writing a re-arranged tree back ─────────────────────────────────────

function placeWidget(widget: DashWidget, parent: string | null): DashWidget {
  const next = { ...widget }
  if (parent === null) delete next.group
  else next.group = parent
  return next
}

function placeGroup(group: DashWidgetGroup, parent: string | null): DashWidgetGroup {
  const next = { ...group }
  if (parent === null) delete next.parent
  else next.parent = parent
  return next
}

/** The page with its widgets, groups and parent links taken from `roots`. */
function writeTree(page: DashPage, roots: readonly DashNode[]): DashPage {
  const widgets: DashWidget[] = []
  const groups: DashWidgetGroup[] = []
  const walk = (nodes: readonly DashNode[], parent: string | null): void => {
    for (const node of nodes) {
      if (node.kind === 'widget') {
        widgets.push(placeWidget(node.widget, parent))
      } else {
        groups.push(placeGroup(node.group, parent))
        walk(node.children, node.id)
      }
    }
  }
  walk(roots, null)
  return { ...page, widgets, groups }
}

/** Takes a node out of the tree; returns it, or null when it is not there. */
function detach(nodes: DashNode[], id: string): DashNode | null {
  const index = nodes.findIndex((node) => node.id === id)
  if (index >= 0) return nodes.splice(index, 1)[0] ?? null
  for (const node of nodes) {
    if (node.kind === 'group') {
      const found = detach(node.children, id)
      if (found) return found
    }
  }
  return null
}

const siblingsOf = (roots: DashNode[], parent: DashGroupNode | null): DashNode[] => (parent ? parent.children : roots)

/** Whether a stack's layer is a group with no widget in it yet: the canvas shows a placeholder in its place. */
export const isEmptyLayer = (layer: DashNode | null | undefined): boolean => layer?.kind === 'group' && nodeWidgets(layer).length === 0

/** Takes every stack without a cell of its own nor a widget in any of its layers out of the tree, with its empty layers. */
function pruneEmptyStacks(nodes: DashNode[], parent: DashGroupNode | null = null): void {
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]
    if (node?.kind !== 'group') continue
    pruneEmptyStacks(node.children, node)
    if (node.group.mode !== 'oneAtATime' || stackCell(node.group) || nodeWidgets(node).length > 0) continue
    nodes.splice(index, 1)
    if (parent?.group.shownFirst === node.id) parent.group = withoutShownFirst(parent.group)
  }
}

/** The group with `cell` as its own cell. */
function withCell(group: DashWidgetGroup, cell: GridRect): DashWidgetGroup {
  return { ...group, col: cell.col, row: cell.row, colSpan: cell.colSpan, rowSpan: cell.rowSpan }
}

/** A name for a stack's next layer: "Layer 1", "Layer 2", … the first its layers do not use. */
function layerName(stack: DashGroupNode): string {
  const taken = new Set(stack.children.map((child) => (child.kind === 'group' ? child.group.name : '')))
  let number = stack.children.length + 1
  while (taken.has(`Layer ${number}`)) number++
  return `Layer ${number}`
}

/** Swaps the group object of a node in place (tree nodes are fresh per `pageTree` call). */
function patchGroup(nodes: readonly DashNode[], id: string, patch: (group: DashWidgetGroup) => DashWidgetGroup): boolean {
  const node = findNode(nodes, id)
  if (node?.kind !== 'group') return false
  node.group = patch(node.group)
  return true
}

function replacePage(layout: DashLayout, pageId: string, page: DashPage): DashLayout {
  if (layout.idlePage?.id === pageId) return { ...layout, idlePage: page }
  return { ...layout, pages: layout.pages.map((item) => (item.id === pageId ? page : item)) }
}

/** Runs a page edit and keeps it only when the page still fits the grid and its overlap rule. */
function editPage(layout: DashLayout, pageId: string, edit: (page: DashPage) => DashPage | null): DashLayout | null {
  const page = findPage(layout, pageId)
  const next = page ? edit(page) : null
  if (!page || !next || !pageFits(next, layout)) return null
  return replacePage(layout, pageId, next)
}

/** Runs a tree edit: `edit` re-arranges the fresh tree in place and says whether it could. */
const editTree = (layout: DashLayout, pageId: string, edit: (roots: DashNode[], page: DashPage) => boolean): DashLayout | null =>
  editPage(layout, pageId, (page) => {
    const roots = pageTree(page)
    return edit(roots, page) ? writeTree(page, roots) : null
  })

// ── Grouping ─────────────────────────────────────────────────────────────

const groupName = (page: DashPage, base: string): string => nextName(base, (name) => (page.groups ?? []).some((group) => group.name === name))

/**
 * Puts the selection into a new group, where its first node was (Ctrl+G, "Create group around"),
 * or into a new stack (`oneAtATime`, "Create stack around"). Refused when that would merge layers
 * of a stack, which overlap, into one.
 */
export function groupNodes(layout: DashLayout, pageId: string, ids: readonly string[], mode: DashGroupMode = 'together'): { layout: DashLayout; groupId: string } | null {
  return wrapNodes(layout, pageId, ids, mode)
}

/**
 * A widget dropped onto another widget on the canvas: they share the target's cell as layers of a
 * stack — the target's stack when it is a layer already, else a new stack where the target was.
 * The dropped widget takes the target's size and place. Returns the stack's id.
 */
export function stackOnto(layout: DashLayout, pageId: string, id: string, targetId: string): { layout: DashLayout; stackId: string } | null {
  const page = findPage(layout, pageId)
  if (!page || id === targetId) return null
  const newStackId = nextId('stack', (candidate) => pageIdTaken(page, candidate))
  let stackId = newStackId
  const next = editTree(layout, pageId, (roots) => {
    const dropped = findNode(roots, id)
    const target = findNode(roots, targetId)
    if (dropped?.kind !== 'widget' || target?.kind !== 'widget') return false
    const from = parentGroup(roots, id)
    detach(roots, id)
    if (from?.group.shownFirst === id) from.group = withoutShownFirst(from.group)
    const { col, row, colSpan, rowSpan } = target.widget
    dropped.widget = { ...dropped.widget, col, row, colSpan, rowSpan }
    const parent = parentGroup(roots, targetId)
    if (parent?.group.mode === 'oneAtATime') {
      parent.children.push(dropped)
      const cell = nodeRect(parent)
      if (cell) parent.group = withCell(parent.group, cell)
      stackId = parent.id
      pruneEmptyStacks(roots)
      return true
    }
    const siblings = siblingsOf(roots, parent)
    const stack: DashGroupNode = { kind: 'group', id: newStackId, group: { id: newStackId, name: groupName(page, 'Stack'), mode: 'oneAtATime', col, row, colSpan, rowSpan }, children: [target, dropped] }
    siblings.splice(siblings.indexOf(target), 1, stack)
    if (parent?.group.shownFirst === targetId) parent.group = { ...parent.group, shownFirst: newStackId }
    pruneEmptyStacks(roots)
    return true
  })
  return next ? { layout: next, stackId } : null
}

/**
 * Wraps the topmost of `ids` in a new group of `mode`, placed where the first of them was. A stack that showed one of them shows the new group instead, or, when
 * it lost that one to a group elsewhere, its first layer.
 */
function wrapNodes(layout: DashLayout, pageId: string, ids: readonly string[], mode: DashGroupMode): { layout: DashLayout; groupId: string } | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const id = nextId(mode === 'oneAtATime' ? 'stack' : 'group', (candidate) => pageIdTaken(page, candidate))
  const next = editTree(layout, pageId, (roots) => {
    const chosen = topmost(roots, ids)
    const anchor = chosen[0]
    if (!anchor) return false
    const parent = parentGroup(roots, anchor.id)
    const siblings = siblingsOf(roots, parent)
    const node: DashGroupNode = { kind: 'group', id, group: { id, name: groupName(page, mode === 'oneAtATime' ? 'Stack' : 'Group'), mode }, children: [] }
    siblings.splice(siblings.indexOf(anchor), 0, node)
    for (const item of chosen) {
      const from = parentGroup(roots, item.id)
      if (from && from !== parent && from.group.shownFirst === item.id) from.group = withoutShownFirst(from.group)
      detach(roots, item.id)
      node.children.push(item)
    }
    const cell = mode === 'oneAtATime' ? nodeRect(node) : null
    if (cell) node.group = withCell(node.group, cell)
    if (parent?.group.shownFirst !== undefined && chosen.some((item) => item.id === parent.group.shownFirst)) {
      parent.group = { ...parent.group, shownFirst: id }
    }
    return true
  })
  return next ? { layout: next, groupId: id } : null
}

/** Dissolves a group into its parent, its children where it was (Ctrl+Shift+G). */
export function ungroup(layout: DashLayout, pageId: string, groupId: string): DashLayout | null {
  return editTree(layout, pageId, (roots) => {
    const node = findNode(roots, groupId)
    if (node?.kind !== 'group') return false
    const parent = parentGroup(roots, groupId)
    const siblings = siblingsOf(roots, parent)
    siblings.splice(siblings.indexOf(node), 1, ...node.children)
    if (parent && parent.group.shownFirst === groupId) {
      const first = node.children[0]
      parent.group = first ? { ...parent.group, shownFirst: first.id } : withoutShownFirst(parent.group)
    }
    return true
  })
}

function withoutShownFirst(group: DashWidgetGroup): DashWidgetGroup {
  const next = { ...group }
  delete next.shownFirst
  return next
}

/**
 * Moves a node into `parent` (null: the page), before `before` (null: at the end). Refused when it
 * would go inside itself, or leave widgets overlapping (a layer taken out of its stack).
 */
export function moveNode(layout: DashLayout, pageId: string, id: string, parent: string | null, before: string | null): DashLayout | null {
  if (id === before) return null
  return editTree(layout, pageId, (roots) => {
    const path = parent === null ? [] : nodePath(roots, parent)
    if (!path || path.some((node) => node.id === id)) return false
    const target = parent === null ? null : findNode(roots, parent)
    if (target !== null && target.kind !== 'group') return false
    const from = parentGroup(roots, id)
    const node = detach(roots, id)
    if (!node) return false
    if (from && from !== target && from.group.shownFirst === id) from.group = withoutShownFirst(from.group)
    const siblings = siblingsOf(roots, target)
    const index = before === null ? -1 : siblings.findIndex((item) => item.id === before)
    siblings.splice(index < 0 ? siblings.length : index, 0, node)
    pruneEmptyStacks(roots)
    return true
  })
}

/**
 * Takes a node out of the group it is in, to just after that group (the group panel's remove).
 * Null when it is in no group, or would overlap where it lands (a layer of a stack).
 */
export function takeOutOfGroup(layout: DashLayout, pageId: string, id: string): DashLayout | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const tree = pageTree(page)
  const group = parentGroup(tree, id)
  if (!group) return null
  const outer = parentGroup(tree, group.id)
  const siblings = outer ? outer.children : tree
  const after = siblings[siblings.indexOf(group) + 1]
  return moveNode(layout, pageId, id, outer?.id ?? null, after?.id ?? null)
}

/**
 * The widgets the wheel leaves out because they, or a group around them, are hidden. A stack's
 * layers other than the one it shows are not among them: its layer tabs reach those.
 */
export function hiddenWidgets(tree: readonly DashNode[]): DashWidget[] {
  const visit = (node: DashNode, hidden: boolean): DashWidget[] => {
    if (node.kind === 'widget') return hidden || node.widget.hidden === true ? [node.widget] : []
    const inside = hidden || node.group.hidden === true
    if (node.group.mode !== 'oneAtATime') return node.children.flatMap((child) => visit(child, inside))
    const layer = shownChild(node)
    return layer ? visit(layer, inside) : []
  }
  return tree.flatMap((node) => visit(node, false))
}

export function renameGroup(layout: DashLayout, pageId: string, groupId: string, name: string): DashLayout | null {
  const trimmed = name.trim()
  const group = findPage(layout, pageId)?.groups?.find((item) => item.id === groupId)
  if (!trimmed || !group || group.name === trimmed) return null
  return editTree(layout, pageId, (roots) => patchGroup(roots, groupId, (item) => ({ ...item, name: trimmed })))
}

/** Sprint's group frame round a group's widgets, on or off (off is not written); null when nothing changes. */
export function setGroupFramed(layout: DashLayout, pageId: string, groupId: string, framed: boolean): DashLayout | null {
  if ((findPage(layout, pageId)?.groups?.find((group) => group.id === groupId)?.framed === true) === framed) return null
  return editTree(layout, pageId, (roots) =>
    patchGroup(roots, groupId, (group) => {
      const next = { ...group }
      if (framed) next.framed = true
      else delete next.framed
      return next
    }),
  )
}

/** Which layer a stack shows on the wheel until a button switches it. */
export function setShownFirst(layout: DashLayout, pageId: string, groupId: string, childId: string): DashLayout | null {
  return editTree(layout, pageId, (roots) => {
    const node = findNode(roots, groupId)
    if (node?.kind !== 'group' || node.group.shownFirst === childId || !node.children.some((child) => child.id === childId)) return false
    node.group = { ...node.group, shownFirst: childId }
    return true
  })
}

/** Adds an empty layer (a plain group, "Layer 2"…) to a stack. */
export function addLayer(layout: DashLayout, pageId: string, stackId: string): { layout: DashLayout; layerId: string } | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const layerId = nextId('layer', (candidate) => pageIdTaken(page, candidate))
  const next = editTree(layout, pageId, (roots) => {
    const stack = findNode(roots, stackId)
    const cell = stack ? nodeRect(stack) : null
    if (stack?.kind !== 'group' || stack.group.mode !== 'oneAtATime' || !cell) return false
    stack.group = withCell(stack.group, cell)
    stack.children.push({ kind: 'group', id: layerId, group: { id: layerId, name: layerName(stack), mode: 'together' }, children: [] })
    return true
  })
  return next ? { layout: next, layerId } : null
}

/** A new stack's size: five cells by four, as far as the grid goes. */
export const STACK_SPAN = { colSpan: 5, rowSpan: 4 }

/**
 * Where a new stack goes in `group` (null: on the page). Dropped on cell `at`: five cells by four
 * from there (pulled back inside the grid) when that is free, else the biggest free rect up to that
 * size over the cell, so a drop never jumps somewhere else. Added without `at`: the first free spot
 * (row by row) of the biggest such size. Null when there is no room.
 */
export function stackRect(layout: DashLayout, pageId: string, at: { col: number; row: number } | null, group: string | null): GridRect | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const free = (rect: GridRect): boolean => isValidRect(rect, layout.gridCols, layout.gridRows) && !pageOverlaps(page, rect, '', group)
  const most = { colSpan: Math.min(STACK_SPAN.colSpan, layout.gridCols), rowSpan: Math.min(STACK_SPAN.rowSpan, layout.gridRows) }
  const spans: Array<{ colSpan: number; rowSpan: number }> = []
  for (let colSpan = 1; colSpan <= most.colSpan; colSpan++) for (let rowSpan = 1; rowSpan <= most.rowSpan; rowSpan++) spans.push({ colSpan, rowSpan })
  spans.sort((a, b) => b.colSpan * b.rowSpan - a.colSpan * a.rowSpan || b.colSpan - a.colSpan)
  if (at) {
    const preferred = { col: Math.max(0, Math.min(at.col, layout.gridCols - most.colSpan)), row: Math.max(0, Math.min(at.row, layout.gridRows - most.rowSpan)), ...most }
    if (free(preferred)) return preferred
    for (const span of spans) {
      for (let up = 0; up < span.rowSpan; up++) {
        for (let back = 0; back < span.colSpan; back++) {
          const rect = { col: at.col - back, row: at.row - up, ...span }
          if (free(rect)) return rect
        }
      }
    }
    return null
  }
  for (const span of spans) {
    for (let row = 0; row + span.rowSpan <= layout.gridRows; row++) {
      for (let col = 0; col + span.colSpan <= layout.gridCols; col++) {
        const rect = { col, row, ...span }
        if (free(rect)) return rect
      }
    }
  }
  return null
}

/**
 * A new stack from the library, in `group` (null: on the page) where `stackRect` puts it, with one
 * empty layer, Layer 1, waiting for widgets. Null when there is no room.
 */
export function addStack(layout: DashLayout, pageId: string, at: { col: number; row: number } | null, group: string | null): { layout: DashLayout; stackId: string } | null {
  const page = findPage(layout, pageId)
  const rect = stackRect(layout, pageId, at, group)
  if (!page || !rect) return null
  const stackId = nextId('stack', (candidate) => pageIdTaken(page, candidate))
  const layerId = nextId('layer', (candidate) => pageIdTaken(page, candidate))
  const stack: DashWidgetGroup = { id: stackId, name: groupName(page, 'Stack'), mode: 'oneAtATime', ...rect }
  if (group !== null) stack.parent = group
  const layer: DashWidgetGroup = { id: layerId, name: 'Layer 1', parent: stackId, mode: 'together' }
  const next = editPage(layout, pageId, (current) => ({ ...current, groups: [...(current.groups ?? []), stack, layer] }))
  return next ? { layout: next, stackId } : null
}

/** `rect` moved, and cut down where it is bigger, to lie inside `cell`. */
function clampInto(rect: GridRect, cell: GridRect): GridRect {
  const colSpan = Math.min(rect.colSpan, cell.colSpan)
  const rowSpan = Math.min(rect.rowSpan, cell.rowSpan)
  return {
    col: Math.max(cell.col, Math.min(rect.col, cell.col + cell.colSpan - colSpan)),
    row: Math.max(cell.row, Math.min(rect.row, cell.row + cell.rowSpan - rowSpan)),
    colSpan,
    rowSpan,
  }
}

/** A stack's cell while `widgetId` leaves it: its own, else the bounds of its other widgets. */
function cellWithout(stack: DashGroupNode, widgetId: string): GridRect | null {
  return stackCell(stack.group) ?? boundsOf(nodeWidgets(stack).filter((widget) => widget.id !== widgetId))
}

/**
 * Where widget `widgetId` ('' or a new widget's id) of `size` lands in layer `layerId` of `stack`:
 * the whole cell while the layer is empty, else `at` pulled into the cell, else the first spot in
 * the cell (row by row) clear of the layer's widgets. Null when the layer is not a group of the
 * stack, or, without `at`, has no room. A spot at `at` may still overlap: the edit refuses it.
 */
export function layerLanding(page: DashPage, stack: DashGroupNode, layerId: string, widgetId: string, size: { colSpan: number; rowSpan: number }, at?: GridRect): GridRect | null {
  const cell = cellWithout(stack, widgetId)
  const layer = stack.children.find((child) => child.id === layerId)
  if (!cell || layer?.kind !== 'group') return null
  if (isEmptyLayer(layer)) return { ...cell }
  const colSpan = Math.min(size.colSpan, cell.colSpan)
  const rowSpan = Math.min(size.rowSpan, cell.rowSpan)
  if (at) return clampInto({ ...at, colSpan, rowSpan }, cell)
  for (let row = cell.row; row + rowSpan <= cell.row + cell.rowSpan; row++) {
    for (let col = cell.col; col + colSpan <= cell.col + cell.colSpan; col++) {
      const rect = { col, row, colSpan, rowSpan }
      if (!pageOverlaps(page, rect, widgetId, layerId)) return rect
    }
  }
  return null
}

/**
 * Puts `widget` (on the page already, or a new one) into stack `stackId`: into layer `layerId`
 * where `layerLanding` puts it, or into a new layer filling the cell (`layerId` null). It leaves
 * the group it was in, and the stack keeps its cell. Refused when it would overlap a widget of
 * that layer. Returns the layer and the widget as placed.
 */
function landInStack(layout: DashLayout, pageId: string, stackId: string, layerId: string | null, widget: DashWidget, at: GridRect | undefined): { layout: DashLayout; layerId: string; widget: DashWidget } | null {
  const page = findPage(layout, pageId)
  const stack = page ? findNode(pageTree(page), stackId) : null
  if (!page || stack?.kind !== 'group' || stack.group.mode !== 'oneAtATime') return null
  const cell = cellWithout(stack, widget.id)
  const rect = layerId === null ? cell : layerLanding(page, stack, layerId, widget.id, widget, at)
  if (!cell || !rect) return null
  const intoId = layerId ?? nextId('layer', (candidate) => candidate === widget.id || pageIdTaken(page, candidate))
  const placed: DashWidget = { ...widget, col: rect.col, row: rect.row, colSpan: rect.colSpan, rowSpan: rect.rowSpan, group: intoId }
  const next = editTree(layout, pageId, (roots) => {
    const target = findNode(roots, stackId)
    if (target?.kind !== 'group') return false
    const from = parentGroup(roots, widget.id)
    detach(roots, widget.id)
    if (from?.group.shownFirst === widget.id) from.group = withoutShownFirst(from.group)
    const node: DashNode = { kind: 'widget', id: placed.id, widget: placed }
    target.group = withCell(target.group, cell)
    if (layerId === null) {
      target.children.push({ kind: 'group', id: intoId, group: { id: intoId, name: layerName(target), mode: 'together' }, children: [node] })
    } else {
      const layer = target.children.find((child) => child.id === layerId)
      if (layer?.kind !== 'group') return false
      layer.children.push(node)
    }
    pruneEmptyStacks(roots)
    return true
  })
  return next ? { layout: next, layerId: intoId, widget: placed } : null
}

/**
 * A widget from the library added to a stack: into layer `layerId` at `at` (pulled into the cell),
 * without `at` at the first free spot at a new widget's size, filling the cell while the layer is
 * empty; or into a new layer filling the cell (`layerId` null). Returns the new widget and its layer.
 */
export function addToStack(layout: DashLayout, pageId: string, stackId: string, layerId: string | null, type: DashWidgetType, at?: GridRect): { layout: DashLayout; widget: DashWidget; layerId: string } | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  return landInStack(layout, pageId, stackId, layerId, newWidget(page, type, newWidgetRect(layout, type, 0, 0), null), at)
}

/**
 * A single widget dragged into a stack it is not in: into layer `layerId` at `at` (pulled into the
 * cell; without `at` the first free spot at its size; the whole cell while the layer is empty), or
 * into a new layer filling the cell (`layerId` null). Returns the layer it went into.
 */
export function moveIntoStack(layout: DashLayout, pageId: string, widgetId: string, stackId: string, layerId: string | null, at?: GridRect): { layout: DashLayout; layerId: string } | null {
  const widget = findPage(layout, pageId)?.widgets.find((item) => item.id === widgetId)
  const result = widget ? landInStack(layout, pageId, stackId, layerId, widget, at) : null
  return result ? { layout: result.layout, layerId: result.layerId } : null
}

/** The innermost stack a node is in, or null when it is in none. */
export function stackAround(nodes: readonly DashNode[], id: string): DashGroupNode | null {
  const above = (nodePath(nodes, id) ?? []).slice(0, -1).reverse()
  return above.find((node): node is DashGroupNode => node.kind === 'group' && node.group.mode === 'oneAtATime') ?? null
}

/**
 * A single widget dragged out of the stack it is in (`stackAround`) to `rect`, the inverse of
 * `moveIntoStack`: it leaves the stack, and its layer, for the group the stack is in (or the
 * page), just after the stack. The stack keeps its cell. Refused when it would overlap.
 */
export function moveOutOfStack(layout: DashLayout, pageId: string, widgetId: string, rect: GridRect): DashLayout | null {
  return editTree(layout, pageId, (roots) => {
    const node = findNode(roots, widgetId)
    const stack = stackAround(roots, widgetId)
    if (node?.kind !== 'widget' || !stack) return false
    const from = parentGroup(roots, widgetId)
    const outer = parentGroup(roots, stack.id)
    detach(roots, widgetId)
    if (from?.group.shownFirst === widgetId) from.group = withoutShownFirst(from.group)
    node.widget = { ...node.widget, col: rect.col, row: rect.row, colSpan: rect.colSpan, rowSpan: rect.rowSpan }
    const siblings = siblingsOf(roots, outer)
    siblings.splice(siblings.indexOf(stack) + 1, 0, node)
    pruneEmptyStacks(roots)
    return true
  })
}

/** Hides (or shows) the selection on the wheel. Hidden widgets keep their cells. */
export function setHidden(layout: DashLayout, pageId: string, ids: readonly string[], hidden: boolean): DashLayout | null {
  const chosen = new Set(ids)
  const page = findPage(layout, pageId)
  if (!page || ids.length === 0) return null
  const flag = <T extends { hidden?: boolean }>(item: T): T => {
    const next = { ...item }
    if (hidden) next.hidden = true
    else delete next.hidden
    return next
  }
  return replacePage(layout, pageId, {
    ...page,
    widgets: page.widgets.map((widget) => (chosen.has(widget.id) ? flag(widget) : widget)),
    groups: page.groups?.map((group) => (chosen.has(group.id) ? flag(group) : group)),
  })
}

/** Deletes the selection, groups with everything in them, and a stack it leaves without a widget. */
export function deleteNodes(layout: DashLayout, pageId: string, ids: readonly string[]): DashLayout | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const roots = pageTree(page)
  const chosen = topmost(roots, ids)
  if (chosen.length === 0) return null
  for (const node of chosen) {
    const from = parentGroup(roots, node.id)
    detach(roots, node.id)
    if (from?.group.shownFirst === node.id) from.group = withoutShownFirst(from.group)
  }
  pruneEmptyStacks(roots)
  return replacePage(layout, pageId, writeTree(page, roots))
}

// ── Geometry of a selection ─────────────────────────────────────────────

/** The stacks among `nodes` and inside them. */
const stacksIn = (nodes: readonly DashNode[]): DashGroupNode[] => flattenTree(nodes).filter((node): node is DashGroupNode => node.kind === 'group' && node.group.mode === 'oneAtATime')

/**
 * The page with the widgets in `widgets` and the cells of `stacks` placed anew by `place`. A stack
 * without a cell of its own gets one here, from its rect before the edit.
 */
function placeNodes(page: DashPage, widgets: ReadonlySet<string>, stacks: readonly DashGroupNode[], place: (rect: GridRect) => GridRect): DashPage {
  const cells = new Map<string, GridRect>()
  for (const stack of stacks) {
    const cell = nodeRect(stack)
    if (cell) cells.set(stack.id, place(cell))
  }
  const next: DashPage = { ...page, widgets: page.widgets.map((widget) => (widgets.has(widget.id) ? { ...widget, ...place(widget) } : widget)) }
  if (page.groups) {
    next.groups = page.groups.map((group) => {
      const cell = cells.get(group.id)
      return cell ? withCell(group, cell) : group
    })
  }
  return next
}

/** Moves the selection by whole cells, every layer of a stack and its cell with it. */
export function translateNodes(layout: DashLayout, pageId: string, ids: readonly string[], deltaCol: number, deltaRow: number): DashLayout | null {
  if (deltaCol === 0 && deltaRow === 0) return null
  return editPage(layout, pageId, (page) => {
    const chosen = topmost(pageTree(page), ids)
    const stacks = stacksIn(chosen)
    const moved = new Set(chosen.flatMap(nodeWidgets).map((widget) => widget.id))
    if (moved.size === 0 && stacks.length === 0) return null
    return placeNodes(page, moved, stacks, (rect) => ({ col: rect.col + deltaCol, row: rect.row + deltaRow, colSpan: rect.colSpan, rowSpan: rect.rowSpan }))
  })
}

/** Where an edge at `value` lands when the span `[from, from + fromSpan)` is scaled onto `[to, to + toSpan)`. */
const scaleEdge = (value: number, from: number, fromSpan: number, to: number, toSpan: number): number => to + Math.round(((value - from) * toSpan) / fromSpan)

/**
 * The rectangle of a node: a widget's own, a stack's cell (`stackCell`), else the bounds of a
 * group's children; null for a group with nothing placed.
 */
export function nodeRect(node: DashNode): GridRect | null {
  if (node.kind === 'widget') {
    const { col, row, colSpan, rowSpan } = node.widget
    return { col, row, colSpan, rowSpan }
  }
  return stackCell(node.group) ?? boundsOf(node.children.map(nodeRect).filter(isRect))
}

/**
 * Gives a node a new rectangle. A group scales its widgets (and the cells of stacks in it) with
 * it, still on the grid; a stack's cell becomes `rect`. Refused when that would make two of them overlap.
 */
export function setNodeRect(layout: DashLayout, pageId: string, id: string, rect: GridRect): DashLayout | null {
  if (!isValidRect(rect, layout.gridCols, layout.gridRows)) return null
  return editPage(layout, pageId, (page) => {
    const node = findNode(pageTree(page), id)
    const from = node ? nodeRect(node) : null
    if (!node || !from) return null
    const moved = new Set(nodeWidgets(node).map((widget) => widget.id))
    return placeNodes(page, moved, stacksIn([node]), (item) => {
      const col = Math.min(scaleEdge(item.col, from.col, from.colSpan, rect.col, rect.colSpan), rect.col + rect.colSpan - 1)
      const row = Math.min(scaleEdge(item.row, from.row, from.rowSpan, rect.row, rect.rowSpan), rect.row + rect.rowSpan - 1)
      const right = scaleEdge(item.col + item.colSpan, from.col, from.colSpan, rect.col, rect.colSpan)
      const bottom = scaleEdge(item.row + item.rowSpan, from.row, from.rowSpan, rect.row, rect.rowSpan)
      return { col, row, colSpan: Math.max(1, right - col), rowSpan: Math.max(1, bottom - row) }
    })
  })
}

/**
 * Copies the selection as one, next to the originals in the tree, at the first free place on the
 * grid (row by row). Returns the copies' ids so they can be selected.
 */
export function duplicateNodes(layout: DashLayout, pageId: string, ids: readonly string[]): { layout: DashLayout; ids: string[] } | null {
  const page = findPage(layout, pageId)
  if (!page) return null
  const roots = pageTree(page)
  const chosen = topmost(roots, ids)
  const bounds = boundsOf(chosen.map(nodeRect).filter(isRect))
  const last = chosen[chosen.length - 1]
  if (!bounds || !last) return null

  const taken = new Set([...page.widgets.map((widget) => widget.id), ...(page.groups ?? []).map((group) => group.id)])
  const claim = (id: string): string => {
    const fresh = nextId(id, (candidate) => taken.has(candidate) || pageIdTaken(page, candidate))
    taken.add(fresh)
    return fresh
  }
  const copy = (node: DashNode, deltaCol: number, deltaRow: number): DashNode => {
    if (node.kind === 'widget') {
      const id = claim(node.id)
      return { kind: 'widget', id, widget: { ...structuredClone(node.widget), id, col: node.widget.col + deltaCol, row: node.widget.row + deltaRow } }
    }
    const id = claim(node.id)
    const children = node.children.map((child) => copy(child, deltaCol, deltaRow))
    const shown = node.group.shownFirst === undefined ? -1 : node.children.findIndex((child) => child.id === node.group.shownFirst)
    const own = stackCell(node.group)
    const named: DashWidgetGroup = { ...node.group, id, name: groupName(page, node.group.name) }
    const group = own ? withCell(named, { ...own, col: own.col + deltaCol, row: own.row + deltaRow }) : named
    const shownCopy = children[shown]
    if (shownCopy) group.shownFirst = shownCopy.id
    else delete group.shownFirst
    return { kind: 'group', id, group, children }
  }

  for (let row = 0; row + bounds.rowSpan <= layout.gridRows; row++) {
    for (let col = 0; col + bounds.colSpan <= layout.gridCols; col++) {
      if (col === bounds.col && row === bounds.row) continue
      const fresh = new Set(taken)
      const copies = chosen.map((node) => copy(node, col - bounds.col, row - bounds.row))
      const tree = pageTree(page)
      const parent = parentGroup(tree, last.id)
      const siblings = siblingsOf(tree, parent)
      siblings.splice(siblings.findIndex((node) => node.id === last.id) + 1, 0, ...copies)
      const next = writeTree(page, tree)
      if (pageFits(next, layout)) return { layout: replacePage(layout, pageId, next), ids: copies.map((node) => node.id) }
      // Not here: give the ids back for the next try.
      taken.clear()
      for (const id of fresh) taken.add(id)
    }
  }
  return null
}

// ── What the designer shows ──────────────────────────────────────────────

/**
 * The node a click on a drawn widget selects. Like folders: the outermost group, unless the
 * selection is already inside one of its groups, then the next level down.
 */
export function clickTarget(nodes: readonly DashNode[], widgetId: string, selection: readonly string[]): string {
  const path = nodePath(nodes, widgetId) ?? []
  const open = new Set<string>()
  for (const id of selection) for (const node of (nodePath(nodes, id) ?? []).slice(0, -1)) open.add(node.id)
  let target = path[0]?.id ?? widgetId
  for (let index = 1; index < path.length; index++) {
    const above = path[index - 1]
    const node = path[index]
    if (!above || !node || !open.has(above.id)) break
    target = node.id
  }
  return target
}

/** The stacks being worked on: those selected, or holding something selected. Their layer tabs stand out. */
export function openStacks(nodes: readonly DashNode[], selection: readonly string[]): DashGroupNode[] {
  const open = new Map<string, DashGroupNode>()
  for (const id of selection) {
    for (const node of nodePath(nodes, id) ?? []) if (node.kind === 'group' && node.group.mode === 'oneAtATime') open.set(node.id, node)
  }
  return [...open.values()]
}

/**
 * The layer the designer shows for each stack: the one holding the selection, else the one picked
 * with the canvas tabs (`picked`), else the one the wheel shows.
 */
export function arrangedLayers(nodes: readonly DashNode[], selection: readonly string[], picked: ReadonlyMap<string, string>): Map<string, string> {
  const shown = new Map<string, string>()
  for (const node of flattenTree(nodes)) {
    if (node.kind !== 'group' || node.group.mode !== 'oneAtATime') continue
    const holding = node.children.find((child) => selection.some((id) => id === child.id || findNode(child.kind === 'group' ? child.children : [], id)))
    const choice = holding ?? node.children.find((child) => child.id === picked.get(node.id)) ?? shownChild(node)
    if (choice) shown.set(node.id, choice.id)
  }
  return shown
}

/**
 * The stacks the canvas shows, outermost first: every stack not inside a layer the designer leaves
 * out (`arranged`). Each gets a region over its cell, its layer tabs and, while the layer it
 * arranges is empty, that layer's placeholder.
 */
export function shownStacks(nodes: readonly DashNode[], arranged: ReadonlyMap<string, string>): DashGroupNode[] {
  const visit = (node: DashNode): DashGroupNode[] => {
    if (node.kind === 'widget') return []
    if (node.group.mode !== 'oneAtATime') return node.children.flatMap(visit)
    const layer = node.children.find((child) => child.id === arranged.get(node.id))
    return [node, ...(layer ? visit(layer) : [])]
  }
  return nodes.flatMap(visit)
}

/** The innermost of `stacks` (outermost first, as `shownStacks` gives them) whose cell holds grid cell (`col`, `row`); null outside them all. */
export function stackAtCell(stacks: readonly DashGroupNode[], col: number, row: number): DashGroupNode | null {
  let found: DashGroupNode | null = null
  for (const stack of stacks) {
    const cell = nodeRect(stack)
    if (cell && col >= cell.col && col < cell.col + cell.colSpan && row >= cell.row && row < cell.row + cell.rowSpan) found = stack
  }
  return found
}

/** A stack's layer tab under the pointer while a widget is dragged: a layer, or its "New layer" (`layer` null). */
export type StackTab = { stack: string; layer: string | null }

/** Where a widget dragged over a stack goes: into `layer`, or a new layer (null); `onTab` when it is over the stack's tab. */
export type StackDrop = { stack: DashGroupNode; layer: string | null; onTab: boolean }

/**
 * Where a single widget (`widgetId`; null for one from the library) dragged to grid cell `cell`
 * goes into a stack: the stack whose tab is under the pointer (`tab`), else the innermost of
 * `stacks` (`shownStacks`) whose cell holds `cell`, into the layer the designer arranges there — a
 * new layer when that one is a widget of its own (older stacks). Null over no stack, and over a
 * stack the widget is in already: there it moves as usual.
 */
export function stackDrop(stacks: readonly DashGroupNode[], arranged: ReadonlyMap<string, string>, cell: { col: number; row: number }, tab: StackTab | null, widgetId: string | null): StackDrop | null {
  const holds = (stack: DashGroupNode): boolean => widgetId !== null && findNode(stack.children, widgetId) !== null
  const tabbed = tab ? stacks.find((stack) => stack.id === tab.stack) : undefined
  if (tab && tabbed) return holds(tabbed) ? null : { stack: tabbed, layer: tab.layer, onTab: true }
  const stack = stackAtCell(stacks, cell.col, cell.row)
  if (!stack || holds(stack)) return null
  const open = stack.children.find((child) => child.id === arranged.get(stack.id))
  return { stack, layer: open?.kind === 'group' ? open.id : null, onTab: false }
}

/**
 * Whether a widget sits in the layer the designer arranges in every stack above it. Under an empty
 * layer the wheel draws another one (`shownChild`); the designer covers that with the empty layer's
 * placeholder, so that other layer's widgets are not there to click.
 */
export function inArrangedLayers(page: DashPage, arranged: ReadonlyMap<string, string>): (widget: DashWidget) => boolean {
  const parents = groupParents(page)
  return (widget) => {
    for (const [stack, layer] of stackLayers(page, widget.group ?? null, widget.id, parents)) if (arranged.has(stack) && arranged.get(stack) !== layer) return false
    return true
  }
}

/** The page drawn with each stack showing the layer the designer arranges; never saved. */
export function withLayersShown(page: DashPage, shown: ReadonlyMap<string, string>): DashPage {
  if (shown.size === 0 || !page.groups) return page
  return { ...page, groups: page.groups.map((group) => (shown.has(group.id) ? { ...group, shownFirst: shown.get(group.id) } : group)) }
}

/** Where a widget added from the library goes (`addTarget`): into a stack, or a group (or the page). */
export type AddTarget = { kind: 'stack'; stack: DashGroupNode; layer: DashNode | null } | { kind: 'group'; target: WidgetTarget }

/**
 * Where a widget added from the library goes. With a stack, a layer of one or anything inside one
 * selected: into the innermost such stack (`addToStack`), into the layer the designer arranges
 * there (`shown`). Else into the selected group (or the selected widget's group),
 * inside that group's region when there is room.
 */
export function addTarget(nodes: readonly DashNode[], selection: readonly string[], shown: ReadonlyMap<string, string>): AddTarget {
  const only = selection.length === 1 ? selection[0] : undefined
  const path = only === undefined ? [] : (nodePath(nodes, only) ?? [])
  const stack = [...path].reverse().find((node): node is DashGroupNode => node.kind === 'group' && node.group.mode === 'oneAtATime')
  if (stack) return { kind: 'stack', stack, layer: stack.children.find((child) => child.id === shown.get(stack.id)) ?? null }
  const selected = path[path.length - 1]
  const container = selected?.kind === 'group' ? selected : selected ? parentGroup(nodes, selected.id) : null
  return { kind: 'group', target: container ? { group: container.id, within: nodeRect(container) ?? undefined } : { group: null } }
}
