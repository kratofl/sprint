// The wheel dash, as the desktop app sees it: the layout model and its narrowing, what the editor
// reads to build its UI (widget types, palette and theme presets, alert looks, grid math, groups,
// preview frames), and `DashCanvas`, which draws a dash with the Rust renderer
// (packages/dashboard/renderer) compiled to WebAssembly. The wheel itself is drawn by the same
// renderer, natively, in the host.

import type { DashAlertDisplayMode } from './alerts'
import type { DashLapReview } from './lapReview'
import type { DashPitLimiter } from './pitLimiter'

/**
 * The driver's measurement system (host `AppSettings.Units`, by name): every speed, temperature,
 * pressure and fuel volume a dash prints is in it (the renderer's `Units`). Imperial is US
 * customary: mph, °F, psi and US gallons.
 */
export type DashUnits = 'Metric' | 'Imperial'
export interface DashTheme { [key: string]: string | undefined }
/**
 * What one widget turns off of Sprint's look: its label, its frame, or both. Sprint draws
 * everything else the same on every dash (the renderer's `chrome.rs`); colours follow meaning.
 */
export interface DashWidgetStyle { label?: 'off'; frame?: 'off' }
/** One widget, in page grid coordinates. `group` is the group it sits in; `hidden` keeps it off the wheel (it still holds its cells). */
export interface DashWidget { id: string; type: string; col: number; row: number; colSpan: number; rowSpan: number; config?: Record<string, unknown>; style?: DashWidgetStyle; group?: string; hidden?: boolean }
/** How a group shows its direct children: all of them, or one at a time (a widget stack: each child is a layer). */
export type DashGroupMode = 'together' | 'oneAtATime'
export const isDashGroupMode = (value: unknown): value is DashGroupMode => value === 'together' || value === 'oneAtATime'
/**
 * A named group of widgets and groups on a page (see `groups.ts` for the tree and the drawing
 * rule). `parent` is the group it sits in; `shownFirst` is the child a one-at-a-time group shows.
 * `col`, `row`, `colSpan` and `rowSpan` (all four or none) are a stack's own cell, which it holds
 * even while empty (`stackCell`); a stack without one, from older dashes, takes the bounds of its
 * widgets. Only stacks read them; the renderer ignores them.
 */
export interface DashWidgetGroup {
  id: string; name: string; parent?: string; mode: DashGroupMode; shownFirst?: string; hidden?: boolean; framed?: boolean
  col?: number; row?: number; colSpan?: number; rowSpan?: number
}
/**
 * When the wheel switches to a page by itself (host `DashPageJump`): leaving the pit lane
 * (`outLap`), or crossing the line on track (`flyingLap`).
 */
export type DashPageJump = 'outLap' | 'flyingLap'
/**
 * `showIn` lists the sessions (`practice`, `qualifying`, `race`) and the driver's own mode ids the
 * wheel cycles the page in; absent means every session. `jump`: when the wheel shows it by itself.
 * The renderer ignores both.
 */
export interface DashPage { id: string; name: string; widgets: DashWidget[]; groups?: DashWidgetGroup[]; showIn?: string[]; jump?: DashPageJump }
/**
 * One alert on a dash, as the host stamps the app-wide alert settings onto it
 * (`dashAlertFromSettings`). The look fields (`displayMode`, `colorToken`, `durationSeconds`,
 * `invertColors`) are the alert's own look; absent means the default: full screen, not inverted,
 * the setting's own colour.
 * `displayMode` "full" shows the popup over the whole dash, "strip" as a band across its middle,
 * "center" in the alert's grid rect. `untilAck` keeps it up until the driver acknowledges it.
 * The rest are a type's own settings (`DashAlertSettings`): `lapsLeft`/`warningLapsLeft` are
 * `fuel_low`'s two levels, `waterLimitCelsius`/`oilLimitCelsius` `engine_warning`'s limits, the
 * launch window `launch`'s and `liftPoint` `lift_now`'s; the widgets warn from them too.
 */
export interface DashAlert {
  id: string; type: string; enabled: boolean; col: number; row: number; colSpan: number; rowSpan: number
  displayMode?: DashAlertDisplayMode; colorToken?: string; durationSeconds?: number; invertColors?: boolean; untilAck?: boolean
  lapsLeft?: number; warningLapsLeft?: number; waterLimitCelsius?: number; oilLimitCelsius?: number
  clutchPercent?: number; speedKmh?: number; rpmFrom?: number; rpmTo?: number; throttleFrom?: number; throttleTo?: number; liftPoint?: number
}
/**
 * `category` is the Dashes page grouping (host `DashLayout.Category`); absent means "Other". The
 * renderer ignores it. `colSizes`/`rowSizes`: the dash's own column widths and row heights, as
 * shares (one per `gridCols`/`gridRows`); absent on older dashes, whose grid is even and refits to
 * its screen. `chrome`: the flat style's look.
 * `lapReview`: the lap review's six cells (`lapReviewCells` reads them), or its own widgets once laid
 * out in the designer (`lapReviewWidgets`); absent shows the default cells.
 * `pitLimiter`: the overlay shown while the pit limiter is on (`pitLimiterOf` reads it); absent
 * shows the default style with no widgets of its own.
 * `variants`: the dash's versions for a device, game, class or car (host `DashVariants`), each only
 * what it changes; the host draws the dash with every matching one applied. The renderer ignores them.
 */
export interface DashLayout { id: string; name: string; category?: string; mode: string; colSizes?: number[]; rowSizes?: number[]; screenProfile?: string; gridCols: number; gridRows: number; pages: DashPage[]; idlePage?: DashPage | null; alerts: DashAlert[]; theme?: DashTheme; lapReview?: DashLapReview; pitLimiter?: DashPitLimiter; variants?: DashVariant[] }
/** Where a variant applies; an absent level matches anything, and at least one is set. */
export interface DashVariantScope { device?: string; game?: string; carClass?: string; car?: string }
/**
 * What a version changes on one page it inherits (host `DashPageChanges`), by item id: the ids it
 * removed, the widgets and groups it changed or added (whole), the item order when it differs,
 * and the page's settings that differ. `showIn: []` is every session; `jump: 'never'` no jump.
 */
export interface DashPageChanges {
  removed?: string[]; widgets?: DashWidget[]; groups?: DashWidgetGroup[]; order?: string[]
  name?: string; showIn?: string[]; jump?: DashPageJump | 'never'
}
/**
 * What a version changes of what its scope inherits (host `DashVariantChanges`): page changes by
 * page id (the idle page's too), pages it added (whole) or removed, the page order when it
 * differs, an idle page of its own (whole) and the lap review and pit limiter when they differ
 * (null: none). Never the grid: a version always draws on its dash's.
 */
export interface DashVariantChanges {
  pages?: Record<string, DashPageChanges>; addedPages?: DashPage[]; removedPages?: string[]; pageOrder?: string[]
  idlePage?: DashPage; lapReview?: DashLapReview | null; pitLimiter?: DashPitLimiter | null
}
export interface DashVariant { scope: DashVariantScope; changes: DashVariantChanges }

export { DashCanvas, DashColoursContext, DashUnitsContext, type DashCanvasProps } from './DashCanvas'
export { dashboardWidgetTypes, isDashWidgetType, type DashWidgetType } from './widgetTypes'
// Palette and alert looks are part of the package's public contract: the desktop editor picks
// colours and alert looks from these same lists, so a consumer never keeps its own copy in step.
export {
  themedPalette, dashSettingColors, colourThemes, defaultDashColours,
  type ColourTheme, type DashColours, type DashColourLimits, type DashPaletteColors,
} from './palette'
export {
  dashAlertTypes, isDashAlertType, dashAlertDefaults, dashAlertFromSettings, previewAlertBanner, alertColorSwatch, maxAlertSeconds,
  LAP_SUMMARY_SECONDS, LAP_SUMMARY_MAX_SECONDS, MIN_ALERT_SECONDS, MAX_ALERT_SECONDS, FUEL_LAPS_LEFT_MIN, FUEL_LAPS_LEFT_MAX,
  ENGINE_LIMIT_MIN, ENGINE_LIMIT_MAX, LIFT_POINT_MIN, LIFT_POINT_MAX, LAUNCH_RANGES,
  type DashAlertBanner, type DashLaunchWindow, type DashAlertType, type DashAlertSize, type DashAlertDisplayMode, type DashAlertSettings, type DashAlertPopup,
  type DashAlertPlacement, type DashLapSummaryPopup, type DashLapSector, type DashSectorRating,
} from './alerts'
export {
  dashLapReviewFields, isDashLapReviewField, lapReviewCells, lapReviewWidgets, isLapReviewWidgetType, reviewWidgetType, DEFAULT_LAP_REVIEW_CELLS, LAP_REVIEW_TOP_SHARE,
  type DashLapReviewField, type DashLapReview, type DashLapReviewWidgetType,
} from './lapReview'
export {
  dashPitLimiterStyles, isDashPitLimiterStyle, pitLimiterOf, pitLimiterStyle, pageGear, pitLimiterCovers, DEFAULT_PIT_LIMITER_STYLE,
  type DashPitLimiterStyle, type DashPitLimiter,
} from './pitLimiter'
export { multiDialInk, multiDialSwatches, type DashMultiDialPopup } from './multiDial'
// The editor's direct-manipulation overlay (drag/resize handles) positions itself with the same
// grid math the renderer places widgets with, so it never drifts a pixel from what is drawn.
export { gridRect, trackRect, tracksOf, layoutRect, gridLines, cellAt, type PixelRect, type GridSpan, type LayoutGrid, type Tracks } from './grid'
export { widgetForms, formIndex, referenceSize, holdsSmallest, hasLabel, hasFrame, type WidgetForm } from './widgetForms'
export { pageTree, shownChild, nodeWidgets, drawnWidgets, groupParents, stackLayers, mayOverlap, stackCell, type DashNode, type DashGroupNode } from './groups'
export { dashPreviewStates, previewFrame, resolvePreviewFrame, type DashPreviewState } from './previewFrames'
// The host's telemetry JSON is what the renderer reads; the app's views read the @sprint/types mirror.
export { parseHostFrame, toHostFrame, type HostTelemetryFrame } from './hostFrame'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isOptional = (value: unknown, type: 'string' | 'boolean'): boolean => value === undefined || typeof value === type
const CELL_FIELDS = ['col', 'row', 'colSpan', 'rowSpan'] as const
/** A stack's cell is all four whole numbers or none of them. */
const isCellOrNone = (value: Record<string, unknown>): boolean => {
  const set = CELL_FIELDS.filter((key) => value[key] !== undefined)
  return set.length === 0 || (set.length === CELL_FIELDS.length && set.every((key) => Number.isInteger(value[key])))
}
/** A group as the host writes it: absent fields are omitted, never null. */
export const isDashWidgetGroup = (value: unknown): value is DashWidgetGroup =>
  isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && isDashGroupMode(value.mode) && isOptional(value.parent, 'string') && isOptional(value.shownFirst, 'string') && isOptional(value.hidden, 'boolean') && isOptional(value.framed, 'boolean') && isCellOrNone(value)
