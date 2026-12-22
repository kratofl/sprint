import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Download, FolderOpen, ListChecks, Users } from 'lucide-react'
import type { CorpusSession } from './AnalysisDomain'
import { dayLabel, formatLapSeconds } from './AnalysisDomain'
import { classSections } from './AnalysisBrowseDomain'
import { SharedList } from './AnalysisSessionList'
import { sessionsIn } from './AnalysisSessions'
import { CarName, Flag, MakerLogo, TrackName } from './CarBadges'
import {
  ENTRY_COLUMNS,
  ENTRY_ORDERS,
  SPRINT_SESSIONS_DISPLAY,
  entryBest,
  entryCars,
  entryFilters,
  entryFirst,
  entryLaps,
  entryName,
  entryRunning,
  entrySessions,
  entryTracks,
  kindName,
  searchEntries,
  weatherText,
  weekendKinds,
} from './SessionsDomain'
import type { EntryColumn, EntryTrack, SessionEntry, SessionsDisplay } from './SessionsDomain'
import { Explorer, ExplorerGroup, ExplorerRow, ExplorerSearch } from '../shell/Explorer'
import { FilterButton, FilterSentences, type FilterModel } from '../shell/FilterBar'
import { DisplayButton } from '../shell/DisplayButton'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { PropertyGroup, PropertyPanel, PropertyRow } from '../shell/PropertyPanel'
import { Status } from '../shell/Status'
import { applyFilters, displayChanged, toggleShown, type FilterSentence } from '../shell/listView'
import { usePageTools } from '../shell/pageTools'
import { stepKey, useFolds, usePageList } from '../shell/pageList'
import { GroupHead } from '../shell/GroupHead'
import './SessionsView.css'

/**
 * Sessions' list (docs/design/DESIGN.md → Sessions): the sidebar's cars by class, the picked car's
 * tracks with their entries grouped Weekends, Race, Qualifying, Practice, the picked entry in the
 * property panel with Open at its foot. A plan's weekend is one entry; a lone session is named by
 * its day. The laps others shared with you are the sidebar's foot ("Shared with you"). What is
 * picked, searched, filtered and shown is local; the sums are SessionsDomain.ts.
 */
export function SessionsList({
  entries,
  back,
  sessions,
  recording,
  notice,
  onOpen,
  onOpenSession,
  onImportResults,
  onImportLap,
}: {
  /** Your entries, newest first (`sessionEntries`). */
  entries: readonly SessionEntry[]
  /** The entry the driver came back from, by key: its car and row start picked. */
  back: string | null
  /** Every session, shared laps among them: what "Shared with you" lists. */
  sessions: readonly CorpusSession[]
  /** The session being recorded right now, by id. */
  recording: string | null
  notice: ReactNode
  onOpen: (entry: SessionEntry) => void
  /** Opens one session on its own (a shared lap). */
  onOpenSession: (sessionId: string) => void
  /** Imports the game's results; absent when the game has no results archive. */
  onImportResults?: () => void
  onImportLap: () => void
}) {
  const [now] = useState(() => Date.now())
  const [carKey, setCarKey] = useState<string | null>(() => entryCars(entries).find((each) => each.entries.some((entry) => entry.key === back))?.key ?? null)
  const [shared, setShared] = useState(false)
  const [pickedKey, setPickedKey] = useState<string | null>(back)
  const [query, setQuery] = useState('')
  const [sentences, setSentences] = useState<FilterSentence[]>([])
  // Display lasts while Sprint runs: settings have no place for a list's view yet.
  const [display, setDisplay] = useState<SessionsDisplay>(SPRINT_SESSIONS_DISPLAY)
  const listed = !shared && entries.length > 0
  const tools = usePageTools({ filter: listed, display: listed })

  const sharedCount = sessionsIn(sessions, 'shared').length
  const cars = entryCars(searchEntries(entries, query))
  const car = cars.find((candidate) => candidate.key === carKey) ?? cars[0] ?? null
  const filters = entryFilters(now)
  const filterModel: FilterModel<SessionEntry> = {
    items: car?.entries ?? [],
    properties: filters,
    sentences,
    onChange: setSentences,
    valueIcon: (property, value) => (property === 'track' ? <Flag country={car?.entries.map(entryFirst).find((session) => session.circuitName === value)?.country ?? null} /> : null),
  }
  const filtered = applyFilters(car?.entries ?? [], filters, sentences)
  const tracks = entryTracks(filtered, display.order)
  const rows = tracks.flatMap((track) => track.groups.flatMap((group) => group.entries))
  const picked = rows.find((entry) => entry.key === pickedKey) ?? rows[0] ?? null
  const sessionCount = filtered.reduce((sum, entry) => sum + entrySessions(entry).length, 0)
  // The list keys walk the rows a folded track leaves showing; T folds the picked entry's track.
  const folds = useFolds()
  const shownRows = tracks.filter((track) => !folds.folded.has(track.key)).flatMap((track) => track.groups.flatMap((group) => group.entries))
  const pickedTrack = picked ? tracks.find((track) => track.groups.some((group) => group.entries.includes(picked))) : undefined
  const listing = !shared && car !== null && rows.length > 0
  usePageList(
    {
      move: listing ? (step) => setPickedKey(stepKey(shownRows.map((entry) => entry.key), picked?.key ?? null, step)) : null,
      open: listing && picked ? () => onOpen(picked) : null,
      fold: listing && pickedTrack ? () => folds.toggle(pickedTrack.key) : null,
    },
    '.sessions-row.selected',
  )

  const pickCar = (key: string) => {
    setShared(false)
    setCarKey(key)
    setSentences([])
  }

  return (
    <>
      <Explorer
        label="Sessions"
        actions={
          onImportResults && (
            <button type="button" className="icon-button" aria-label="Import the game’s results…" title="Import the game’s results…" onClick={onImportResults}>
              <Download size={16} />
            </button>
          )
        }
      >
        {entries.length > 0 && <ExplorerSearch placeholder="Search sessions" value={query} onChange={setQuery} />}
        {classSections(cars, (each) => each.entries.length).map((section) => (
          <div key={section.tag} className="sessions-class">
            <ExplorerGroup title={section.name} meta={section.cars.reduce((sum, each) => sum + each.entries.length, 0)}>
              {section.cars.map((each) => (
                <ExplorerRow
                  key={each.key}
                  lead={<MakerLogo make={each.make} small />}
                  title={each.model}
                  meta={each.entries.length}
                  selected={!shared && each.key === car?.key}
                  onClick={() => pickCar(each.key)}
                />
              ))}
            </ExplorerGroup>
          </div>
        ))}
        {entries.length > 0 && cars.length === 0 && <p className="explorer-none">No sessions match.</p>}
        <div className="explorer-foot">
          <ExplorerRow lead={<Users size={16} />} title="Shared with you" meta={sharedCount} selected={shared} onClick={() => setShared(true)} />
        </div>
      </Explorer>

      <div className="sessions">
        <PageHeader title="Sessions">
          {shared && (
            <button type="button" className="button subtle" onClick={onImportLap}>
              <FolderOpen /> Import a friend’s lap…
            </button>
          )}
          {listed && car && (
            <>
              <FilterButton open={tools.open === 'filter'} onOpenChange={(open) => tools.setOpen(open ? 'filter' : null)} model={filterModel} />
              <DisplayButton
                open={tools.open === 'display'}
                onOpenChange={(open) => tools.setOpen(open ? 'display' : null)}
                rows={[{ label: 'Ordering', value: display.order, options: ENTRY_ORDERS, onChange: (id) => setDisplay({ ...display, order: ENTRY_ORDERS.find((option) => option.id === id)?.id ?? display.order }) }]}
                properties={{
                  items: ENTRY_COLUMNS.map((column) => ({ ...column, on: display.shown.includes(column.id) })),
                  onToggle: (id) => {
                    const column = ENTRY_COLUMNS.find((candidate) => candidate.id === id)
                    if (column) setDisplay({ ...display, shown: toggleShown(display.shown, column.id, COLUMN_ORDER) })
                  },
                }}
                changed={displayChanged(display, SPRINT_SESSIONS_DISPLAY)}
                onReset={() => setDisplay(SPRINT_SESSIONS_DISPLAY)}
              />
            </>
          )}
        </PageHeader>
        {shared ? <PageCrumbs root={{ label: 'Shared with you' }} trail={[]} /> : car && <PageCrumbs root={{ label: car.model }} trail={[]} />}

        {shared ? (
          <div className="sessions-shared">
            <SharedList sessions={sessions} notice={notice} onOpen={onOpenSession} onImport={onImportLap} />
          </div>
        ) : car === null ? (
          <>
            {notice}
            <div className="empty-state">
              <ListChecks size={28} strokeWidth={1.5} />
              <h2>{entries.length === 0 ? 'No sessions yet' : 'No sessions match'}</h2>
              <p>{entries.length === 0 ? 'Drive a session, or import the game’s results, and it appears here.' : 'Try another search.'}</p>
              {entries.length === 0 && onImportResults && (
                <button type="button" className="button" onClick={onImportResults}>
                  Import the game’s results…
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <FilterSentences model={filterModel} count={`${plural(filtered.length, 'entry', 'entries')} · ${plural(sessionCount, 'session', 'sessions')}`} />
            <div className="property-split">
              <div className="property-split-main">
                {notice}
                {tracks.length === 0 ? (
                  <p className="muted sessions-none">No sessions match.</p>
                ) : (
                  <EntryList
                    tracks={tracks}
                    shown={display.shown}
                    pickedKey={picked?.key ?? null}
                    recording={recording}
                    folded={folds.folded}
                    onFold={folds.toggle}
                    onPick={setPickedKey}
                    onOpen={onOpen}
                  />
                )}
              </div>
              {picked && <EntryPanel entry={picked} recording={recording} onOpen={() => onOpen(picked)} />}
            </div>
          </>
        )}
      </div>
    </>
  )
}

const COLUMN_ORDER: readonly EntryColumn[] = ENTRY_COLUMNS.map((column) => column.id)

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`

/** "46 laps". */
const lapsText = (laps: number): string => plural(laps, 'lap', 'laps')

/**
 * The picked car's tracks, each a sticky head (flag, name, your best) that folds its entries away,
 * its entries under a sub-head per group. A click or Space picks an entry for the panel; Enter or a
 * double-click opens it; Up and Down move through the rows.
 */
function EntryList({
  tracks,
  shown,
  pickedKey,
  recording,
  folded,
  onFold,
  onPick,
  onOpen,
}: {
  tracks: readonly EntryTrack[]
  shown: readonly EntryColumn[]
  pickedKey: string | null
  recording: string | null
  /** The tracks folded away, by key. */
  folded: ReadonlySet<string>
  onFold: (trackKey: string) => void
  onPick: (key: string) => void
  onOpen: (entry: SessionEntry) => void
}) {
  const list = useRef<HTMLDivElement | null>(null)
  // Each column's width lives in SessionsView.css by its `sessions-cell-*` class.
  const columns = ENTRY_COLUMNS.map((column) => column.id).filter((column) => shown.includes(column))
  const onKey = (event: KeyboardEvent<HTMLDivElement>, entry: SessionEntry) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      onOpen(entry)
      return
    }
    if (event.key === ' ') {
      event.preventDefault()
      onPick(entry.key)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('.sessions-row') ?? [])]
    const index = rows.indexOf(event.currentTarget)
    const next = rows[event.key === 'ArrowDown' ? Math.min(index + 1, rows.length - 1) : Math.max(index - 1, 0)]
    next?.focus()
    next?.click()
  }
  const cell = (entry: SessionEntry, column: EntryColumn) => {
    switch (column) {
      case 'day':
        return <span className="sessions-dim">{entry.kind === 'weekend' ? dayLabel(entryFirst(entry).day ?? entryFirst(entry).startedAt) : ''}</span>
      case 'laps':
        return <span className="sessions-dim">{lapsText(entryLaps(entry))}</span>
      case 'best':
        return formatLapSeconds(entryBest(entry))
    }
  }

  return (
    <div ref={list} className="sessions-list" role="grid" aria-label="Sessions by track">
      {tracks.map((track) => (
        <div key={track.key} role="rowgroup" aria-label={track.name}>
          <GroupHead
            folded={folded.has(track.key)}
            onToggle={() => onFold(track.key)}
            trail={
              track.bestSeconds !== null && (
                <span className="group-head-trail">
                  Your best <strong className="sessions-best tabular">{formatLapSeconds(track.bestSeconds)}</strong>
                </span>
              )
            }
          >
            <Flag country={track.country} />
            <span className="sessions-track-name">{track.name}</span>
            {track.layout && <span className="group-head-count">{track.layout}</span>}
            <span className="group-head-count tabular">{track.count}</span>
          </GroupHead>
          {!folded.has(track.key) && track.groups.map((group) => (
            <div key={group.name} className="flat-rows sessions-group" role="rowgroup" aria-label={group.name}>
              <h3 className="sessions-subhead">
                {group.name} <span className="group-head-count tabular">{group.entries.length}</span>
              </h3>
              {group.entries.map((entry) => {
                const picked = entry.key === pickedKey
                return (
                  <div
                    key={entry.key}
                    role="row"
                    tabIndex={picked ? 0 : -1}
                    aria-selected={picked}
                    className={picked ? 'list-row sessions-row selected' : 'list-row sessions-row'}
                    title="Enter opens it"
                    onClick={() => onPick(entry.key)}
                    onDoubleClick={() => onOpen(entry)}
                    onKeyDown={(event) => onKey(event, entry)}
                  >
                    <span className="sessions-name" role="gridcell">
                      {entry.kind === 'weekend' && <ListChecks size={14} className="sessions-plan-icon" aria-label="From a plan" />}
                      <span className="sessions-name-text">{entryName(entry)}</span>
                      {entry.kind === 'weekend' && <span className="sessions-dim">{weekendKinds(entry)}</span>}
                      {entryRunning(entry, recording) && (
                        <Status tone="info" quiet>
                          Still running
                        </Status>
                      )}
                    </span>
                    {columns.map((column) => (
                      <span key={column} role="gridcell" className={`sessions-figure tabular sessions-cell-${column}`}>
                        {cell(entry, column)}
                      </span>
                    ))}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** The picked entry: what it is, its figures, its sessions and conditions, and Open at its foot. */
function EntryPanel({ entry, recording, onOpen }: { entry: SessionEntry; recording: string | null; onOpen: () => void }) {
  const sessions = entrySessions(entry)
  const first = entryFirst(entry)
  const last = sessions[sessions.length - 1]
  const weather = weatherText(sessions)
  const runs = sessions.reduce((sum, session) => sum + session.runs, 0)
  const origin = entry.kind === 'weekend' ? 'Weekend from a plan' : first.origin === 'Recorded' ? kindName(first.kind) : `${kindName(first.kind)} · ${first.origin}`
  const when = `${dayLabel(first.day ?? first.startedAt)} · ${clock(first.startedAt)}${last !== first ? `–${clock(last.startedAt)}` : ''}`

  return (
    <PropertyPanel
      label={entryName(entry)}
      origin={
        <>
          {entry.kind === 'weekend' && <ListChecks size={14} aria-hidden="true" />} {origin}
        </>
      }
      title={entryName(entry)}
      meta={
        <span className="sessions-panel-meta">
          <CarName marks={first.marks} />
          <TrackName track={first.circuitName} country={first.country} />
          {/* A lone session's title is its day already. */}
          {entry.kind === 'weekend' && <span>{when}</span>}
          {entryRunning(entry, recording) && (
            <Status tone="info" quiet>
              Still running
            </Status>
          )}
        </span>
      }
      figures={[
        { label: 'Best lap', value: formatLapSeconds(entryBest(entry)) },
        { label: 'Laps', value: entryLaps(entry) },
        entry.kind === 'weekend' ? { label: 'Sessions', value: sessions.length } : { label: 'Runs', value: runs > 0 ? runs : '—' },
      ]}
      foot={
        <button type="button" className="button" onClick={onOpen}>
          Open
        </button>
      }
    >
      {entry.kind === 'weekend' && (
        <PropertyGroup title="Sessions">
          {sessions.map((session) => (
            <PropertyRow key={session.id} label={kindName(session.kind)}>
              <span className="sessions-panel-session">
                <span className="sessions-dim">{lapsText(session.lapCount)}</span>
                <span className="tabular">{formatLapSeconds(session.bestLapSeconds)}</span>
              </span>
            </PropertyRow>
          ))}
        </PropertyGroup>
      )}
      <PropertyGroup title="Conditions">
        <PropertyRow label="Weather">{weather ?? '—'}</PropertyRow>
        <PropertyRow label="Track">{first.layout || first.circuitName}</PropertyRow>
      </PropertyGroup>
    </PropertyPanel>
  )
}

const CLOCK = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const clock = (iso: string): string => CLOCK.format(new Date(iso))
