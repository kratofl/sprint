import { useState } from 'react'
import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { bridge } from '../bridge'
import type { LapFileOffer, LapFileOpenResult, TelemetryCsvDetails, TelemetryCsvOffer } from '../bridge'
import { ContentDialog } from '../shell/ContentDialog'
import { formatLapSeconds, importNotice, lapFileFacts, lapFileFailed } from './AnalysisDomain'
import type { LapFileNotice } from './AnalysisDomain'
import { PlanPicker } from './PlanPicker'

/** Where an import of a friend's lap file stands: nothing open, waiting for Add, or adding; or a telemetry CSV, whose dialog asks what it is. */
type LapImport =
  | { phase: 'closed' }
  | { phase: 'confirm'; offer: LapFileOffer }
  | { phase: 'adding'; offer: LapFileOffer }
  | { phase: 'details'; offer: TelemetryCsvOffer }

/**
 * Importing a friend's `.sprintlap` (#198) or a telemetry CSV, for Sessions: `open` shows the
 * file picker and `openDropped` takes a file dropped on the window, the host reads the file without filing it, and `dialog` shows what it holds until
 * the driver adds it or cancels. Nothing goes into the corpus before Add. A file that cannot be
 * read, and how the add went, come back through `onNotice` for the page's own infobar.
 */
export function useLapFileImport(onNotice: (notice: LapFileNotice | null) => void): { open: () => void; openDropped: (file: File) => void; dialog: ReactNode } {
  const [state, setState] = useState<LapImport>({ phase: 'closed' })

  const read = async (opening: Promise<LapFileOpenResult>) => {
    onNotice(null)
    const result = await opening
    if (result.outcome === 'opened') setState({ phase: 'confirm', offer: result.offer })
    else if (result.outcome === 'needsDetails') setState({ phase: 'details', offer: result.offer })
    else if (result.outcome === 'failed') onNotice(lapFileFailed(result.error))
  }
  const cancel = () => {
    if (state.phase !== 'confirm' && state.phase !== 'details') return
    void bridge.discardLapFile(state.offer.token)
    setState({ phase: 'closed' })
  }
  const add = async (offer: LapFileOffer) => {
    // Announced before awaiting, so Add shows it is working and cannot be pressed twice.
    setState({ phase: 'adding', offer })
    const result = await bridge.importLapFile(offer.token)
    setState({ phase: 'closed' })
    onNotice(importNotice(result))
  }

  function dialogOf(current: LapImport): ReactNode {
    switch (current.phase) {
      case 'closed':
        return null
      case 'details':
        return (
          <TelemetryCsvDialog
            key={current.offer.token}
            offer={current.offer}
            onAdded={(notice) => {
              setState({ phase: 'closed' })
              onNotice(notice)
            }}
            onCancel={cancel}
          />
        )
      default:
        return <LapImportDialog offer={current.offer} adding={current.phase === 'adding'} onAdd={(offer) => void add(offer)} onCancel={cancel} />
    }
  }

  return {
    open: () => void read(bridge.openLapFile()),
    openDropped: (file) => void read(bridge.openDroppedLapFile(file)),
    dialog: dialogOf(state),
  }
}

/** When the lap was driven: "Fri, Oct 2, 2026, 21:10". */
const drivenWhen = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** What an opened lap file holds, and Add or Cancel. A lap already in the driver's laps has nothing to add. */
function LapImportDialog({ offer, adding, onAdd, onCancel }: { offer: LapFileOffer; adding: boolean; onAdd: (offer: LapFileOffer) => void; onCancel: () => void }) {
  return (
    <ContentDialog
      title="Import a shared lap"
      className="lap-import-dialog"
      onCancel={onCancel}
      closeDisabled={adding}
      footer={
        offer.alreadyPresent ? (
          // Nothing to decide: one way out, primary because it is the only thing to do.
          <button type="button" className="button primary" onClick={onCancel} autoFocus>
            Close
          </button>
        ) : (
          <>
            <button type="button" className="button primary" disabled={adding} onClick={() => onAdd(offer)} autoFocus>
              <Plus /> {adding ? 'Adding…' : 'Add'}
            </button>
            <button type="button" className="button" disabled={adding} onClick={onCancel}>
              Cancel
            </button>
          </>
        )
      }
    >
      {offer.alreadyPresent ? (
        <div className="infobar info" role="status">
          <span className="infobar-icon">i</span>
          <strong className="infobar-title">Already in your laps</strong>
          <span className="infobar-message">Adding it again would change nothing.</span>
        </div>
      ) : (
        <p className="content-dialog-text">It joins your laps as a shared lap, to compare with in Sessions and to chase on track.</p>
      )}
      <dl className="import-breakdown" aria-label="The lap in the file">
        {lapFileFacts(offer, drivenWhen).map((fact) => (
          <div key={fact.label} className="import-breakdown-row">
            <dt>{fact.label}</dt>
            <dd className={fact.tabular ? 'tabular' : undefined}>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </ContentDialog>
  )
}

/**
 * A telemetry CSV says how the lap was driven but not in what, where or by whom: the driver picks the
 * car and the track (the one the lap's length fits is already picked) and may name who drove. A
 * refused Add keeps the dialog open with the reason, picks and all.
 */
function TelemetryCsvDialog({ offer, onAdded, onCancel }: { offer: TelemetryCsvOffer; onAdded: (notice: LapFileNotice) => void; onCancel: () => void }) {
  const [details, setDetails] = useState<TelemetryCsvDetails>({ track: offer.suggestedTrack ?? '', car: '', driver: '' })
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const missing = details.car === '' || details.track === ''

  const add = async () => {
    setAdding(true)
    setError(null)
    const result = await bridge.importTelemetryCsv(offer.token, details)
    if (result.outcome !== 'failed') return onAdded(importNotice(result))
    setAdding(false)
    setError(result.error)
  }

  return (
    <ContentDialog
      title="Import a lap from a CSV"
      className="planner-new-dialog"
      onCancel={() => {
        // Escape too: a lap being added cannot be called back.
        if (!adding) onCancel()
      }}
      closeDisabled={adding}
      onSubmit={(event) => {
        event.preventDefault()
        if (!missing && !adding) void add()
      }}
      footer={
        <>
          <button type="submit" className="button primary" disabled={missing || adding}>
            <Plus /> {adding ? 'Adding…' : 'Add'}
          </button>
          <button type="button" className="button" disabled={adding} onClick={onCancel}>
            Cancel
          </button>
        </>
      }
    >
      {error && (
        <div className="infobar error" role="alert">
          <span className="infobar-icon">!</span>
          <strong className="infobar-title">Lap not added</strong>
          <span className="infobar-message">{error}</span>
        </div>
      )}
      <p className="content-dialog-text">
        Lap {offer.lapNumber}, <span className="tabular">{formatLapSeconds(offer.lapTimeSeconds)}</span>. The file does not say which car or track it was
        {offer.suggestedTrack ? '; the track is picked by the lap’s length.' : '.'}
      </p>
      <PlanPicker
        picker={offer.picker}
        car={details.car}
        track={details.track}
        onPick={(pick) => {
          // The reason was about the last pick.
          setError(null)
          setDetails((current) => ({ ...current, ...pick }))
        }}
      />
      <label className="field">
        <span>Driver</span>
        <input type="text" placeholder="Unknown driver" value={details.driver} onChange={(event) => setDetails((current) => ({ ...current, driver: event.target.value }))} />
      </label>
    </ContentDialog>
  )
}
