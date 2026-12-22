import { chartScaleFor } from './AnalysisDomain'
import type { CorpusLap, CorpusRun, CorpusSession } from './AnalysisDomain'
import { kindName } from './SessionsDomain'

/**
 * The weekend page's pace chart (docs/design/DESIGN.md → Sessions): every lap of the entry a dot in
 * the order driven, its sessions as bands side by side, faster higher. Clean laps are joined; a
 * line breaks at out-, in- and pit laps and at laps far off the pace, which sit faded on the
 * floor, and where laps are missing; a ring marks each run's best. Positions are fractions of the plot (x from the left, y from
 * the top), so the view draws them at any width. Pure.
 */

/** Why a lap sits on the floor: out of the pits, into them, through them mid-run, the race's start, or far off the pace. */
export type OffLap = 'Out' | 'In' | 'Pit' | 'Start' | 'Slow'

export type PaceDot = {
  lap: CorpusLap
  x: number
  /** 1 (the floor) for a lap that is off. */
  y: number
  off: OffLap | null
  /** The fastest clean lap of its run. */
  runBest: boolean
}

export type PaceBand = {
  session: CorpusSession
  /** "Practice". */
  title: string
  /** "3 runs", "1 run", or "" when the session does not know its runs. */
  detail: string
  from: number
  to: number
  dots: PaceDot[]
  /** The clean laps joined, each a run of consecutive dots; a line breaks at every off lap, every missing lap and every new run. */
  lines: PaceDot[][]
}

export type PaceTick = { y: number; seconds: number }

export type PaceChart = { bands: PaceBand[]; ticks: PaceTick[]; reference: { y: number; seconds: number; who: string } | null }

/** How much slower than the fastest clean lap the plot reaches; a slower lap is off ("Slow"). */
export const PACE_REACH = 1.04

/** Room between two bands, in laps. */
const BAND_GAP = 1

/** The laps of `session` as one list per run, each in lap order; a session that does not know its runs is one. */
function runsOf(session: CorpusSession, laps: readonly CorpusLap[]): CorpusLap[][] {
  const own = laps.filter((lap) => lap.sessionId === session.id && lap.lapTimeSeconds > 0).sort((a, b) => a.lapNumber - b.lapNumber)
  const outings = [...new Set(own.map((lap) => lap.outing))].sort((a, b) => a - b)
  return outings.map((outing) => own.filter((lap) => lap.outing === outing))
}

/**
 * Why a lap is off by how it was driven, before the pace says anything: through the pit lane (the
 * first lap of a run out of the pits, the last into them, any other a stop), or — when the lap
 * does not say whether it went through the pits — the first lap of a known run, which starts in
 * the garage (as RunPace.cs counts it). A race's lap 1 starts on the grid: it is the start, not an out-lap.
 */
function offByPits(lap: CorpusLap, index: number, run: readonly CorpusLap[], race: boolean): OffLap | null {
  const first = index === 0
  const last = index === run.length - 1
  const out = race && lap.lapNumber === 1 ? 'Start' : 'Out'
  if (lap.pitLane === true) return first ? out : last ? 'In' : 'Pit'
  if (lap.pitLane === null && first && lap.outing !== 0) return out
  return null
}

/**
 * Lays out an entry's laps. `sessions` in the order driven; `laps` hold theirs (other laps are
 * ignored); `reference` is the lap the dashed line marks (a friend's best), or null. Null when no
 * session has a timed lap.
 */
export function paceChart(sessions: readonly CorpusSession[], laps: readonly CorpusLap[], reference: CorpusLap | null): PaceChart | null {
  const bySession = sessions.map((session) => ({ session, runs: runsOf(session, laps) })).filter((entry) => entry.runs.length > 0)
  if (bySession.length === 0) return null

  // First by the pits, then the pace: a lap slower than the reach of the fastest clean lap is off too.
  const marked = bySession.map(({ session, runs }) => ({
    session,
    runs: runs.map((run) => run.map((lap, index) => ({ lap, off: offByPits(lap, index, run, session.kind === 'Race') }))),
  }))
  const clean = marked.flatMap(({ runs }) => runs.flat().filter((dot) => dot.off === null).map((dot) => dot.lap.lapTimeSeconds))
  const fastest = clean.length > 0 ? Math.min(...clean) : Math.min(...marked.flatMap(({ runs }) => runs.flat().map((dot) => dot.lap.lapTimeSeconds)))
  const reach = fastest * PACE_REACH
  const slowCut = (session: CorpusSession, lap: CorpusLap, off: OffLap | null): OffLap | null => {
    if (off !== null || lap.lapTimeSeconds <= reach) return off
    return session.kind === 'Race' && lap.lapNumber === 1 ? 'Start' : 'Slow'
  }
  const final = marked.map(({ session, runs }) => ({ session, runs: runs.map((run) => run.map((dot) => ({ lap: dot.lap, off: slowCut(session, dot.lap, dot.off) }))) }))

  const kept = final.flatMap(({ runs }) => runs.flat().filter((dot) => dot.off === null).map((dot) => dot.lap.lapTimeSeconds))
  const slowest = kept.length > 0 ? Math.max(...kept) : fastest
  const low = reference !== null && reference.lapTimeSeconds > 0 ? Math.min(fastest, reference.lapTimeSeconds) : fastest
  const scale = chartScaleFor(low, Math.max(slowest, low))
  const y = (seconds: number) => Math.min(1, Math.max(0, (seconds - scale.min) / (scale.max - scale.min)))

  const slots = final.reduce((sum, { runs }) => sum + runs.reduce((count, run) => count + run.length, 0), 0) + BAND_GAP * (final.length - 1)
  let slot = 0
  const bands = final.map(({ session, runs }) => {
    const from = slot / slots
    const dots: PaceDot[] = []
    const lines: PaceDot[][] = []
    for (const run of runs) {
      const best = run.filter((dot) => dot.off === null).reduce<CorpusLap | null>((fastestLap, dot) => (fastestLap === null || dot.lap.lapTimeSeconds < fastestLap.lapTimeSeconds ? dot.lap : fastestLap), null)
      let line: PaceDot[] = []
      for (const { lap, off } of run) {
        const dot: PaceDot = { lap, x: (slot + 0.5) / slots, y: off === null ? y(lap.lapTimeSeconds) : 1, off, runBest: lap === best }
        dots.push(dot)
        slot += 1
        // A lap missing from the record (lap 7 after lap 4) breaks the line as an off lap does.
        const previous = line[line.length - 1]
        if (off === null && previous !== undefined && lap.lapNumber - previous.lap.lapNumber > 1) {
          if (line.length > 1) lines.push(line)
          line = []
        }
        if (off === null) line.push(dot)
        else {
          if (line.length > 1) lines.push(line)
          line = []
        }
      }
      if (line.length > 1) lines.push(line)
    }
    const to = slot / slots
    slot += BAND_GAP
    const known = runs.filter((run) => run[0]?.lap.outing !== 0).length
    return { session, title: kindName(session.kind), detail: known === 0 ? '' : known === 1 ? '1 run' : `${known} runs`, from, to, dots, lines }
  })

  const ticks: PaceTick[] = []
  for (let seconds = scale.min; seconds <= scale.max + scale.step / 2; seconds += scale.step) ticks.push({ y: y(seconds), seconds: Math.round(seconds * 1000) / 1000 })
  return {
    bands,
    ticks,
    reference: reference !== null && reference.lapTimeSeconds > 0 ? { y: y(reference.lapTimeSeconds), seconds: reference.lapTimeSeconds, who: reference.sharedFrom ?? 'You' } : null,
  }
}

// ── The cards under the chart ──────────────────────────────────────────────

/** One session's card: its best and the one figure that tells how it went. */
export type SessionCard = { session: CorpusSession; title: string; line: string; best: CorpusLap | null; figure: string | null }

/** The clean laps of a band (on the plot, not on the floor). */
const cleanLaps = (band: PaceBand): CorpusLap[] => band.dots.filter((dot) => dot.off === null).map((dot) => dot.lap)

/** The standard deviation of the clean laps; null with fewer than two. */
export function spreadOf(laps: readonly CorpusLap[]): number | null {
  if (laps.length < 2) return null
  const times = laps.map((lap) => lap.lapTimeSeconds)
  const mean = times.reduce((sum, value) => sum + value, 0) / times.length
  return Math.sqrt(times.reduce((sum, value) => sum + (value - mean) ** 2, 0) / times.length)
}

/**
 * Seconds lost per lap on the same tyres: the least-squares slope over each stretch of three or
 * more clean laps in a row (a stop or a new run starts a new one), weighted by its length. Null
 * with no such stretch.
 */
export function tyreDropOf(band: PaceBand): number | null {
  const stints = band.lines.filter((line) => line.length >= 3)
  if (stints.length === 0) return null
  let weighted = 0
  let count = 0
  for (const stint of stints) {
    const xs = stint.map((dot) => dot.lap.lapNumber)
    const ys = stint.map((dot) => dot.lap.lapTimeSeconds)
    const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length
    const meanY = ys.reduce((sum, value) => sum + value, 0) / ys.length
    const variance = xs.reduce((sum, value) => sum + (value - meanX) ** 2, 0)
    const slope = variance === 0 ? 0 : xs.reduce((sum, value, index) => sum + (value - meanX) * (ys[index] - meanY), 0) / variance
    weighted += slope * stint.length
    count += stint.length
  }
  return weighted / count
}

const fastestOf = (laps: readonly CorpusLap[]): CorpusLap | null => laps.reduce<CorpusLap | null>((best, lap) => (best === null || lap.lapTimeSeconds < best.lapTimeSeconds ? lap : best), null)

/**
 * A card per band: practice says how evenly it was driven (the spread), qualifying how its best
 * stood against the weekend's practice best, the race how much the tyres dropped a lap. A figure
 * with too few laps behind it is null.
 */
export function sessionCards(chart: PaceChart): SessionCard[] {
  const practiceBest = fastestOf(chart.bands.filter((band) => band.session.kind === 'Practice').flatMap(cleanLaps))
  return chart.bands.map((band) => {
    const clean = cleanLaps(band)
    const best = fastestOf(clean) ?? fastestOf(band.dots.map((dot) => dot.lap))
    const laps = band.dots.length === 1 ? '1 lap' : `${band.dots.length} laps`
    const spread = spreadOf(clean)
    let figure: string | null = spread === null ? null : `±${spread.toFixed(2)} s spread`
    if (band.session.kind === 'Qualifying' && best !== null && practiceBest !== null) {
      figure = toPracticeBest(best.lapTimeSeconds - practiceBest.lapTimeSeconds)
    } else if (band.session.kind === 'Race') {
      const drop = tyreDropOf(band)
      figure = drop === null ? figure : `${drop >= 0 ? '+' : '−'}${Math.abs(drop).toFixed(3)} s a lap tyre drop`
    }
    return { session: band.session, title: band.title, line: [laps, band.detail].filter(Boolean).join(' · '), best, figure }
  })
}

/** "0.180 s off your practice best", "0.050 s under it", or level. */
function toPracticeBest(gap: number): string {
  const rounded = Math.round(gap * 1000) / 1000
  if (rounded === 0) return 'Level with your practice best'
  return `${Math.abs(rounded).toFixed(3)} s ${rounded > 0 ? 'off' : 'under'} your practice best`
}

/** A lap's sectors as its tip says them: "S1 40.123 · S2 35.200 · S3 25.700"; null when it has none. */
export const sectorsText = (lap: CorpusLap): string | null =>
  lap.sectors.length === 0 ? null : lap.sectors.map((seconds, index) => `S${index + 1} ${seconds.toFixed(3)}`).join(' · ')

/**
 * The entry's fastest lap with a line to open (the primary's "Open best lap"): yours, or on an entry
 * of shared laps only, the fastest shared one; null when none has a line.
 */
export function bestOpenable(laps: readonly CorpusLap[]): CorpusLap | null {
  const drawable = laps.filter((lap) => lap.hasChannels)
  return fastestOf(drawable.filter((lap) => lap.sharedFrom === null)) ?? fastestOf(drawable)
}

/** The dashed reference: the fastest lap a friend shared with this car here; null when none did. */
export const friendsBest = (courseLaps: readonly CorpusLap[]): CorpusLap | null => fastestOf(courseLaps.filter((lap) => lap.sharedFrom !== null))

/** The setups the entry's runs were driven with (the driver's pick, else Sprint's guess), each once, in order. */
export function setupNames(runs: readonly CorpusRun[]): string[] {
  return [...new Set(runs.map((run) => (run.setup ?? run.guess)?.name).filter((name): name is string => name !== undefined))]
}
