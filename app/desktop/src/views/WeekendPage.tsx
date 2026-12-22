import { useState, type MouseEvent, type ReactNode } from 'react'
import type { CorpusLap, CorpusRun } from './AnalysisDomain'
import { dayLabel, formatGap, formatLapSeconds } from './AnalysisDomain'
import { tickLabel } from './AnalysisPlot'
import { LapList, type LapOrder } from './AnalysisSessionPage'
import { RunsCard } from './AnalysisRuns'
import { CarName, TrackName } from './CarBadges'
import { entryFirst, entryLaps, entrySessions, kindName, weatherText, type SessionEntry } from './SessionsDomain'
import { paceChart, sectorsText, sessionCards, setupNames, type PaceChart, type PaceDot } from './SessionsPace'
import { sameLap } from './LapKey'
import type { LapTone } from './LapCompare'

/**
 * Sessions' second step (docs/design/DESIGN.md → Sessions): how an entry went. Its facts strip,
 * one pace chart of the whole entry (every lap a dot, its sessions as bands; a dot opens its lap,
 * Shift+click adds it to the compare set or takes it out), a card per session that focuses the chart on it, and under them the
 * shown session's run sheet (when one session is shown and it knows its runs) and its laps. The toolbar (‹ Sessions, the name, Open best lap) is AnalysisView's. What is hovered is
 * the only local state; which session is focused and which lap is compared come from the view.
 */
export function WeekendPage({
  entry,
  laps,
  runs,
  reference,
  toneOf,
  focus,
  runsCard,
  order,
  notices,
  onFocus,
  onOpenLap,
  onCompareLap,
  onOrder,
  onSetRunSetup,
  onExport,
  onDriveAgainst,
}: {
  entry: SessionEntry
  /** The entry's laps (its sessions' among every lap with this car here). */
  laps: readonly CorpusLap[]
  /** The entry's runs. */
  runs: readonly CorpusRun[]
  /** The dashed line across the chart: a friend's best here; null when no friend shared one. */
  reference: CorpusLap | null
  /** The colour a lap Shift+click put in the compare set wears (LapCompare.ts pickedTone); null for one not in it. */
  toneOf: (lap: CorpusLap) => LapTone | null
  /** The session the chart is focused on, by id; null shows them all. A lone session needs none. */
  focus: string | null
  /** The run sheet of the one session shown (AnalysisRuns.tsx); null with several shown, or runs unknown. */
  runsCard: { runs: readonly CorpusRun[]; laps: readonly CorpusLap[]; hidden: ReadonlySet<string>; onToggle: (key: string) => void } | null
  order: LapOrder
  notices: ReactNode
  onFocus: (sessionId: string | null) => void
  onOpenLap: (lap: CorpusLap) => void
  onCompareLap: (lap: CorpusLap) => void
  onOrder: (order: LapOrder) => void
  onSetRunSetup: (sessionId: string, outing: number, setupId: string | null) => void
  onExport: (lap: CorpusLap) => void
  onDriveAgainst: (lap: CorpusLap) => void
}) {
  const sessions = entrySessions(entry)
  const full = paceChart(sessions, laps, reference)
  const focused = sessions.length > 1 ? (sessions.find((session) => session.id === focus) ?? null) : null
  const chart = focused ? paceChart([focused], laps, reference) : full
  const cards = full ? sessionCards(full) : []
  const shownSessions = focused ? [focused] : sessions

  return (
    <div className="sessions-weekend">
      <Facts entry={entry} runs={runs} />
      {notices}
      {chart === null ? (
        <div className="card">
          <p className="list-card-empty">No timed laps yet. The chart fills as laps complete.</p>
        </div>
      ) : (
        <section className="card pace-card" aria-label="Pace">
          <div className="card-header">
            <h2 className="card-title">{focused ? `Pace in ${kindName(focused.kind).toLowerCase()}` : 'Pace'}</h2>
            <span className="sessions-dim">Every lap a dot, faster higher. A click opens the lap, Shift+click adds it to compare.</span>
          </div>
          <PacePlot chart={chart} toneOf={toneOf} onOpen={onOpenLap} onCompare={onCompareLap} />
        </section>
      )}
      {cards.length > 0 && (
        <div className="pace-cards" role="group" aria-label="Sessions">
          {cards.map((card) => {
            const body = (
              <>
                <span className="kpi-label">
                  {card.title} · {card.line}
                </span>
                <span className="kpi-value">{formatLapSeconds(card.best?.lapTimeSeconds ?? null)}</span>
                <span className="kpi-delta">{card.figure ?? 'Too few clean laps to say more'}</span>
              </>
            )
            // A lone session's card has no other session to focus away from.
            if (sessions.length === 1) {
              return (
                <div key={card.session.id} className="kpi">
                  {body}
                </div>
              )
            }
            const on = focus === card.session.id
            return (
              <button
                key={card.session.id}
                type="button"
                className="kpi pace-session-card"
                aria-pressed={on}
                title={on ? 'Show every session' : `Focus the chart on ${card.title.toLowerCase()}`}
                onClick={() => onFocus(on ? null : card.session.id)}
              >
                {body}
              </button>
            )
          })}
        </div>
      )}
      {runsCard && <RunsCard runs={runsCard.runs} laps={runsCard.laps} hidden={runsCard.hidden} onToggle={runsCard.onToggle} onOpen={onOpenLap} />}
      {shownSessions.map((session) => (
        <LapList
          key={session.id}
          title={sessions.length > 1 ? `${kindName(session.kind)} laps` : 'Laps'}
          laps={laps.filter((lap) => lap.sessionId === session.id)}
          runs={runs.filter((run) => run.sessionId === session.id)}
          setupSession={{ carModel: session.context.carModel, circuitId: session.circuitId, circuitName: session.circuitName }}
          order={order}
          onOrder={onOrder}
          onSetRunSetup={(outing, setupId) => onSetRunSetup(session.id, outing, setupId)}
          onOpen={onOpenLap}
          onExport={onExport}
          onDriveAgainst={onDriveAgainst}
        />
      ))}
    </div>
  )
}

/** The strip the page opens with: the car, the track, the day, the weather and the setups on the left; the totals at the right. */
function Facts({ entry, runs }: { entry: SessionEntry; runs: readonly CorpusRun[] }) {
  const sessions = entrySessions(entry)
  const first = entryFirst(entry)
  const weather = weatherText(sessions)
  const setups = setupNames(runs)
  const laps = entryLaps(entry)
  const totals = [laps === 1 ? '1 lap' : `${laps} laps`, sessions.length > 1 ? `${sessions.length} sessions` : null].filter(Boolean).join(' · ')
  return (
    <div className="analysis-strip">
      <span className="analysis-strip-context">
        {first.marks.car && <CarName marks={first.marks} />}
        <span className="analysis-strip-dot">at</span>
        <TrackName track={first.circuitName || first.context.trackCourse} country={first.country} />
        <span className="analysis-strip-dot">·</span>
        <span>
          {dayLabel(first.day ?? first.startedAt)} · {CLOCK.format(new Date(first.startedAt))}
        </span>
        {weather && (
          <>
            <span className="analysis-strip-dot">·</span>
            <span>{weather}</span>
          </>
        )}
        {setups.length > 0 && (
          <>
            <span className="analysis-strip-dot">·</span>
            <span className="sessions-dim">Setup</span>
            <span>{setups.join(', ')}</span>
          </>
        )}
        {first.origin !== 'Recorded' && <span className="chip chip-muted">{first.origin}</span>}
      </span>
      <span className="sessions-dim tabular">{totals}</span>
    </div>
  )
}

const CLOCK = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Of the plot's height: where clean laps may reach (the rest is the floor's) and where the floor's dots sit. */
const CLEAN_REACH = 0.84
const FLOOR = 0.96

/** A dot's height on the plot, as a fraction from the top. */
const topOf = (dot: PaceDot): number => (dot.off === null ? dot.y * CLEAN_REACH : FLOOR)

/**
 * The chart itself: the sessions as bands, the time grid, the joined clean laps (SVG stretched to
 * the plot, strokes kept hairline), then every lap a button at its place, so hover, focus, click
 * and Shift+click work as on any control.
 */
function PacePlot({ chart, toneOf, onOpen, onCompare }: { chart: PaceChart; toneOf: (lap: CorpusLap) => LapTone | null; onOpen: (lap: CorpusLap) => void; onCompare: (lap: CorpusLap) => void }) {
  const [hover, setHover] = useState<{ dot: PaceDot; band: string } | null>(null)
  const best = chart.bands.flatMap((band) => band.dots).filter((dot) => dot.off === null).reduce<CorpusLap | null>((fastest, dot) => (fastest === null || dot.lap.lapTimeSeconds < fastest.lapTimeSeconds ? dot.lap : fastest), null)
  // Only a lap with a line opens or compares: there is nothing to draw of a time alone.
  const click = (event: MouseEvent<HTMLButtonElement>, lap: CorpusLap) => {
    if (!lap.hasChannels) return
    if (event.shiftKey) onCompare(lap)
    else onOpen(lap)
  }

  return (
    <div className="pace-plot">
      <div className="pace-heads" aria-hidden="true">
        {chart.bands.map((band) => (
          <span key={band.session.id} className="pace-head" style={{ left: `${band.from * 100}%`, width: `${(band.to - band.from) * 100}%` }}>
            <strong>{band.title}</strong>
            {band.detail && <span className="sessions-dim"> · {band.detail}</span>}
          </span>
        ))}
      </div>
      <div className="pace-area">
        {chart.ticks.map((tick) => (
          <span key={tick.seconds} className="pace-tick tabular" style={{ top: `${tick.y * CLEAN_REACH * 100}%` }}>
            {tickLabel(tick.seconds)}
          </span>
        ))}
        <svg className="pace-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          {chart.bands.map((band) => (
            <rect key={band.session.id} className="pace-band" x={band.from * 1000} y={0} width={(band.to - band.from) * 1000} height={100} rx={0} />
          ))}
          {chart.ticks.map((tick) => (
            <line key={tick.seconds} className="pace-grid" x1={0} x2={1000} y1={tick.y * CLEAN_REACH * 100} y2={tick.y * CLEAN_REACH * 100} />
          ))}
          {chart.reference && <line className="pace-reference" x1={0} x2={1000} y1={chart.reference.y * CLEAN_REACH * 100} y2={chart.reference.y * CLEAN_REACH * 100} />}
          {chart.bands.flatMap((band) =>
            band.lines.map((line) => (
              <polyline key={`${band.session.id}-${line[0].lap.lapNumber}`} className="pace-line" points={line.map((dot) => `${dot.x * 1000},${topOf(dot) * 100}`).join(' ')} />
            )),
          )}
        </svg>
        {chart.reference && (
          <span className="pace-reference-label tabular" style={{ top: `${chart.reference.y * CLEAN_REACH * 100}%` }}>
            {chart.reference.who} {formatLapSeconds(chart.reference.seconds)}
          </span>
        )}
        {chart.bands.flatMap((band) =>
          band.dots.map((dot) => {
            // A lap in the compare set is ringed in its line colour, the one the lap page draws it in.
            const tone = toneOf(dot.lap)
            const classes = ['pace-dot', dot.off ? 'off' : null, dot.runBest ? 'run-best' : null, tone ? `compared ${tone}` : null, dot.lap.hasChannels ? null : 'time-only']
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={`${dot.lap.sessionId}/${dot.lap.lapNumber}`}
                type="button"
                className={classes}
                style={{ left: `${dot.x * 100}%`, top: `${topOf(dot) * 100}%` }}
                aria-label={`${band.title}, lap ${dot.lap.lapNumber}, ${formatLapSeconds(dot.lap.lapTimeSeconds)}${dot.off ? `, ${dot.off.toLowerCase()}` : ''}${dot.lap.hasChannels ? '. Open it' : ', time only'}`}
                aria-disabled={!dot.lap.hasChannels}
                onPointerEnter={() => setHover({ dot, band: band.title })}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover({ dot, band: band.title })}
                onBlur={() => setHover(null)}
                onClick={(event) => click(event, dot.lap)}
              />
            )
          }),
        )}
        {chart.bands.flatMap((band) =>
          band.dots
            .filter((dot) => dot.off !== null)
            .map((dot) => (
              <span key={`off-${dot.lap.sessionId}/${dot.lap.lapNumber}`} className="pace-off" style={{ left: `${dot.x * 100}%`, top: `${FLOOR * 100}%` }} aria-hidden="true">
                {dot.off}
              </span>
            )),
        )}
        {hover && <DotTip dot={hover.dot} band={hover.band} best={best} />}
      </div>
      <div className="pace-numbers" aria-hidden="true">
        {chart.bands.flatMap((band) =>
          band.dots
            .filter((dot, index) => index === 0 || dot.lap.lapNumber % 5 === 0)
            .map((dot) => (
              <span key={`n-${dot.lap.sessionId}/${dot.lap.lapNumber}`} className="pace-number tabular" style={{ left: `${dot.x * 100}%` }}>
                {dot.lap.lapNumber}
              </span>
            )),
        )}
      </div>
    </div>
  )
}

/** The hovered lap: its session and number, its time against the entry's best, its sectors, and what a click does. */
function DotTip({ dot, band, best }: { dot: PaceDot; band: string; best: CorpusLap | null }) {
  const lap = dot.lap
  const standing = best === null ? null : sameLap(best, lap) ? 'Best' : formatGap(lap.lapTimeSeconds - best.lapTimeSeconds)
  const sectors = sectorsText(lap)
  return (
    <div className={`menu-flyout pace-tip${dot.x > 0.66 ? ' left' : ''}`} style={{ left: `${dot.x * 100}%`, top: `${topOf(dot) * 100}%` }} role="status">
      <span className="sessions-dim">
        {band} · Lap {lap.lapNumber}
        {dot.off ? ` · ${dot.off}` : dot.runBest ? ' · best of its run' : ''}
      </span>
      <span className="pace-tip-time tabular">
        {formatLapSeconds(lap.lapTimeSeconds)} {standing && <span className="sessions-dim">{standing}</span>}
      </span>
      {sectors && <span className="sessions-dim tabular">{sectors}</span>}
      <span className="pace-tip-keys sessions-dim">{lap.hasChannels ? 'Click opens · Shift+click compares' : 'Time only: no line to open'}</span>
    </div>
  )
}
