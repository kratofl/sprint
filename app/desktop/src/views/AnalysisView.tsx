import { useEffect, useRef, useState } from 'react'
import { GitCompareArrows, Play, X } from 'lucide-react'
import { bridge } from '../bridge'
import type { LapExportResult, SprintCommand } from '../bridge'
import type { RuntimeState } from '../shell/runtime'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { viewLabel } from '../shell/nav'
import { usePageUp } from '../shell/pageUp'
import { useSessionActions } from '../shell/sessionActions'
import { EMPTY_ANALYSIS_STATE, buildAnalysisSelectSession, buildSetRunSetup, parseAnalysisState, runKey, tyreText } from './AnalysisDomain'
import type { AnalysisState, CorpusLap, CorpusRun, LapFileNotice } from './AnalysisDomain'
import { LapPage, lapTitle, useStoredWorkbook } from './AnalysisLapPage'
import { pageAlong } from './AnalysisWorkbook'
import { useLapFileImport } from './LapImportDialog'
import { AddRunButton, CompareRunsPage, MAX_COMPARED_RUNS } from './AnalysisRuns'
import type { LapOrder } from './AnalysisSessionPage'
import { SkeletonChartCard, SkeletonListCard, SkeletonPage } from '../shell/Skeleton'
import { buildSetTarget } from './HudDomain'
import { lapKeyOf, sameLap } from './LapKey'
import type { LapKey } from './LapKey'
import {
  COMPARE_BEST,
  addLapRows,
  addToCompare,
  canAddToCompare,
  compareTone,
  comparedLaps,
  lapStep,
  pickedTone,
  removeFromCompare,
  replaceInCompare,
  toggleCompare,
} from './LapCompare'
import type { CompareChoice, LapStep } from './LapCompare'
import { firstName, shortDay } from './FriendBadge'
import { parsePlans } from './SessionPlannerDomain'
import { entryName, entryOf, entrySessions, kindName, sessionEntries } from './SessionsDomain'
import { bestOpenable, friendsBest } from './SessionsPace'
import { SessionsList } from './SessionsList'
import { WeekendPage } from './WeekendPage'
import './AnalysisView.css'

/**
 * Sessions (docs/design/DESIGN.md → Sessions): the laps Sprint recorded, imported or was sent, in
 * three steps. The list (SessionsList.tsx) picks an entry — a plan's weekend or a lone session; the
 * entry's page (WeekendPage.tsx) says how it went, with Compare runs (AnalysisRuns.tsx) one step
 * aside; the lap page (AnalysisLapPage.tsx) says where the time went. Any lap with a line can
 * become the lap the HUD drives against, or be saved as a lap file.
 *
 * Which session is open is host state (`analysis.selectSession`, so the Overview can open one); the
 * entry shown is the one holding it, and a lap or a session card from another of its sessions
 * selects that one first. The open lap, the lap compared with, the session the chart is focused on,
 * the runs on the Runs chart and the runs compared, the lap order and the list's picks are local,
 * as are the lap detail's compare set (`LapCompare.ts`; it lasts while the entry is open), its
 * page, Edit page and + Lap; the lap detail's pages are kept per viewer (`useStoredWorkbook`). The
 * host sends every session live (`state.analysis.sessions`), so the list needs no refresh.
 */

export function AnalysisView({
  runtime,
  send,
  focusSessionId,
  weekendOf,
  openLapImport = false,
  droppedLap,
  onImportResults,
}: {
  runtime: RuntimeState
  send: (command: SprintCommand) => Promise<void>
  /** A session to open on mount (an Overview session row), applied once — see the effect below. */
  focusSessionId?: string
  /** A session whose whole entry opens on mount, unfocused (Plans › Open weekend), applied once like `focusSessionId`. */
  weekendOf?: string
  /** Opens the lap file picker on mount (File › Import a friend's lap…), once. */
  openLapImport?: boolean
  /** A lap file dropped on the window, opened for import once. */
  droppedLap?: File
  /** Opens the shell's import dialog; absent when the game has no results archive. */
  onImportResults?: () => void
}) {
  const analysis: AnalysisState = runtime.kind === 'ready' ? parseAnalysisState(runtime.sprint) : EMPTY_ANALYSIS_STATE
  const plans = runtime.kind === 'ready' ? parsePlans(runtime.sprint.plans) : []

  const [openLap, setOpenLap] = useState<LapKey | null>(null)
  const [compare, setCompare] = useState<CompareChoice>(COMPARE_BEST)
  // The lap detail: the page shown, Edit page, and + Lap's popover.
  const [book, setBook] = useStoredWorkbook()
  const [pageId, setPageId] = useState('summary')
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  // The session the pace chart is focused on (a session card), by id; null shows them all.
  const [focus, setFocus] = useState<string | null>(null)
  // The focused session's runs taken off the Runs chart, and the runs Compare runs shows (null: not open), by `runKey`.
  const [hiddenRuns, setHiddenRuns] = useState<ReadonlySet<string>>(new Set())
  const [comparedRuns, setComparedRuns] = useState<string[] | null>(null)
  // The entry last opened, so the list comes back with it picked.
  const [back, setBack] = useState<string | null>(null)
  const [order, setOrder] = useState<LapOrder>('LapNumber')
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
  // Back on the entry's page the compare set stays, so Shift+click there can add to it.
  const closeLap = () => {
    setOpenLap(null)
    setEditing(false)
    setAdding(false)
  }
  // Another entry starts from Sprint's default set.
  const leaveEntry = () => {
    closeLap()
    setCompare(COMPARE_BEST)
  }
  const select = (sessionId: string | null) => {
    if (sessionId !== analysis.session?.id) void runAction(buildAnalysisSelectSession(sessionId))
  }

  // `focusSessionId` and `weekendOf` name a session for one render only (the shell clears them
  // after handing them off — see App.tsx), so this opens it once: focused on that session, or on
  // its whole weekend.
  useEffect(() => {
    const arriving = focusSessionId ?? weekendOf
    if (!arriving) return
    setOpenLap(null)
    setEditing(false)
    setAdding(false)
    setCompare(COMPARE_BEST)
    setFocus(focusSessionId ?? null)
    setHiddenRuns(new Set())
    setComparedRuns(null)
    send(buildAnalysisSelectSession(arriving)).catch((error: unknown) =>
      setActionError(error instanceof Error ? error.message : 'That session could not be opened.'),
    )
  }, [focusSessionId, weekendOf, send])

  // File › Import a friend's lap… lands here with the picker open. Like `focusSessionId` it is
  // handed off for one render, so it opens once; the picker itself is not a dependency.
  const { open: openLapFile, openDropped: openDroppedLapFile } = lapFileImport
  const openOnMount = useRef(openLapFile)
  useEffect(() => {
    if (openLapImport) void openOnMount.current()
  }, [openLapImport])

  // A lap file dropped on the window (shell/fileDrop.ts), handed off the same way.
  const openDropped = useRef(openDroppedLapFile)
  useEffect(() => {
    if (droppedLap) openDropped.current(droppedLap)
  }, [droppedLap])

  const { session, courseLaps } = analysis
  const entries = sessionEntries(analysis.sessions, plans)
  const entry = session ? entryOf(entries, session) : null
  const sessionIds = new Set(entry ? entrySessions(entry).map((held) => held.id) : [])
  // The entry's laps and runs: the open session's own (its runs with the car's settings), the
  // rest from every lap and run with this car here.
  const entryLaps = session ? [...courseLaps.filter((lap) => sessionIds.has(lap.sessionId) && lap.sessionId !== session.id), ...analysis.laps] : []
  const entryRuns: CorpusRun[] = session ? [...analysis.courseRuns.filter((run) => sessionIds.has(run.sessionId) && run.sessionId !== session.id), ...analysis.runs] : []
  // The compare set takes any lap with a line with this car here.
  const drawable = courseLaps.filter((lap) => lap.hasChannels)
  const reference = friendsBest(courseLaps)
  const best = bestOpenable(entryLaps)
  const lap = session && openLap ? (analysis.laps.find((candidate) => sameLap(candidate, openLap)) ?? null) : null
  // A lap from another of the entry's sessions waits for that session to be selected.
  const lapPending = openLap !== null && lap === null && session?.id !== openLap.sessionId
  const lapSet = lap ? comparedLaps(compare, lap, drawable) : []
  const setFull = lap ? !canAddToCompare(compare, lap, drawable) : true
  const steps: Record<LapStep, CorpusLap | null> | null = lap
    ? { before: lapStep(analysis.laps, lap, 'before'), after: lapStep(analysis.laps, lap, 'after'), fastest: lapStep(analysis.laps, lap, 'fastest') }
    : null
  const page = session === null || entry === null ? 'list' : lap || lapPending ? 'lap' : comparedRuns !== null ? 'runs' : 'weekend'
  // One session shown (a lone session, or a weekend's focused one) is the open one: its runs make
  // the Runs card and Compare runs. A session knows its runs when its laps came with them.
  const single = entry !== null && (entrySessions(entry).length === 1 || focus === session?.id)
  const knowsRuns = analysis.runs.some((run) => run.outing !== 0)
  const shownRuns = [...analysis.runs].sort((a, b) => a.number - b.number).filter((run) => !hiddenRuns.has(runKey(run)))
  const compared = (comparedRuns ?? []).flatMap((key) => analysis.courseRuns.filter((run) => runKey(run) === key))

  const openEntry = (opened: { key: string; sessions: readonly { id: string }[] }) => {
    leaveEntry()
    setFocus(null)
    setHiddenRuns(new Set())
    setComparedRuns(null)
    setBack(opened.key)
    select(opened.sessions[opened.sessions.length - 1]?.id ?? null)
  }
  const toList = () => {
    leaveEntry()
    setComparedRuns(null)
    select(null)
  }
  // A lap of another session opens once the host has that session selected; until its laps
  // arrive the lap page waits on a skeleton (`lapPending`), and a refused select opens nothing.
  const showLap = async (target: CorpusLap) => {
    if (target.sessionId !== session?.id) {
      setActionError(null)
      try {
        await send(buildAnalysisSelectSession(target.sessionId))
      } catch (error) {
        setActionError(error instanceof Error ? error.message : 'That lap could not be opened.')
        return
      }
    }
    setOpenLap(lapKeyOf(target))
  }
  // A run's setup belongs to the open session on the host, so another session is selected first.
  const setRunSetup = async (sessionId: string, outing: number, setupId: string | null) => {
    if (sessionId !== session?.id) await runAction(buildAnalysisSelectSession(sessionId))
    await runAction(buildSetRunSetup(outing, setupId))
  }
  const focusOn = (sessionId: string | null) => {
    setFocus(sessionId)
    setHiddenRuns(new Set())
    if (sessionId !== null) select(sessionId)
  }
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
  const exportLap = async (target: CorpusLap) => {
    setLapFileNotice(exportNotice(await bridge.exportLap(target.sessionId, target.lapNumber)))
  }
  const driveAgainst = async (target: CorpusLap) => {
    setActionError(null)
    try {
      await send(buildSetTarget(target))
      setLapFileNotice({ tone: 'success', title: 'Driving against this lap', message: `${target.label}. Turn on Tools › HUD while driving.` })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'That lap could not be set.')
    }
  }

  const entryTitle = entry ? entryName(entry) : 'Session'
  // The lap detail's way back is its session ("‹ Practice"): the entry's page, focused on it.
  const lapBack = session ? kindName(session.kind) : 'Session'
  const backToSession = () => {
    closeLap()
    if (session && entry && entrySessions(entry).length > 1) focusOn(session.id)
  }
  usePageUp(page === 'list' ? null : page === 'weekend' ? viewLabel('Analysis') : page === 'lap' ? lapBack : entryTitle, () =>
    page === 'lap' ? backToSession() : page === 'runs' ? setComparedRuns(null) : toList(),
  )
  const stepTo = (step: LapStep) => {
    const target = steps?.[step]
    if (target) void showLap(target)
  }
  const step = (to: LapStep) => (steps?.[to] ? () => stepTo(to) : null)
  const lastCompared = lapSet[lapSet.length - 1]
  useSessionActions({
    openBestLap: (page === 'weekend' || lap !== null) && best && !(lap && sameLap(lap, best)) ? () => void showLap(best) : null,
    lapBefore: step('before'),
    lapAfter: step('after'),
    fastestLap: step('fastest'),
    addLap: lap && !setFull ? () => setAdding(true) : null,
    removeFromCompare: lap && lastCompared ? () => setCompare((choice) => removeFromCompare(choice, lap, drawable, lastCompared)) : null,
    driveAgainst: lap?.hasChannels ? () => void driveAgainst(lap) : null,
    shareLap: lap?.hasChannels ? () => void exportLap(lap) : null,
    nextPage: lap ? () => setPageId(pageAlong(book, pageId, 1)) : null,
    previousPage: lap ? () => setPageId(pageAlong(book, pageId, -1)) : null,
    showPage: lap
      ? (index) => {
          const shown = book.pages[index]
          if (shown) setPageId(shown.id)
        }
      : null,
    pageCount: book.pages.length,
  })

  if (runtime.kind === 'loading') {
    return (
      <SkeletonPage className="analysis-page">
        <PageHeader title="Sessions" />
        <SkeletonListCard rows={8} columns={3} />
      </SkeletonPage>
    )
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

      {analysis.notice && page === 'weekend' && (
        <div className="infobar info" role="status">
          <span className="infobar-icon">i</span>
          <span className="infobar-message">{analysis.notice}</span>
        </div>
      )}
    </>
  )

  if (page === 'list' || session === null || entry === null) {
    return (
      <div className="analysis-page">
        <SessionsList
          entries={entries}
          back={back}
          sessions={analysis.sessions}
          recording={analysis.recording}
          notice={notices}
          onOpen={(opened) => openEntry({ key: opened.key, sessions: entrySessions(opened) })}
          onOpenSession={(id) => openEntry({ key: `session:${id}`, sessions: [{ id }] })}
          onImportResults={onImportResults}
          onImportLap={() => void lapFileImport.open()}
        />
        {lapFileImport.dialog}
      </div>
    )
  }

  if (lap) {
    // A lap's own session names it; the sessions list says what a session is called.
    const describe = (of: CorpusLap) => {
      const held = analysis.sessions.find((candidate) => candidate.id === of.sessionId)
      const started = held?.startedAt ?? of.sessionStartedAt
      return { session: held ? kindName(held.kind) : 'Session', day: started ? shortDay(started) : '' }
    }
    const run = analysis.runs.find((candidate) => candidate.outing === lap.outing && lap.outing !== 0)
    const context = [kindName(session.kind), run ? `Run ${run.number}` : null, tyreText(lap.frontCompound, lap.rearCompound)].filter((part): part is string => part !== null && part.length > 0).join(' · ')
    const lapsOf = (of: CorpusLap) => (of.sessionId === session.id ? analysis.laps : drawable).filter((candidate) => candidate.hasChannels && candidate.sessionId === of.sessionId).sort((a, b) => a.lapNumber - b.lapNumber)
    return (
      <div className="analysis-page lap-detail">
        <LapPage
          lap={lap}
          session={session}
          backLabel={lapBack}
          onBack={backToSession}
          compared={lapSet}
          toneOf={(of) => compareTone(compare, of)}
          full={setFull}
          context={context}
          nameOf={(of) => (of.sharedFrom ? firstName(of.sharedFrom) : 'You')}
          lapsOf={lapsOf}
          steps={steps ?? { before: null, after: null, fastest: null }}
          adding={adding}
          onAdding={setAdding}
          addRows={(query) => addLapRows({ shown: lap, compared: lapSet, drawable, entrySessionIds: sessionIds, describe, query })}
          book={book}
          pageId={pageId}
          editing={editing}
          onPageId={setPageId}
          onBook={setBook}
          onEditing={setEditing}
          onShow={(target) => void showLap(target)}
          onReplace={(replaced, target) => setCompare((choice) => replaceInCompare(choice, lap, drawable, replaced, target))}
          onRemove={(target) => setCompare((choice) => removeFromCompare(choice, lap, drawable, target))}
          onAdd={(target) => setCompare((choice) => addToCompare(choice, lap, drawable, target))}
          onStep={stepTo}
          onNote={sendNote}
          notices={notices}
        />
        {lapFileImport.dialog}
      </div>
    )
  }

  const compareRunsTitle = !single
    ? 'Pick a session’s card to compare its runs'
    : !knowsRuns
      ? 'This session does not know its runs'
      : shownRuns.length < 2
        ? 'Put two runs or more on the Runs chart'
        : shownRuns.length > MAX_COMPARED_RUNS
          ? `Compares the first ${MAX_COMPARED_RUNS} runs on the chart`
          : undefined

  return (
    <div className="analysis-page">
      <PageHeader title="Sessions">
        {page === 'weekend' && (
          <>
            <button
              type="button"
              className="button"
              disabled={!single || !knowsRuns || shownRuns.length < 2}
              title={compareRunsTitle}
              onClick={() => setComparedRuns(shownRuns.slice(0, MAX_COMPARED_RUNS).map(runKey))}
            >
              <GitCompareArrows /> Compare runs
            </button>
            <button
              type="button"
              className="button primary"
              disabled={best === null}
              title={best === null ? 'No lap here has a line to open' : `${lapTitle(best)}, ${best.label}`}
              onClick={() => best && void showLap(best)}
            >
              <Play /> Open best lap
            </button>
          </>
        )}
        {page === 'runs' && (
          <AddRunButton
            runs={analysis.courseRuns}
            compared={comparedRuns ?? []}
            sessions={analysis.sessions}
            openId={session.id}
            onAdd={(key) => setComparedRuns((keys) => [...(keys ?? []), key])}
          />
        )}
      </PageHeader>

      <PageCrumbs
        root={{ label: viewLabel('Analysis'), go: toList }}
        trail={
          page === 'runs'
              ? [{ label: entryTitle, go: () => setComparedRuns(null) }, { label: 'Compare runs' }]
              : [{ label: entryTitle }]
        }
      />

      {page === 'lap' ? (
        <SkeletonChartCard height="320px" />
      ) : page === 'runs' ? (
        <>
          {notices}
          <CompareRunsPage session={session} sessions={analysis.sessions} runs={compared} laps={analysis.courseLaps} onRemove={removeCompared} />
        </>
      ) : (
        <WeekendPage
          entry={entry}
          laps={entryLaps}
          runs={entryRuns}
          reference={reference}
          toneOf={(target) => pickedTone(compare, target)}
          focus={focus}
          runsCard={single && knowsRuns ? { runs: analysis.runs, laps: analysis.laps, hidden: hiddenRuns, onToggle: toggleRun } : null}
          order={order}
          notices={notices}
          onFocus={focusOn}
          onOpenLap={(target) => void showLap(target)}
          onCompareLap={(picked) => setCompare((choice) => toggleCompare(choice, picked))}
          onOrder={setOrder}
          onSetRunSetup={(sessionId, outing, setupId) => void setRunSetup(sessionId, outing, setupId)}
          onExport={(target) => void exportLap(target)}
          onDriveAgainst={(target) => void driveAgainst(target)}
        />
      )}
      {lapFileImport.dialog}
    </div>
  )
}

const exportNotice = (result: LapExportResult): LapFileNotice | null => {
  switch (result.outcome) {
    case 'cancelled':
      return null
    case 'failed':
      return { tone: 'error', title: 'Lap not saved', message: result.error }
    case 'saved':
      return { tone: 'success', title: 'Lap saved', message: `${result.fileName}. Send it on; it opens with File › Import a friend’s lap….` }
  }
}
