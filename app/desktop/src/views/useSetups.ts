import { useEffect, useRef, useState } from 'react'
import { bridge } from '../bridge'
import type { SetupDriven, SetupLibrary, SetupRef, SetupSheet } from './SetupsDomain'

export type LibraryState = { kind: 'loading' } | SetupLibrary

/**
 * The game's setups, fetched on demand (bridge.setups) rather than polled: the host reads the
 * game's setup folder for it. Fetched again whenever `refresh` changes, so coming back to the
 * list shows what the game saved meanwhile. Keeps the last list on screen while it refreshes.
 */
export function useSetupLibrary(refresh: number): LibraryState {
  const [state, setState] = useState<LibraryState>({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    void bridge.setups().then((library) => {
      if (!cancelled) setState(library)
    })
    return () => {
      cancelled = true
    }
  }, [refresh])

  return state
}

export type SheetState = { kind: 'loading' } | { kind: 'ready'; sheet: SetupSheet } | { kind: 'missing' }

/**
 * One setup's values, fetched when the setup or version asked for changes, and again when
 * `refresh` does (after a tag) with the shown sheet kept meanwhile; null asks for none.
 */
export function useSetupSheet(ref: SetupRef | null, refresh = 0): SheetState {
  const [state, setState] = useState<{ key: string; sheet: SheetState } | null>(null)
  const id = ref?.id ?? null
  const version = ref?.version ?? null
  const key = `${id ?? ''}
${version ?? ''}`

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    void bridge.setupSheet(id, version).then((sheet) => {
      if (!cancelled) setState({ key, sheet: sheet ? { kind: 'ready', sheet } : { kind: 'missing' } })
    })
    return () => {
      cancelled = true
    }
  }, [id, version, key, refresh])

  return state !== null && state.key === key ? state.sheet : { kind: 'loading' }
}

/**
 * Several setups' values at once (Compare runs: one per run), in the order asked; null for a
 * slot that asks for none, a missing sheet, or one still loading. Fetched again when the refs change.
 */
export function useSetupSheets(refs: ReadonlyArray<SetupRef | null>): Array<SetupSheet | null> {
  const key = JSON.stringify(refs.map((ref) => (ref ? [ref.id, ref.version] : null)))
  const [state, setState] = useState<{ key: string; sheets: Array<SetupSheet | null> } | null>(null)
  // The refs as of the latest render; the fetch runs only when what they name (`key`) changes.
  const latest = useRef(refs)
  latest.current = refs

  useEffect(() => {
    let cancelled = false
    const asked = latest.current.map((ref) => (ref ? bridge.setupSheet(ref.id, ref.version) : Promise.resolve(null)))
    void Promise.all(asked).then((sheets) => {
      if (!cancelled) setState({ key, sheets })
    })
    return () => {
      cancelled = true
    }
  }, [key])

  return state !== null && state.key === key ? state.sheets : refs.map(() => null)
}

/**
 * How each version of setup `id` drove, over the runs the driver put it on in Analysis; null
 * while loading, for no setup, or when it could not be read.
 */
export function useSetupDriven(id: string | null): SetupDriven[] | null {
  const [state, setState] = useState<{ id: string; driven: SetupDriven[] | null } | null>(null)

  useEffect(() => {
    if (id === null) return
    let cancelled = false
    void bridge.setupDriven(id).then((driven) => {
      if (!cancelled) setState({ id, driven })
    })
    return () => {
      cancelled = true
    }
  }, [id])

  return state !== null && state.id === id ? state.driven : null
}
