import { useContext, useMemo } from 'react'
import { Bell, RotateCcw } from 'lucide-react'
import { DashCanvas, DashColoursContext, DashUnitsContext, dashAlertDefaults, dashAlertFromSettings, lapReviewCells, previewAlertBanner, themedPalette } from '@sprint/dashboard'
import type { DashLayout, DashPaletteColors, DashPreviewState, DashUnits } from '@sprint/dashboard'
import type { TelemetryFrame } from '@sprint/types'
import { LayoutSection } from './LayoutSection'
import type { ModeActions } from './PageInspector'
import { LAP_REVIEW_PAGE_ID, hasOwnLapReview, lapReviewView, onLapReview, resetLapReview } from './lapReviewOps'
import type { DesignerDocApi } from './useDesignerDoc'

// The lap review as the wheel shows it: its own made-up lap, held on the stage.
const LAP_ALERT = dashAlertFromSettings(dashAlertDefaults.find((alert) => alert.type === 'lap_summary') ?? dashAlertDefaults[0])

/**
 * The Lap review section: the full-screen review the dash shows after each timed lap, laid out like
 * a page (the driver's call, 2026-12-06: placed, moved and sized, not picked into fixed boxes).
 * Its widgets (the lap time, the delta to the best, and the fields) come from their own library and
 * are edited with the Layout section's tools over `lapReviewView`; the stage shows the review with
 * its made-up lap where they sit. Turning it on and timing it is app-wide, on Dashes > Settings.
 */
export function LapReviewSection({
  doc,
  frame,
  previewState,
  modes,
  onOpenDashSettings,
}: {
  doc: DesignerDocApi
  frame: TelemetryFrame | null
  /** The car state the title bar picked for the stage. */
  previewState: DashPreviewState
  modes: ModeActions
  onOpenDashSettings: () => void
}) {
  const { layout, apply } = doc
  const view = useMemo(() => lapReviewView(layout), [layout])
  const viewDoc: DesignerDocApi = { ...doc, layout: view, apply: (mutate, group) => apply(onLapReview(mutate), group) }
  const units = useContext(DashUnitsContext)
  const { theme } = useContext(DashColoursContext)

  const backdrop = (width: number, height: number) => <ReviewBackdrop layout={layout} view={view} frame={frame} palette={themedPalette(theme)} units={units} width={width} height={height} />
  const panel = <ReviewPanel layout={layout} onReset={() => apply(resetLapReview)} onOpenDashSettings={onOpenDashSettings} />

  return (
    <LayoutSection
      doc={viewDoc}
      frame={frame}
      chosenPageId={LAP_REVIEW_PAGE_ID}
      onChoosePage={() => undefined}
      modes={modes}
      view="preview"
      previewState={previewState}
      showGrid={false}
      overlay={{ backdrop, aboveStage: null, panel, covered: [], lapReview: true }}
    />
  )
}

/** The stage's picture: the review with its made-up lap, its widgets where the view has them (the default ones before the first edit). */
function ReviewBackdrop({
  layout,
  view,
  frame,
  palette,
  units,
  width,
  height,
}: {
  layout: DashLayout
  view: DashLayout
  frame: TelemetryFrame | null
  palette: DashPaletteColors
  units: DashUnits
  width: number
  height: number
}) {
  const page = view.pages[0]
  const shown: DashLayout = { ...layout, lapReview: { cells: lapReviewCells(layout.lapReview), widgets: page?.widgets ?? [], groups: page?.groups } }
  const banner = previewAlertBanner(shown, LAP_ALERT, palette, units)
  return <DashCanvas layout={shown} frame={frame} width={width} height={height} pageId={layout.pages[0]?.id} alertBanner={banner} />
}

function ReviewPanel({ layout, onReset, onOpenDashSettings }: { layout: DashLayout; onReset: () => void; onOpenDashSettings: () => void }) {
  return (
    <aside className="designer-pane designer-inspector" aria-label="Lap review">
      <div className="designer-panel-head">
        <h2 className="designer-panel-title">Lap review</h2>
      </div>
      <p className="field-hint">Shown after each timed lap. Drag fields from the left onto it, then move and size them like a page's widgets.</p>
      <div className="designer-group">
        <h3 className="designer-group-title">On every dash</h3>
        <p className="field-hint">Turning it on or off and how long it stays up are set for every dash on the Dashes page.</p>
        <button type="button" className="icon-button" aria-label="Open alerts" title="Open alerts" onClick={onOpenDashSettings}>
          <Bell size={16} />
        </button>
      </div>
      <button type="button" className="icon-button designer-review-reset" aria-label="Reset to default" title="Reset to default" disabled={!hasOwnLapReview(layout)} onClick={onReset}>
        <RotateCcw size={16} />
      </button>
    </aside>
  )
}
