// Undo and redo over the layouts one pit wall window saved (PitWallRoot.tsx). Pure: the window
// keeps the history, records each layout it replaces, and saves what undo or redo hands back.

/** How many steps back a window keeps. */
export const HISTORY_LIMIT = 50

export type History<T> = { past: readonly T[]; future: readonly T[] }

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] })

/** A new edit replaced `before`: it becomes the newest step back, and the steps forward are gone. */
export const record = <T>(history: History<T>, before: T): History<T> => ({ past: [...history.past, before].slice(-HISTORY_LIMIT), future: [] })

/** One step back from `current`: the layout to save and the history after it; null with nothing to undo. */
export const undo = <T>(history: History<T>, current: T): { history: History<T>; layout: T } | null => {
  const layout = history.past.at(-1)
  if (layout === undefined) return null
  return { layout, history: { past: history.past.slice(0, -1), future: [current, ...history.future] } }
}

/** One step forward again; null with nothing undone. */
export const redo = <T>(history: History<T>, current: T): { history: History<T>; layout: T } | null => {
  const layout = history.future[0]
  if (layout === undefined) return null
  return { layout, history: { past: [...history.past, current].slice(-HISTORY_LIMIT), future: history.future.slice(1) } }
}
