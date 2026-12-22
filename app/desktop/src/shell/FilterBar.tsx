import { useRef, useState, type ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, ListFilter, X } from 'lucide-react'
import { MenuLayer, type MenuAnchor } from './Menu'
import { filterChoices, flipFilterVerb, removeFilter, toggleFilterValue, valuesLabel, verbLabel, type FilterProperty, type FilterSentence } from './listView'

/** What a list's Filter works on: its items, the properties it filters by, the sentences in force. */
export type FilterModel<T> = {
  items: readonly T[]
  properties: readonly FilterProperty<T>[]
  sentences: readonly FilterSentence[]
  onChange: (sentences: FilterSentence[]) => void
  /** What names a value at a glance before it in the menu (a maker's logo, a track's flag). */
  valueIcon?: (property: string, value: string) => ReactNode
}

const MENU_WIDTH = 260

/**
 * The toolbar's Filter (F): a pill with its key, opening the properties; a property opens its
 * values, each with how many items have it, and picking one adds it to that property's sentence
 * (FilterSentences shows them under the toolbar). The page holds `open` (shell/pageTools.ts), so
 * View › Filter… and the F key open the same menu.
 */
export function FilterButton<T>({ open, onOpenChange, model }: { open: boolean; onOpenChange: (open: boolean) => void; model: FilterModel<T> }) {
  const button = useRef<HTMLButtonElement | null>(null)
  const box = open ? button.current?.getBoundingClientRect() : undefined
  const close = () => {
    onOpenChange(false)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle tool"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-keyshortcuts="F"
        disabled={model.properties.length === 0}
        onClick={() => onOpenChange(!open)}
      >
        <ListFilter />
        Filter
        <kbd className="kbd">F</kbd>
      </button>
      {open && <FilterMenu anchor={{ x: box ? box.right - MENU_WIDTH : 0, y: box ? box.bottom + 4 : 0 }} start={null} model={model} onClose={close} />}
    </>
  )
}

/**
 * The menu behind Filter and behind a sentence's value: the properties, or (from `start`, or once
 * one is picked) that property's values as checkboxes that stay open for several picks.
 */
function FilterMenu<T>({ anchor, start, model, onClose }: { anchor: MenuAnchor; start: string | null; model: FilterModel<T>; onClose: () => void }) {
  const [propertyId, setPropertyId] = useState<string | null>(start)
  const property = model.properties.find((candidate) => candidate.id === propertyId)

  if (!property) {
    return (
      <MenuLayer anchor={anchor} label="Filter by" width={MENU_WIDTH} onClose={onClose}>
        <span className="menu-head">Filter by</span>
        {model.properties.map((candidate) => (
          <button key={candidate.id} type="button" role="menuitem" className="menu-item" onClick={() => setPropertyId(candidate.id)}>
            <span className="menu-item-label">{candidate.label}</span>
            <ChevronRight className="menu-item-trail" />
          </button>
        ))}
      </MenuLayer>
    )
  }

  const picked = model.sentences.find((sentence) => sentence.property === property.id)?.values ?? []
  const choices = filterChoices(model.items, model.properties, model.sentences, property.id)
  return (
    // Keyed on the property, so the keyboard lands on its first value.
    <MenuLayer key={property.id} anchor={anchor} label={property.label} width={MENU_WIDTH} onClose={onClose}>
      {start === null ? (
        <button type="button" role="menuitem" className="menu-item menu-item-back" onClick={() => setPropertyId(null)}>
          <ChevronLeft />
          <span className="menu-item-label">{property.label}</span>
        </button>
      ) : (
        <span className="menu-head">{property.label}</span>
      )}
      {choices.length === 0 && <span className="menu-empty">Nothing to filter by yet</span>}
      {choices.map((choice) => {
        const on = picked.includes(choice.value)
        return (
          <button
            key={choice.value}
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            className="menu-item"
            onClick={() => model.onChange(toggleFilterValue(model.sentences, property.id, choice.value))}
          >
            <span className="menu-item-check">{on && <Check />}</span>
            {model.valueIcon?.(property.id, choice.value)}
            <span className="menu-item-label">{choice.value}</span>
            <span className="menu-item-count tabular">{choice.count}</span>
          </button>
        )
      })}
    </MenuLayer>
  )
}

/**
 * The filters in force, under the toolbar at the top of the page, each read as a sentence: the
 * property, the verb (a click turns "is" into "is not"), the values (a click opens them), ×. The
 * count says how many items they leave. Nothing while no filter is set.
 */
export function FilterSentences<T>({ model, count }: { model: FilterModel<T>; count: string }) {
  const [menu, setMenu] = useState<{ property: string; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  if (model.sentences.length === 0) return null
  return (
    <div className="filter-row" role="group" aria-label="Filters">
      {model.sentences.map((sentence) => {
        const property = model.properties.find((candidate) => candidate.id === sentence.property)
        if (!property) return null
        const verb = verbLabel(sentence)
        const values = valuesLabel(sentence, `${property.label.toLowerCase()}s`)
        return (
          <span key={sentence.property} className="filter-sentence" role="group" aria-label={`${property.label} ${verb} ${sentence.values.join(', ')}`}>
            <span className="filter-sentence-part dim">{property.label}</span>
            <button type="button" className="filter-sentence-part dim" title={sentence.verb === 'is' ? 'Leave these out instead' : 'Keep only these instead'} onClick={() => model.onChange(flipFilterVerb(model.sentences, sentence.property))}>
              {verb}
            </button>
            <button
              type="button"
              className="filter-sentence-part"
              aria-haspopup="menu"
              aria-expanded={menu?.property === sentence.property}
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                setMenu({ property: sentence.property, anchor: { x: box.left, y: box.bottom + 4 }, origin: event.currentTarget })
              }}
            >
              {sentence.values.length === 1 && model.valueIcon?.(sentence.property, sentence.values[0] ?? '')}
              {values}
            </button>
            <button type="button" className="filter-sentence-part filter-sentence-x" aria-label={`Remove the ${property.label} filter`} onClick={() => model.onChange(removeFilter(model.sentences, sentence.property))}>
              <X />
            </button>
          </span>
        )
      })}
      <span className="filter-row-count tabular" aria-live="polite">
        {count}
      </span>
      {menu && (
        <FilterMenu
          anchor={menu.anchor}
          start={menu.property}
          model={model}
          onClose={() => {
            menu.origin.focus()
            setMenu(null)
          }}
        />
      )}
    </div>
  )
}
