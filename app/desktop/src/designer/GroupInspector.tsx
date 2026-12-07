import { Eye, EyeOff, Group, Plus, Star, Trash2, Ungroup, X } from 'lucide-react'
import { nodeWidgets, shownChild, type DashGroupNode, type DashNode } from '@sprint/dashboard'
import { Switch } from '../shell/Switch'
import { GeometryFields, blurOnEnter } from './controls'
import { deleteNodes, nodeRect, renameGroup, setGroupFramed, setHidden, setNodeRect, setShownFirst, takeOutOfGroup } from './groupOps'
import { InspectorHead } from './InspectorHead'
import { NodeIcon, nodeName } from './NodeLabel'
import type { Mutate } from './useDesignerDoc'

type Apply = (mutate: Mutate, group?: string) => boolean

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * The inspector for a selected group or stack. Its head holds hide, ungroup (a group) and delete,
 * all as one. Below: its place and size (resizing scales its widgets; a stack's is its cell), and
 * for a stack its layers — how many widgets each holds, the one the wheel shows first, the one the
 * canvas shows (`shownLayer`; a click on a row shows and selects that one) and a delete for each,
 * then Add layer — else the widgets in it, each of which can be taken out. Sprint's group frame
 * round its widgets, on or off, and its name.
 */
export function GroupInspector({
  pageId,
  node,
  apply,
  onSelect,
  onUngroup,
  onRefused,
  shownLayer,
  onPickLayer,
  onAddLayer,
}: {
  pageId: string
  node: DashGroupNode
  apply: Apply
  onSelect: (ids: string[]) => void
  onUngroup: () => void
  onRefused: (message: string) => void
  /** The layer the canvas shows, for a stack. */
  shownLayer?: string
  onPickLayer: (layerId: string) => void
  onAddLayer: () => void
}) {
  const { group } = node
  const stack = group.mode === 'oneAtATime'
  const rect = nodeRect(node)
  const shown = stack ? shownChild(node) : null
  const hidden = group.hidden === true

  const noun = stack ? 'stack' : 'group'

  return (
    <aside className="designer-pane designer-inspector" aria-label={`${group.name} properties`}>
      <InspectorHead
        title={group.name}
        line={stack ? `Stack · ${count(node.children.length, 'layer', 'layers')}` : `Group · ${count(nodeWidgets(node).length, 'widget', 'widgets')}`}
        deselectLabel={`Deselect ${noun}`}
        onDeselect={() => onSelect([])}
        actions={
          <>
            <button type="button" className="icon-button" aria-label={hidden ? 'Show' : 'Hide'} title={hidden ? 'Show' : 'Hide'} onClick={() => apply((current) => setHidden(current, pageId, [node.id], !hidden))}>
              {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
            {!stack && (
              <button type="button" className="icon-button" aria-label="Ungroup" title="Ungroup" onClick={onUngroup}>
                <Ungroup size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-button destructive"
              aria-label={`Delete ${noun}`}
              title={`Delete ${noun}`}
              onClick={() => {
                apply((current) => deleteNodes(current, pageId, [node.id]))
                onSelect([])
              }}
            >
              <Trash2 size={16} />
            </button>
          </>
        }
      />

      {rect && (
        <div className="designer-group">
          <h3 className="designer-group-title">Position &amp; size</h3>
          <GeometryFields
            rect={rect}
            onChange={(next, field) => {
              if (!apply((current) => setNodeRect(current, pageId, node.id, next), `geometry:${node.id}:${field}`)) onRefused("Can't size it like that — widgets would overlap.")
            }}
          />
        </div>
      )}

      <div className="designer-group">
        <h3 className="designer-group-title">Frame</h3>
        <div className="designer-switch-row">
          <span className="designer-switch-text">
            <span id="group-frame" className="designer-switch-title">
              Frame round it
            </span>
            <span className="muted designer-switch-hint">An edge round its widgets, its name in the top edge.</span>
          </span>
          <Switch checked={group.framed === true} onChange={(on) => apply((current) => setGroupFramed(current, pageId, node.id, on))} stateText={false} aria-labelledby="group-frame" />
        </div>
      </div>

      {!stack && (
        <div className="designer-group">
          <h3 className="designer-group-title">In this group</h3>
          <ul className="designer-layers">
            {node.children.map((child) => (
              <li key={child.id} className="designer-layer">
                <button type="button" className="designer-layer-main" onClick={() => onSelect([child.id])}>
                  <NodeIcon node={child} layer={false} />
                  <span className="designer-row-label">{nodeName(child)}</span>
                </button>
                <button
                  type="button"
                  className="designer-layer-make"
                  aria-label={`Take ${nodeName(child)} out of ${group.name}`}
                  onClick={() => {
                    if (!apply((current) => takeOutOfGroup(current, pageId, child.id))) onRefused("Can't take it out — it would overlap another widget.")
                  }}
                >
                  Take out
                </button>
              </li>
            ))}
          </ul>
          <p className="field-hint">Right-click a widget on the dash to move it into this group.</p>
        </div>
      )}

      {stack && (
        <div className="designer-group">
          <h3 className="designer-group-title">Layers</h3>
          <ul className="designer-layers">
            {node.children.map((child) => {
              const first = shown?.id === child.id
              const widgets = nodeWidgets(child).length
              return (
                <li key={child.id} className={child.id === shownLayer ? 'designer-layer is-shown' : 'designer-layer'}>
                  <button type="button" className="designer-layer-main" aria-current={child.id === shownLayer} onClick={() => onPickLayer(child.id)}>
                    <NodeIcon node={child} layer />
                    <span className="designer-row-label">{nodeName(child)}</span>
                  </button>
                  <span className="designer-layer-count">{widgets === 0 ? 'Empty' : count(widgets, 'widget', 'widgets')}</span>
                  {first ? (
                    <span className="designer-layer-first">
                      <Star size={12} /> First
                    </span>
                  ) : (
                    <button type="button" className="designer-layer-make" onClick={() => apply((current) => setShownFirst(current, pageId, node.id, child.id))}>
                      Make first
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button designer-layer-delete"
                    aria-label={`Delete ${nodeName(child)}`}
                    title={widgets === 0 ? 'Delete layer' : 'Delete layer and its widgets'}
                    onClick={() => apply((current) => deleteNodes(current, pageId, [child.id]))}
                  >
                    <X size={14} />
                  </button>
                </li>
              )
            })}
          </ul>
          {/* The new layer is picked and selected, so the canvas shows it for arranging. */}
          <button type="button" className="button small designer-add-layer" onClick={onAddLayer}>
            <Plus /> Add layer
          </button>
          <p className="field-hint">The wheel starts on {shown ? nodeName(shown) : 'nothing yet'}. A button set to Next layer or Previous layer (Devices › Controls) switches it while you drive.</p>
        </div>
      )}

      <div className="designer-group">
        <h3 className="designer-group-title">{stack ? 'Stack' : 'Group'}</h3>
        <label className="field">
          <span>Name</span>
          <input
            key={group.name}
            className="input"
            defaultValue={group.name}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                // Cancel: put the name back so the blur that follows changes nothing.
                event.stopPropagation()
                event.currentTarget.value = group.name
                event.currentTarget.blur()
              } else blurOnEnter(event)
            }}
            onBlur={(event) => {
              const value = event.target.value
              if (!apply((current) => renameGroup(current, pageId, node.id, value))) event.target.value = group.name
            }}
          />
        </label>
      </div>
    </aside>
  )
}

/** The inspector for several selected items: what they are, and in its head grouping, hiding or deleting them as one. */
export function SelectionInspector({
  pageId,
  nodes,
  apply,
  onSelect,
  onGroup,
}: {
  pageId: string
  nodes: readonly DashNode[]
  apply: Apply
  onSelect: (ids: string[]) => void
  onGroup: () => void
}) {
  const ids = nodes.map((node) => node.id)
  const allWidgets = nodes.every((node) => node.kind === 'widget')
  const hidden = nodes.every((node) => (node.kind === 'group' ? node.group.hidden : node.widget.hidden) === true)
  const title = allWidgets ? count(nodes.length, 'widget', 'widgets') : count(nodes.length, 'item', 'items')

  return (
    <aside className="designer-pane designer-inspector" aria-label={`${title} selected`}>
      <InspectorHead
        title={title}
        line={nodes.map(nodeName).join(', ')}
        deselectLabel="Deselect"
        onDeselect={() => onSelect([])}
        actions={
          <>
            <button type="button" className="icon-button" aria-label="Group" title="Group: move them as one (Ctrl+G)" onClick={onGroup}>
              <Group size={16} />
            </button>
            <button type="button" className="icon-button" aria-label={hidden ? 'Show' : 'Hide'} title={hidden ? 'Show' : 'Hide'} onClick={() => apply((current) => setHidden(current, pageId, ids, !hidden))}>
              {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
            <button
              type="button"
              className="icon-button destructive"
              aria-label="Delete"
              title="Delete"
              onClick={() => {
                apply((current) => deleteNodes(current, pageId, ids))
                onSelect([])
              }}
            >
              <Trash2 size={16} />
            </button>
          </>
        }
      />
    </aside>
  )
}
