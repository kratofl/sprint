import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type Ref } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { platform } from '../platform'
import { BuildMark } from './BuildMark'
import type { SprintMark } from './build'
import type { EditFocus, ShellCommand } from './commands'
import { menuEnabled, nextMenu, STRIP_CLOSED, stripKey, type MenuEntry, type ShellMenu, type StripState, type StripStep } from './menus'
import { shortcutLabel } from './shortcuts'


/** What App.tsx can ask of the strip: Alt or F10 puts the keyboard on it, or takes it back off. */
export type MenuStripHandle = { toggle: () => void }

// Inputs that hold text the clipboard can act on.
const TEXT_INPUTS = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number'])

/**
 * A press on the strip or a menu leaves the focus, and the selection, where they are: the Edit
 * menu acts on the field the driver was in. Moving the focus is mousedown's default.
 */
const keepFocus = (event: ReactMouseEvent): void => event.preventDefault()

/** Reads what has the keyboard, for the Edit menu: a text field, and whether anything is selected. */
function readEditFocus(): EditFocus {
  const element = document.activeElement
  if (element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type))) {
    return { field: !element.readOnly && !element.disabled, selection: element.selectionStart !== null && element.selectionStart !== element.selectionEnd }
  }
  const selection = (window.getSelection()?.toString() ?? '') !== ''
  return { field: element instanceof HTMLElement && element.isContentEditable, selection }
}

/**
 * The menu strip: a 32px row across the top of the window, on the window's colour, the same on
 * every OS. At its left, over the rail, the Sprint mark; then the six menus (shell/menus.ts), the
 * same on every page.
 * The strip is the window's title bar: Windows' caption buttons overlay its right end, macOS's
 * traffic lights its left end (the brand cell leaves them room; styles.css), its empty part drags
 * the window, and a double-click there maximises or zooms it.
 *
 * Opening a menu never takes the focus or the selection from the page, so the Edit menu acts on the
 * field the driver was in. The keyboard reaches the strip with Alt or F10 (App.tsx); the strip then
 * holds the focus and points at its highlighted title or item (aria-activedescendant), and hands
 * the focus back when it closes, unless the driver closed it by going elsewhere (a press outside it,
 * the focus moving to the page). While it is in use it takes the menu keys before the page does.
 */
export function MenuStrip({
  menus,
  mark,
  onOpen,
  ref,
}: {
  menus: ShellMenu[]
  mark: SprintMark
  /** A menu opened, or the keyboard arrived: what had the keyboard then, for the Edit menu. */
  onOpen: (focus: EditFocus) => void
  ref?: Ref<MenuStripHandle>
}) {
  const [state, setState] = useState<StripState>(STRIP_CLOSED)
  const barRef = useRef<HTMLDivElement>(null)
  // Where the focus was when the keyboard arrived: it goes back there when the strip closes.
  const returnFocus = useRef<HTMLElement | null>(null)
  const flyoutRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef(new Map<number, HTMLButtonElement>())
  const [submenuAt, setSubmenuAt] = useState<{ item: number; left: number; top: number } | null>(null)

  const close = (): void => {
    setState(STRIP_CLOSED)
    const target = returnFocus.current
    returnFocus.current = null
    if (target?.isConnected && target !== document.body) target.focus()
    // Nothing had the focus before: it leaves the strip rather than stay on the closed bar.
    else if (barRef.current?.contains(document.activeElement)) barRef.current.blur()
  }

  // Closes the strip where the driver went elsewhere (a press outside it, the focus moving off it):
  // the focus stays where they put it.
  const dismiss = (): void => {
    returnFocus.current = null
    setState(STRIP_CLOSED)
  }

  // Closes the strip first, so the focus is back on the page when the command runs.
  const apply = (next: StripStep): void => {
    if (next.state.kind === 'closed') close()
    else setState(next.state)
    next.run?.run()
  }

  useImperativeHandle(
    ref,
    () => ({
      toggle: () => {
        if (state.kind !== 'closed') {
          close()
          return
        }
        // Not behind a dialog: the menus are for the window, and a dialog has the window.
        if (document.querySelector('[aria-modal="true"]')) return
        const first = nextMenu(menus, null, 1)
        if (first === null) return
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        onOpen(readEditFocus())
        setState({ kind: 'focused', menu: first })
        barRef.current?.focus()
      },
    }),
    // `close` and `onOpen` read only refs and setters.
    [state.kind, menus, onOpen],
  )

  // While the strip is in use it takes the menu keys first (capture, before the page sees them).
  // It closes when the window loses the focus, and on a press anywhere outside it (the rail, a
  // field): an open menu's layer catches presses on the page, but with only the keyboard on the
  // strip the page takes them.
  useEffect(() => {
    if (state.kind === 'closed') return
    const onKeyDown = (event: KeyboardEvent): void => {
      const next = stripKey(menus, state, event.key)
      if (!next) return
      event.preventDefault()
      event.stopPropagation()
      apply(next)
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node && barRef.current?.contains(event.target))) dismiss()
    }
    const onBlur = (): void => close()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  })

  // A submenu opens beside its item: measured once the open menu is laid out.
  const subItem = state.kind === 'open' && state.submenu !== null ? state.item : null
  const openIndex = state.kind === 'open' ? state.menu : null
  useLayoutEffect(() => {
    const flyout = flyoutRef.current
    const item = subItem === null ? undefined : itemRefs.current.get(subItem)
    if (subItem === null || !flyout || !item) {
      setSubmenuAt(null)
      return
    }
    // Its first item level with the parent item: the flyout's 1px edge and 4px padding line up.
    setSubmenuAt({ item: subItem, left: flyout.offsetLeft + flyout.offsetWidth + 1, top: flyout.offsetTop + item.offsetTop - 4 })
  }, [subItem, openIndex])

  const pressTitle = (index: number): void => {
    if (state.kind === 'open' && state.menu === index) {
      close()
      return
    }
    if (state.kind === 'closed') onOpen(readEditFocus())
    setState({ kind: 'open', menu: index, item: null, submenu: null, via: 'pointer' })
  }

  const run = (command: ShellCommand): void => apply({ state: STRIP_CLOSED, run: command })

  const titleId = (menu: ShellMenu) => `menu-strip-${menu.id}`
  const itemId = (menu: ShellMenu, index: number, sub: number | null = null) => `menu-strip-${menu.id}-${index}${sub === null ? '' : `-${sub}`}`

  // What the keyboard is on: a title, an item, or an item in the submenu.
  const activeId = ((): string | undefined => {
    if (state.kind === 'closed') return undefined
    const menu = menus[state.menu]
    if (!menu) return undefined
    if (state.kind === 'focused' || state.item === null) return titleId(menu)
    if (state.submenu !== null && state.submenu.item !== null) return itemId(menu, state.item, state.submenu.item)
    return itemId(menu, state.item)
  })()

  return (
    <div className="menu-strip-row">
      <div className="menu-strip-brand">
        <BuildMark mark={mark} />
      </div>
      <div
        ref={barRef}
        className={state.kind === 'closed' ? 'menu-strip' : 'menu-strip active'}
        role="menubar"
        aria-label="Menu"
        tabIndex={-1}
        aria-activedescendant={activeId}
        // The keyboard left the strip for the page (a click, a view taking the focus): it closes
        // there. Focus going nowhere is the whole window losing it, which closes the strip above
        // and hands the focus back, unless the page still has the focus once that has settled.
        onBlur={(event) => {
          if (state.kind === 'closed') return
          const to = event.relatedTarget
          if (to instanceof Node) {
            if (!event.currentTarget.contains(to)) dismiss()
            return
          }
          setTimeout(() => {
            if (document.hasFocus() && !barRef.current?.contains(document.activeElement)) dismiss()
          }, 0)
        }}
      >
        {/* A press anywhere outside the open menu closes it, as with the app's other menus, and
            leaves the focus where it was. */}
        {state.kind === 'open' ? (
          <div
            className="menu-layer menu-strip-layer"
            // On the mouse event, not the pointer one: closing removes the layer, and the press
            // that follows would land on nothing and take the focus off the page.
            onMouseDown={(event) => {
              keepFocus(event)
              close()
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              close()
            }}
          />
        ) : null}
        {menus.map((menu, index) => {
          const enabled = menuEnabled(menu)
          const open = state.kind === 'open' && state.menu === index
          const focused = state.kind === 'focused' && state.menu === index
          return (
            <div key={menu.id} role="none" className="menu-strip-menu">
              <button
                id={titleId(menu)}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-disabled={enabled ? undefined : true}
                className={['menu-strip-title', open ? 'open' : '', focused ? 'focused' : ''].filter(Boolean).join(' ')}
                onPointerDown={() => {
                  if (enabled) pressTitle(index)
                }}
                onMouseDown={keepFocus}
                // Once a menu is open, the pointer moving onto another title opens that one.
                onPointerEnter={() => {
                  if (enabled && state.kind === 'open' && state.menu !== index) setState({ kind: 'open', menu: index, item: null, submenu: null, via: state.via })
                }}
              >
                {menu.label}
              </button>
              {open && state.kind === 'open' ? (
                <>
                  <Flyout
                    flyoutRef={flyoutRef}
                    label={menu.label}
                    entries={menu.entries}
                    highlighted={state.item}
                    submenuOpen={state.submenu !== null}
                    idOf={(entry) => itemId(menu, entry)}
                    itemRef={(entry, element) => {
                      if (element) itemRefs.current.set(entry, element)
                      else itemRefs.current.delete(entry)
                    }}
                    onHover={(entry) => setState({ ...state, item: entry, submenu: menu.entries[entry]?.kind === 'submenu' ? { item: null } : null })}
                    onPick={run}
                    onOpenSubmenu={(entry) => setState({ ...state, item: entry, submenu: { item: null } })}
                  />
                  {state.submenu !== null && state.item !== null && submenuAt?.item === state.item ? (
                    <SubmenuFlyout
                      entry={menu.entries[state.item]}
                      at={submenuAt}
                      highlighted={state.submenu.item}
                      idOf={(entry) => (state.item === null ? '' : itemId(menu, state.item, entry))}
                      onHover={(entry) => setState({ ...state, submenu: { item: entry } })}
                      onPick={run}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** A group's small head in a menu, in place of a rule. */
function MenuHead({ label }: { label: string }) {
  return (
    <span className="menu-head" role="presentation">
      {label}
    </span>
  )
}

/** A menu's flyout under its title: its commands under their group heads, and the Go to submenu's item. */
function Flyout({
  flyoutRef,
  label,
  entries,
  highlighted,
  submenuOpen,
  idOf,
  itemRef,
  onHover,
  onPick,
  onOpenSubmenu,
}: {
  flyoutRef: Ref<HTMLDivElement>
  label: string
  entries: MenuEntry[]
  highlighted: number | null
  submenuOpen: boolean
  idOf: (entry: number) => string
  itemRef: (entry: number, element: HTMLButtonElement | null) => void
  onHover: (entry: number) => void
  onPick: (command: ShellCommand) => void
  onOpenSubmenu: (entry: number) => void
}) {
  return (
    <div ref={flyoutRef} className="menu-flyout menu-strip-flyout" role="menu" aria-label={label} onMouseDown={keepFocus}>
      {entries.map((entry, index) =>
        entry.kind === 'head' ? (
          <MenuHead key={`head-${index}`} label={entry.label} />
        ) : entry.kind === 'submenu' ? (
          <button
            key={entry.label}
            ref={(element) => itemRef(index, element)}
            id={idOf(index)}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-haspopup="menu"
            aria-expanded={highlighted === index && submenuOpen}
            className={highlighted === index ? 'menu-item selected' : 'menu-item'}
            onPointerEnter={() => onHover(index)}
            onClick={() => onOpenSubmenu(index)}
          >
            <entry.icon />
            <span className="menu-item-label">{entry.label}</span>
            <ChevronRight />
          </button>
        ) : (
          <CommandItem
            key={entry.command.id}
            itemRef={(element) => itemRef(index, element)}
            id={idOf(index)}
            command={entry.command}
            highlighted={highlighted === index}
            onHover={() => onHover(index)}
            onPick={onPick}
          />
        ),
      )}
    </div>
  )
}

/** The submenu beside its item (the View menu's Go to). */
function SubmenuFlyout({
  entry,
  at,
  highlighted,
  idOf,
  onHover,
  onPick,
}: {
  entry: MenuEntry | undefined
  at: { left: number; top: number }
  highlighted: number | null
  idOf: (entry: number) => string
  onHover: (entry: number) => void
  onPick: (command: ShellCommand) => void
}) {
  if (entry?.kind !== 'submenu') return null
  return (
    <div className="menu-flyout menu-strip-flyout" role="menu" aria-label={entry.label} style={{ left: at.left, top: at.top }} onMouseDown={keepFocus}>
      {entry.entries.map((child, index) =>
        child.kind === 'command' ? (
          <CommandItem
            key={child.command.id}
            id={idOf(index)}
            command={child.command}
            highlighted={highlighted === index}
            onHover={() => onHover(index)}
            onPick={onPick}
          />
        ) : child.kind === 'head' ? (
          <MenuHead key={`head-${index}`} label={child.label} />
        ) : null,
      )}
    </div>
  )
}

/** One command: its icon, its label, its key as a key cap, and its tick when it is a ticked checkbox. Greyed while it does not apply. */
function CommandItem({
  itemRef,
  id,
  command,
  highlighted,
  onHover,
  onPick,
}: {
  itemRef?: (element: HTMLButtonElement | null) => void
  id: string
  command: ShellCommand
  highlighted: boolean
  onHover: () => void
  onPick: (command: ShellCommand) => void
}) {
  const checkbox = command.checked !== null
  const Icon = command.icon
  const key = command.shortcut ? shortcutLabel(platform, command.shortcut) : ''
  return (
    <button
      ref={itemRef}
      id={id}
      type="button"
      role={checkbox ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkbox ? command.checked === true : undefined}
      tabIndex={-1}
      disabled={!command.enabled}
      className={highlighted ? 'menu-item selected' : 'menu-item'}
      onPointerEnter={onHover}
      onClick={() => onPick(command)}
    >
      <Icon />
      <span className="menu-item-label">{command.label}</span>
      {key !== '' ? <kbd className="kbd">{key}</kbd> : null}
      {command.checked ? (
        <span className="menu-item-check">
          <Check />
        </span>
      ) : null}
    </button>
  )
}
