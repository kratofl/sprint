import { useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Crosshair, FileDown, MoreHorizontal, Warehouse } from 'lucide-react'
import { dayLabel, formatGap, formatLapSeconds, fuelText, lapTimeStats, lapsByRun, runLine, runTitle, tyreText } from './AnalysisDomain'
import type { CorpusLap, CorpusRun, CorpusSession } from './AnalysisDomain'
import { lapTimesPlot, tickLabel } from './AnalysisPlot'
import type { PlotDot } from './AnalysisPlot'
import { RunSetupButton, type SetupSession } from './AnalysisRunSetup'
import { CarName, TrackName } from './CarBadges'
import { TyreSet } from './TyreMark'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'

/**
 * Analysis's second page: one session. Its strip of context and readouts, every lap time on a chart with the runs side by
 * side, then the laps under their runs, each run with the setup the driver put on it. A lap with
 * a line opens the lap page; what else a lap can do sits behind its ⋯ menu.
 */

/**
 * Beside the session's name in the toolbar's path: the other sessions with this car on this
 * circuit (`alike`, newest first, AnalysisSessions.ts `sessionsAlike`), so going to the next one is
 * one click and the list never has to stay on screen. Nothing when there is no other.
 */
export function SessionSwitcher({
  session,
  alike,
  onOpen,
}: {
  session: CorpusSession
  alike: readonly CorpusSession[]
  onOpen: (sessionId: string) => void
}) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const switcher = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    switcher.current?.focus()
  }
  if (alike.length < 2) return null
  return (
    <>
      <button
        ref={switcher}
        type="button"
        className="icon-button"
        aria-label="Other sessions with this car here"
        title="Other sessions with this car here"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: box.left, y: box.bottom + 4 })
        }}
      >
        <ChevronDown size={16} />
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label="Sessions with this car here" width={260} onClose={close}>
          {alike.map((other) => (
            <button
              key={other.id}
              type="button"
              role="menuitemradio"
              aria-checked={other.id === session.id}
              className="menu-item"
              onClick={() => {
                setMenuAt(null)
                if (other.id !== session.id) onOpen(other.id)
              }}
            >
              <span className="menu-item-label">{other.label}</span>
              <span className="menu-item-shortcut">{dayLabel(other.day ?? other.startedAt)}</span>
              {other.id === session.id && <Check className="menu-item-check" />}
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}

/**
 * The strip the session's page opens with, under a hairline: its car, track and day (and where it
 * came from, when not recorded here) on the left, then Best, Median, Laps and Runs (when it knows
 * them) at a glance.
 * The session's name is in the toolbar's path, so the sheet carries no title of its own.
 */
export function SessionStrip({
  session,
  laps,
  runs,
  yourBest,
}: {
  session: CorpusSession
  laps: readonly CorpusLap[]
  runs: readonly CorpusRun[]
  /** Your fastest lap with this car here, from any session; null when there is none. */
  yourBest: CorpusLap | null
}) {
  const stats = lapTimeStats(laps)
  const marks = session.marks
  const best = stats.best
  // How this session's best stands against your best here: "Yours" when it is that lap.
  const toYourBest =
    best === null || yourBest === null
      ? null
      : yourBest.sessionId === best.sessionId && yourBest.lapNumber === best.lapNumber
        ? 'Yours'
        : formatGap(best.lapTimeSeconds - yourBest.lapTimeSeconds)
  const readouts = [
    { label: 'Best', value: formatLapSeconds(best?.lapTimeSeconds ?? null) },
    ...(toYourBest === null ? [] : [{ label: 'To your best', value: toYourBest }]),
    { label: 'Median', value: formatLapSeconds(stats.medianSeconds) },
    { label: 'Laps', value: String(stats.count) },
    // A session that does not know its runs (imported, shared, older) shows no count of them.
    ...(runs.length > 0 ? [{ label: 'Runs', value: String(runs.length) }] : []),
  ]
  return (
    <div className="analysis-strip">
      <span className="analysis-strip-context">
        {marks.car && (
          <>
            <CarName marks={marks} />
            <span className="analysis-strip-dot">·</span>
          </>
        )}
        {session.context.trackCourse && (
          <>
            <TrackName track={session.context.trackCourse} country={marks.country} />
            <span className="analysis-strip-dot">·</span>
          </>
        )}
        <span>{dayLabel(session.day ?? session.startedAt)}</span>
        {session.origin !== 'Recorded' && <span className="chip chip-muted">{session.origin}</span>}
      </span>
      <dl className="analysis-strip-readouts">
        {readouts.map((readout) => (
          <div key={readout.label} className="analysis-readout">
            <dt>{readout.label}</dt>
            <dd className="tabular">{readout.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * Every lap time of the session as a dot, runs side by side, lower is faster; the dashed line is
 * your best with this car here. Hover or focus a dot for the lap; a dot with a line opens that lap.
 */
export function LapTimesCard({
  laps,
  runs,
  yourBest,
  onOpen,
}: {
  laps: readonly CorpusLap[]
  runs: readonly CorpusRun[]
  /** Your fastest lap with this car here, from any session; null with none of your own. */
  yourBest: CorpusLap | null
  onOpen: (lap: CorpusLap) => void
}) {
  const [hover, setHover] = useState<PlotDot | null>(null)
  const plot = lapTimesPlot(laps, runs, yourBest?.lapTimeSeconds ?? null)
  const stats = lapTimeStats(laps)
  if (plot === null || stats.best === null) return null

  return (
    <section className="card analysis-times" aria-label="Lap times">
      <div className="card-header">
        <h2 className="card-title">Lap times</h2>
      </div>
      <div className="analysis-times-plot">
        <svg className="analysis-times-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          {plot.runs.map((run) => (
            <rect key={run.title} className="analysis-times-band" x={run.from * 1000} y={0} width={(run.to - run.from) * 1000} height={100} />
          ))}
          {plot.ticks.map((tick) => (
            <line key={tick.seconds} className="analysis-times-grid" x1={0} x2={1000} y1={tick.y * 100} y2={tick.y * 100} />
          ))}
          {plot.reference && <line className="analysis-times-reference" x1={0} x2={1000} y1={plot.reference.y * 100} y2={plot.reference.y * 100} />}
          {plot.runs.map((run) => (
            <polyline key={run.title} className="analysis-times-line" points={run.dots.map((dot) => `${dot.x * 1000},${dot.y * 100}`).join(' ')} />
          ))}
        </svg>
        {plot.ticks.map((tick) => (
          <span key={tick.seconds} className="analysis-times-tick tabular" style={{ top: `${tick.y * 100}%` }}>
            {tickLabel(tick.seconds)}
          </span>
        ))}
        {plot.reference && (
          <span className="analysis-times-reference-label tabular" style={{ top: `${plot.reference.y * 100}%` }}>
            Your best here {formatLapSeconds(plot.reference.seconds)}
          </span>
        )}
        {plot.runs.flatMap((run) =>
          run.dots.map((dot) => {
            const best = dot.lap.lapNumber === stats.best?.lapNumber
            return (
              <button
                key={dot.lap.lapNumber}
                type="button"
                className={`analysis-times-dot${best ? ' best' : ''}${dot.lap.hasChannels ? '' : ' time-only'}${dot.clipped ? ' clipped' : ''}`}
                style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }}
                aria-label={`${dot.lap.label}, ${formatLapSeconds(dot.lap.lapTimeSeconds)}${dot.lap.hasChannels ? '. Open it' : ', time only'}`}
                aria-disabled={!dot.lap.hasChannels}
                onPointerEnter={() => setHover(dot)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(dot)}
                onBlur={() => setHover(null)}
                onClick={() => dot.lap.hasChannels && onOpen(dot.lap)}
              />
            )
          }),
        )}
        {hover && <DotTip dot={hover} best={stats.best} />}
      </div>
      <div className="analysis-times-runs">
        {plot.runs.map((run) => (
          <span key={run.title} className="analysis-times-run" style={{ left: `${run.from * 100}%`, width: `${(run.to - run.from) * 100}%` }}>
            <strong>{run.title}</strong>
            {run.detail && <span className="analysis-secondary"> · {run.detail}</span>}
          </span>
        ))}
      </div>
    </section>
  )
}

function DotTip({ dot, best }: { dot: PlotDot; best: CorpusLap }) {
  const lap = dot.lap
  const facts = [
    lap.lapNumber === best.lapNumber ? 'Best' : formatGap(lap.lapTimeSeconds - best.lapTimeSeconds),
    tyreText(lap.frontCompound, lap.rearCompound),
    lap.fuelUsedLiters === null ? null : fuelText(lap.fuelUsedLiters),
  ].filter((part): part is string => part !== null)
  return (
    <div className={`analysis-times-tip${dot.x > 0.7 ? ' left' : ''}`} style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }} role="status">
      <strong className="tabular">
        {lap.label} · {formatLapSeconds(lap.lapTimeSeconds)}
      </strong>
      <span className="tabular">{facts.join(' · ')}</span>
      <span>{lap.hasChannels ? 'Click to open' : 'Time only: no line to show'}</span>
    </div>
  )
}

export type LapOrder = 'LapNumber' | 'Fastest'

/**
 * The session's laps under the runs they were driven in (out of the garage and back), each run
 * with the setup the driver put on it. A session that does not know its runs is one list.
 */
export function LapList({
  laps,
  runs,
  setupSession,
  order,
  onOrder,
  onSetRunSetup,
  onOpen,
  onExport,
  onTrain,
}: {
  laps: readonly CorpusLap[]
  runs: readonly CorpusRun[]
  /** The session's car and circuit, which a run's setup is picked for. */
  setupSession: SetupSession
  order: LapOrder
  onOrder: (order: LapOrder) => void
  onSetRunSetup: (outing: number, setupId: string | null) => void
  /** Opens a lap with a line on its own page. */
  onOpen: (lap: CorpusLap) => void
  /** Saves the lap as a .sprintlap. Offered only on laps with a line: a time alone has nothing to share. */
  onExport: (lap: CorpusLap) => void
  /** Makes the lap the On track page's training target. Laps with a line only: the HUD draws them. */
  onTrain: (lap: CorpusLap) => void
}) {
  const rows = [...laps].sort((a, b) => (order === 'LapNumber' ? a.lapNumber - b.lapNumber : a.lapTimeSeconds - b.lapTimeSeconds))
  const best = lapTimeStats(laps).best
  const groups = lapsByRun(rows, runs)
  const ordered = [...runs].sort((a, b) => a.number - b.number)
  const row = (lap: CorpusLap) => <LapRow key={lap.lapNumber} lap={lap} best={best} onOpen={onOpen} onExport={onExport} onTrain={onTrain} />

  return (
    <section className="card list-card" aria-label="Laps">
      <div className="card-header">
        <h2 className="card-title">Laps</h2>
        <span className="analysis-secondary">A new run starts each time you drive out of the garage</span>
        <span className="analysis-spacer" />
        <div className="segmented" role="radiogroup" aria-label="Order">
          {(['LapNumber', 'Fastest'] as const).map((option) => (
            <button key={option} type="button" role="radio" className="segmented-item" aria-checked={order === option} onClick={() => onOrder(option)}>
              {option === 'LapNumber' ? 'Lap order' : 'Fastest first'}
            </button>
          ))}
        </div>
      </div>
      <div className="list-header analysis-lap-columns">
        <span>Lap</span>
        <span className="analysis-num">Time</span>
        <span className="analysis-num">Gap</span>
        <span>Tyres</span>
        <span className="analysis-num">Fuel used</span>
        <span>Line</span>
        <span />
      </div>
      {groups.length === 0 ? (
        <div className="list-rows" role="list">
          {rows.map(row)}
        </div>
      ) : (
        groups.map(({ run, laps: runLaps }) => {
          const before = ordered[ordered.indexOf(run) - 1]?.setup ?? null
          return (
            <div key={run.outing} className="analysis-run" role="group" aria-label={runTitle(run)}>
              <div className="analysis-run-head">
                <span className="analysis-run-icon" aria-hidden="true">
                  <Warehouse size={16} />
                </span>
                <span className="analysis-run-text">
                  <strong>{runTitle(run)}</strong>
                  <span className="analysis-secondary">{runLine(run)}</span>
                </span>
                {run.outing !== 0 && <RunSetupButton run={run} before={before} session={setupSession} onPick={(setupId) => onSetRunSetup(run.outing, setupId)} />}
              </div>
              <div className="list-rows" role="list">
                {runLaps.map(row)}
              </div>
            </div>
          )
        })
      )}
    </section>
  )
}

/**
 * One lap. With a line the whole row opens it (its lap name is the real button) and ⋯ holds the rest.
 * The row names the lap by its number alone: the host's label repeats the time the next column shows.
 */
function LapRow({
  lap,
  best,
  onOpen,
  onExport,
  onTrain,
}: {
  lap: CorpusLap
  best: CorpusLap | null
  onOpen: (lap: CorpusLap) => void
  onExport: (lap: CorpusLap) => void
  onTrain: (lap: CorpusLap) => void
}) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const more = useRef<HTMLButtonElement | null>(null)
  const isBest = best?.lapNumber === lap.lapNumber
  const tyres = tyreText(lap.frontCompound, lap.rearCompound)
  const close = () => {
    setMenuAt(null)
    more.current?.focus()
  }
  const act = (action: (lap: CorpusLap) => void) => {
    close()
    action(lap)
  }

  return (
    <div className={`list-row analysis-lap-columns${lap.hasChannels ? ' opens' : ''}${isBest ? ' best' : ''}`} role="listitem">
      {lap.hasChannels ? (
        <button type="button" className="analysis-lap-open" aria-label={`Open ${lap.label}`} onClick={() => onOpen(lap)}>
          Lap {lap.lapNumber}
        </button>
      ) : (
        <span className="analysis-strong">Lap {lap.lapNumber}</span>
      )}
      <span className="analysis-num tabular analysis-strong analysis-lap-time">{formatLapSeconds(lap.lapTimeSeconds)}</span>
      <span className="analysis-num tabular analysis-secondary">{isBest ? 'Best' : best ? formatGap(lap.lapTimeSeconds - best.lapTimeSeconds) : '—'}</span>
      <span className="analysis-tyres">{tyres ? <TyreSet front={lap.frontCompound} rear={lap.rearCompound} label={tyres} /> : <span className="analysis-secondary">—</span>}</span>
      <span className="analysis-num tabular analysis-secondary">{fuelText(lap.fuelUsedLiters)}</span>
      <span className="analysis-secondary" title={lap.unavailableReason ?? undefined}>
        {lap.hasChannels ? 'Recorded' : 'Time only'}
      </span>
      <span className="analysis-lap-end">
        {lap.hasChannels && (
          <>
            <button
              ref={more}
              type="button"
              className="icon-button analysis-lap-more"
              aria-label={`More for ${lap.label}`}
              aria-haspopup="menu"
              aria-expanded={menuAt !== null}
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                setMenuAt({ x: box.right - 220, y: box.bottom + 4 })
              }}
            >
              <MoreHorizontal size={16} />
            </button>
            <ChevronRight className="analysis-lap-chevron" aria-hidden="true" />
          </>
        )}
      </span>
      {menuAt && (
        <MenuLayer anchor={menuAt} label={`${lap.label}`} width={220} onClose={close}>
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(onTrain)}>
            <Crosshair size={14} /> Train against this lap
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(onExport)}>
            <FileDown size={14} /> Save lap file…
          </button>
        </MenuLayer>
      )}
    </div>
  )
}
