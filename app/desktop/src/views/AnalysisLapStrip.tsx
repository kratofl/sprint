import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Sparkles, X, Zap } from 'lucide-react'
import { platform } from '../platform'
import { MenuLayer, Popover, type MenuAnchor } from '../shell/Menu'
import { SearchField } from '../shell/SearchField'
import { shortcutAria, shortcutLabel } from '../shell/shortcuts'
import { LineKey } from './AnalysisChart'
import { formatGap, formatLapSeconds, type CorpusLap, type CorpusSession } from './AnalysisDomain'
import { CarName, TrackName } from './CarBadges'
import { FriendBadge } from './FriendBadge'
import { ADD_LAP_GROUP_TITLES, LAP_TONES, MAX_COMPARED, type AddLapRow, type LapStep, type LapTone } from './LapCompare'
import { sameLap } from './LapKey'

/**
 * The lap detail's strip under the toolbar (docs/design/DESIGN.md → Sessions): the compare set,
 * each lap in its line colour opening a list of its session's laps, then + Lap (Ctrl+L) with its
 * popover; at the right where the shown lap was driven and the steps to the lap before, the
 * fastest and the lap after ([ ⚡ ]). It holds only which list is open and the popover's search;
 * every change goes up as intent.
 */
export function CompareStrip({
  shown,
  compared,
  toneOf,
  full,
  context,
  nameOf,
  lapsOf,
  steps,
  adding,
  addRows,
  session,
  onAdding,
  onShow,
  onReplace,
  onRemove,
  onAdd,
  onStep,
}: {
  shown: CorpusLap
  /** The laps it is compared with, in their colour order. */
  compared: readonly CorpusLap[]
  /** A compared lap's line colour (`compareTone`). */
  toneOf: (lap: CorpusLap) => LapTone
  /** Whether the set holds all the laps it can: + Lap is greyed. */
  full: boolean
  /** Where the shown lap was driven: "Practice · Run 2 · Soft". */
  context: string
  /** Who drove a lap, for its pill: "You", or the friend. */
  nameOf: (lap: CorpusLap) => string
  /** The laps with a line of a lap's session, by number, for its list. */
  lapsOf: (lap: CorpusLap) => readonly CorpusLap[]
  /** Where each step leads; null greys it. */
  steps: Record<LapStep, CorpusLap | null>
  /** Whether + Lap's popover is open (Ctrl+L opens it too). */
  adding: boolean
  /** The + Lap list for a search. */
  addRows: (query: string) => AddLapRow[]
  /** The open session, for the car and track the list keeps to. */
  session: CorpusSession
  onAdding: (open: boolean) => void
  /** Shows another lap in the shown lap's place; the set stays. */
  onShow: (lap: CorpusLap) => void
  /** Puts `lap` in the place of `replaced` in the set. */
  onReplace: (replaced: CorpusLap, lap: CorpusLap) => void
  onRemove: (lap: CorpusLap) => void
  onAdd: (lap: CorpusLap) => void
  onStep: (step: LapStep) => void
}) {
  const [list, setList] = useState<{ index: number; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  const addButton = useRef<HTMLButtonElement | null>(null)
  const set = [shown, ...compared]
  const listed = list ? set[list.index] : undefined
  const closeList = () => {
    list?.origin.focus()
    setList(null)
  }
  const stepButton = (step: LapStep, label: string, key: string | null, icon: ReactNode) => {
    const to = steps[step]
    return (
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        aria-keyshortcuts={key ?? undefined}
        title={to ? `${label}: lap ${to.lapNumber}${key ? ` (${key})` : ''}` : `${label}: none`}
        disabled={to === null}
        onClick={() => onStep(step)}
      >
        {icon}
      </button>
    )
  }

  return (
    <div className="analysis-strip lap-strip">
      <div className="lap-set" role="group" aria-label="Compare set">
        {set.map((lap, index) => (
          <button
            key={`${lap.sessionId}/${lap.lapNumber}`}
            type="button"
            className="lap-set-lap"
            aria-haspopup="menu"
            aria-expanded={list?.index === index}
            title={index === 0 ? 'The lap shown: pick another of its session' : 'Pick another lap, or remove it'}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setList({ index, anchor: { x: box.left, y: box.bottom + 4 }, origin: event.currentTarget })
            }}
          >
            <LineKey tone={index === 0 ? LAP_TONES[0] : toneOf(lap)} stroke={index === 0 ? 'solid' : 'dashed'} />
            <span className="lap-set-who">{nameOf(lap)}</span>
            <span className="lap-set-dim">Lap {lap.lapNumber}</span>
            <span className="tabular">{formatLapSeconds(lap.lapTimeSeconds)}</span>
            <ChevronDown size={12} className="lap-set-chevron" />
          </button>
        ))}
        <span className="lap-add-anchor">
          <button
            ref={addButton}
            type="button"
            className="button subtle tool"
            aria-haspopup="dialog"
            aria-expanded={adding}
            aria-keyshortcuts={shortcutAria(platform, { kind: 'addLap' })}
            disabled={full}
            title={full ? `The set holds ${MAX_COMPARED} laps to compare: remove one first` : `Add a lap to compare (${shortcutLabel(platform, { kind: 'addLap' })})`}
            onClick={() => onAdding(!adding)}
          >
            <Plus /> Lap
          </button>
          {adding && !full && (
            <AddLapPopover
              anchor={addButton.current}
              shown={shown}
              session={session}
              rows={addRows}
              onAdd={(lap) => {
                onAdd(lap)
                onAdding(false)
                addButton.current?.focus()
              }}
              onReplaceShown={(lap) => {
                onShow(lap)
                onAdding(false)
                addButton.current?.focus()
              }}
              onClose={() => {
                onAdding(false)
                addButton.current?.focus()
              }}
            />
          )}
        </span>
      </div>
      <span className="analysis-spacer" />
      <span className="lap-strip-context tabular">{context}</span>
      <span className="lap-steps">
        {stepButton('before', 'Lap before', '[', <ChevronLeft size={16} />)}
        {stepButton('fastest', 'Fastest lap', null, <Zap size={15} />)}
        {stepButton('after', 'Lap after', ']', <ChevronRight size={16} />)}
      </span>
      {list && listed && (
        <MenuLayer anchor={list.anchor} label={`Laps of ${nameOf(listed)}`} width={LIST_WIDTH} onClose={closeList}>
          {lapsOf(listed).map((candidate) => {
            const current = sameLap(candidate, listed)
            const elsewhere = !current && set.some((member) => sameLap(member, candidate))
            return (
              <button
                key={candidate.lapNumber}
                type="button"
                role="menuitemradio"
                aria-checked={current}
                className="menu-item lap-list-row"
                disabled={elsewhere}
                title={elsewhere ? 'Already in the compare set' : undefined}
                onClick={() => {
                  closeList()
                  if (current) return
                  if (list.index === 0) onShow(candidate)
                  else onReplace(listed, candidate)
                }}
              >
                <span className="menu-item-check">{current && <Check />}</span>
                <span className="menu-item-label">Lap {candidate.lapNumber}</span>
                <span className="tabular lap-list-gap">{current ? '' : formatGap(candidate.lapTimeSeconds - shown.lapTimeSeconds)}</span>
                <span className="tabular">{formatLapSeconds(candidate.lapTimeSeconds)}</span>
              </button>
            )
          })}
          {list.index > 0 && (
            <>
              <span className="menu-head" role="presentation">
                Compare
              </span>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  closeList()
                  onRemove(listed)
                }}
              >
                <span className="menu-item-check">
                  <X />
                </span>
                <span className="menu-item-label">Remove from compare</span>
              </button>
            </>
          )}
        </MenuLayer>
      )}
    </div>
  )
}

const LIST_WIDTH = 240
const POPOVER_WIDTH = 480

/**
 * + Lap's popover, under the button: a search line keeping to the session's car and track, then
 * one list in groups (`LapCompare.addLapRows`). The keyboard stays in the search: ↑ ↓ move through
 * the laps, Enter adds the picked one, Shift+Enter shows it in place of the shown lap, Esc closes.
 * A click adds, a Shift+click replaces.
 */
function AddLapPopover({
  anchor,
  shown,
  session,
  rows: rowsFor,
  onAdd,
  onReplaceShown,
  onClose,
}: {
  anchor: HTMLElement | null
  shown: CorpusLap
  session: CorpusSession
  rows: (query: string) => AddLapRow[]
  onAdd: (lap: CorpusLap) => void
  onReplaceShown: (lap: CorpusLap) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const rows = rowsFor(query)
  const pickable = rows.filter((row) => !row.inSet)
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement | null>(null)
  const picked = pickable[Math.min(active, pickable.length - 1)] ?? null
  const box = anchor?.getBoundingClientRect()

  useEffect(() => {
    list.current?.querySelector('.lap-add-row.active')?.scrollIntoView({ block: 'nearest' })
  }, [active, query])

  const choose = (row: AddLapRow, replace: boolean) => (replace ? onReplaceShown(row.lap) : onAdd(row.lap))
  const onKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const count = pickable.length
      if (count > 0) setActive((at) => (Math.min(at, count - 1) + (event.key === 'ArrowDown' ? 1 : count - 1)) % count)
    } else if (event.key === 'Enter' && picked) {
      event.preventDefault()
      choose(picked, event.shiftKey)
    }
  }
  const click = (event: ReactMouseEvent<HTMLButtonElement>, row: AddLapRow) => choose(row, event.shiftKey)

  let lastGroup: string | null = null
  return (
    <Popover label="Add a lap to compare" className="lap-add-popover" style={{ left: Math.max(8, box?.left ?? 8), top: (box?.bottom ?? 0) + 4, width: POPOVER_WIDTH }} onClose={onClose}>
      <div className="lap-add-search">
        <SearchField
          value={query}
          onChange={(value) => {
            setQuery(value)
            setActive(0)
          }}
          placeholder="Search a day, session or friend"
          autoFocus
          onKeyDown={onKey}
        />
        <span className="lap-add-scope" title="The laps here are with this car on this track">
          <span className="lap-add-chip">
            <CarName marks={session.marks} />
          </span>
          {session.context.trackCourse && (
            <span className="lap-add-chip">
              <TrackName track={session.context.trackCourse} country={session.marks.country} />
            </span>
          )}
        </span>
      </div>
      <div ref={list} className="lap-add-list" role="listbox" aria-label="Laps">
        {rows.length === 0 && <p className="lap-add-empty">{query ? 'No lap matches.' : 'No other lap with a line on this car and track yet.'}</p>}
        {rows.map((row) => {
          const head = row.group !== lastGroup ? ADD_LAP_GROUP_TITLES[row.group] : null
          lastGroup = row.group
          const isActive = picked !== null && sameLap(picked.lap, row.lap)
          return (
            <div key={`${row.group}-${row.lap.sessionId}/${row.lap.lapNumber}`} role="presentation">
              {head && (
                <div className="lap-add-head" role="presentation">
                  {row.group === 'suggested' && <Sparkles size={12} aria-hidden="true" />} {head}
                </div>
              )}
              <button
                type="button"
                role="option"
                aria-selected={isActive}
                className={`list-row lap-add-row${isActive ? ' active' : ''}`}
                disabled={row.inSet}
                tabIndex={-1}
                onPointerEnter={() => !row.inSet && setActive(pickable.findIndex((candidate) => sameLap(candidate.lap, row.lap)))}
                onClick={(event) => click(event, row)}
              >
                <FriendBadge name={row.who} />
                <span className="lap-add-text">
                  <span>{row.what}</span>
                  <span className="lap-set-dim">{row.when}</span>
                </span>
                <span className="tabular">{formatLapSeconds(row.lap.lapTimeSeconds)}</span>
                <span className="tabular lap-add-gap">{row.inSet ? 'In the set' : formatGap(row.gap)}</span>
              </button>
            </div>
          )
        })}
      </div>
      <div className="lap-add-foot">
        <span>
          <kbd className="kbd">Enter</kbd> Add
        </span>
        <span>
          <kbd className="kbd">Shift Enter</kbd> Replace Lap {shown.lapNumber}
        </span>
        <span className="analysis-spacer" />
        <span>
          <kbd className="kbd">Esc</kbd> Close
        </span>
      </div>
    </Popover>
  )
}
