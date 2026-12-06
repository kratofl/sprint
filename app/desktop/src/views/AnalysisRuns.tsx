import { useRef, useState } from 'react'
import { FileText, Gauge, Plus, X } from 'lucide-react'
import { clockOf, countedLine, dayLabel, formatDropOff, formatGap, formatLapSeconds, formatSpread, fuelText, runClock, runKey, runLapsOf, runName, runSetupOf, runTitle, tyreText } from './AnalysisDomain'
import type { CorpusLap, CorpusRun, CorpusSession, RunSetup } from './AnalysisDomain'
import { runStep, type RunChange, type RunStep } from './AnalysisRunSteps'
import { runTimesPlot, tickLabel } from './AnalysisPlot'
import { CarName, TrackName } from './CarBadges'
import { TyreSet } from './TyreMark'
import { setupDifferences, type SetupSheet } from './SetupsDomain'
import { useSetupSheets, type SheetState } from './useSetups'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'

/**
 * Comparing runs, where practice is judged: a run's pace over the laps that count, how evenly it
 * was driven and how much it dropped off (RunPace on the host). The session page's Runs card shows
 * every run of the session on one chart and in one table; Compare runs puts chosen runs — from any
 * of your sessions with this car here — side by side, with what differs between their setups.
 */

/** A sheet once read; null while loading or when it could not be. */
const sheetOf = (state: SheetState): SetupSheet | null => (state.kind === 'ready' ? state.sheet : null)

/** How many runs get a colour of their own; later ones are grey. */
const TONES = 4

/** A run's colour class by its place: brand, blue, purple, yellow (the last two follow the theme). */
export const runTone = (index: number): string => `run-tone-${index < TONES ? index : 'more'}`

/** Where a run's tyres show: the compound of its first lap. */
function RunTyres({ laps }: { laps: readonly CorpusLap[] }) {
  const first = laps[0]
  const label = first ? tyreText(first.frontCompound, first.rearCompound) : null
  if (!first || !label) return <span className="analysis-secondary">—</span>
  return <TyreSet front={first.frontCompound} rear={first.rearCompound} label={label} />
}

type Series = { key: string; tone: string; laps: readonly CorpusLap[]; counted: readonly number[] }

/**
 * Lap time through the run: x is the lap's place in its run, lower is faster, one line per run.
 * With `onOpen`, a dot of a lap with a line opens it.
 */
function RunTimesChart({ series, onOpen }: { series: readonly Series[]; onOpen?: (lap: CorpusLap) => void }) {
  const plot = runTimesPlot(series)
  if (plot === null) return <p className="list-card-empty">No run has laps that count yet.</p>
  // Every lap numbered up to 20; past that, every fifth.
  const every = plot.slots > 20 ? 5 : 1
  return (
    <div className="analysis-runs-plot">
      <svg className="analysis-times-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        {plot.ticks.map((tick) => (
          <line key={tick.seconds} className="analysis-times-grid" x1={0} x2={1000} y1={tick.y * 100} y2={tick.y * 100} />
        ))}
        {plot.lines.map((dots, index) => (
          <polyline key={series[index].key} className={`analysis-runs-line ${series[index].tone}`} points={dots.map((dot) => `${dot.x * 1000},${dot.y * 100}`).join(' ')} />
        ))}
      </svg>
      {plot.ticks.map((tick) => (
        <span key={tick.seconds} className="analysis-times-tick tabular" style={{ top: `${tick.y * 100}%` }}>
          {tickLabel(tick.seconds)}
        </span>
      ))}
      {plot.lines.flatMap((dots, index) =>
        dots.map((dot) => {
          const name = `${dot.lap.label}, ${formatLapSeconds(dot.lap.lapTimeSeconds)}`
          const style = { left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }
          const className = `analysis-runs-dot ${series[index].tone}`
          return onOpen && dot.lap.hasChannels ? (
            <button key={`${dot.lap.sessionId}/${dot.lap.lapNumber}`} type="button" className={className} style={style} title={name} aria-label={`${name}. Open it`} onClick={() => onOpen(dot.lap)} />
          ) : (
            <span key={`${dot.lap.sessionId}/${dot.lap.lapNumber}`} className={className} style={style} title={name} />
          )
        }),
      )}
      <div className="analysis-runs-x" aria-hidden="true">
        {Array.from({ length: plot.slots }, (_, index) => index + 1)
          .filter((place) => place === 1 || place % every === 0)
          .map((place) => (
            <span key={place} className="tabular" style={{ left: `${((place - 0.5) / plot.slots) * 100}%` }}>
              {place}
            </span>
          ))}
      </div>
    </div>
  )
}

/** Fastest pace of `runs`, for "To fastest"; null when none has one. */
const fastestPace = (runs: readonly CorpusRun[]): number | null => {
  const paces = runs.map((run) => run.pace.paceSeconds).filter((pace): pace is number => pace !== null)
  return paces.length > 0 ? Math.min(...paces) : null
}

const toFastest = (run: CorpusRun, fastest: number | null): string =>
  run.pace.paceSeconds === null || fastest === null ? '—' : run.pace.paceSeconds === fastest ? 'Fastest' : formatGap(run.pace.paceSeconds - fastest)

/** How much faster (green) or slower (red) a run's pace was than the run before's. */
function ToRunBefore({ run, before }: { run: CorpusRun; before: CorpusRun | null }) {
  if (before === null) return <span className="analysis-secondary">Baseline</span>
  if (run.pace.paceSeconds === null || before.pace.paceSeconds === null) return <span className="analysis-secondary">—</span>
  const gap = run.pace.paceSeconds - before.pace.paceSeconds
  return <span className={`analysis-runs-step${gap < 0 ? ' faster' : gap > 0 ? ' slower' : ''}`}>{formatGap(gap)}</span>
}

const GUESS_HINT = 'Sprint’s guess: the setup saved last for this car here before the run. Put the right one on the run below.'

/** A run's setup by name; a guess is drawn as one. */
function SetupName({ setup, guessed }: { setup: RunSetup; guessed: boolean }) {
  return (
    <span className={`chip chip-muted${guessed ? ' analysis-runs-guess' : ''}`} title={guessed ? GUESS_HINT : setup.name}>
      <FileText /> <span className="analysis-ellipsis">{setup.name}</span>
    </span>
  )
}

/** How many changes a row lists before "+2 more". */
const SHOWN_CHANGES = 3

function ChangeList({ changes }: { changes: readonly RunChange[] }) {
  const rest = changes.slice(SHOWN_CHANGES)
  return (
    <>
      {changes.slice(0, SHOWN_CHANGES).map((change) => (
        <span key={change.label} className="analysis-runs-change">
          {change.label} <span className="analysis-secondary">{change.from}</span> → <strong>{change.to}</strong>
        </span>
      ))}
      {rest.length > 0 && (
        <span className="analysis-secondary" title={rest.map((change) => `${change.label} ${change.from} → ${change.to}`).join('\n')}>
          +{rest.length} more
        </span>
      )}
    </>
  )
}

/**
 * What changed since the run before (AnalysisRunSteps): a newer save of the file ("Saved 19:50"),
 * another file by name, or "From the car" for a change made in the garage and not saved, then the
 * changes themselves.
 */
function RunChanges({ step, run, before, sheet }: { step: RunStep; run: CorpusRun; before: CorpusRun | null; sheet: SetupSheet | null }) {
  const setup = runSetupOf(run)
  const guessed = run.setup === null && setup !== null
  const named = setup && <SetupName setup={setup} guessed={guessed} />
  switch (step.kind) {
    case 'first':
      return named ?? <span className="analysis-secondary">—</span>
    case 'saved': {
      const savedAt = sheet?.versions.find((version) => version.id === setup?.snapshotId)?.savedAt
      const sameFile = before !== null && setup !== null && runSetupOf(before)?.setupId === setup.setupId
      return (
        <>
          {sameFile ? (
            <span className={`chip chip-muted${guessed ? ' analysis-runs-guess' : ''}`} title={guessed ? GUESS_HINT : `${setup.name}, saved again`}>
              <FileText /> {savedAt ? `Saved ${clockOf(savedAt)}` : 'Saved again'}
            </span>
          ) : (
            named
          )}
          <ChangeList changes={step.changes} />
        </>
      )
    }
    case 'car':
      return (
        <>
          <span className="chip chip-warning" title="Changed in the garage and not saved: what the car itself reported out of the garage (ARB, brake bias, TC, ABS, maps)">
            <Gauge /> From the car
          </span>
          <ChangeList changes={step.changes} />
        </>
      )
    case 'same':
      return <span className="analysis-secondary">No change</span>
    case 'unknown':
      return named ?? <span className="analysis-secondary">—</span>
  }
}

/**
 * The session page's runs: every run on the chart, then one row each, read as a run sheet — each
 * run's pace against the run before and what changed on the car since. A row's dot puts the run on
 * the chart or takes it off; Compare runs (in the toolbar) compares the runs on the chart.
 */
export function RunsCard({
  runs,
  laps,
  hidden,
  onToggle,
  onOpen,
}: {
  runs: readonly CorpusRun[]
  laps: readonly CorpusLap[]
  /** Runs taken off the chart (`runKey`). */
  hidden: ReadonlySet<string>
  onToggle: (key: string) => void
  onOpen: (lap: CorpusLap) => void
}) {
  const ordered = [...runs].sort((a, b) => a.number - b.number)
  const setups = ordered.map(runSetupOf)
  const sheets = useSetupSheets(setups.map((setup) => (setup ? { id: setup.setupId, version: setup.snapshotId } : null)))
  const sides = ordered.map((run, index) => ({ setup: setups[index], readings: sheetOf(sheets[index])?.readings ?? null, settings: run.startSettings }))
  const series = ordered
    .map((run, index) => ({ run, tone: runTone(index) }))
    .filter(({ run }) => !hidden.has(runKey(run)))
    .map(({ run, tone }) => ({ key: runKey(run), tone, laps: runLapsOf(run, laps), counted: run.pace.countedLaps }))

  return (
    <section className="card analysis-runs" aria-label="Runs">
      <div className="card-header">
        <h2 className="card-title">Runs</h2>
        <span className="analysis-spacer" />
        <span className="analysis-secondary">Out-laps, in-laps and laps over 107 % of a run’s best are left out</span>
      </div>
      <RunTimesChart series={series} onOpen={onOpen} />
      <div className="list-header analysis-runs-columns">
        <span>Run</span>
        <span>Tyres</span>
        <span className="analysis-num">Laps</span>
        <span className="analysis-num">Pace</span>
        <span className="analysis-num">To run before</span>
        <span className="analysis-num">Spread</span>
        <span className="analysis-num">Drop-off</span>
        <span className="analysis-num">Fuel</span>
        <span>Changed since the run before</span>
      </div>
      <div className="list-rows" role="list">
        {ordered.map((run, index) => {
          const key = runKey(run)
          const on = !hidden.has(key)
          const clock = runClock(run)
          const before = index > 0 ? ordered[index - 1] : null
          return (
            <div key={key} role="listitem" className={`list-row static analysis-runs-columns${on ? '' : ' off'}`}>
              <span className="analysis-runs-name">
                <button
                  type="button"
                  className={`analysis-runs-toggle ${runTone(index)}`}
                  aria-pressed={on}
                  aria-label={`${runTitle(run)} on the chart`}
                  title={on ? 'Take off the chart' : 'Put on the chart'}
                  onClick={() => onToggle(key)}
                />
                <strong>{runTitle(run)}</strong>
                {clock && <span className="analysis-secondary tabular">{clock}</span>}
              </span>
              <span>
                <RunTyres laps={runLapsOf(run, laps)} />
              </span>
              <span className="analysis-num tabular analysis-secondary">{countedLine(run)}</span>
              <span className="analysis-num tabular analysis-strong">{formatLapSeconds(run.pace.paceSeconds)}</span>
              <span className="analysis-num tabular">
                <ToRunBefore run={run} before={before} />
              </span>
              <span className="analysis-num tabular">{formatSpread(run.pace.spreadSeconds)}</span>
              <span className="analysis-num tabular">{formatDropOff(run.pace.dropOffSecondsPerLap)}</span>
              <span className="analysis-num tabular">{fuelText(run.pace.fuelPerLapLiters)}</span>
              <span className="analysis-runs-changes">
                <RunChanges step={runStep(index > 0 ? sides[index - 1] : null, sides[index])} run={run} before={before} sheet={sheetOf(sheets[index])} />
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** "Practice · 20:02 · Today": where a run was driven, when it is not the open session. */
const sessionLine = (run: CorpusRun, sessions: readonly CorpusSession[], openId: string): string => {
  if (run.sessionId === openId) return 'This session'
  const session = sessions.find((candidate) => candidate.id === run.sessionId)
  return session ? `${session.label} · ${dayLabel(session.day ?? session.startedAt)}` : 'Another session'
}

/** A compared run's name: "Run 2 · Race v4" in the open session, "Qualifying · 21:10 · Run 1" from another. */
const comparedName = (run: CorpusRun, sessions: readonly CorpusSession[], openId: string): string => {
  const session = run.sessionId === openId ? null : sessions.find((candidate) => candidate.id === run.sessionId)
  return session ? `${session.label} · ${runName(run)}` : runName(run)
}

/** The most runs Compare runs puts side by side. */
export const MAX_COMPARED_RUNS = 5

/**
 * Compare runs: chosen runs as columns (their pace, spread, drop-off, fuel and laps, the best of
 * each row marked), lap time through the run for all of them, and what differs between their setups.
 */
export function CompareRunsPage({
  session,
  sessions,
  runs,
  laps,
  onRemove,
}: {
  /** The open session: its car and track head the page. */
  session: CorpusSession
  sessions: readonly CorpusSession[]
  /** The runs compared, in their columns' order. */
  runs: readonly CorpusRun[]
  /** Every lap with this car here (the runs' laps among them). */
  laps: readonly CorpusLap[]
  onRemove: (key: string) => void
}) {
  const sheets = useSetupSheets(runs.map((run) => runSetupOf(run)).map((setup) => (setup ? { id: setup.setupId, version: setup.snapshotId } : null)))
  const differences = setupDifferences(sheets.map((sheet) => sheetOf(sheet)?.readings ?? null))
  const withSetup = runs.filter((run) => runSetupOf(run) !== null).length
  const reading = sheets.some((sheet) => sheet.kind === 'loading')
  // Runs with a setup Sprint could not read (its stored version is gone): never "the same setup".
  const unread = runs.filter((run, index) => runSetupOf(run) !== null && sheets[index].kind === 'missing').map((run) => runName(run))
  const fastest = fastestPace(runs)
  const series = runs.map((run, index) => ({ key: runKey(run), tone: runTone(index), laps: runLapsOf(run, laps), counted: run.pace.countedLaps }))
  const best = (value: (run: CorpusRun) => number | null): number => {
    const values = runs.map(value)
    const known = values.filter((entry): entry is number => entry !== null)
    return known.length > 1 ? values.indexOf(Math.min(...known)) : -1
  }
  const rows: ReadonlyArray<{ label: string; hint: string; cell: (run: CorpusRun) => string; best: number }> = [
    { label: 'Pace', hint: 'Median of the laps that count', cell: (run) => formatLapSeconds(run.pace.paceSeconds), best: best((run) => run.pace.paceSeconds) },
    { label: 'To fastest', hint: '', cell: (run) => toFastest(run, fastest), best: -1 },
    { label: 'Spread', hint: 'How evenly you drove', cell: (run) => formatSpread(run.pace.spreadSeconds), best: best((run) => run.pace.spreadSeconds) },
    { label: 'Drop-off', hint: 'Time lost per lap', cell: (run) => formatDropOff(run.pace.dropOffSecondsPerLap), best: best((run) => run.pace.dropOffSecondsPerLap) },
    { label: 'Fuel', hint: 'Per lap', cell: (run) => fuelText(run.pace.fuelPerLapLiters), best: best((run) => run.pace.fuelPerLapLiters) },
    { label: 'Laps', hint: 'That count, of all', cell: countedLine, best: -1 },
  ]
  const columns = { gridTemplateColumns: `200px repeat(${runs.length}, minmax(0, 1fr))` }

  return (
    <>
      <div className="analysis-strip">
        <span className="analysis-strip-context">
          {session.marks.car && (
            <>
              <CarName marks={session.marks} />
              <span className="analysis-strip-dot">·</span>
            </>
          )}
          {session.context.trackCourse && <TrackName track={session.context.trackCourse} country={session.marks.country} />}
        </span>
      </div>
      <section className="card analysis-compare-runs" aria-label="Runs side by side">
        <div role="table" aria-label="Runs side by side">
          <div role="row" className="analysis-compare-runs-row head" style={columns}>
            <span role="columnheader" />
            {runs.map((run, index) => (
              <span key={runKey(run)} role="columnheader" className="analysis-compare-runs-head">
                <span className="analysis-compare-runs-name">
                  <span className={`analysis-runs-swatch ${runTone(index)}`} aria-hidden="true" />
                  <strong className="analysis-ellipsis" title={runName(run)}>
                    {runName(run)}
                  </strong>
                  <button type="button" className="icon-button" aria-label={`Take ${runName(run)} out`} title="Take out" onClick={() => onRemove(runKey(run))}>
                    <X size={12} />
                  </button>
                </span>
                <span className="analysis-compare-runs-where analysis-secondary">
                  <RunTyres laps={runLapsOf(run, laps)} />
                  <span className="analysis-ellipsis">{sessionLine(run, sessions, session.id)}</span>
                </span>
              </span>
            ))}
          </div>
          {rows.map((row) => (
            <div key={row.label} role="row" className="analysis-compare-runs-row" style={columns}>
              <span role="rowheader" className="analysis-compare-runs-label">
                <strong>{row.label}</strong>
                {row.hint && <span className="analysis-secondary">{row.hint}</span>}
              </span>
              {runs.map((run, index) => (
                <span key={runKey(run)} role="cell" className={`analysis-num tabular${index === row.best ? ' analysis-compare-runs-best' : ''}`}>
                  {row.cell(run)}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>
      <div className="analysis-compare-runs-bottom">
        <section className="card analysis-runs" aria-label="Lap time through the run">
          <div className="card-header">
            <h2 className="card-title">Lap time through the run</h2>
          </div>
          <RunTimesChart series={series} />
          <div className="analysis-runs-legend">
            {runs.map((run, index) => (
              <span key={runKey(run)} className="analysis-runs-legend-item">
                <span className={`analysis-runs-swatch ${runTone(index)}`} aria-hidden="true" />
                {comparedName(run, sessions, session.id)}
              </span>
            ))}
          </div>
        </section>
        <section className="card list-card" aria-label="Setup differences">
          <div className="card-header">
            <h2 className="card-title">Setup differences</h2>
          </div>
          {withSetup < 2 ? (
            <p className="list-card-empty">Put a setup on each run (in the session’s laps) to see what changed between them.</p>
          ) : reading ? (
            <p className="list-card-empty">Reading the setups…</p>
          ) : differences.length === 0 ? (
            <p className="list-card-empty">{unread.length > 0 ? `The setup of ${unread.join(', ')} could not be read.` : 'These runs were driven on the same setup.'}</p>
          ) : (
            <div role="table" aria-label="Setup differences">
              <div role="row" className="setups-compare-row setups-table-head analysis-setup-differences" style={{ gridTemplateColumns: `minmax(0, 1.2fr) repeat(${runs.length}, minmax(0, 1fr))` }}>
                <span role="columnheader">Setting</span>
                {runs.map((run) => (
                  <span key={runKey(run)} role="columnheader" className="setups-num" title={comparedName(run, sessions, session.id)}>
                    {comparedName(run, sessions, session.id)}
                  </span>
                ))}
              </div>
              {differences.map((block) => (
                <div key={block.title} role="rowgroup">
                  <div role="row" className="setups-compare-group">
                    <span role="rowheader">{block.title}</span>
                  </div>
                  {block.rows.map((row) => (
                    <div key={row.label} role="row" className="setups-compare-row analysis-setup-differences" style={{ gridTemplateColumns: `minmax(0, 1.2fr) repeat(${runs.length}, minmax(0, 1fr))` }}>
                      <span role="cell">{row.label}</span>
                      {row.values.map((value, index) => (
                        <span key={runKey(runs[index])} role="cell" className="setups-num tabular">
                          {value ?? '—'}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}

/**
 * "Add run…" in Compare runs' toolbar: the runs of your sessions with this car here that are not
 * compared yet, newest session first. Off once nothing is left or the columns are full.
 */
export function AddRunButton({
  runs,
  compared,
  sessions,
  openId,
  onAdd,
}: {
  runs: readonly CorpusRun[]
  compared: readonly string[]
  sessions: readonly CorpusSession[]
  openId: string
  onAdd: (key: string) => void
}) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const left = runs.filter((run) => !compared.includes(runKey(run)))
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        disabled={left.length === 0 || compared.length >= MAX_COMPARED_RUNS}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: box.right - 300, y: box.bottom + 4 })
        }}
      >
        <Plus /> Add run…
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label="Add run" width={300} onClose={close}>
          {left.map((run) => (
            <button
              key={runKey(run)}
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setMenuAt(null)
                onAdd(runKey(run))
              }}
            >
              <span className="menu-item-label">{runName(run)}</span>
              <span className="menu-item-shortcut">{sessionLine(run, sessions, openId)}</span>
            </button>
          ))}
        </MenuLayer>
      )}
    </>
  )
}
