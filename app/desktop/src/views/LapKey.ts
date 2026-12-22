import { traceValueAt } from './AnalysisDomain'
import type { ChartSample, CorpusLap, LapChannelTrace } from './AnalysisDomain'

/** A lap by what the host keys it on. */
export type LapKey = { sessionId: string; lapNumber: number }

export const lapKeyOf = (lap: CorpusLap): LapKey => ({ sessionId: lap.sessionId, lapNumber: lap.lapNumber })
export const sameLap = (a: LapKey, b: LapKey): boolean => a.sessionId === b.sessionId && a.lapNumber === b.lapNumber

const ELAPSED = 'elapsedSeconds'

/** Points along the lap the time-gained line is drawn with. */
export const GAIN_SAMPLES = 500

/**
 * Seconds `lap` is ahead of `reference` at each point of the lap, from both laps' elapsed time:
 * positive where `lap` got there first. Null when either lap has no elapsed time recorded.
 */
export function timeGained(lap: LapChannelTrace, reference: LapChannelTrace, samples: number = GAIN_SAMPLES): ChartSample[] | null {
  if (!(ELAPSED in lap.channels) || !(ELAPSED in reference.channels)) return null
  const out: ChartSample[] = []
  for (let index = 0; index < samples; index++) {
    const x = index / (samples - 1)
    const mine = traceValueAt(lap, ELAPSED, x)
    const theirs = traceValueAt(reference, ELAPSED, x)
    if (mine !== null && theirs !== null) out.push({ x, y: theirs - mine })
  }
  return out
}
