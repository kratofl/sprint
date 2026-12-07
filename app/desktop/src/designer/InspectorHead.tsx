import type { ReactNode } from 'react'
import { X } from 'lucide-react'

/**
 * An inspector's head: its title and a line under it, then the item's own actions (icon buttons,
 * delete last) at the right and, after a divider, the X that deselects (Esc does the same).
 */
export function InspectorHead({ title, line, actions, deselectLabel, onDeselect }: { title: string; line?: string; actions: ReactNode; deselectLabel: string; onDeselect: () => void }) {
  return (
    <div className="designer-panel-head">
      <div className="designer-panel-intro">
        <h2 className="designer-panel-title">{title}</h2>
        {line && <p className="field-hint">{line}</p>}
      </div>
      <div className="designer-head-actions">
        {actions}
        <span className="designer-head-split" aria-hidden="true" />
        <button type="button" className="icon-button" aria-label={deselectLabel} title="Deselect (Esc)" onClick={onDeselect}>
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
