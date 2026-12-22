import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * A list's group head (`.group-head`, sticky over its rows): a click on its name folds the group's
 * rows away or brings them back, as T does for the picked row's group (shell/pageList.ts). `trail`
 * sits at its right end, outside the fold's button (a ⋯ of its own, "Your best 2:05.2").
 */
export function GroupHead({ folded, onToggle, trail, children }: { folded: boolean; onToggle: () => void; trail?: ReactNode; children: ReactNode }) {
  return (
    <h2 className="group-head">
      <button type="button" className="group-fold" aria-expanded={!folded} onClick={onToggle}>
        <ChevronDown className={folded ? 'group-fold-chevron folded' : 'group-fold-chevron'} aria-hidden="true" />
        {children}
      </button>
      {trail}
    </h2>
  )
}
