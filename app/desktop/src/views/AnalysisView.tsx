import { useEffect, useRef, useState } from 'react'
import { BarChart3, Download, FolderOpen, GitCompareArrows, X } from 'lucide-react'
import { bridge } from '../bridge'
import type { LapExportResult, SprintCommand } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { viewLabel } from '../shell/nav'
import { usePageUp } from '../shell/pageUp'
import { EMPTY_ANALYSIS_STATE, buildAnalysisSelectSession, buildSetRunSetup, parseAnalysisState, runKey } from './AnalysisDomain'
import type { AnalysisState, CorpusLap, LapFileNotice } from './AnalysisDomain'
import { DEFAULT_LAP_LAYOUT, parseLapLayout } from './AnalysisLapLayout'
import { LapPage, lapTitle, useStoredLapLayout } from './AnalysisLapPage'
import { AnalysisBrowse } from './AnalysisBrowse'
import { SharedList } from './AnalysisSessionList'
import { useLapFileImport } from './LapImportDialog'
import { LapList, LapTimesCard, SessionStrip, SessionSwitcher } from './AnalysisSessionPage'
import { AddRunButton, CompareRunsPage, MAX_COMPARED_RUNS, RunsCard } from './AnalysisRuns'
import type { LapOrder } from './AnalysisSessionPage'
import { sessionsAlike, sessionsIn } from './AnalysisSessions'
import type { ListScope } from './AnalysisSessions'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { SkeletonPage } from '../shell/Skeleton'
import { BrowseSkeleton } from './BrowseSkeleton'
import { buildSetTarget } from './OnTrackDomain'
import { lapKeyOf, sameLap } from './OnTrackLaps'
import type { LapKey } from './OnTrackLaps'
import './AnalysisView.css'

/**
 * Analysis: the laps Sprint recorded, imported or was sent, over three pages. The list (pick a
 * car, then its sessions by circuit, AnalysisBrowse.tsx; or — Mine | Shared, in the header — the
 * laps others shared with you, AnalysisSessionList.tsx), one session (its runs and its laps by run,
 * AnalysisSessionPage.tsx, AnalysisRuns.tsx), and one lap on its own (the track map and its channels,
 * AnalysisLapPage.tsx), where comparing with another lap is the driver's choice. From a session,
 * Compare runs puts runs side by side (AnalysisRuns.tsx). Any lap with a line can also become On
 * track's training target or be saved as a lap file.
 *
 * Which session is open is host state (`analysis.selectSession`, so the Overview can open one);
 * the open lap, the lap compared with, the runs on the Runs chart and the runs compared, the list
 * shown, the lap order and the list's filters are local, and the lap page's arrangement is kept per viewer (`useStoredLapLayout`). The host sends
 * every session live (`state.analysis.sessions`), so the list needs no refresh.
 */
/**
 * What an open lap is compared with: by default your fastest lap with a line with this car on this
 * track (from any session), a lap the driver picked, or nothing after "Stop comparing".
 */
type CompareChoice = { kind: 'fastest' } | { kind: 'lap'; lap: LapKey } | { kind: 'none' }

const FASTEST: CompareChoice = { kind: 'fastest' }

/** The lap `lap` is compared with; `drawable` is every lap with a line here, fastest first. The fastest lap itself opens alone. */
function comparedWith(choice: CompareChoice, lap: CorpusLap, drawable: readonly CorpusLap[]): CorpusLap | null {
  switch (choice.kind) {
    case 'none':
      return null
    case 'lap':
      return drawable.find((candidate) => sameLap(candidate, choice.lap)) ?? null
    case 'fastest': {
      const fastest = drawable.find((candidate) => !candidate.sharedFrom) ?? null
      return fastest && !sameLap(fastest, lap) ? fastest : null
    }
  }
}

export function AnalysisView({
  runtime,
  send,
  focusSessionId,
  onImportResults,
}: {
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  /** A session to open on mount (an Overview session row), applied once — see the effect below. */
  focusSessionId?: string
  /** Opens the shell's import dialog; absent when the game has no results archive. */
  onImportResults?: () => void
}) {
  const analysis: AnalysisState = runtime.kind === 'ready' ? parseAnalysisState(runtime.sprint) : EMPTY_ANALYSIS_STATE

  const [openLap, setOpenLap] = useState<LapKey | null>(null)
  const [compare, setCompare] = useState<CompareChoice>(FASTEST)
  // The session's runs taken off the Runs chart, and the runs Compare runs shows (null: not open), by `runKey`.
  const [hiddenRuns, setHiddenRuns] = useState<ReadonlySet<string>>(new Set())
  const [comparedRuns, setComparedRuns] = useState<string[] | null>(null)
  const [scope, setScope] = useState<ListScope>('mine')
  const [order, setOrder] = useState<LapOrder>('LapNumber')
  const [layout, setLayout] = useStoredLapLayout(parseLapLayout, DEFAULT_LAP_LAYOUT)
  const [actionError, setActionError] = useState<string | null>(null)
  const [lapFileNotice, setLapFileNotice] = useState<LapFileNotice | null>(null)
  const lapFileImport = useLapFileImport(setLapFileNotice)

  const runAction = async (command: SprintCommand) => {
    setActionError(null)
    try {
      await send(command)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'That change could not be applied.')
    }
  }
  // A note's Save waits on this: the editor stays open, text and all, when the host refuses it.
  const sendNote = async (command: SprintCommand): Promise<boolean> => {
    setActionError(null)
    try {
      await send(command)
      return true
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'That note could not be saved.')
      return false
    }
  }
  const closeLap = () => {
    setOpenLap(null)
    setCompare(FASTEST)
  }
  const openSession = (sessionId: string | null) => {
    closeLap()
    setHiddenRuns(new Set())
    setComparedRuns(null)
    void runAction(buildAnalysisSelectSession(sessionId))
  }

  // `focusSessionId` names a session for one render only (the shell clears it after handing it
  // off — see App.tsx), so this opens it once.
  useEffect(() => {
    if (!focusSessionId) return
    setOpenLap(null)
    setCompare(FASTEST)
    setHiddenRuns(new Set())
    setComparedRuns(null)
    send(buildAnalysisSelectSession(focusSessionId)).catch((error: unknown) =>
      setActionError(error instanceof Error ? error.message : 'That session could not be opened.'),
    )
  }, [focusSessionId, send])

  const { session, courseLaps } = analysis
  // Compare offers every lap with a line with this car here; "your best" is your fastest of them all.
  const drawable = courseLaps.filter((lap) => lap.hasChannels)
  const yourBest = courseLaps.find((lap) => !lap.sharedFrom) ?? null
  const lap = session && openLap ? (analysis.laps.find((candidate) => sameLap(candidate, openLap)) ?? null) : null
  const other = lap ? comparedWith(compare, lap, drawable) : null
  const page = session === null ? 'list' : lap ? 'lap' : comparedRuns !== null ? 'runs' : 'session'
  const sharedCount = sessionsIn(analysis.sessions, 'shared').length
  // A session knows its runs when its laps came with them (not imported, not recorded before runs were).
  const knowsRuns = analysis.runs.some((run) => run.outing !== 0)
  const shownRuns = [...analysis.runs].sort((a, b) => a.number - b.number).filter((run) => !hiddenRuns.has(runKey(run)))
  const compared = (comparedRuns ?? []).flatMap((key) => analysis.courseRuns.filter((run) => runKey(run) === key))
  const toggleRun = (key: string) =>
    setHiddenRuns((hidden) => {
      const next = new Set(hidden)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const removeCompared = (key: string) => {
    const left = (comparedRuns ?? []).filter((candidate) => candidate !== key)
    setComparedRuns(left.length > 0 ? left : null)
  }

  usePageUp(page === 'list' ? null : page === 'lap' || page === 'runs' ? (session?.label ?? 'Session') : 'All sessions', () =>
    page === 'lap' ? closeLap() : page === 'runs' ? setComparedRuns(null) : openSession(null),
  )

  if (runtime.kind === 'loading') {
    return (
      <SkeletonPage className="analysis-page">
        <PageHeader title="Analysis" />
        <BrowseSkeleton chips={3} />
      </SkeletonPage>
    )
  }

  const exportLap = async (target: CorpusLap) => {
    setLapFileNotice(exportNotice(await bridge.exportLap(target.sessionId, target.lapNumber)))
  }
  const trainAgainst = async (target: CorpusLap) => {
    setActionError(null)
    try {
      await send(buildSetTarget(target))
      setLapFileNotice({ tone: 'success', title: 'Training lap set', message: `${target.label}. Start training from On track.` })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'That lap could not be set.')
    }
  }

  const notices = (
    <>
      {actionError && (
        <div className="infobar error" role="alert">
          <span className="infobar-icon">!</span>
          <strong className="infobar-title">Not applied</strong>
          <span className="infobar-message">{actionError}</span>
          <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setActionError(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      {lapFileNotice && (
        <div className={`infobar ${lapFileNotice.tone}`} role={lapFileNotice.tone === 'error' ? 'alert' : 'status'}>
          <span className="infobar-icon">{lapFileNotice.tone === 'error' ? '!' : 'i'}</span>
          <strong className="infobar-title">{lapFileNotice.title}</strong>
          <span className="infobar-message">{lapFileNotice.message}</span>
          <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setLapFileNotice(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      {analysis.notice && page === 'session' && (
        <div className="infobar info" role="status">
          <span className="infobar-icon">i</span>
          <span className="infobar-message">{analysis.notice}</span>
        </div>
      )}
    </>
  )

  return (
    <div className="analysis-page">
      <PageHeader title="Analysis">
        {page === 'list' && (
          <>
            <ScopeSwitch scope={scope} sharedCount={sharedCount} onScope={setScope} />
            <ImportButton onLapFile={lapFileImport.open} onResults={onImportResults} />
          </>
        )}
        {page === 'session' && knowsRuns && (
          <button type="button" className="button" disabled={shownRuns.length < 2} title={shownRuns.length < 2 ? 'Put two runs or more on the Runs chart' : shownRuns.length > MAX_COMPARED_RUNS ? `Compares the first ${MAX_COMPARED_RUNS} runs on the chart` : undefined} onClick={() => setComparedRuns(shownRuns.slice(0, MAX_COMPARED_RUNS).map(runKey))}>
            <GitCompareArrows /> Compare runs
          </button>
        )}
        {page === 'runs' && session && (
          <AddRunButton
            runs={analysis.courseRuns}
            compared={comparedRuns ?? []}
            sessions={analysis.sessions}
            openId={session.id}
            onAdd={(key) => setComparedRuns((keys) => [...(keys ?? []), key])}
          />
        )}
      </PageHeader>

      {session && (
        <PageCrumbs
          root={{ label: viewLabel('Analysis'), go: () => openSession(null) }}
          trail={
            lap
              ? [{ label: session.label, go: closeLap }, { label: lapTitle(lap) }]
              : page === 'runs'
                ? [{ label: session.label, go: () => setComparedRuns(null) }, { label: 'Compare runs' }]
                : [{ label: session.label }]
          }
          switcher={page !== 'session' ? undefined : <SessionSwitcher session={session} alike={sessionsAlike(analysis.sessions, session)} onOpen={(id) => openSession(id)} />}
        />
      )}

      {session && lap ? (
        <LapPage
          lap={lap}
          session={session}
          runs={analysis.runs}
          sessionLaps={analysis.laps}
          courseLaps={drawable}
          yourBest={yourBest}
          compareWith={other}
          layout={layout}
          onLayout={setLayout}
          onCompare={(picked) => setCompare(picked ? { kind: 'lap', lap: lapKeyOf(picked) } : { kind: 'none' })}
          onTrain={(target) => void trainAgainst(target)}
          onNote={sendNote}
          notices={notices}
        />
      ) : session && page === 'runs' ? (
        <>
          {notices}
          <CompareRunsPage session={session} sessions={analysis.sessions} runs={compared} laps={analysis.courseLaps} onRemove={removeCompared} />
        </>
      ) : session ? (
        <>
          <SessionStrip session={session} laps={analysis.laps} runs={analysis.runs} yourBest={yourBest} />
          {notices}
          {knowsRuns ? (
            <RunsCard runs={analysis.runs} laps={analysis.laps} hidden={hiddenRuns} onToggle={toggleRun} onOpen={(picked) => setOpenLap(lapKeyOf(picked))} />
          ) : (
            <LapTimesCard laps={analysis.laps} runs={analysis.runs} yourBest={yourBest} onOpen={(picked) => setOpenLap(lapKeyOf(picked))} />
          )}
          <LapList
            laps={analysis.laps}
            runs={analysis.runs}
            setupSession={{ carModel: session.context.carModel, circuitId: session.circuitId, circuitName: session.circuitName }}
            order={order}
            onOrder={setOrder}
            onSetRunSetup={(outing, setupId) => void runAction(buildSetRunSetup(outing, setupId))}
            onOpen={(picked) => setOpenLap(lapKeyOf(picked))}
            onExport={(target) => void exportLap(target)}
            onTrain={(target) => void trainAgainst(target)}
          />
        </>
      ) : (
        <>
          {analysis.sessions.length === 0 ? (
            <>
              {notices}
              <div className="card">
                <div className="empty-state">
                  <BarChart3 size={28} strokeWidth={1.5} />
                  <h2>No laps recorded yet</h2>
                  <p>Drive a session, or import one, and it will appear here.</p>
                </div>
              </div>
            </>
          ) : scope === 'mine' ? (
            <AnalysisBrowse sessions={analysis.sessions} notice={notices} onOpen={(id) => openSession(id)} />
          ) : (
            <SharedList sessions={analysis.sessions} notice={notices} onOpen={(id) => openSession(id)} />
          )}
        </>
      )}
      {lapFileImport.dialog}
    </div>
  )
}

/** Mine | Shared: your sessions, or the laps others shared with you, never one list of both. */
function ScopeSwitch({ scope, sharedCount, onScope }: { scope: ListScope; sharedCount: number; onScope: (scope: ListScope) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Laps shown">
      <button type="button" role="radio" className="segmented-item" aria-checked={scope === 'mine'} onClick={() => onScope('mine')}>
        Mine
      </button>
      <button type="button" role="radio" className="segmented-item" aria-checked={scope === 'shared'} onClick={() => onScope('shared')}>
        Shared
        {sharedCount > 0 && <span className="analysis-scope-count tabular">{sharedCount}</span>}
      </button>
    </div>
  )
}

/** "Import…": a lap file someone sent you, or the game's results archive when it has one. */
function ImportButton({ onLapFile, onResults }: { onLapFile: () => void; onResults?: () => void }) {
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = () => {
    setMenuAt(null)
    button.current?.focus()
  }
  const act = (action: () => void) => {
    close()
    action()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className="button subtle"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setMenuAt({ x: box.right - 240, y: box.bottom + 4 })
        }}
      >
        <Download /> Import…
      </button>
      {menuAt && (
        <MenuLayer anchor={menuAt} label="Import" width={240} onClose={close}>
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(onLapFile)}>
            <FolderOpen size={14} /> A shared lap file…
          </button>
          {onResults && (
            <button type="button" role="menuitem" className="menu-item" onClick={() => act(onResults)}>
              <Download size={14} /> The game’s results…
            </button>
          )}
        </MenuLayer>
      )}
    </>
  )
}

const exportNotice = (result: LapExportResult): LapFileNotice | null => {
  switch (result.outcome) {
    case 'cancelled':
      return null
    case 'failed':
      return { tone: 'error', title: 'Lap not saved', message: result.error }
    case 'saved':
      return { tone: 'success', title: 'Lap saved', message: `${result.fileName}. Send it on; it opens with Import… in Analysis.` }
  }
}
