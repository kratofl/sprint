import { useEffect, useRef, useState } from 'react'
import { bridge } from '../bridge'
import { isTraceUsable, parseLapChannelTrace } from './AnalysisDomain'
import type { CorpusLap, LapChannelTrace } from './AnalysisDomain'

/** A lap's trace: fetching, drawn, or fetched but unusable (a lap without channels is never fetched). */
export type TraceState = { kind: 'loading' } | { kind: 'ready'; trace: LapChannelTrace } | { kind: 'unavailable' }

// A lap by its number and session, "5:session-id": the number never holds the colon.
const keyOf = (lap: CorpusLap): string => `${lap.lapNumber}:${lap.sessionId}`

/**
 * The traces of the compare set, by lap. Lap traces are fetched on demand (bridge.analysisTrace),
 * never held in polled state — a trace is a few hundred KB, too large to poll every frame. A lap
 * stays fetched while it is in the set, so adding one fetches only that one; one that leaves is
 * let go. What it returns answers for any lap: loading until its trace has come.
 */
export function useLapTraces(laps: readonly CorpusLap[]): (lap: CorpusLap) => TraceState {
  const cache = useRef(new Map<string, TraceState>())
  const [, setVersion] = useState(0)
  const mounted = useRef(true)
  const wanted = laps.filter((lap) => lap.hasChannels).map(keyOf)
  const key = wanted.join('\u0000')

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    const keys = key === '' ? [] : key.split('\u0000')
    for (const held of [...cache.current.keys()]) if (!keys.includes(held) && cache.current.get(held)?.kind !== 'loading') cache.current.delete(held)
    for (const wantedKey of keys) {
      if (cache.current.has(wantedKey)) continue
      cache.current.set(wantedKey, { kind: 'loading' })
      const colon = wantedKey.indexOf(':')
      void bridge
        .analysisTrace(wantedKey.slice(colon + 1), Number(wantedKey.slice(0, colon)))
        .then(
          (raw): TraceState => {
            const trace = parseLapChannelTrace(raw)
            return trace && isTraceUsable(trace) ? { kind: 'ready', trace } : { kind: 'unavailable' }
          },
          // A failed fetch must not leave the lap loading for good.
          (): TraceState => ({ kind: 'unavailable' }),
        )
        .then((state) => {
          cache.current.set(wantedKey, state)
          if (mounted.current) setVersion((version) => version + 1)
        })
    }
  }, [key])

  return (lap) => cache.current.get(keyOf(lap)) ?? (lap.hasChannels ? { kind: 'loading' } : { kind: 'unavailable' })
}
