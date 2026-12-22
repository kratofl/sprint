import { useEffect, useState } from 'react'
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
 * Several setups' values at once (Compare runs and the Runs card: one per run), in the order asked;
 * `missing` for a slot that asks for none or a sheet that could not be read. Each setup version is
 * fetched once however many slots ask for it, and again only when the versions asked for change.
 */
export function useSetupSheets(refs: ReadonlyArray<SetupRef | null>): SheetState[] {
  const slotKey = (ref: SetupRef) => `${ref.id}
${ref.version ?? ''}`
  const unique = [...new Map(refs.filter((ref): ref is SetupRef => ref !== null).map((ref) => [slotKey(ref), ref])).values()]
  const key = unique.map(slotKey).join('	')
  const [state, setState] = useState<{ key: string; sheets: ReadonlyMap<string, SetupSheet | null> } | null>(null)

  useEffect(() => {
    let cancelled = false
    // `unique` is this render's, the one whose `key` scheduled the fetch.
    void Promise.all(unique.map((ref) => bridge.setupSheet(ref.id, ref.version))).then((sheets) => {
      if (!cancelled) setState({ key, sheets: new Map(unique.map((ref, index) => [slotKey(ref), sheets[index]])) })
    })
    return () => {
      cancelled = true
    }
  }, [key])

  const fetched = state !== null && state.key === key ? state.sheets : null
  return refs.map((ref): SheetState => {
    if (ref === null) return { kind: 'missing' }
    if (fetched === null) return { kind: 'loading' }
    const sheet = fetched.get(slotKey(ref))
    return sheet ? { kind: 'ready', sheet } : { kind: 'missing' }
  })
}

/**
 * How each version of setup `id` drove, over the runs the driver put it on in Analysis; null
 * while loading, for no setup, or when it could not be read. Fetched again when `refresh` changes
 * (a save adds a version), keeping the last answer meanwhile.
 */
export function useSetupDriven(id: string | null, refresh = 0): SetupDriven[] | null {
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
  }, [id, refresh])

  return state !== null && state.id === id ? state.driven : null
}
