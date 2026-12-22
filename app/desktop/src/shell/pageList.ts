import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * What the shell's list keys do on a list page (Sessions, Plans, Setups, Dashes, the Devices
 * sidebar): ↑ ↓ or J K move the pick to the next row, Enter opens the picked row, T folds or
 * unfolds its group. Null where it does not apply (a page without a list, rows that do not open).
 * There is no peek: Space on a focused row picks it, as a click does.
 */
export type PageList = {
  move: ((step: 1 | -1) => void) | null
  open: (() => void) | null
  fold: (() => void) | null
}

export const NO_PAGE_LIST: PageList = { move: null, open: null, fold: null }

/** App provides the setter (the shell's commands read it); a list page registers its list. */
export const PageListContext = createContext<(list: PageList) => void>(() => {})

const ACTIONS: readonly (keyof PageList)[] = ['move', 'open', 'fold']

/**
 * Registers the page's list while it shows, as sessionActions.ts does the Session menu. After a
 * move, the picked row (`picked`, a selector such as '.planner-row.selected') scrolls into view.
 *
 *   usePageList({ move: (step) => setPicked(stepKey(keys, picked, step)), open: …, fold: … }, '.planner-row.selected')
 */
export function usePageList(list: PageList, picked: string): void {
  const register = useContext(PageListContext)
  const latest = useRef({ list, picked })
  useLayoutEffect(() => {
    latest.current = { list, picked }
  })
  const present = ACTIONS.filter((action) => list[action] !== null).join(',')

  useEffect(() => {
    const on = new Set(present.split(','))
    register({
      move: on.has('move')
        ? (step) => {
            latest.current.list.move?.(step)
            // After the pick has been drawn.
            requestAnimationFrame(() => document.querySelector(latest.current.picked)?.scrollIntoView({ block: 'nearest' }))
          }
        : null,
      open: on.has('open') ? () => latest.current.list.open?.() : null,
      fold: on.has('fold') ? () => latest.current.list.fold?.() : null,
    })
    return () => register(NO_PAGE_LIST)
  }, [present, register])
}

/** usePageList for a page that only knows its list after an early return (a loading skeleton). */
export function PageListKeys({ list, picked }: { list: PageList; picked: string }): null {
  usePageList(list, picked)
  return null
}

/**
 * The key `step` rows on from `current` among `keys` (the rows as shown, in order); the ends stop
 * there. With nothing picked, or a pick no longer shown, ↓ picks the first row and ↑ the last.
 */
export function stepKey(keys: readonly string[], current: string | null, step: 1 | -1): string | null {
  if (keys.length === 0) return null
  const index = current === null ? -1 : keys.indexOf(current)
  if (index < 0) return (step === 1 ? keys[0] : keys[keys.length - 1]) ?? null
  return keys[Math.min(keys.length - 1, Math.max(0, index + step))] ?? null
}

/** `folded` with `key` folded if it was open, or opened if it was folded. */
export function toggleFold(folded: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(folded)
  if (!next.delete(key)) next.add(key)
  return next
}

/** A list's folded groups, by key: local to the page, like its picks. */
export function useFolds(): { folded: ReadonlySet<string>; toggle: (key: string) => void } {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = useCallback((key: string) => setFolded((current) => toggleFold(current, key)), [])
  return { folded, toggle }
}
