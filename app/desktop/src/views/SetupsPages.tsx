import { useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { SprintCommand } from '../bridge'
import { ConfirmDialog } from '../shell/ContentDialog'
import { PageCrumbs } from '../shell/PageCrumbs'
import { PageHeader } from '../shell/PageHeader'
import { PropertyGroup, PropertyPanel, PropertyRow } from '../shell/PropertyPanel'
import { SearchField } from '../shell/SearchField'
import { usePageUp } from '../shell/pageUp'
import { useSheetIndex } from '../shell/sheetIndex'
import {
  SAVED_SINCE,
  atTop,
  buildSaveSetup,
  cellView,
  dateTime,
  draftBase,
  draftLine,
  draftStale,
  draftSummary,
  draftValues,
  findValues,
  lapTime,
  lapsLine,
  readingKey,
  setupOrigin,
  sheetSections,
  stepCell,
  versionLine,
} from './SetupsDomain'
import type { SetupCell, SetupDraft, SetupItem, SetupLaps, SetupSheet, SetupTag, SheetRow, VariantAgainst } from './SetupsDomain'
import { SetupTagRows } from './SetupTagPickers'
import { SetupWhere } from './SetupWhere'
import { useSetupDriven, useSetupSheet } from './useSetups'

/**
 * One setup, full width: every section down one sheet under a "Find a value" line, the section
 * names at the left as an index that follows the scroll (a dot on a section with unsaved changes),
 * each value a stepper per side. Changes are a draft until "Save to the game" writes the file
 * (setups.save) and keeps a version; Discard drops them, and leaving with some asks first. When the
 * game saves the setup under a draft, the page says so and the draft cannot be saved. An
 * older version (`version`) shows read-only. The property panel holds the tag, how it drove and
 * the versions, each opening that version here.
 */
export function SetupPage({
  setupId,
  version,
  item,
  others,
  laps,
  refresh,
  notice,
  send,
  onSaved,
  onTag,
  onVersion,
  onExport,
  onBack,
}: {
  setupId: string
  /** The version shown; null for the one the game holds now. */
  version: string | null
  /** The setup as the list has it; null while the list is fetched again. */
  item: SetupItem | null
  others: readonly VariantAgainst[]
  laps: SetupLaps | null
  refresh: number
  notice: ReactNode
  send: (command: SprintCommand) => Promise<void>
  onSaved: () => void
  onTag: (tag: SetupTag) => void
  onVersion: (version: string | null) => void
  onExport: (version: string) => void
  onBack: () => void
}) {
  const state = useSetupSheet({ id: setupId, version }, refresh)
  const driven = useSetupDriven(setupId, refresh)
  const [draft, setDraft] = useState<SetupDraft>(new Map())
  // The version the draft was started on; see draftBase.
  const [base, setBase] = useState<string | null>(null)
  const [find, setFind] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null)
  const index = useSheetIndex()

  const sheet = state.kind === 'ready' ? state.sheet : null
  const sections = sheet ? sheetSections(sheet.readings) : []
  const changed = draftSummary(sections, draft)
  const current = sheet?.versions.find((each) => each.isCurrent) ?? null
  const readOnly = sheet !== null && current !== null && sheet.versionId !== current.id
  // The game saved the setup under the draft: saving it would write over that, so the host refuses it.
  const stale = sheet !== null && draftStale(draft, base, sheet.versionId)
  const name = item?.name ?? sheet?.setup.name ?? 'Setup'
  // Leaving with unsaved changes asks first; without, it just goes.
  const guarded = (go: () => void) => (changed.count > 0 ? setLeaving({ go }) : go())
  const back = () => guarded(onBack)
  usePageUp('All setups', back)

  const save = async () => {
    if (!sheet) return
    setSaving(true)
    setError(null)
    try {
      await send(buildSaveSetup(setupId, draftBase(draft, base, sheet.versionId), draftValues(sheet.readings, draft, sheet.known)))
      setDraft(new Map())
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The setup could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const shown = findValues(sections, find)
  const showingVersion = sheet?.versions.find((each) => each.id === sheet.versionId) ?? null
  return (
    <div className="setup-page">
      <PageHeader title="Setups">
        {changed.count > 0 && <span className="setup-unsaved tabular">{changed.count === 1 ? '1 change not saved' : `${changed.count} changes not saved`}</span>}
        <button type="button" className="button" disabled={changed.count === 0 || saving} onClick={() => setDraft(new Map())}>
          Discard
        </button>
        <button type="button" className="button primary" disabled={changed.count === 0 || saving || readOnly || stale} onClick={() => void save()}>
          Save to the game
        </button>
      </PageHeader>
      <PageCrumbs root={{ label: 'Setups', go: back }} trail={[{ label: name }]} />

      {state.kind === 'missing' ? (
        <div className="empty-state">
          <h2>This setup is no longer here</h2>
          <p>It was deleted or renamed in the game’s setup folder.</p>
          <button type="button" className="button" onClick={onBack}>
            All setups
          </button>
        </div>
      ) : (
        <div className="property-split">
          <div className="property-split-main">
            <div className="setup-sheet-grid">
              <nav className="setup-index" aria-label="Sections">
                {shown.map((section) => (
                  <button
                    key={section.tab}
                    type="button"
                    className={index.current === section.tab ? 'setup-index-item here' : 'setup-index-item'}
                    aria-current={index.current === section.tab ? 'true' : undefined}
                    onClick={() => index.jump(section.tab)}
                  >
                    {section.title}
                    {changed.tabs.has(section.tab) && <span className="setup-index-dot" role="img" aria-label="unsaved changes" />}
                  </button>
                ))}
              </nav>
              <div className="setup-sheet" ref={index.sheetRef}>
                {notice}
                {error && (
                  <div className="infobar error" role="alert">
                    <span className="infobar-icon">!</span>
                    <strong className="infobar-title">Not saved</strong>
                    <span className="infobar-message">{error}</span>
                    <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setError(null)}>
                      <X size={14} />
                    </button>
                  </div>
                )}
                {stale && (
                  <div className="infobar warning" role="alert">
                    <span className="infobar-icon">!</span>
                    <strong className="infobar-title">Saved in the game since</strong>
                    <span className="infobar-message">{SAVED_SINCE}</span>
                    <button type="button" className="button" onClick={() => setDraft(new Map())}>
                      Discard
                    </button>
                  </div>
                )}
                {readOnly && showingVersion && (
                  <div className="infobar info" role="status">
                    <span className="infobar-icon">i</span>
                    <strong className="infobar-title">An earlier version</strong>
                    <span className="infobar-message">As saved {dateTime(showingVersion.savedAt)}. Values change on the one the game holds now.</span>
                    <button type="button" className="button" onClick={() => onVersion(null)}>
                      Show now
                    </button>
                  </div>
                )}
                <SearchField className="setup-find" placeholder="Find a value" value={find} onChange={setFind} />
                {sheet && shown.length === 0 && <p className="muted setups-none">{find ? 'No value has that name.' : 'This setup holds no values Sprint can read.'}</p>}
                {sheet &&
                  shown.map((section) => {
                    const axle = section.blocks.some((block) => block.axle)
                    return (
                      <section key={section.tab} className="card setup-section" data-section={section.tab} aria-label={section.title}>
                        <div className="setup-row setup-section-head">
                          <h2>{section.title}</h2>
                          {axle && <span className="setup-side">Front</span>}
                          {axle && <span className="setup-side">Rear</span>}
                        </div>
                        {section.blocks.map((block) => (
                          <div key={block.title ?? 'axle'} className="setup-block">
                            {block.title && <h3 className="setup-block-title">{block.title}</h3>}
                            {block.rows.map((row) => (
                              <ValueRow
                                key={row.label}
                                row={row}
                                draft={draft}
                                known={sheet.known}
                                readOnly={readOnly}
                                onStep={(cell, delta) => {
                                  setBase(draftBase(draft, base, sheet.versionId))
                                  setDraft(stepCell(draft, cell, delta, sheet.known))
                                }}
                              />
                            ))}
                          </div>
                        ))}
                      </section>
                    )
                  })}
              </div>
            </div>
          </div>
          {sheet && (
            <PropertyPanel
              label={name}
              origin={item ? setupOrigin(item) : 'Setup'}
              title={name}
              meta={item ? <SetupWhere setup={item} /> : undefined}
              foot={
                <button
                  type="button"
                  className="button"
                  disabled={sheet.exportUnavailable !== null}
                  title={sheet.exportUnavailable ?? 'Save this version as a file somewhere else'}
                  onClick={() => onExport(sheet.versionId)}
                >
                  Export…
                </button>
              }
            >
              <PropertyGroup title="Properties">
                {item && <SetupTagRows setup={item} onTag={onTag} />}
                <PropertyRow label="File">
                  <span title={sheet.file}>{sheet.file}</span>
                </PropertyRow>
              </PropertyGroup>
              <PropertyGroup title="On track">
                <PropertyRow label="Best lap">
                  <span className="tabular">{lapTime(laps?.bestLapSeconds ?? null)}</span>
                </PropertyRow>
                <PropertyRow label="Median">
                  <span className="tabular">{lapTime(laps?.medianLapSeconds ?? null)}</span>
                </PropertyRow>
                <PropertyRow label="Laps">{laps ? lapsLine(laps) : 'None yet'}</PropertyRow>
                {others.map((other) => (
                  <PropertyRow key={other.setup.id} label={`Against ${other.label}`}>
                    <span className="tabular">{other.bestGap ? `${other.bestGap} best` : other.laps === 0 ? 'no laps' : '—'}</span>
                  </PropertyRow>
                ))}
              </PropertyGroup>
              <PropertyGroup title="Versions">
                <div className="setup-versions">
                  {changed.count > 0 && (
                    <div className="setup-version draft">
                      <strong>Not saved yet</strong>
                      <span className="setups-dim setup-version-line">{draftLine(sheet.readings, draft, sheet.known)}</span>
                    </div>
                  )}
                  {sheet.versions.map((each, position) => {
                    const number = sheet.versions.length - position
                    const lapsOn = driven?.find((entry) => entry.versionId === each.id)?.laps ?? 0
                    const showing = each.id === sheet.versionId
                    return (
                      <button
                        key={each.id}
                        type="button"
                        className={showing ? 'setup-version selected' : 'setup-version'}
                        aria-current={showing ? 'true' : undefined}
                        onClick={() => guarded(() => onVersion(each.isCurrent ? null : each.id))}
                      >
                        <span className="setup-version-head">
                          <strong>
                            v{number} · {each.isCurrent ? 'in the game now' : dateTime(each.savedAt)}
                          </strong>
                          {lapsOn > 0 && <span className="setups-dim tabular">{lapsOn === 1 ? '1 lap' : `${lapsOn} laps`}</span>}
                        </span>
                        <span className="setups-dim setup-version-line">{versionLine(each)}</span>
                        <span className="setups-dim setup-version-line">
                          Saved {dateTime(each.savedAt)} {each.bySprint ? 'in Sprint' : 'in the game'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </PropertyGroup>
            </PropertyPanel>
          )}
        </div>
      )}

      {leaving && (
        <ConfirmDialog
          title="Discard changes?"
          message={<>{changed.count === 1 ? 'One change to this setup is' : `${changed.count} changes to this setup are`} not saved to the game yet.</>}
          confirmLabel="Discard"
          destructive
          closeOnSmokeClick
          onConfirm={() => {
            setLeaving(null)
            setDraft(new Map())
            leaving.go()
          }}
          onCancel={() => setLeaving(null)}
        />
      )}
    </div>
  )
}

/** One value: its name, then a stepper per side (Front, Rear), or one for a value of its own. */
function ValueRow({
  row,
  draft,
  known,
  readOnly,
  onStep,
}: {
  row: SheetRow
  draft: SetupDraft
  known: SetupSheet['known']
  readOnly: boolean
  onStep: (cell: SetupCell, delta: number) => void
}) {
  const stepper = (cell: SetupCell | null, side: string | null) =>
    cell ? <Stepper cell={cell} label={side ? `${row.label} ${side}` : row.label} draft={draft} known={known} readOnly={readOnly} onStep={(delta) => onStep(cell, delta)} /> : <span />
  return (
    <div className="setup-row">
      <span className="setup-row-label">{row.label}</span>
      {row.kind === 'axle' ? (
        <>
          {stepper(row.front, 'front')}
          {stepper(row.rear, 'rear')}
        </>
      ) : (
        stepper(row.cell, null)
      )}
    </div>
  )
}

/**
 * ‹ value ›: a step down or up (an axle's corners together), the value as it reads at that step and
 * what it was before a change. ← and → step it too while it has the keyboard.
 */
function Stepper({
  cell,
  label,
  draft,
  known,
  readOnly,
  onStep,
}: {
  cell: SetupCell
  label: string
  draft: SetupDraft
  known: SetupSheet['known']
  readOnly: boolean
  onStep: (delta: number) => void
}) {
  const view = cellView(cell, draft, known)
  const can = view.steppable && !readOnly
  const atBottom = cell.readings.some((reading) => (draft.get(readingKey(reading)) ?? reading.step ?? 0) <= 0)
  const top = atTop(cell, draft, known)
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!can) return
    if (event.key === 'ArrowLeft' && !atBottom) {
      event.preventDefault()
      onStep(-1)
    } else if (event.key === 'ArrowRight' && !top) {
      event.preventDefault()
      onStep(1)
    }
  }
  return (
    <div className={view.changed ? 'setup-stepper changed' : 'setup-stepper'} role="group" aria-label={label} onKeyDown={onKeyDown}>
      <button type="button" className="setup-step" aria-label={`Lower ${label}`} disabled={!can || atBottom} onClick={() => onStep(-1)}>
        <ChevronLeft />
      </button>
      <span className="setup-stepper-value tabular">
        <span className="setup-stepper-now">{view.display}</span>
        {view.was && <span className="setup-was">was {view.was}</span>}
      </span>
      <button type="button" className="setup-step" aria-label={`Raise ${label}`} disabled={!can || top} onClick={() => onStep(1)}>
        <ChevronRight />
      </button>
    </div>
  )
}
