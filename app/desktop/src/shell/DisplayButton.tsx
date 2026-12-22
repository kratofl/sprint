import { useRef, useState } from 'react'
import { Check, ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { MenuLayer, Popover, type MenuAnchor } from './Menu'

/** One choice in Display: "Grouping" with its options, the picked one on the face of its picker. */
export type DisplayChoiceRow = { label: string; value: string; options: ReadonlyArray<{ id: string; label: string }>; onChange: (id: string) => void }

/** The properties a list can show, each on or off as a pill. */
export type DisplayProperties = { items: ReadonlyArray<{ id: string; label: string; on: boolean }>; onToggle: (id: string) => void }

const WIDTH = 300

/**
 * The toolbar's Display (D): how the page looks, never what it holds. A popover of choices (each a
 * picker that applies at once), the properties shown as pills, and "Reset to Sprint's layout" at
 * its foot, greyed while nothing differs (`changed`, listView.ts `displayChanged`). The page holds
 * `open` (shell/pageTools.ts), so View › Display… and the D key open it too.
 */
export function DisplayButton({
  open,
  onOpenChange,
  rows,
  properties,
  changed,
  onReset,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: readonly DisplayChoiceRow[]
  properties?: DisplayProperties
  changed: boolean
  onReset: () => void
}) {
  const button = useRef<HTMLButtonElement | null>(null)
  const [picker, setPicker] = useState<{ row: number; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  const box = open ? button.current?.getBoundingClientRect() : undefined
  const close = () => {
    setPicker(null)
    onOpenChange(false)
    button.current?.focus()
  }
  const pickerRow = picker ? rows[picker.row] : undefined

  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle tool"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="D"
        onClick={() => onOpenChange(!open)}
      >
        <SlidersHorizontal />
        Display
        <kbd className="kbd">D</kbd>
      </button>
      {open && (
        <Popover label="Display" className="display-popover" style={{ left: Math.max(8, (box?.right ?? WIDTH) - WIDTH), top: (box?.bottom ?? 0) + 4, width: WIDTH }} onClose={close}>
          {rows.map((row, index) => (
            <div key={row.label} className="display-row">
              <span className="display-row-label">{row.label}</span>
              <button
                type="button"
                className="property-picker"
                aria-haspopup="menu"
                aria-expanded={picker?.row === index}
                aria-label={`${row.label}: ${row.options.find((option) => option.id === row.value)?.label ?? row.value}`}
                autoFocus={index === 0}
                onClick={(event) => {
                  const at = event.currentTarget.getBoundingClientRect()
                  setPicker({ row: index, anchor: { x: at.right - 180, y: at.bottom + 4 }, origin: event.currentTarget })
                }}
              >
                {row.options.find((option) => option.id === row.value)?.label ?? row.value}
                <ChevronDown aria-hidden="true" />
              </button>
            </div>
          ))}
          {properties && (
            <>
              <span className="menu-head">Shown</span>
              <div className="display-properties" role="group" aria-label="Shown">
                {properties.items.map((item) => (
                  <button key={item.id} type="button" className="filter-chip" aria-pressed={item.on} onClick={() => properties.onToggle(item.id)}>
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="menu-separator" role="separator" />
          <button type="button" className="menu-item" disabled={!changed} onClick={onReset}>
            <RotateCcw />
            <span className="menu-item-label">Reset to Sprint’s layout</span>
          </button>
        </Popover>
      )}
      {pickerRow && picker && (
        <MenuLayer
          anchor={picker.anchor}
          label={pickerRow.label}
          width={180}
          onClose={() => {
            picker.origin.focus()
            setPicker(null)
          }}
        >
          {pickerRow.options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === pickerRow.value}
              className="menu-item"
              onClick={() => {
                pickerRow.onChange(option.id)
                picker.origin.focus()
                setPicker(null)
              }}
            >
              <span className="menu-item-check">{option.id === pickerRow.value && <Check />}</span>
              <span className="menu-item-label">{option.label}</span>
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}
