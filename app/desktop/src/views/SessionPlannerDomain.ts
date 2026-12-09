import type { EstimateFigure, FuelHistory, PlanContextChoices, PlanDetection, PlanFuelRequest, PlanPickerCar, PlanPickerTrack, PlanTargetOption, PlanTargetScope, PlanTargetScopeGroup, PlanTargetStatistic, RaceFuelEstimate, SprintCommand } from '../bridge'
import type { StatusTone } from '../shell/Status'

/**
 * Session Planner domain model, parsing, and command builders.
 *
 * Hand-mirrored copy of the authoritative C# model in
 * `app/Sprint.Desktop.Core/Features/SessionPlanning/SessionPlanModels.cs` and
 * `PlanTargetModels.cs` — the same convention `DashesDomain.ts` uses for the
 * dash model. If those files change, this one must change with them.
 * Targets are written by `plan.setTarget` / `plan.clearTarget` with a pick from
 * `GET /api/planner/targets` (the bridge's `planTargets`).
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const numberOrNull = (value: unknown): number | null => (typeof value === 'number' ? value : null)

// ── Enums (persisted by name via JsonStringEnumConverter) ───────────────────

export type PlanStatus = 'Draft' | 'Armed' | 'Tracking' | 'Completed' | 'Abandoned'
export type SegmentKind = 'Qualifying' | 'Race'
export type PlanMode = 'Planned' | 'Quick'
/** What kind of race a plan is for, as LMU's schedule sorts them (host: `PlanKind`); a plan made before kinds has none. */
export type PlanKind = 'Daily' | 'Weekly' | 'Special' | 'Custom'
export type RaceLengthFormat = 'Unknown' | 'TimeBased' | 'LapBased'
export type SegmentSource = 'Planned' | 'Manual' | 'Detected'
export type DetectionConfidence = 'None' | 'Low' | 'Medium' | 'High'
export type { PlanTargetScope, PlanTargetStatistic }

const PLAN_TARGET_STATISTICS: readonly PlanTargetStatistic[] = ['Fastest', 'CleanPace', 'BestFiveAverage', 'Median', 'Slowest', 'Custom']

/** A plan status's dot colour, the same on every page: tracking = live, armed = ready, abandoned = interrupted. */
export const PLAN_STATUS_TONE: Record<PlanStatus, StatusTone> = {
  Draft: 'neutral',
  Armed: 'info',
  Tracking: 'success',
  Completed: 'neutral',
  Abandoned: 'warning',
}

const PLAN_STATUSES: readonly PlanStatus[] = ['Draft', 'Armed', 'Tracking', 'Completed', 'Abandoned']
const SEGMENT_KINDS: readonly SegmentKind[] = ['Qualifying', 'Race']
const PLAN_MODES: readonly PlanMode[] = ['Planned', 'Quick']
const RACE_LENGTH_FORMATS: readonly RaceLengthFormat[] = ['Unknown', 'TimeBased', 'LapBased']

const isPlanStatus = (value: unknown): value is PlanStatus => PLAN_STATUSES.includes(value as PlanStatus)
const isSegmentKind = (value: unknown): value is SegmentKind => SEGMENT_KINDS.includes(value as SegmentKind)
const isPlanMode = (value: unknown): value is PlanMode => PLAN_MODES.includes(value as PlanMode)
const isRaceLengthFormat = (value: unknown): value is RaceLengthFormat => RACE_LENGTH_FORMATS.includes(value as RaceLengthFormat)

// ── Model ────────────────────────────────────────────────────────────────

export type LapSummary = {
  lapNumber: number
  isValid: boolean
  lapTimeSeconds: number
  sectorsSeconds: number[]
  fuelUsedLiters: number | null
  fuelRemainingLiters: number | null
  tireSummary: string | null
  electronicsSummary: string | null
  setupReference: string | null
}

export type PlanSegment = {
  id: string
  kind: SegmentKind
  source: SegmentSource
  sourceConfidence: DetectionConfidence
  plannedStart: string | null
  plannedEnd: string | null
  actualStart: string | null
  actualEnd: string | null
  liveSessionType: string
  detectedRaceFormat: RaceLengthFormat
  laps: LapSummary[]
}

export type PlanTarget = {
  scope: PlanTargetScope
  statistic: PlanTargetStatistic | null
  programType: string | null
  lapTimeSeconds: number
  sampleSize: number
  lapSessionId: string | null
  lapNumber: number | null
  lapSessionStartedAt: string | null
  hasReferenceCurve: boolean
  hasChannelTrace: boolean
  updatedAt: string
}

export type PlanTargets = { kind: SegmentKind; lapTime: PlanTarget | null }

export type PlanWarning = { kind: string; message: string; createdAt: string }

export type SessionPlan = {
  id: string
  name: string
  game: string
  car: string
  track: string
  status: PlanStatus
  mode: PlanMode
  kind: PlanKind | null
  qualifyingIncluded: boolean
  raceLengthFormat: RaceLengthFormat
  raceLengthValue: number
  fuelReserveLaps: number
  avgLapTimeSeconds: number | null
  fuelPerLapLiters: number | null
  /** The race's tank limit in litres; null when the car fills its own tank. */
  tankLimitLiters: number | null
  /** The share of virtual energy the race allows a stint, in percent; null for the full 100 %. */
  virtualEnergyPercent: number | null
  setupReferences: string[]
  notes: string
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  segments: PlanSegment[]
  targets: PlanTargets[]
  warnings: PlanWarning[]
}

// ── Parsing (SprintState.plans -> SessionPlan) ──────────────────────────────

function parseLapSummary(value: unknown): LapSummary | null {
  if (!isRecord(value) || typeof value.lapNumber !== 'number' || typeof value.lapTimeSeconds !== 'number') return null
  return {
    lapNumber: value.lapNumber,
    isValid: value.isValid !== false,
    lapTimeSeconds: value.lapTimeSeconds,
    sectorsSeconds: Array.isArray(value.sectorsSeconds) ? value.sectorsSeconds.filter((item): item is number => typeof item === 'number') : [],
    fuelUsedLiters: numberOrNull(value.fuelUsedLiters),
    fuelRemainingLiters: numberOrNull(value.fuelRemainingLiters),
    tireSummary: stringOrNull(value.tireSummary),
    electronicsSummary: stringOrNull(value.electronicsSummary),
    setupReference: stringOrNull(value.setupReference),
  }
}

function parseSegment(value: unknown): PlanSegment | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !isSegmentKind(value.kind)) return null
  return {
    id: value.id,
    kind: value.kind,
    source: value.source === 'Planned' || value.source === 'Detected' ? value.source : 'Manual',
    sourceConfidence:
      value.sourceConfidence === 'Low' || value.sourceConfidence === 'Medium' || value.sourceConfidence === 'High' ? value.sourceConfidence : 'None',
    plannedStart: stringOrNull(value.plannedStart),
    plannedEnd: stringOrNull(value.plannedEnd),
    actualStart: stringOrNull(value.actualStart),
    actualEnd: stringOrNull(value.actualEnd),
    liveSessionType: typeof value.liveSessionType === 'string' ? value.liveSessionType : '',
    detectedRaceFormat: isRaceLengthFormat(value.detectedRaceFormat) ? value.detectedRaceFormat : 'Unknown',
    laps: Array.isArray(value.laps) ? value.laps.map(parseLapSummary).filter((lap): lap is LapSummary => lap !== null) : [],
  }
}

function parsePlanTarget(value: unknown): PlanTarget | null {
  if (!isRecord(value) || typeof value.lapTimeSeconds !== 'number') return null
  const scope: PlanTargetScope =
    value.scope === 'CurrentQualifying' || value.scope === 'Qualifying' || value.scope === 'Practice' || value.scope === 'PracticeProgram'
      ? value.scope
      : 'Manual'
  const statistic: PlanTargetStatistic | null = PLAN_TARGET_STATISTICS.find((candidate) => candidate === value.statistic) ?? null
  return {
    scope,
    statistic,
    programType: stringOrNull(value.programType),
    lapTimeSeconds: value.lapTimeSeconds,
    sampleSize: typeof value.sampleSize === 'number' ? value.sampleSize : 0,
    lapSessionId: stringOrNull(value.lapSessionId),
    lapNumber: numberOrNull(value.lapNumber),
    lapSessionStartedAt: stringOrNull(value.lapSessionStartedAt),
    hasReferenceCurve: value.hasReferenceCurve === true,
    hasChannelTrace: value.hasChannelTrace === true,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  }
}

function parseTargets(value: unknown): PlanTargets | null {
  if (!isRecord(value) || !isSegmentKind(value.kind)) return null
  return { kind: value.kind, lapTime: parsePlanTarget(value.lapTime) }
}

function parseWarning(value: unknown): PlanWarning | null {
  if (!isRecord(value) || typeof value.message !== 'string') return null
  return { kind: typeof value.kind === 'string' ? value.kind : '', message: value.message, createdAt: typeof value.createdAt === 'string' ? value.createdAt : '' }
}

export const PLAN_KINDS: readonly PlanKind[] = ['Daily', 'Weekly', 'Special', 'Custom']

const isPlanKind = (value: unknown): value is PlanKind => PLAN_KINDS.some((kind) => kind === value)

/** Parses one raw `plans[]` row. Returns `null` for a row with no id — never a fabricated plan. */
export function parsePlan(row: Record<string, unknown>): SessionPlan | null {
  if (typeof row.id !== 'string' || row.id.length === 0) return null

  return {
    id: row.id,
    name: typeof row.name === 'string' ? row.name : 'New Session Plan',
    game: typeof row.game === 'string' ? row.game : '',
    car: typeof row.car === 'string' ? row.car : '',
    track: typeof row.track === 'string' ? row.track : '',
    status: isPlanStatus(row.status) ? row.status : 'Draft',
    mode: isPlanMode(row.mode) ? row.mode : 'Planned',
    kind: isPlanKind(row.kind) ? row.kind : null,
    qualifyingIncluded: row.qualifyingIncluded !== false,
    raceLengthFormat: isRaceLengthFormat(row.raceLengthFormat) ? row.raceLengthFormat : 'Unknown',
    raceLengthValue: typeof row.raceLengthValue === 'number' ? row.raceLengthValue : 0,
    fuelReserveLaps: typeof row.fuelReserveLaps === 'number' ? row.fuelReserveLaps : 1,
    avgLapTimeSeconds: numberOrNull(row.avgLapTimeSeconds),
    fuelPerLapLiters: numberOrNull(row.fuelPerLapLiters),
    tankLimitLiters: numberOrNull(row.tankLimitLiters),
    virtualEnergyPercent: numberOrNull(row.virtualEnergyPercent),
    setupReferences: Array.isArray(row.setupReferences) ? row.setupReferences.filter((item): item is string => typeof item === 'string') : [],
    notes: typeof row.notes === 'string' ? row.notes : '',
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
    startedAt: stringOrNull(row.startedAt),
    endedAt: stringOrNull(row.endedAt),
    segments: Array.isArray(row.segments) ? row.segments.map(parseSegment).filter((segment): segment is PlanSegment => segment !== null) : [],
    targets: Array.isArray(row.targets) ? row.targets.map(parseTargets).filter((target): target is PlanTargets => target !== null) : [],
    warnings: Array.isArray(row.warnings) ? row.warnings.map(parseWarning).filter((warning): warning is PlanWarning => warning !== null) : [],
  }
}

/** Newest first, matching `SessionPlannerService.Plans`'s own ordering. */
export const parsePlans = (rows: ReadonlyArray<Record<string, unknown>>): SessionPlan[] =>
  rows
    .map(parsePlan)
    .filter((plan): plan is SessionPlan => plan !== null)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))

/** The plan currently holding the single active (armed/tracking) slot, if any. */
export const activePlan = (plans: readonly SessionPlan[]): SessionPlan | null =>
  plans.find((plan) => plan.status === 'Armed' || plan.status === 'Tracking') ?? null

export const targetsFor = (plan: SessionPlan, kind: SegmentKind): PlanTargets | null => plan.targets.find((target) => target.kind === kind) ?? null

export const openSegment = (plan: SessionPlan): PlanSegment | null =>
  plan.segments.find((segment) => segment.actualStart !== null && segment.actualEnd === null) ?? null

/**
 * The segment the planner offers to start next. Mirrors `SessionPlannerController.NextSegment`:
 * qualifying while the plan includes it and none has run, the race otherwise. The page shows
 * exactly one primary start action, and this decides which.
 */
export const nextSegment = (plan: SessionPlan): SegmentKind =>
  plan.qualifyingIncluded && plan.segments.every((segment) => segment.kind !== 'Qualifying') ? 'Qualifying' : 'Race'

/** Mirrors `SessionPlannerController.StartingRaceSkipsQualifying`: true gates a race start behind a confirm. */
export const startingRaceSkipsQualifying = (plan: SessionPlan): boolean => nextSegment(plan) === 'Qualifying'

/** Open plans are still in play (Draft/Armed/Tracking); the rest are finished. Both keep `plans`' order. */
export function groupPlans(plans: readonly SessionPlan[]): { open: SessionPlan[]; finished: SessionPlan[] } {
  const isFinished = (plan: SessionPlan) => plan.status === 'Completed' || plan.status === 'Abandoned'
  return { open: plans.filter((plan) => !isFinished(plan)), finished: plans.filter(isFinished) }
}

/** Every valid lap the plan recorded, oldest segment first, as lap times in seconds. */
const validLapTimes = (plan: SessionPlan): number[] =>
  plan.segments.flatMap((segment) => segment.laps.filter((lap) => lap.isValid).map((lap) => lap.lapTimeSeconds))

/** The last `limit` valid lap times, oldest → newest — the plan row's thumbnail strip. */
export const recentLapTimes = (plan: SessionPlan, limit = 20): number[] => validLapTimes(plan).slice(-limit)

/** Lap count (valid or not) and the best valid lap, across every segment. */
export function planLapStats(plan: SessionPlan): { laps: number; bestLapSeconds: number | null } {
  const times = validLapTimes(plan)
  return {
    laps: plan.segments.reduce((total, segment) => total + segment.laps.length, 0),
    bestLapSeconds: times.length > 0 ? Math.min(...times) : null,
  }
}

// ── Formatting ───────────────────────────────────────────────────────────

/** Mirrors `PlanTargetResolver.FormatLapTime`: m:ss.d, or an em dash for nothing driven yet. */
export function formatLapTime(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return '—'
  const totalMs = Math.round(seconds * 1000)
  const minutes = Math.floor(totalMs / 60000)
  const secs = Math.floor((totalMs % 60000) / 1000)
  const tenth = Math.floor((totalMs % 1000) / 100)
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenth}`
}

export function formatClock(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Mirrors `PlanTargetOption.TierNote`. */
export function targetTierNote(target: PlanTarget): string {
  if (target.hasReferenceCurve && target.hasChannelTrace) return 'full trace'
  if (target.hasReferenceCurve) return 'reference curve'
  return 'time only'
}

export const raceLengthUnit = (format: RaceLengthFormat): string => (format === 'LapBased' ? 'laps' : 'minutes')

export const raceLengthLabel = (plan: SessionPlan): string =>
  plan.raceLengthFormat === 'Unknown' ? 'Not set' : `${plan.raceLengthValue} ${raceLengthUnit(plan.raceLengthFormat)}`

const TARGET_SCOPE_LABELS: Record<PlanTargetScope, string> = {
  CurrentQualifying: 'This qualifying',
  Qualifying: 'Qualifying',
  Practice: 'Practice',
  PracticeProgram: 'Practice program',
  Manual: 'Manual',
}

/** Where a target came from, in words: "Practice · Fastest". */
export const targetSourceLabel = (target: PlanTarget): string =>
  [TARGET_SCOPE_LABELS[target.scope], target.statistic].filter((part): part is string => part !== null).join(' · ')

// ── New plan context (GET /api/planner/context) ─────────────────────────────

/**
 * The recorded tracks and cars to offer for the typed game: that game's own, narrowed by the host
 * (`PlanContextOptions.For`), else everything — a game with nothing recorded yet would narrow to
 * an empty list, which reads as "there are no choices" rather than "nothing recorded for it".
 */
export function choicesForGame(choices: PlanContextChoices, game: string): { tracks: string[]; cars: string[] } {
  const wanted = game.trim().toLowerCase()
  const match = wanted.length > 0 ? choices.byGame.find((entry) => entry.game.toLowerCase() === wanted) : undefined
  return match ? { tracks: match.tracks, cars: match.cars } : { tracks: choices.tracks, cars: choices.cars }
}

/**
 * What an unnamed plan is called: "Track – Car", or "New Session Plan" with neither. Mirrors
 * `SessionPlannerService.DerivedName`, which names a plan created with a blank name, so the name
 * field's placeholder is exactly the name the plan gets.
 */
export function derivedPlanName(track: string, car: string): string {
  const parts = [track.trim(), car.trim()].filter((part) => part.length > 0)
  return parts.length === 0 ? 'New Session Plan' : parts.join(' – ')
}

/** A typed figure, or null for "not typed": empty, 0 and anything that is not a positive number alike. */
export const positiveOrNull = (text: string): number | null => {
  const value = Number(text)
  return text.trim().length > 0 && Number.isFinite(value) && value > 0 ? value : null
}

// ── A plan's lap time and fuel per lap (the plan dialogs' fields) ───────────

/** A car at a track, as the plan dialogs name it and the calculator answers about it. */
export type PlanContextNames = { game: string; car: string; track: string }

/**
 * What the driver's laps with a dialog's car at its track say about one figure: their median and the
 * laps it rests on, `none` when they have no such figure, `unknown` until the calculator has answered
 * for this car and track.
 */
export type FigureHistory = { kind: 'unknown' } | { kind: 'none' } | { kind: 'median'; value: number; laps: number }

/**
 * A plan dialog's lap time or fuel per lap. `typed` is the driver's text; null while the field
 * follows their laps, when it shows the median, says so under it and saves null. A typed text that is
 * no positive number (emptied, 0) is no value: the field follows the laps again — at once in what it
 * saves and says, and in what it shows once the driver leaves it (`settledFigure`). A new car or
 * track changes only `history`, never what the driver typed.
 */
export type FigureField = { typed: string | null; history: FigureHistory }

const UNKNOWN: FigureHistory = { kind: 'unknown' }

export const EMPTY_FIGURE: FigureField = { typed: null, history: UNKNOWN }

/** The laps' median for the field, or null when they have none (or are not known yet). */
const medianOf = (field: FigureField): number | null => (field.history.kind === 'median' ? field.history.value : null)

/** What the field shows: the driver's text, else the laps' median. */
export const figureText = (field: FigureField): string => field.typed ?? (medianOf(field)?.toString() ?? '')

/**
 * What an empty field shows greyed: the laps' median it falls back to, `Not used` when the laps have
 * no such figure (so nothing stands in), else `Optional` before they are known.
 */
export const figurePlaceholder = (field: FigureField): string => medianOf(field)?.toString() ?? (field.history.kind === 'none' ? 'Not used' : 'Optional')

/**
 * What the field sends and saves: only a value the driver typed. A field that follows the laps saves
 * null ("from your laps"), so the plan's race fuel keeps following new laps (`RaceFuelEstimate.For`).
 */
export const savedFigure = (field: FigureField): number | null => (field.typed === null ? null : positiveOrNull(field.typed))

/** The value the plan will work with (the field's hint): the driver's, else the laps' median, else none. */
export const figureValue = (field: FigureField): number | null => savedFigure(field) ?? medianOf(field)

/**
 * Under a field that saves nothing, what stands in for it: "From your 11 laps", or that the laps have
 * no such figure (its placeholder then says it is not used). Null under the driver's own value, and
 * before the laps are known.
 */
export function figureNote(field: FigureField): string | null {
  if (savedFigure(field) !== null) return null
  switch (field.history.kind) {
    case 'median':
      return `From your ${field.history.laps} ${field.history.laps === 1 ? 'lap' : 'laps'}`
    case 'none':
      return 'None from your laps'
    case 'unknown':
      return null
  }
}

/** The field as the driver types into it. */
export const typedFigure = (field: FigureField, text: string): FigureField => ({ ...field, typed: text })

/** The field once the driver leaves it: emptied or 0 shows the laps' value again. The same object otherwise. */
export const settledFigure = (field: FigureField): FigureField =>
  field.typed !== null && savedFigure(field) === null ? { ...field, typed: null } : field

/** A stored plan's own value is the driver's; a plan without one (or a legacy 0) follows its laps. */
export const storedFigure = (value: number | null): FigureField => (value !== null && value > 0 ? { typed: String(value), history: UNKNOWN } : EMPTY_FIGURE)

const sameHistory = (a: FigureHistory, b: FigureHistory): boolean =>
  a.kind === 'median' && b.kind === 'median' ? a.value === b.value && a.laps === b.laps : a.kind === b.kind

/**
 * The field once the history for its car and track has arrived: the median, rounded to what the
 * field shows (`decimals`), or none when the laps have no such figure. What the driver typed stays.
 * Returns the field itself when nothing changed, so a repeat answer does not re-render.
 */
export function prefillFigure(field: FigureField, median: number | null, laps: number, decimals: number): FigureField {
  const history: FigureHistory = median === null || laps === 0 ? { kind: 'none' } : { kind: 'median', value: Number(median.toFixed(decimals)), laps }
  return sameHistory(field.history, history) ? field : { ...field, history }
}

/** How many decimals a pre-filled figure keeps: a lap time to the thousandth, litres to the hundredth. */
const LAP_TIME_DECIMALS = 3
const FUEL_DECIMALS = 2

/** A plan dialog's two figures, and the car and track whose laps they show (null before any). */
export type PlanFigures = { lapTime: FigureField; fuelPerLap: FigureField; historyFor: PlanContextNames | null }

/**
 * Both figures once the calculator answered about the dialog's car and track (`context`). With that
 * history, both take it and remember whose it is. Without (the calculator gave no answer), laps of
 * another car or track are dropped rather than shown as this one's, and this one's stay. What the
 * driver typed always stays. The same object when nothing changed.
 */
export function prefillFigures<T extends PlanFigures>(current: T, context: PlanContextNames, history: FuelHistory | null): T {
  const ours = current.historyFor !== null && sameContext(current.historyFor, context)
  if (history === null) {
    if (current.historyFor === null || ours) return current
    return { ...current, lapTime: { ...current.lapTime, history: UNKNOWN }, fuelPerLap: { ...current.fuelPerLap, history: UNKNOWN }, historyFor: null }
  }
  const lapTime = prefillFigure(current.lapTime, history.lapTimeSeconds, history.lapTimeLaps, LAP_TIME_DECIMALS)
  const fuelPerLap = prefillFigure(current.fuelPerLap, history.fuelPerLapLiters, history.fuelLaps, FUEL_DECIMALS)
  if (ours && lapTime === current.lapTime && fuelPerLap === current.fuelPerLap) return current
  return { ...current, lapTime, fuelPerLap, historyFor: { game: context.game, car: context.car, track: context.track } }
}

/** Whether a calculator answer was for this plan's car and track, so its history may fill this plan's fields. */
export const sameContext = (a: PlanContextNames, b: PlanContextNames): boolean => a.game === b.game && a.car === b.car && a.track === b.track

/** What the race fuel still needs before it can be worked out, as the plan dialogs say it under the dash; null once it has a figure. */
export function fuelGap(plan: CreatePlanInput, estimate: RaceFuelEstimate): string | null {
  if (estimate.totalLiters !== null) return null
  if (plan.raceLengthFormat === 'Unknown') return 'Needs the race length'
  if (estimate.laps === null) return 'Needs a lap time'
  return 'Needs the fuel per lap'
}

/** The calculator's question (`POST /api/planner/fuel-estimate`) for the plan a dialog would save. */
export const planFuelRequest = (plan: CreatePlanInput): PlanFuelRequest => ({
  game: plan.game,
  car: plan.car,
  track: plan.track,
  raceLengthFormat: plan.raceLengthFormat,
  raceLengthValue: plan.raceLengthValue,
  fuelReserveLaps: plan.fuelReserveLaps,
  avgLapTimeSeconds: plan.avgLapTimeSeconds,
  fuelPerLapLiters: plan.fuelPerLapLiters,
  tankLimitLiters: plan.tankLimitLiters,
  virtualEnergyPercent: plan.virtualEnergyPercent,
})

/** The calculator asked only for the history of a car at a track: a plan dialog filling its figures. */
export const historyRequest = (context: PlanContextNames): PlanFuelRequest => ({
  ...context,
  raceLengthFormat: 'Unknown',
  raceLengthValue: 0,
  fuelReserveLaps: 0,
  avgLapTimeSeconds: null,
  fuelPerLapLiters: null,
  tankLimitLiters: null,
  virtualEnergyPercent: null,
})

// ── The New plan dialog (race type, car and track tiles, length, rules, fuel) ──

/** The race lengths each kind offers as one click, in minutes; Custom asks for any length, by time or laps. */
export const KIND_LENGTHS: Readonly<Record<Exclude<PlanKind, 'Custom'>, readonly number[]>> = {
  Daily: [15, 20, 30, 40, 60],
  Weekly: [60, 90, 120],
  Special: [240, 360, 480, 600, 1440],
}

/** What each kind starts on: LMU's typical length for it (Custom starts empty). */
export const KIND_DEFAULT_LENGTH: Readonly<Record<PlanKind, number | null>> = { Daily: 30, Weekly: 90, Special: 360, Custom: null }

/** "30 min", "1 h 30", "6 h": a race length in minutes as the length chips say it. */
export function minutesLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest}`
}

/** The shares of virtual energy LMU's races allow, as one click (null is the full 100 %). */
export const ENERGY_SHARES: readonly (number | null)[] = [null, 75, 70]

/**
 * The class a tile filter groups a car under: its tag, with ELMS's LMP2 under LMP2 (one car in two
 * championships). Null for a car whose class is not known: it is offered under every class.
 */
export const classGroup = (tag: string | null): string | null => (tag === 'LMP2 ELMS' ? 'LMP2' : tag)

/** The class filters the tiles offer, in the order the cars arrive (driven first): the classes the game's cars are in. */
export function classGroups(cars: readonly PlanPickerCar[]): string[] {
  const groups: string[] = []
  for (const car of cars) {
    const group = classGroup(car.marks.classTag)
    if (group !== null && group !== 'Other' && !groups.includes(group)) groups.push(group)
  }
  return CLASS_ORDER.filter((group) => groups.includes(group)).concat(groups.filter((group) => !CLASS_ORDER.includes(group)))
}

/** Fastest class first, as the field runs. */
const CLASS_ORDER: readonly string[] = ['HYP', 'LMP2', 'LMP3', 'LMGT3', 'GTE']

/** The cars a class filter shows; a car whose class is not known shows under every class. */
export const carsInClass = (cars: readonly PlanPickerCar[], group: string | null): PlanPickerCar[] =>
  cars.filter((car) => group === null || classGroup(car.marks.classTag) === group || car.marks.classTag === null || car.marks.classTag === 'Other')

/**
 * The car picked once a class is: the current one while the class still shows it, else the class's
 * own first car (driven first), so the plan never stays on a car the tiles no longer show. Null
 * when the class has no car.
 */
export function carForClass(cars: readonly PlanPickerCar[], group: string | null, current: string): string | null {
  const shown = carsInClass(cars, group)
  if (shown.some((car) => car.name === current)) return current
  return (shown.find((car) => classGroup(car.marks.classTag) === group) ?? shown[0])?.name ?? null
}

/** One circuit tile: the circuit, its layouts (picked after it when there are several) and the laps on all of them. */
export type CircuitTile = { circuitId: string; circuit: string; country: string | null; laps: number; layouts: PlanPickerTrack[] }

/** The tracks as circuit tiles, in the order the host sent them (most driven first). */
export function circuitTiles(tracks: readonly PlanPickerTrack[]): CircuitTile[] {
  const tiles: CircuitTile[] = []
  for (const track of tracks) {
    const tile = tiles.find((candidate) => candidate.circuitId === track.circuitId)
    if (tile) {
      tile.layouts.push(track)
      tile.laps += track.laps
    } else {
      tiles.push({ circuitId: track.circuitId, circuit: track.circuit, country: track.country, laps: track.laps, layouts: [track] })
    }
  }
  return tiles
}

/**
 * What the New plan dialog asks: the kind of race, the car and track (as their tiles name them), the
 * race length, the race's rules (a tank limit, the share of virtual energy), and the lap time, fuel
 * per lap (pre-filled from the driver's laps here) and reserve.
 */
export type NewPlanAnswers = {
  kind: PlanKind
  game: string
  car: string
  track: string
  raceLengthFormat: 'TimeBased' | 'LapBased'
  raceLength: string
  /** The race's tank limit as typed, empty for none. */
  tankLimit: string
  /** The share of virtual energy allowed, null for the full 100 %. */
  energyPercent: number | null
  lapTime: FigureField
  fuelPerLap: FigureField
  /** The car and track whose laps the figures show (PlanFigures). */
  historyFor: PlanContextNames | null
  fuelReserveLaps: number
}

/** The answers a New plan dialog opens on: the kind's usual length, the detected car and track, nothing typed. */
export function newPlanAnswers(kind: PlanKind, context: PlanContextNames, reserve: number): NewPlanAnswers {
  const length = KIND_DEFAULT_LENGTH[kind]
  return {
    kind,
    ...context,
    raceLengthFormat: 'TimeBased',
    raceLength: length === null ? '' : String(length),
    tankLimit: '',
    energyPercent: null,
    lapTime: EMPTY_FIGURE,
    fuelPerLap: EMPTY_FIGURE,
    historyFor: null,
    fuelReserveLaps: reserve,
  }
}

/**
 * The answers with the race length the game reports, when the driver is already in the race (the
 * host's detection): minutes keep the kind, a lap count makes it a custom race, since the kinds'
 * lengths are minutes. Without a reported length the answers stay as they are.
 */
export function withDetectedLength(answers: NewPlanAnswers, length: PlanDetection['raceLength']): NewPlanAnswers {
  if (length === null) return answers
  return length.format === 'LapBased'
    ? { ...answers, kind: 'Custom', raceLengthFormat: 'LapBased', raceLength: String(length.value) }
    : { ...answers, raceLengthFormat: 'TimeBased', raceLength: String(Math.round(length.value)) }
}

/** A new kind keeps the car, track and figures, and takes the kind's usual length unless it is Custom. */
export function withKind(answers: NewPlanAnswers, kind: PlanKind): NewPlanAnswers {
  const length = KIND_DEFAULT_LENGTH[kind]
  return length === null ? { ...answers, kind } : { ...answers, kind, raceLengthFormat: 'TimeBased', raceLength: String(length) }
}

/**
 * The plan the New plan dialog creates. Named by the host (blank name: "Track – Car"), qualifying
 * included as in every new plan, a daily race marked quick (planned in a minute; no practice program
 * offered as its target), the race's rules only where it sets them, and the lap time and fuel per lap
 * only where the driver typed them (`savedFigure`): an empty or pre-filled figure leaves the estimate
 * to the lap history.
 */
export function newPlanInput(answers: NewPlanAnswers): CreatePlanInput {
  const length = positiveOrNull(answers.raceLength)
  return {
    name: '',
    game: answers.game.trim(),
    car: answers.car.trim(),
    track: answers.track.trim(),
    mode: answers.kind === 'Daily' ? 'Quick' : 'Planned',
    kind: answers.kind,
    qualifyingIncluded: true,
    raceLengthFormat: length === null ? 'Unknown' : answers.raceLengthFormat,
    raceLengthValue: length ?? 0,
    fuelReserveLaps: answers.fuelReserveLaps,
    avgLapTimeSeconds: savedFigure(answers.lapTime),
    fuelPerLapLiters: savedFigure(answers.fuelPerLap),
    tankLimitLiters: positiveOrNull(answers.tankLimit),
    virtualEnergyPercent: answers.energyPercent,
    notes: '',
  }
}

// ── Planner settings (AppSettings.SessionPlanner, behind the planner's gear) ────

export type FuelHistoryChoice = 'AllValidLaps' | 'MatchingSessionType'

/** The planner's own defaults: the reserve new plans start with, the laps a fuel estimate draws on, and the mismatch warning. */
export type PlannerSettings = { fuelReserveLaps: number; fuelHistorySource: FuelHistoryChoice; warnOnRaceFormatMismatch: boolean }

/** The most reserve the gear offers; `planner.settings` accepts up to `SessionPlannerSettings.MaxFuelReserveLaps`. */
export const RESERVE_CHOICES: readonly number[] = [0, 1, 2, 3]

/**
 * What `plan.create` / `plan.update` accept (host: `PlanLimits`, the reserve's `SessionPlannerSettings.MaxFuelReserveLaps`),
 * as the New plan dialog's `min`/`max`. The host refuses anything outside them either way.
 */
export const PLAN_LIMITS = {
  maxRaceLaps: 2000,
  maxRaceMinutes: 30 * 60,
  maxFuelReserveLaps: 10,
  minLapTimeSeconds: 10,
  maxLapTimeSeconds: 30 * 60,
  maxFuelPerLapLiters: 100,
  maxTankLimitLiters: 300,
} as const

/** The longest race a length input takes in `format`'s unit. */
export const maxRaceLength = (format: RaceLengthFormat): number => (format === 'LapBased' ? PLAN_LIMITS.maxRaceLaps : PLAN_LIMITS.maxRaceMinutes)

/** Reads `settings.sessionPlanner`, falling back to the host's own defaults for anything missing. */
export function readPlannerSettings(settings: Record<string, unknown>): PlannerSettings {
  const planner = isRecord(settings.sessionPlanner) ? settings.sessionPlanner : {}
  return {
    fuelReserveLaps: typeof planner.fuelReserveLaps === 'number' && Number.isInteger(planner.fuelReserveLaps) && planner.fuelReserveLaps >= 0 ? planner.fuelReserveLaps : 1,
    fuelHistorySource: planner.fuelHistorySource === 'MatchingSessionType' ? 'MatchingSessionType' : 'AllValidLaps',
    warnOnRaceFormatMismatch: planner.warnOnRaceFormatMismatch !== false,
  }
}

export const buildPlannerSettings = (patch: Partial<PlannerSettings>): SprintCommand => ({ type: 'planner.settings', ...patch })

/** "+1 lap", "+2 laps", "None": a reserve as the gear and the plan say it. */
export const reserveLabel = (laps: number): string => (laps === 0 ? 'None' : `+${laps} ${laps === 1 ? 'lap' : 'laps'}`)

/** "+1 lap reserve", "no reserve": the reserve under a fuel figure. */
export const reserveNote = (laps: number): string => (laps === 0 ? 'no reserve' : `${reserveLabel(laps)} reserve`)

// ── Race fuel (state.planFuel, RaceFuelEstimate on the host) ────────────────

const finiteOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const parseEstimateFigure = (value: unknown): EstimateFigure | null => {
  if (!isRecord(value)) return null
  const figure = finiteOrNull(value.value)
  if (figure === null) return null
  if (value.source === 'History') return { source: 'History', value: figure, laps: finiteOrNull(value.laps) ?? 0 }
  return value.source === 'Plan' ? { source: 'Plan', value: figure } : null
}

/** Narrows one plan's race fuel: a `state.planFuel` entry, or the `raceFuel` of a plan shared with the pit wall. */
export const parseRaceFuelEstimate = (value: unknown): RaceFuelEstimate | null => {
  if (!isRecord(value)) return null
  const stints = isRecord(value.stints) ? value.stints : null
  const lapsPerStint = stints ? finiteOrNull(stints.lapsPerStint) : null
  const liters = stints && Array.isArray(stints.liters) ? stints.liters.filter((item): item is number => typeof item === 'number' && Number.isFinite(item)) : []
  const limitedBy = stints?.limitedBy === 'Energy' ? 'Energy' : 'Fuel'
  return {
    laps: finiteOrNull(value.laps),
    lapTime: parseEstimateFigure(value.lapTime),
    fuelPerLap: parseEstimateFigure(value.fuelPerLap),
    reserveLaps: finiteOrNull(value.reserveLaps) ?? 0,
    totalLiters: finiteOrNull(value.totalLiters),
    tankLiters: finiteOrNull(value.tankLiters),
    stints: lapsPerStint !== null && liters.length > 0 ? { lapsPerStint, liters, limitedBy } : null,
    energyPerLap: parseEstimateFigure(value.energyPerLap),
  }
}

/** Where an estimate's figure came from, in words: "median of 46 laps", "from the plan". */
export const figureSource = (figure: EstimateFigure): string =>
  figure.source === 'History' ? `median of ${figure.laps} ${figure.laps === 1 ? 'lap' : 'laps'}` : 'from the plan'

/**
 * The litres each stint takes, rounded up and run together: "6 × 88 L, then 81 L", "2 × 48 L",
 * "73 L" for a race on one tank.
 */
export function stintsLabel(liters: readonly number[]): string {
  const runs: { liters: number; count: number }[] = []
  for (const stint of liters) {
    const rounded = Math.ceil(stint)
    const last = runs[runs.length - 1]
    if (last && last.liters === rounded) last.count++
    else runs.push({ liters: rounded, count: 1 })
  }
  return runs.map((run) => (run.count > 1 ? `${run.count} × ${run.liters} L` : `${run.liters} L`)).join(', then ')
}

/** A plan's race rules as the Race card says them ("70 L tank · 75 % VE"), or null for a race that sets none. */
export function raceRulesLabel(plan: Pick<SessionPlan, 'tankLimitLiters' | 'virtualEnergyPercent'>): string | null {
  const rules = [plan.tankLimitLiters !== null ? `${plan.tankLimitLiters} L tank` : null, plan.virtualEnergyPercent !== null ? `${plan.virtualEnergyPercent} % VE` : null]
  const set = rules.filter((rule): rule is string => rule !== null)
  return set.length > 0 ? set.join(' · ') : null
}

/** Under a race's stints, what ends each: "25 laps on a full tank", or "Energy runs out first · 18 laps a stint". */
export const stintNote = (stints: { lapsPerStint: number; limitedBy: 'Fuel' | 'Energy' }): string =>
  stints.limitedBy === 'Energy' ? `Energy runs out first · ${stints.lapsPerStint} laps a stint` : `${stints.lapsPerStint} laps on a full tank`

/** "By laps", "By time": the race format the game reported, as the race card says it. */
export const detectedFormatLabel = (format: RaceLengthFormat): string | null =>
  format === 'LapBased' ? 'By laps' : format === 'TimeBased' ? 'By time' : null

/** The race format the game reported for the plan's race, once it has been driven; null before. */
export function detectedRaceFormat(plan: SessionPlan): RaceLengthFormat | null {
  const race = [...plan.segments].reverse().find((segment) => segment.kind === 'Race' && segment.detectedRaceFormat !== 'Unknown')
  return race ? race.detectedRaceFormat : null
}

// ── Command builders (RuntimeCoordinator: plan.*) ───────────────────────────

export type CreatePlanInput = {
  name: string
  game: string
  car: string
  track: string
  mode: PlanMode
  /** What kind of race it is for; null from the full sheet, which does not ask. */
  kind: PlanKind | null
  qualifyingIncluded: boolean
  raceLengthFormat: RaceLengthFormat
  raceLengthValue: number
  fuelReserveLaps: number
  avgLapTimeSeconds: number | null
  fuelPerLapLiters: number | null
  /** The race's tank limit in litres; null when it sets none. */
  tankLimitLiters: number | null
  /** The share of virtual energy the race allows, in percent; null for the full 100 %. */
  virtualEnergyPercent: number | null
  notes: string
}

export const buildPlanCreate = (input: CreatePlanInput): SprintCommand => ({ type: 'plan.create', ...input })

/**
 * A metadata patch only. `RuntimeCoordinator.UpdatePlan` pins id/status/segments/targets, and
 * — unlike `plan.create` — does not accept game/car/track either: those are create-only meaning
 * (see its doc comment), so this omits `mode`, `game`, `car`, and `track` from the create shape.
 */
export type UpdatePlanInput = Partial<
  Pick<CreatePlanInput, 'name' | 'qualifyingIncluded' | 'raceLengthFormat' | 'raceLengthValue' | 'fuelReserveLaps' | 'avgLapTimeSeconds' | 'fuelPerLapLiters' | 'tankLimitLiters' | 'virtualEnergyPercent' | 'notes'>
>

export const buildPlanUpdate = (planId: string, patch: UpdatePlanInput): SprintCommand => ({ type: 'plan.update', planId, ...patch })

export const buildPlanDelete = (planId: string): SprintCommand => ({ type: 'plan.delete', planId })

export const buildPlanArm = (planId: string): SprintCommand => ({ type: 'plan.arm', planId })

export const buildPlanDisarm = (planId: string): SprintCommand => ({ type: 'plan.disarm', planId })

export const buildPlanStart = (planId: string, kind: SegmentKind): SprintCommand => ({ type: 'plan.start', planId, kind })

export const buildPlanStop = (planId: string): SprintCommand => ({ type: 'plan.stop', planId })

export const buildPlanReleaseActive = (): SprintCommand => ({ type: 'plan.releaseActive' })

export const buildPlanSetTarget = (planId: string, kind: SegmentKind, option: PlanTargetOption): SprintCommand => ({
  type: 'plan.setTarget',
  planId,
  kind,
  scope: option.scope,
  statistic: option.statistic,
  ...(option.programType !== null ? { programType: option.programType } : {}),
  ...(option.statistic === 'Custom' ? { lapSessionId: option.lapSessionId, lapNumber: option.lapNumber } : {}),
})

export const buildPlanClearTarget = (planId: string, kind: SegmentKind): SprintCommand => ({ type: 'plan.clearTarget', planId, kind })

// ── The weekend (the plan page's timeline and session cards) ────────────────

/** A stop on the plan's timeline: practice, the sessions the plan runs, then the finish. */
export type WeekendStop = 'Practice' | SegmentKind | 'Finish'

/** Where a session stands in the plan: driven, being driven, the one coming, after that, or not in it. */
export type SessionState = 'done' | 'live' | 'next' | 'later' | 'skipped'

/** The plan's stops in order, and the one it is at: the session being tracked, else the next one; a finished plan is at the finish. */
export function weekendTimeline(plan: SessionPlan): { stops: WeekendStop[]; at: number } {
  const stops: WeekendStop[] = plan.qualifyingIncluded ? ['Practice', 'Qualifying', 'Race', 'Finish'] : ['Practice', 'Race', 'Finish']
  if (plan.status === 'Completed') return { stops, at: stops.length - 1 }
  const at: WeekendStop = openSegment(plan)?.kind ?? nextSegment(plan)
  return { stops, at: stops.indexOf(at) }
}

export function sessionState(plan: SessionPlan, kind: SegmentKind): SessionState {
  if (kind === 'Qualifying' && !plan.qualifyingIncluded) return 'skipped'
  const open = openSegment(plan)
  if (open?.kind === kind) return 'live'
  if (plan.segments.some((segment) => segment.kind === kind)) return 'done'
  if (plan.status === 'Completed' || plan.status === 'Abandoned') return 'skipped'
  return open === null && nextSegment(plan) === kind ? 'next' : 'later'
}

/** "6 h", "45 min", "30 laps": a race length as a driver says it. */
export function formatRaceLength(format: RaceLengthFormat, value: number): string {
  if (format === 'LapBased') return `${value} laps`
  if (format !== 'TimeBased') return 'Not set'
  return value >= 60 && value % 60 === 0 ? `${value / 60} h` : `${value} min`
}

/** The plan's race length as a driver says it. */
export const raceLengthShort = (plan: SessionPlan): string => formatRaceLength(plan.raceLengthFormat, plan.raceLengthValue)

/** The practice driven at the plan's car and track: count, best, median, and the lap times oldest first. */
/** The practice card: how many laps, the fastest, the clean pace (pit and accident laps left out) and the lap times oldest first. */
export type PracticeSummary = { laps: number; best: number; pace: number; times: number[] }

export function practiceSummary(groups: readonly PlanTargetScopeGroup[]): PracticeSummary | null {
  const practice = groups.find((group) => group.scope === 'Practice')
  if (!practice || practice.laps.length === 0) return null
  const pick = (statistic: PlanTargetStatistic) => practice.options.find((option) => option.statistic === statistic)?.lapTimeSeconds
  const chronological = [...practice.laps].sort(
    (a, b) => (a.lapSessionStartedAt ?? '').localeCompare(b.lapSessionStartedAt ?? '') || a.lapNumber - b.lapNumber,
  )
  const times = chronological.map((lap) => lap.lapTimeSeconds)
  return { laps: practice.sampleSize || times.length, best: pick('Fastest') ?? Math.min(...times), pace: pick('CleanPace') ?? times[0], times }
}

/** What the plan does next, as a list row says it. */
export function nextStepLabel(plan: SessionPlan): string {
  switch (plan.status) {
    case 'Draft':
      return 'Arm'
    case 'Armed':
      return nextSegment(plan)
    case 'Tracking':
      return `${openSegment(plan)?.kind ?? 'Session'} · live`
    default:
      return '—'
  }
}

/** The target the plan chases next (the race's, once the plan is over). */
export function headlineTarget(plan: SessionPlan): PlanTarget | null {
  const kind: SegmentKind = plan.status === 'Completed' || plan.status === 'Abandoned' ? 'Race' : (openSegment(plan)?.kind ?? nextSegment(plan))
  return targetsFor(plan, kind)?.lapTime ?? null
}

// ── The list's tools: search, filter chips, sort ───────────────────────────

export type PlanSort = 'newest' | 'name'

/** What the list is narrowed to. An empty list of choices means "any". Status holds status names. */
export type PlanFilters = { search: string; car: string[]; track: string[]; status: string[] }

export const NO_PLAN_FILTERS: PlanFilters = { search: '', car: [], track: [], status: [] }

export type PlanFilterKey = Exclude<keyof PlanFilters, 'search'>

/** The filter chips, in the order they are shown. */
export const PLAN_FILTERS: ReadonlyArray<{ key: PlanFilterKey; label: string }> = [
  { key: 'car', label: 'Car' },
  { key: 'track', label: 'Track' },
  { key: 'status', label: 'Status' },
]

/** A plan's value for a chip; '' for a plan with no car or track, which no chip offers. */
const planValue = (plan: SessionPlan, key: PlanFilterKey): string => (key === 'status' ? plan.status : plan[key])

/** Plans matching every chip, and every word of the search in their name, car or track. Keeps `plans`' order. */
export function filterPlans(plans: readonly SessionPlan[], filters: PlanFilters): SessionPlan[] {
  const words = filters.search.toLowerCase().split(/\s+/).filter(Boolean)
  return plans.filter((plan) => {
    for (const { key } of PLAN_FILTERS) {
      if (filters[key].length > 0 && !filters[key].includes(planValue(plan, key))) return false
    }
    const haystack = `${plan.name} ${plan.car} ${plan.track}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/**
 * The choices a chip offers, with how many plans each has, among the plans the OTHER chips leave
 * (Setups' rule: pick a car and Track offers only that car's tracks). A value already chosen stays,
 * at 0 if the other chips rule it out, so it can still be unticked. Statuses in their lifecycle
 * order, cars and tracks by name.
 */
export function planFilterChoices(plans: readonly SessionPlan[], key: PlanFilterKey, filters: PlanFilters): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>(filters[key].map((value) => [value, 0]))
  for (const plan of filterPlans(plans, { ...filters, search: '', [key]: [] })) {
    const value = planValue(plan, key)
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const statusOrder: readonly string[] = PLAN_STATUSES
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => (key === 'status' ? statusOrder.indexOf(a.value) - statusOrder.indexOf(b.value) : a.value.localeCompare(b.value)))
}

export const togglePlanFilter = (filters: PlanFilters, key: PlanFilterKey, value: string): PlanFilters => {
  const chosen = filters[key]
  return { ...filters, [key]: chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value] }
}

export const hasPlanFilters = (filters: PlanFilters): boolean => filters.search.trim() !== '' || PLAN_FILTERS.some(({ key }) => filters[key].length > 0)

/** Newest made first (as `parsePlans` orders them), or by name, numbers in order ("Stint 2" before "Stint 10"). */
export function sortPlans(plans: readonly SessionPlan[], sort: PlanSort): SessionPlan[] {
  const sorted = [...plans]
  return sort === 'name'
    ? sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    : sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** The one option a stored target points at, so the picker can mark it. */
export const isPickedTarget = (target: PlanTarget | null, option: PlanTargetOption): boolean =>
  target !== null &&
  target.scope === option.scope &&
  target.statistic === option.statistic &&
  (target.programType ?? null) === option.programType &&
  (option.statistic !== 'Custom' || (target.lapSessionId === option.lapSessionId && target.lapNumber === option.lapNumber))

/** How a target lap was picked, as the target dialog and the session cards name it. */
export const STATISTIC_LABELS: Readonly<Record<PlanTargetStatistic, string>> = {
  Fastest: 'Fastest',
  CleanPace: 'Clean pace',
  BestFiveAverage: 'Best 5 average',
  Median: 'Median',
  Slowest: 'Slowest',
  Custom: 'A lap',
}

/** The clean pace's one-line reason, for its tooltip: the dialog itself stays short. */
export const CLEAN_PACE_NOTE = 'Your middle lap, leaving out laps more than 7 % slower than your fastest (pit stops, traffic, accidents)'

/** Where a stored target came from, in a driver's words: "Clean pace · practice", "Lap 4 · qualifying". */
export function targetSummary(target: PlanTarget): string {
  const scope = (target.scope === 'PracticeProgram' && target.programType ? `${target.programType} practice` : TARGET_SCOPE_LABELS[target.scope]).toLowerCase()
  if (target.statistic === 'Custom' || target.statistic === null) return target.lapNumber !== null ? `Lap ${target.lapNumber} · ${scope}` : `A ${scope} lap`
  return `${STATISTIC_LABELS[target.statistic]} · ${scope}`
}
