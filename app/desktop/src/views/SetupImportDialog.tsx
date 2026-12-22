import { useState } from 'react'
import { Check, ChevronDown, FileArchive } from 'lucide-react'
import type { SprintCommand } from '../bridge'
import { ContentDialog } from '../shell/ContentDialog'
import { MenuLayer, type MenuAnchor } from '../shell/Menu'
import { buildImportSetups, importClashes, importPicks, importSummary, importTracks, variantText } from './SetupsDomain'
import type { ImportFile, SetupImportReview } from './SetupsDomain'
import { SessionChip } from './SessionChip'

/**
 * "Add setups": the files dropped or picked, reviewed before anything is written. Each with the
 * track its folders or name point to (a picker; "Pick a track" when neither says) and what it is
 * as (category and variant from its name, else Not sorted); one named as a setup already at that
 * track becomes its new version, and a second file of one name for one track is left out. The
 * primary adds the files with a track (setups.import); when not all could be, it says which and
 * stays open to try again.
 */
export function SetupImportDialog({
  review,
  onCancel,
  onAdd,
}: {
  review: SetupImportReview
  onCancel: () => void
  /** Rejects with the host's reason when not every file was added; the dialog then stays, to try again. */
  onAdd: (command: SprintCommand, count: number) => Promise<void>
}) {
  const [tracks, setTracks] = useState(() => importTracks(review))
  const [picker, setPicker] = useState<{ key: string; anchor: MenuAnchor; origin: HTMLElement } | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const picks = importPicks(review, tracks)
  const clashes = importClashes(review, tracks)
  const nameOf = (track: string) => review.tracks.find((each) => each.track === track)?.name ?? track
  const waiting = review.files.filter((file) => !tracks[file.key])
  const sources = [...new Set(review.files.map((file) => file.source).filter((source): source is string => source !== null))]

  const add = async () => {
    setAdding(true)
    setError(null)
    try {
      await onAdd(buildImportSetups(review.id, picks), picks.length)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sprint could not add the setups just now.')
    } finally {
      setAdding(false)
    }
  }

  return (
    <ContentDialog
      title="Add setups"
      className="setups-import"
      onCancel={onCancel}
      closeDisabled={adding}
      footer={
        <>
          <button type="button" className="button primary" disabled={picks.length === 0 || adding} onClick={() => void add()}>
            {picks.length === 1 ? 'Add 1 setup' : `Add ${picks.length} setups`}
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
          <strong className="infobar-title">Not all added</strong>
          <span className="infobar-message">{error}</span>
        </div>
      )}
      <p className="setups-import-from">
        {sources.length === 1 && (
          <>
            <FileArchive aria-hidden="true" />
            <strong>{sources[0]}</strong>
            <span className="setups-dim"> · </span>
          </>
        )}
        <span className="setups-dim">{importSummary(review)}</span>
      </p>
      {review.files.length > 0 && (
        <div className="setups-import-table" role="table" aria-label="Files">
          <div className="setups-import-row setups-import-head" role="row">
            <span role="columnheader">File</span>
            <span role="columnheader">Track</span>
            <span role="columnheader">As</span>
          </div>
          {review.files.map((file) => {
            const track = tracks[file.key] ?? null
            return (
              <div key={file.key} className="setups-import-row" role="row">
                <span className="setups-import-file" role="cell">
                  <span className="setups-import-name">{file.fileName}</span>
                  {clashes.has(file.key) ? (
                    <span className="setups-dim">Not added: another file of this name goes to this track. Pick another one to add it too</span>
                  ) : (
                    track && file.replacesAt.includes(track) && <span className="setups-dim">A new version of the one already there; that one stays as a version</span>
                  )}
                </span>
                <span role="cell">
                  <button
                    type="button"
                    className={track ? 'setups-track-pick' : 'setups-track-pick missing'}
                    aria-haspopup="menu"
                    aria-expanded={picker?.key === file.key}
                    disabled={review.tracks.length === 0}
                    onClick={(event) => {
                      const box = event.currentTarget.getBoundingClientRect()
                      setPicker({ key: file.key, anchor: { x: box.left, y: box.bottom + 4 }, origin: event.currentTarget })
                    }}
                  >
                    <span className="setups-track-pick-label">{track ? nameOf(track) : 'Pick a track'}</span>
                    <ChevronDown aria-hidden="true" />
                  </button>
                </span>
                <span className="setups-import-as" role="cell">
                  <ImportAs file={file} />
                </span>
              </div>
            )
          })}
        </div>
      )}
      {(waiting.length > 0 || review.skipped.length > 0) && (
        <p className="setups-dim setups-import-note">
          {[
            waiting.length === 1 ? `${waiting[0]?.fileName} needs a track first.` : waiting.length > 1 ? `${waiting.length} files need a track first.` : null,
            ...review.skipped.map((reason) => `${reason}.`),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
      <p className="setups-dim setups-import-note">Sprint copies them into Le Mans Ultimate’s setup folder.</p>

      {picker && (
        <MenuLayer
          anchor={picker.anchor}
          label="Track"
          width={240}
          onClose={() => {
            picker.origin.focus()
            setPicker(null)
          }}
        >
          {review.tracks.map((each) => {
            const on = tracks[picker.key] === each.track
            return (
              <button
                key={each.track}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className="menu-item"
                onClick={() => {
                  setTracks({ ...tracks, [picker.key]: each.track })
                  picker.origin.focus()
                  setPicker(null)
                }}
              >
                <span className="menu-item-check">{on && <Check />}</span>
                <span className="menu-item-label">{each.name}</span>
              </button>
            )
          })}
        </MenuLayer>
      )}
    </ContentDialog>
  )
}

/** What a file is added as: its category and variant from its name, else Not sorted. */
function ImportAs({ file }: { file: ImportFile }) {
  const variant = variantText(file)
  if (file.category === null && variant === null) return <span className="setups-dim">Not sorted</span>
  return (
    <>
      {file.category && <SessionChip kind={file.category} />}
      {variant && <span>{variant}</span>}
    </>
  )
}
