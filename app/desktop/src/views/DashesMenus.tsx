import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Check, ChevronRight, Copy, FileUp, Folder, Pencil, Plus, Trash2 } from 'lucide-react'
import type { DashCategoryLists } from '../bridge'
import { MenuLayer, enabledItems, moveFocus, type MenuAnchor } from '../shell/Menu'

const MENU_WIDTH = 228
const SUBMENU_WIDTH = 200

/** The category picker's width, for placing it under its button. */
export const CATEGORY_PICKER_WIDTH = SUBMENU_WIDTH

/**
 * One dash's menu (its ⋯, a right-click, Shift+F10): Edit, Duplicate, the Category submenu, Export,
 * and Delete last. In the submenu (the built-in categories, then yours under their head) the dash's
 * own category carries a check; picking it again takes the dash out of it, back to Other.
 */
export function DashMenu({
  anchor,
  dashName,
  category,
  categories,
  onClose,
  onEdit,
  onDuplicate,
  onSetCategory,
  onNewCategory,
  onExport,
  onDelete,
}: {
  anchor: MenuAnchor
  dashName: string
  /** The dash's category, or null for Other. */
  category: string | null
  categories: DashCategoryLists
  onClose: () => void
  onEdit: () => void
  onDuplicate: () => void
  onSetCategory: (category: string | null) => void
  onNewCategory: () => void
  /** Saves the dash as a .sprintdash file to share. */
  onExport: () => void
  onDelete: () => void
}) {
  const [submenuAt, setSubmenuAt] = useState<{ x: number; y: number; focus: boolean } | null>(null)
  const categoryItem = useRef<HTMLButtonElement | null>(null)
  const submenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (submenuAt?.focus) enabledItems(submenuRef.current)[0]?.focus()
  }, [submenuAt])

  const run = (action: () => void) => () => {
    onClose()
    action()
  }

  // The submenu opens beside the Category item, on the left when the right would leave the window.
  const openSubmenu = (focus: boolean): void => {
    const item = categoryItem.current?.getBoundingClientRect()
    if (!item) return
    const right = item.right + 6
    setSubmenuAt({ x: right + SUBMENU_WIDTH > window.innerWidth - 8 ? item.left - SUBMENU_WIDTH - 6 : right, y: item.top - 4, focus })
  }

  const closeSubmenu = (): void => {
    setSubmenuAt(null)
    categoryItem.current?.focus()
  }

  const onSubmenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeSubmenu()
    } else if (event.key === 'Tab') {
      event.preventDefault()
      onClose()
    } else {
      event.stopPropagation()
      if (moveFocus(submenuRef.current, event.key)) event.preventDefault()
    }
  }

  const categoryOption = (name: string) => (
    <button
      key={name}
      type="button"
      role="menuitemradio"
      aria-checked={category === name}
      className="menu-item"
      onClick={run(() => onSetCategory(category === name ? null : name))}
    >
      <span className="menu-item-label">{name}</span>
      {category === name && <Check className="menu-item-check" />}
    </button>
  )

  const submenu = submenuAt && (
    <div
      ref={submenuRef}
      className="menu-flyout"
      role="menu"
      aria-label="Category"
      style={{ left: submenuAt.x, top: Math.max(8, Math.min(submenuAt.y, window.innerHeight - 280)), width: SUBMENU_WIDTH }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={onSubmenuKeyDown}
    >
      {categories.builtIn.map(categoryOption)}
      <span className="menu-head" role="presentation">
        Yours
      </span>
      {categories.custom.map(categoryOption)}
      <button type="button" role="menuitem" className="menu-item" onClick={run(onNewCategory)}>
        <Plus />
        <span className="menu-item-label">New category…</span>
      </button>
    </div>
  )

  return (
    <MenuLayer
      anchor={anchor}
      label={`${dashName} actions`}
      width={MENU_WIDTH}
      onClose={onClose}
      beside={submenu}
    >
      <button type="button" role="menuitem" className="menu-item" onClick={run(onEdit)} onPointerEnter={() => setSubmenuAt(null)}>
        <Pencil />
        <span className="menu-item-label">Edit</span>
        <kbd className="kbd">Enter</kbd>
      </button>
      <button type="button" role="menuitem" className="menu-item" onClick={run(onDuplicate)} onPointerEnter={() => setSubmenuAt(null)}>
        <Copy />
        <span className="menu-item-label">Duplicate</span>
      </button>
      <button
        ref={categoryItem}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={submenuAt !== null}
        className={submenuAt ? 'menu-item selected' : 'menu-item'}
        onPointerEnter={() => openSubmenu(false)}
        onClick={() => openSubmenu(true)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openSubmenu(true)
          }
        }}
      >
        <Folder />
        <span className="menu-item-label">Category</span>
        <ChevronRight />
      </button>
      <button type="button" role="menuitem" className="menu-item" onClick={run(onExport)} onPointerEnter={() => setSubmenuAt(null)}>
        <FileUp />
        <span className="menu-item-label">Export…</span>
      </button>
      <button type="button" role="menuitem" className="menu-item destructive" onClick={run(onDelete)} onPointerEnter={() => setSubmenuAt(null)}>
        <Trash2 />
        <span className="menu-item-label">Delete…</span>
        <kbd className="kbd">Del</kbd>
      </button>
    </MenuLayer>
  )
}

/** A custom category's ⋯ beside its heading: Rename and Delete. */
export function CategoryMenu({ anchor, name, onClose, onRename, onDelete }: { anchor: MenuAnchor; name: string; onClose: () => void; onRename: () => void; onDelete: () => void }) {
  const run = (action: () => void) => () => {
    onClose()
    action()
  }
  return (
    <MenuLayer anchor={anchor} label={`${name} actions`} width={200} onClose={onClose}>
      <button type="button" role="menuitem" className="menu-item" onClick={run(onRename)}>
        <Pencil />
        <span className="menu-item-label">Rename…</span>
      </button>
      <button type="button" role="menuitem" className="menu-item destructive" onClick={run(onDelete)}>
        <Trash2 />
        <span className="menu-item-label">Delete…</span>
      </button>
    </MenuLayer>
  )
}

/**
 * The property panel's category picker: the built-in categories and Other, then your own under
 * their head, the dash's own checked; New category… last. A pick applies at once.
 */
export function CategoryPicker({
  anchor,
  category,
  categories,
  onClose,
  onSetCategory,
  onNewCategory,
}: {
  anchor: MenuAnchor
  /** The dash's category, or null for Other. */
  category: string | null
  categories: DashCategoryLists
  onClose: () => void
  onSetCategory: (category: string | null) => void
  onNewCategory: () => void
}) {
  const run = (action: () => void) => () => {
    onClose()
    action()
  }
  const option = (name: string, value: string | null) => (
    <button key={name} type="button" role="menuitemradio" aria-checked={category === value} className="menu-item" onClick={run(() => onSetCategory(value))}>
      <span className="menu-item-label">{name}</span>
      {category === value && <Check className="menu-item-check" />}
    </button>
  )
  return (
    <MenuLayer anchor={anchor} label="Category" width={SUBMENU_WIDTH} onClose={onClose}>
      {categories.builtIn.map((name) => option(name, name))}
      {option('Other', null)}
      <span className="menu-head" role="presentation">
        Yours
      </span>
      {categories.custom.map((name) => option(name, name))}
      <button type="button" role="menuitem" className="menu-item" onClick={run(onNewCategory)}>
        <Plus />
        <span className="menu-item-label">New category…</span>
      </button>
    </MenuLayer>
  )
}
