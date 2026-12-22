import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react'

/**
 * What the Session menu can do on the page showing: open the entry's best lap; in the lap detail
 * step to the lap before, after or the fastest, add a lap to compare, remove one, make the shown lap
 * the one the HUD drives against, and move between the workbook's pages (`showPage` by index, the
 * 1–9 keys). `shareLap` (File › Share this lap…) saves the shown lap as a lap file to send. Null
 * where it does not apply, so the menu greys it.
 */
export type SessionActions = {
  openBestLap: (() => void) | null
  lapBefore: (() => void) | null
  lapAfter: (() => void) | null
  fastestLap: (() => void) | null
  addLap: (() => void) | null
  removeFromCompare: (() => void) | null
  driveAgainst: (() => void) | null
  shareLap: (() => void) | null
  nextPage: (() => void) | null
  previousPage: (() => void) | null
  /** Shows the page at an index; null outside the lap detail. `pageCount` says how many there are. */
  showPage: ((index: number) => void) | null
  pageCount: number
}

export const NO_SESSION_ACTIONS: SessionActions = {
  openBestLap: null,
  lapBefore: null,
  lapAfter: null,
  fastestLap: null,
  addLap: null,
  removeFromCompare: null,
  driveAgainst: null,
  shareLap: null,
  nextPage: null,
  previousPage: null,
  showPage: null,
  pageCount: 0,
}

type Action = Exclude<keyof SessionActions, 'showPage' | 'pageCount'>

const ACTIONS: readonly Action[] = ['openBestLap', 'lapBefore', 'lapAfter', 'fastestLap', 'addLap', 'removeFromCompare', 'driveAgainst', 'shareLap', 'nextPage', 'previousPage']

/** App provides the setter (the shell's commands read it); Sessions registers what it has. */
export const SessionActionsContext = createContext<(actions: SessionActions) => void>(() => {})

/**
 * Registers the page's session actions while it shows, as pageTools.ts does Filter and Display.
 * The shell always calls the latest functions; it re-registers only when one comes or goes.
 *
 *   useSessionActions({ ...NO_SESSION_ACTIONS, openBestLap: best ? () => openLap(best) : null })
 */
export function useSessionActions(actions: SessionActions): void {
  const register = useContext(SessionActionsContext)
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  // Which actions there are, and how many pages (-1: no pages here): a change to either re-registers.
  const present = ACTIONS.filter((action) => actions[action] !== null).join(',')
  const pages = actions.showPage === null ? -1 : actions.pageCount

  useEffect(() => {
    const on = new Set(present.split(','))
    const wrapped: SessionActions = { ...NO_SESSION_ACTIONS }
    for (const action of ACTIONS) wrapped[action] = on.has(action) ? () => latest.current[action]?.() : null
    if (pages >= 0) {
      wrapped.showPage = (index) => latest.current.showPage?.(index)
      wrapped.pageCount = pages
    }
    register(wrapped)
    return () => register(NO_SESSION_ACTIONS)
  }, [present, pages, register])
}
