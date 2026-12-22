import { ContentDialog } from '../shell/ContentDialog'
import { formatLapSeconds } from './AnalysisDomain'
import { presetChoices } from './choices'
import { HUD_METERS_AHEAD, HUD_METERS_BEHIND, formatRange, type HudState } from './HudDomain'
import { ListRow } from './SettingsLayout'
import './HudSettingsDialog.css'

/**
 * Tools › HUD settings…: the lap the HUD drives against (picked in Sessions with Drive against this
 * lap) and how much track each HUD chart shows around the car. A change applies at once and
 * reaches the HUD from its next frame, while driving too, so the dialog only closes; the presets
 * stay inside the host's limits.
 */
export function HudSettingsDialog({ hud, onRange, onClose }: { hud: HudState; onRange: (metersBehind: number, metersAhead: number) => void; onClose: () => void }) {
  return (
    <ContentDialog
      title="HUD settings"
      className="hud-settings-dialog"
      closeOnSmokeClick
      onCancel={onClose}
      footer={
        <button type="button" className="button" onClick={onClose} autoFocus>
          Close
        </button>
      }
    >
      <div className="hud-settings">
        {hud.fullscreen && (
          <div className="infobar warning" role="alert">
            <span className="infobar-icon">!</span>
            <strong className="infobar-title">The HUD is hidden</strong>
            <span className="infobar-message">The game is in exclusive fullscreen. Switch it to borderless or windowed to see the HUD.</span>
          </div>
        )}
        <ListRow
          id="hud-target"
          label="Driving against"
          detail={hud.target ? hud.target.label : 'No lap yet. Open a lap in Sessions and pick Drive against this lap.'}
        >
          {() => <span className="tabular hud-settings-time">{hud.target ? formatLapSeconds(hud.target.lapTimeSeconds) : '—'}</span>}
        </ListRow>
        <ListRow id="hud-ahead" label="Track ahead of the car" detail="How early the target’s next braking zone slides into view.">
          {(labels) => (
            <select {...labels} value={hud.metersAhead} onChange={(event) => onRange(hud.metersBehind, Number(event.target.value))}>
              {presetChoices(HUD_METERS_AHEAD, hud.metersAhead).map((meters) => (
                <option key={meters} value={meters}>
                  {formatRange(meters)}
                </option>
              ))}
            </select>
          )}
        </ListRow>
        <ListRow id="hud-behind" label="Track behind the car" detail="How much of the stretch you just drove stays in view.">
          {(labels) => (
            <select {...labels} value={hud.metersBehind} onChange={(event) => onRange(Number(event.target.value), hud.metersAhead)}>
              {presetChoices(HUD_METERS_BEHIND, hud.metersBehind).map((meters) => (
                <option key={meters} value={meters}>
                  {formatRange(meters)}
                </option>
              ))}
            </select>
          )}
        </ListRow>
      </div>
    </ContentDialog>
  )
}
