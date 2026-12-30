import { useState } from 'react'
import { Check, History } from 'lucide-react'
import type { PlanPicker as Picker, PlanPickerTrack } from '../bridge'
import { classTone } from '../carMarks'
import { Flag, MakerLogo } from './CarBadges'
import './SessionPlannerView.css'
import { carForClass, carsInClass, circuitTiles, classGroup, classGroups } from './SessionPlannerDomain'

/** How many circuits show before "N more tracks": driven ones come first. */
const VISIBLE_CIRCUITS = 8

/** What a tile shows under the make: the model without it ("963"), or which LMP2 ("ELMS"). */
function modelLine(name: string, car: string, make: string | null): string {
  if (name.startsWith('LMP2 ')) return name.slice('LMP2 '.length)
  return make !== null && car.startsWith(`${make} `) ? car.slice(make.length + 1) : car
}

const lapsLabel = (laps: number): string | null => (laps > 0 ? String(laps) : null)

/** The layout a circuit tile picks: the one driven most, else the catalog's first (Grand Prix). */
const mostDriven = (layouts: readonly PlanPickerTrack[]): PlanPickerTrack => layouts.reduce((best, layout) => (layout.laps > best.laps ? layout : best))

/**
 * The car and track picker of the New plan dialog and the telemetry CSV import, as tiles rather than long lists (the driver's call,
 * 2026-12-05): the last pairings as one click each, the classes as their own badges (the picked one
 * ringed in its colour; picking one moves the car into it), the class's cars as tiles with the maker's logo, and the circuits as tiles
 * with their flag, the driven ones first with the driver's laps; a circuit with several layouts asks
 * which after it is picked. A picked tile is lighter, edged and checked, never orange.
 */
export function PlanPicker({ picker, car, track, onPick }: { picker: Picker; car: string; track: string; onPick: (pick: { car?: string; track?: string }) => void }) {
  const groups = classGroups(picker.cars)
  const pickedCar = picker.cars.find((candidate) => candidate.name === car) ?? null
  const [group, setGroup] = useState<string | null>(classGroup(pickedCar?.marks.classTag ?? null) ?? groups[0] ?? null)
  const [allTracks, setAllTracks] = useState(false)
  const circuits = circuitTiles(picker.tracks)
  const pickedTrack = picker.tracks.find((candidate) => candidate.track === track) ?? null
  // The picked circuit always shows, even when it sits past the first few.
  const shown = allTracks ? circuits : circuits.filter((tile, index) => index < VISIBLE_CIRCUITS || tile.circuitId === pickedTrack?.circuitId)
  const pickedCircuit = circuits.find((tile) => tile.circuitId === pickedTrack?.circuitId) ?? null
  const marksOf = (name: string) => picker.cars.find((candidate) => candidate.name === name)?.marks ?? null
  const trackOf = (name: string): PlanPickerTrack | null => picker.tracks.find((candidate) => candidate.track === name) ?? null

  return (
    <div className="planner-picker">
      {picker.recent.length > 0 && (
        <div className="planner-recent">
          <span className="planner-picker-label">
            <History size={12} aria-hidden="true" /> Recent
          </span>
          {picker.recent.map((pair) => {
            const marks = marksOf(pair.car)
            const where = trackOf(pair.track)
            return (
              <button
                key={`${pair.car}|${pair.track}`}
                type="button"
                className="button planner-recent-item"
                onClick={() => {
                  setGroup(classGroup(marks?.classTag ?? null))
                  onPick({ car: pair.car, track: pair.track })
                }}
              >
                {marks?.make && <MakerLogo make={marks.make} small />}
                {marks?.car ?? pair.car}
                <span className="muted">at</span>
                {where && <Flag country={where.country} />}
                {where?.circuit ?? pair.track}
              </button>
            )
          })}
        </div>
      )}

      {groups.length > 0 && (
        <div className="planner-picker-section">
          <span className="planner-picker-label" id="planner-class-label">
            Class
          </span>
          <div className="planner-badges" role="radiogroup" aria-labelledby="planner-class-label">
            {groups.map((tag) => (
              <button
                key={tag}
                type="button"
                role="radio"
                aria-checked={tag === group}
                className={`chip class-tag planner-badge ${classTone(tag)}${tag === group ? ' selected' : ''}`}
                onClick={() => {
                  setGroup(tag)
                  const next = carForClass(picker.cars, tag, car)
                  if (next !== null && next !== car) onPick({ car: next })
                }}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="planner-picker-section">
        <span className="planner-picker-label" id="planner-car-label">
          Car
        </span>
        <div className="planner-tiles" role="radiogroup" aria-labelledby="planner-car-label">
          {carsInClass(picker.cars, group).map((option) => {
            const on = option.name === car
            return (
              <button key={option.name} type="button" role="radio" aria-checked={on} className={on ? 'planner-tile selected' : 'planner-tile'} onClick={() => onPick({ car: option.name })}>
                <MakerLogo make={option.marks.make} />
                <span className="planner-tile-text">
                  <span className="planner-tile-name">{option.marks.make ?? option.marks.car}</span>
                  <span className="planner-sub">{modelLine(option.name, option.marks.car, option.marks.make)}</span>
                </span>
                {lapsLabel(option.laps) && <span className="planner-tile-laps tabular" title={`${option.laps} laps`}>{option.laps}</span>}
                {on && <Check size={16} className="planner-tile-check" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      </div>

      <div className="planner-picker-section">
        <span className="planner-picker-label" id="planner-track-label">
          Track
        </span>
        <div className="planner-tiles" role="radiogroup" aria-labelledby="planner-track-label">
          {shown.map((tile) => {
            const on = tile.circuitId === pickedCircuit?.circuitId
            return (
              <button
                key={tile.circuitId}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? 'planner-tile selected' : 'planner-tile'}
                title={tile.circuit}
                onClick={() => onPick({ track: (on && pickedTrack ? pickedTrack : mostDriven(tile.layouts)).track })}
              >
                <Flag country={tile.country} />
                <span className="planner-tile-name planner-tile-text">{tile.circuit}</span>
                {lapsLabel(tile.laps) && <span className="planner-tile-laps tabular" title={`${tile.laps} laps`}>{tile.laps}</span>}
                {on && <Check size={16} className="planner-tile-check" aria-hidden="true" />}
              </button>
            )
          })}
          {!allTracks && shown.length < circuits.length && (
            <button type="button" className="planner-tile planner-tile-more" onClick={() => setAllTracks(true)}>
              {circuits.length - shown.length} more tracks
            </button>
          )}
        </div>
        {pickedCircuit && pickedCircuit.layouts.length > 1 && (
          <div className="segmented planner-layouts" role="radiogroup" aria-label="Layout">
            {pickedCircuit.layouts.map((layout) => (
              <button
                key={layout.track}
                type="button"
                role="radio"
                aria-checked={layout.track === track}
                className={layout.track === track ? 'segmented-item active' : 'segmented-item'}
                onClick={() => onPick({ track: layout.track })}
              >
                {layout.layout}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
