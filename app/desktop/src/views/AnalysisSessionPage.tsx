import { useRef, useState } from 'react'
import { ChevronRight, Crosshair, FileDown, MoreHorizontal, Warehouse } from 'lucide-react'
import { formatGap, formatLapSeconds, fuelText, lapTimeStats, lapsByRun, runLine, runTitle, tyreText } from './AnalysisDomain'
import type { CorpusLap, CorpusRun } from './AnalysisDomain'
import { RunSetupButton, type SetupSession } from './AnalysisRunSetup'
import { TyreSet } from './TyreMark'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'

/**
 * A session's lap table, under the weekend page's cards (WeekendPage.tsx): the laps under their
 * runs, each run with the setup the driver put on it. A lap with a line opens the lap page; what
 * else a lap can do sits behind its ⋯ menu.
 */

export type LapOrder = 'LapNumber' | 'Fastest'

/**
 * The session's laps under the runs they were driven in (out of the garage and back), each run
 * with the setup the driver put on it. A session that does not know its runs is one list.
 */
export function LapList({
  title,
  laps,
  runs,
  setupSession,
  order,
  onOrder,
  onSetRunSetup,
  onOpen,
  onExport,
  onDriveAgainst,
}: {
  /** The card's title: "Laps", or "Practice laps" on a weekend's page. */
  title: string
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
  /** Makes the lap the one the HUD drives against. Laps with a line only: the HUD draws them. */
  onDriveAgainst: (lap: CorpusLap) => void
}) {
  const rows = [...laps].sort((a, b) => (order === 'LapNumber' ? a.lapNumber - b.lapNumber : a.lapTimeSeconds - b.lapTimeSeconds))
  const best = lapTimeStats(laps).best
  const groups = lapsByRun(rows, runs)
  const ordered = [...runs].sort((a, b) => a.number - b.number)
  const row = (lap: CorpusLap) => <LapRow key={lap.lapNumber} lap={lap} best={best} onOpen={onOpen} onExport={onExport} onDriveAgainst={onDriveAgainst} />

  return (
    <section className="card list-card" aria-label={title}>
      <div className="card-header">
        <h2 className="card-title">{title}</h2>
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
  onDriveAgainst,
}: {
  lap: CorpusLap
  best: CorpusLap | null
  onOpen: (lap: CorpusLap) => void
  onExport: (lap: CorpusLap) => void
  onDriveAgainst: (lap: CorpusLap) => void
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
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(onDriveAgainst)}>
            <Crosshair /> Drive against this lap
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(onExport)}>
            <FileDown /> Save lap file…
          </button>
        </MenuLayer>
      )}
    </div>
  )
}
