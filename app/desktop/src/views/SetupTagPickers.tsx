import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { PropertyRow } from '../shell/PropertyPanel'
import { CATEGORIES, CONDITIONS, STYLES } from './SetupsDomain'
import type { SetupItem, SetupTag } from './SetupsDomain'
import { SessionChip } from './SessionChip'

type Part = 'category' | 'conditions' | 'style'

const PARTS: ReadonlyArray<{ part: Part; label: string; options: readonly string[]; none: string }> = [
  { part: 'category', label: 'Category', options: CATEGORIES, none: 'Not sorted' },
  { part: 'conditions', label: 'Conditions', options: CONDITIONS, none: 'Not set' },
  { part: 'style', label: 'Style', options: STYLES, none: 'Not set' },
]

/** The tag with one part set to the picked option (null for none); an option the part does not have leaves it as it is. */
function withPart(tag: SetupTag, part: Part, option: string | null): SetupTag {
  switch (part) {
    case 'category':
      return { ...tag, category: option === null ? null : (CATEGORIES.find((value) => value === option) ?? tag.category) }
    case 'conditions':
      return { ...tag, conditions: option === null ? null : (CONDITIONS.find((value) => value === option) ?? tag.conditions) }
    case 'style':
      return { ...tag, style: option === null ? null : (STYLES.find((value) => value === option) ?? tag.style) }
  }
}

/**
 * A setup's category, conditions and style as property rows, each a picker that applies at once:
 * `onTag` gets the whole tag with the picked part changed (setups.tag).
 */
export function SetupTagRows({ setup, onTag }: { setup: SetupItem; onTag: (tag: SetupTag) => void }) {
  const [open, setOpen] = useState<{ part: Part; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  const tag: SetupTag = { category: setup.category, conditions: setup.conditions, style: setup.style }
  const picking = PARTS.find((part) => part.part === open?.part)
  const close = () => {
    open?.origin.focus()
    setOpen(null)
  }
  return (
    <>
      {PARTS.map(({ part, label, none }) => {
        const value = tag[part]
        return (
          <PropertyRow key={part} label={label}>
            <button
              type="button"
              className="property-picker"
              aria-haspopup="menu"
              aria-expanded={open?.part === part}
              aria-label={`${label}: ${value ?? none}`}
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                setOpen({ part, anchor: { x: box.right - 180, y: box.bottom + 4 }, origin: event.currentTarget })
              }}
            >
              {part === 'category' && value !== null ? <SessionChip kind={value} /> : <span className={value === null ? 'setups-dim' : undefined}>{value ?? none}</span>}
              <ChevronDown aria-hidden="true" />
            </button>
          </PropertyRow>
        )
      })}
      {open && picking && (
        <MenuLayer anchor={open.anchor} label={picking.label} width={180} onClose={close}>
          {[...picking.options, null].map((option) => {
            const on = tag[picking.part] === option
            return (
              <button
                key={option ?? 'none'}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className="menu-item"
                onClick={() => {
                  close()
                  if (!on) onTag(withPart(tag, picking.part, option))
                }}
              >
                <span className="menu-item-check">{on && <Check />}</span>
                <span className="menu-item-label">{option ?? picking.none}</span>
              </button>
            )
          })}
        </MenuLayer>
      )}
    </>
  )
}
