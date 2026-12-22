import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** The two tools a list page can have in its toolbar: Filter (F) and Display (D). */
export type PageTool = 'filter' | 'display'

/**
 * What the current page lets the shell's commands do; null where it has none, so the menu greys
 * it: View › Filter… and Display… (F, D), Edit › Find… (Ctrl+F, the sidebar's search), and View ›
 * Edit page and Reset to Sprint's layout (on a page with Edit page; null while it is on, or while
 * the page is as Sprint ships it).
 */
export type PageTools = {
  filter: (() => void) | null
  display: (() => void) | null
  find: (() => void) | null
  edit: (() => void) | null
  reset: (() => void) | null
}

export const NO_PAGE_TOOLS: PageTools = { filter: null, display: null, find: null, edit: null, reset: null }

/** App provides the setter (the shell's commands read it). Each hook below registers only its own tools. */
export const PageToolsContext = createContext<(tools: Partial<PageTools>) => void>(() => {})

/**
 * Registers some of the page's tools while it shows; the shell always calls the latest function,
 * and re-registers only when one comes or goes.
 */
function useRegister(tools: Partial<PageTools>): void {
  const register = useContext(PageToolsContext)
  const latest = useRef(tools)
  useLayoutEffect(() => {
    latest.current = tools
  })
  const keys = TOOLS.filter((key) => key in tools)
  const present = keys.filter((key) => tools[key] !== null).join(',')
  const all = keys.join(',')

  useEffect(() => {
    const on = new Set(present.split(','))
    const wrapped: Partial<PageTools> = {}
    const cleared: Partial<PageTools> = {}
    for (const key of TOOLS.filter((candidate) => all.split(',').includes(candidate))) {
      wrapped[key] = on.has(key) ? () => latest.current[key]?.() : null
      cleared[key] = null
    }
    register(wrapped)
    return () => register(cleared)
  }, [present, all, register])
}

const TOOLS: readonly (keyof PageTools)[] = ['filter', 'display', 'find', 'edit', 'reset']

/**
 * A page's Filter and Display: which of the two is open, and the registration that lets the
 * shell's menu items and keys open them while the page shows (`has`). FilterBar.tsx and
 * DisplayButton.tsx draw them from `open`.
 *
 *   const tools = usePageTools({ filter: true, display: true })
 *   <FilterButton open={tools.open === 'filter'} onOpenChange={(on) => tools.setOpen(on ? 'filter' : null)} … />
 */
export function usePageTools(has: { filter: boolean; display: boolean }): { open: PageTool | null; setOpen: (tool: PageTool | null) => void } {
  const [open, setOpen] = useState<PageTool | null>(null)
  useRegister({ filter: has.filter ? () => setOpen('filter') : null, display: has.display ? () => setOpen('display') : null })
  return { open, setOpen }
}

/**
 * A page's Edit page and its reset, for View › Edit page and Reset to Sprint's layout: `edit` turns
 * Edit page on (null while it is), `reset` puts back Sprint's layout (null while there is nothing to
 * put back).
 */
export function usePageLayout(edit: (() => void) | null, reset: (() => void) | null): void {
  useRegister({ edit, reset })
}

/** The page's own search (the sidebar's), for Edit › Find… and Ctrl+F (⌘F): `focus` puts the keyboard in it. */
export function usePageFind(focus: () => void): void {
  useRegister({ find: focus })
}
