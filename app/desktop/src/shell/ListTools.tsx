import { useRef, useState, type ReactNode } from 'react'
import { ArrowUpDown, Check, Search } from 'lucide-react'
import { MenuLayer, type MenuAnchor } from './Menu'

/** One order a list can be shown in, as the sort menu names it ("Newest first"). */
export type SortOption<S extends string> = { id: S; label: string }

/**
 * The one tool row a list page's sheet opens with, under the toolbar that names the page and holds
 * its actions: a search field, the list's filters, how many items it shows, and its order. A short
 * list (Devices, Dashes) leaves out the search and the order and passes one segmented "Show"
 * control as its filters.
 * 40px, full sheet width, a hairline under it (`.list-tools` in styles.css). Put it right after the
 * page's `PageHeader`; the list follows. The view owns the state and the filtering (pure functions
 * in its domain file); this only draws it.
 *
 *   <ListTools
 *     search={{ value: filters.search, placeholder: 'Search plan, car or track', onChange: … }}
 *     chips={PLAN_FILTERS.map((filter) => <FilterChip key={filter.key} … />)}
 *     count="2 of 3 plans"
 *     sort={{ value: sort, options: PLAN_SORTS, onChange: setSort }}
 *     onClear={filtered ? () => setFilters(NO_PLAN_FILTERS) : undefined}
 *   />
 *
 * Esc in the search field empties it. `onClear` shows "Clear filters" after the chips; pass it only
 * while the list is narrowed. Anything that belongs above the list (an infobar) goes after the row.
 */
export function ListTools<S extends string>({
  search,
  chips,
  count,
  sort,
  onClear,
}: {
  search?: { value: string; placeholder: string; onChange: (value: string) => void }
  /** The list's `FilterChip`s in the order to show them, or one segmented "Show" control. */
  chips?: ReactNode
  /** "3 plans", or "2 of 3 plans" while narrowed. */
  count: string
  sort?: { value: S; options: ReadonlyArray<SortOption<S>>; onChange: (value: S) => void }
  onClear?: () => void
}) {
  return (
    <div className="list-tools" role={search ? 'search' : undefined}>
      {search && (
        <label className="input search-field list-tools-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            placeholder={search.placeholder}
            aria-label={search.placeholder}
            value={search.value}
            onChange={(event) => search.onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || search.value === '') return
              event.stopPropagation()
              search.onChange('')
            }}
          />
        </label>
      )}
      {chips && (
        <div className="list-tools-chips" role="group" aria-label="Filters">
          {chips}
          {onClear && (
            <button type="button" className="button subtle list-tools-clear" onClick={onClear}>
              Clear filters
            </button>
          )}
        </div>
      )}
      <span className="list-tools-count tabular" aria-live="polite">
        {count}
      </span>
      {sort && <SortMenu {...sort} />}
    </div>
  )
}

/**
 * The list's order: a quiet button naming the order it is in, opening a menu of the orders. A value
 * picker with its value on the face, so it reads as a compact select rather than a pull-down of
 * actions (DESIGN.md: a rarely changed choice in tight space).
 */
function SortMenu<S extends string>({ value, options, onChange }: { value: S; options: ReadonlyArray<SortOption<S>>; onChange: (value: S) => void }) {
  const [menu, setMenu] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenu(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenu({ x: box.right - 180, y: box.bottom + 4 })
        }}
      >
        <ArrowUpDown /> {options.find((option) => option.id === value)?.label}
      </button>
      {menu && (
        <MenuLayer anchor={menu} label="Order" width={180} onClose={close}>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={value === option.id}
              className="menu-item"
              onClick={() => {
                onChange(option.id)
                close()
              }}
            >
              <span className="setups-menu-check">{value === option.id && <Check />}</span>
              {option.label}
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}
