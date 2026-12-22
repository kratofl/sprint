import type { SprintCommand } from '../bridge'
import type { FilterProperty } from '../shell/listView'
import { formatGap, formatLapSeconds } from './AnalysisDomain'
/**
 * Setups: the setups the game stores, read on request from the host (`/api/setups`, `SetupLibrary`
 * in Core), and what the driver does with them here: tag them (category, conditions, style), change
 * values and save them to the game, copy one as a new variant, add files, delete. Pure — the views
 * fetch through `bridge` and render what this returns; every change is a command the host runs.
 */

export type SetupCategory = 'Race' | 'Quali'
export type SetupConditions = 'Dry' | 'Wet'
export type SetupStyle = 'Esport' | 'Safe'
export type SetupTab = 'Power' | 'WheelsAndBrakes' | 'Suspension' | 'Dampers' | 'ChassisAndAero'

export const CATEGORIES: readonly SetupCategory[] = ['Race', 'Quali']
export const CONDITIONS: readonly SetupConditions[] = ['Dry', 'Wet']
export const STYLES: readonly SetupStyle[] = ['Esport', 'Safe']

/** One setup the game stores, as the list shows it. */
export type SetupItem = {
  id: string
  name: string
  track: string
  trackName: string
  /** The circuit the track belongs to ("silverstone" for Silverstone and Silverstone National). */
  circuitId: string
  circuitName: string
  /** The layout within the circuit ("National"), or the track's own name when the host's catalog does not know it. */
  layout: string
  car: string
  /** The car as laps are filed under it ("LMP2 ELMS", "Hypercar BMW"; host `SetupListItem.CarName`): a session's `carModel`. */
  carName: string
  carClass: string | null
  /** The season the file was saved for: "WEC 2025", "ELMS 2025". */
  season: string | null
  /** When the game (or Sprint) last wrote the file (ISO). */
  savedAt: string
  /** How many different contents Sprint has seen the file hold; at least one. */
  versions: number
  /** The driver's tag, else what a Bealien ("bA…") name says; null when neither says. So are conditions and style. */
  category: SetupCategory | null
  conditions: SetupConditions | null
  style: SetupStyle | null
  version: string | null
  /** Whether category, conditions and style are the driver's tag rather than the name's. */
  taggedByDriver: boolean
  /** The class as racing tags it ("HYP", "LMGT3", "LMP2 ELMS"), for its colour. */
  classTag: string
  /** The car's make ("Porsche"), for its logo; null when the host could not tell. */
  make: string | null
  /** Where the track is (ISO code, "BE"), or null for a track the host's catalog does not know. */
  country: string | null
}

/** A setup at one of its versions; a null version is the one the game holds now. */
export type SetupRef = { id: string; version: string | null }

/** How one setup drove over all its versions (host `SetupLaps`): the list's figures. */
export type SetupLaps = { laps: number; sessions: number; bestLapSeconds: number | null; medianLapSeconds: number | null }

export type SetupLibrary =
  | { kind: 'ready'; folder: string | null; setups: SetupItem[]; driven: ReadonlyMap<string, SetupLaps> }
  /** The game stores no setups Sprint can read (no Steam library on this machine). */
  | { kind: 'unavailable' }
  | { kind: 'failed' }

/** One value the driver sets, where it sits on the page and how the game wrote it. */
export type SetupReading = {
  section: string
  key: string
  tab: SetupTab
  /** "Front", "Rear left", "Gearbox"…; a corner is "<Axle> left|right". */
  group: string
  label: string
  display: string
  /** The game's own index: equal steps are the same setting, whatever language the display is in. */
  step: number | null
}

/** A value a version changed from the version before it. */
export type SetupChange = { label: string; group: string; from: string; to: string }

/** One version of a setup: who wrote it, and the first few values it changed (`changeCount` null for the first). */
export type SetupVersion = { id: string; savedAt: string; isCurrent: boolean; bySprint: boolean; changes: SetupChange[]; changeCount: number | null }

/** How a setting reads at a step some setup for the same car was saved at. */
export type StepName = { step: number; display: string }

export type SetupSheet = {
  setup: SetupItem
  versionId: string
  /** The file's name in the game's folder ("Spa race.svm"). */
  file: string
  readings: SetupReading[]
  /** Per setting (`readingKey`), the steps setups for this car have named, lowest first. */
  known: ReadonlyMap<string, readonly StepName[]>
  versions: SetupVersion[]
  /** Why this version cannot be exported (Sprint kept no original of it); null when it can. */
  exportUnavailable: string | null
}

/** How one setup version drove, over the runs the driver put it on (Features/Setup/SetupDriving.cs). */
export type SetupDriven = {
  versionId: string
  laps: number
  sessions: number
  bestLapSeconds: number | null
  medianLapSeconds: number | null
  fuelPerLapLiters: number | null
  tyres: Array<{ front: string | null; rear: string | null; laps: number }>
}

export const TABS: ReadonlyArray<{ id: SetupTab; label: string }> = [
  { id: 'Power', label: 'Power' },
  { id: 'WheelsAndBrakes', label: 'Wheels & brakes' },
  { id: 'Suspension', label: 'Suspension' },
  { id: 'Dampers', label: 'Dampers' },
  { id: 'ChassisAndAero', label: 'Chassis & aero' },
]

// ── Parsing ────────────────────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const oneOf = <T extends string>(options: readonly T[], value: unknown): T | null => options.find((option) => option === value) ?? null
const TAB_IDS = TABS.map((tab) => tab.id)

/** A setting's key across the page: its section and key as the file names them. */
export const readingKey = (reading: { section: string; key: string }): string => `${reading.section}\u0000${reading.key}`

const parseItem = (value: unknown): SetupItem | null => {
  if (!isRecord(value)) return null
  const id = text(value.id)
  const name = text(value.name)
  const savedAt = text(value.savedAt)
  if (!id || name === null || !savedAt) return null
  const trackName = text(value.trackName) ?? (text(value.track) || 'No track')
  return {
    id,
    name,
    track: text(value.track) ?? '',
    trackName,
    circuitId: text(value.circuitId) || trackName,
    circuitName: text(value.circuitName) || trackName,
    layout: text(value.layout) || trackName,
    car: text(value.car) ?? 'Unknown car',
    carName: text(value.carName) ?? text(value.car) ?? 'Unknown car',
    carClass: text(value.carClass),
    season: text(value.season),
    savedAt,
    versions: typeof value.versions === 'number' && value.versions > 0 ? value.versions : 1,
    category: oneOf(CATEGORIES, value.category),
    conditions: oneOf(CONDITIONS, value.conditions),
    style: oneOf(STYLES, value.style),
    version: text(value.version),
    taggedByDriver: value.taggedByDriver === true,
    classTag: text(value.classTag) ?? 'Other',
    make: text(value.make),
    country: text(value.country),
  }
}

const parseLaps = (value: unknown): SetupLaps | null =>
  isRecord(value) ? { laps: count(value.laps) ?? 0, sessions: count(value.sessions) ?? 0, bestLapSeconds: count(value.bestLapSeconds), medianLapSeconds: count(value.medianLapSeconds) } : null

/** Narrows `/api/setups`. */
export const parseSetupLibrary = (value: unknown): SetupLibrary => {
  if (!isRecord(value)) return { kind: 'failed' }
  if (value.available === false) return { kind: 'unavailable' }
  const setups = Array.isArray(value.setups) ? value.setups.map(parseItem).filter((item): item is SetupItem => item !== null) : []
  const driven = new Map<string, SetupLaps>()
  if (isRecord(value.driven)) {
    for (const [id, entry] of Object.entries(value.driven)) {
      const laps = parseLaps(entry)
      if (laps) driven.set(id, laps)
    }
  }
  return { kind: 'ready', folder: text(value.folder), setups, driven }
}

const parseReading = (value: unknown): SetupReading | null => {
  if (!isRecord(value)) return null
  const tab = oneOf(TAB_IDS, value.tab)
  const label = text(value.label)
  const display = text(value.display)
  if (!tab || !label || display === null) return null
  return {
    section: text(value.section) ?? '',
    key: text(value.key) ?? label,
    tab,
    group: text(value.group) ?? '',
    label,
    display,
    step: typeof value.step === 'number' ? value.step : null,
  }
}

const parseVersion = (value: unknown): SetupVersion[] => {
  if (!isRecord(value)) return []
  const id = text(value.id)
  const savedAt = text(value.savedAt)
  if (!id || !savedAt) return []
  const changes = Array.isArray(value.changes)
    ? value.changes.flatMap((change): SetupChange[] => {
        if (!isRecord(change)) return []
        const label = text(change.label)
        const from = text(change.from)
        const to = text(change.to)
        return label && from !== null && to !== null ? [{ label, group: text(change.group) ?? '', from, to }] : []
      })
    : []
  return [{ id, savedAt, isCurrent: value.isCurrent === true, bySprint: value.bySprint === true, changes, changeCount: count(value.changeCount) }]
}

const parseKnown = (value: unknown): ReadonlyMap<string, readonly StepName[]> => {
  const known = new Map<string, readonly StepName[]>()
  if (!Array.isArray(value)) return known
  for (const entry of value) {
    if (!isRecord(entry) || !Array.isArray(entry.steps)) continue
    const steps = entry.steps.flatMap((step): StepName[] => {
      if (!isRecord(step)) return []
      const at = count(step.step)
      const display = text(step.display)
      return at !== null && display ? [{ step: at, display }] : []
    })
    known.set(readingKey({ section: text(entry.section) ?? '', key: text(entry.key) ?? '' }), [...steps].sort((a, b) => a.step - b.step))
  }
  return known
}

/** Narrows `/api/setups/sheet`; null for anything that is not one. */
export const parseSetupSheet = (value: unknown): SetupSheet | null => {
  if (!isRecord(value)) return null
  const setup = parseItem(value.setup)
  const versionId = text(value.versionId)
  if (!setup || !versionId) return null
  return {
    setup,
    versionId,
    file: text(value.file) ?? setup.name,
    readings: Array.isArray(value.readings) ? value.readings.map(parseReading).filter((reading): reading is SetupReading => reading !== null) : [],
    known: parseKnown(value.known),
    versions: Array.isArray(value.versions) ? value.versions.flatMap(parseVersion) : [],
    exportUnavailable: text(value.exportUnavailable),
  }
}

export const parseSetupDriven = (value: unknown): SetupDriven[] | null => {
  if (!Array.isArray(value)) return null
  return value.filter(isRecord).flatMap((entry) =>
    typeof entry.versionId === 'string'
      ? [
          {
            versionId: entry.versionId,
            laps: count(entry.laps) ?? 0,
            sessions: count(entry.sessions) ?? 0,
            bestLapSeconds: count(entry.bestLapSeconds),
            medianLapSeconds: count(entry.medianLapSeconds),
            fuelPerLapLiters: count(entry.fuelPerLapLiters),
            tyres: Array.isArray(entry.tyres)
              ? entry.tyres.filter(isRecord).map((tyre) => ({ front: text(tyre.front), rear: text(tyre.rear), laps: count(tyre.laps) ?? 0 }))
              : [],
          },
        ]
      : [],
  )
}

// ── Adding and deleting (electron/main.ts sprint:setup-import-*, sprint:setup-delete) ──

/** One file of an import under review (host `SetupImportFile`). */
export type ImportFile = {
  key: string
  fileName: string
  /** The zip it came in, or null. */
  source: string | null
  car: string | null
  /** The track its folders or name point to; null: the driver picks one. */
  track: string | null
  category: SetupCategory | null
  conditions: SetupConditions | null
  style: SetupStyle | null
  /** The tracks a setup of this name is at already: there it becomes that setup's new version. */
  replacesAt: string[]
}

export type ImportTrack = { track: string; name: string }

export type SetupImportReview = { id: string; files: ImportFile[]; tracks: ImportTrack[]; skipped: string[] }

export type SetupImportResult = { outcome: 'review'; review: SetupImportReview } | { outcome: 'cancelled' } | { outcome: 'failed'; error: string }

export type SetupDeleteResult = { outcome: 'deleted' } | { outcome: 'failed'; error: string }

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

const parseImportFile = (value: unknown): ImportFile[] => {
  if (!isRecord(value)) return []
  const key = text(value.key)
  const fileName = text(value.fileName)
  if (!key || !fileName) return []
  return [
    {
      key,
      fileName,
      source: text(value.source),
      car: text(value.car),
      track: text(value.track),
      category: oneOf(CATEGORIES, value.category),
      conditions: oneOf(CONDITIONS, value.conditions),
      style: oneOf(STYLES, value.style),
      replacesAt: strings(value.replacesAt),
    },
  ]
}

/** Narrows what the import dialog's IPC answers: the review, a cancelled picker, or why not. */
export const parseSetupImportResult = (value: unknown): SetupImportResult => {
  if (!isRecord(value)) return { outcome: 'failed', error: 'Sprint could not read those files.' }
  if (value.outcome === 'cancelled') return { outcome: 'cancelled' }
  const review = value.review
  if (value.outcome === 'review' && isRecord(review) && typeof review.id === 'string') {
    return {
      outcome: 'review',
      review: {
        id: review.id,
        files: Array.isArray(review.files) ? review.files.flatMap(parseImportFile) : [],
        tracks: Array.isArray(review.tracks)
          ? review.tracks.flatMap((track): ImportTrack[] => (isRecord(track) && typeof track.track === 'string' ? [{ track: track.track, name: text(track.name) ?? track.track }] : []))
          : [],
        skipped: strings(review.skipped),
      },
    }
  }
  return { outcome: 'failed', error: text(value.error) ?? 'Sprint could not read those files.' }
}

export const parseSetupDeleteResult = (value: unknown): SetupDeleteResult =>
  isRecord(value) && value.outcome === 'deleted' ? { outcome: 'deleted' } : { outcome: 'failed', error: (isRecord(value) ? text(value.error) : null) ?? 'The setup could not be deleted.' }

/** The track each file is added at, as the dialog starts: what its folders or name say. */
export const importTracks = (review: SetupImportReview): Record<string, string | null> => Object.fromEntries(review.files.map((file) => [file.key, file.track]))

/**
 * The files the dialog's primary adds: those with a track, except one whose name an earlier file
 * going to the same track already has (`importClashes`): the game holds one file of a name per track.
 */
export function importPicks(review: SetupImportReview, tracks: Readonly<Record<string, string | null>>): Array<{ key: string; track: string }> {
  const taken = new Set<string>()
  return review.files.flatMap((file) => {
    const track = tracks[file.key]
    if (!track) return []
    const slot = `${track.toLowerCase()}\u0000${file.fileName.toLowerCase()}`
    if (taken.has(slot)) return []
    taken.add(slot)
    return [{ key: file.key, track }]
  })
}

/** The files with a track that are left out because an earlier file of the same name goes there; the dialog says so on their rows. */
export function importClashes(review: SetupImportReview, tracks: Readonly<Record<string, string | null>>): ReadonlySet<string> {
  const picked = new Set(importPicks(review, tracks).map((pick) => pick.key))
  return new Set(review.files.filter((file) => tracks[file.key] && !picked.has(file.key)).map((file) => file.key))
}

/** "4 setups for the Porsche 963" — the car when every file names the same one. */
export function importSummary(review: SetupImportReview): string {
  const cars = [...new Set(review.files.map((file) => file.car).filter((car): car is string => car !== null))]
  const files = review.files.length === 1 ? '1 setup' : `${review.files.length} setups`
  return cars.length === 1 ? `${files} for the ${cars[0]}` : files
}

export const buildImportSetups = (reviewId: string, files: ReadonlyArray<{ key: string; track: string }>): SprintCommand => ({ type: 'setups.import', reviewId, files })

export const buildRestoreSetup = (setupId: string): SprintCommand => ({ type: 'setups.restore', setupId })

// ── The list ───────────────────────────────────────────────────────────────────────────

/** A setup's tag: what it is for, the track it is for, and how it drives. */
export type SetupTag = { category: SetupCategory | null; conditions: SetupConditions | null; style: SetupStyle | null }

/** Tags a setup with all three parts: the panel's pickers start from what it says now and change one. */
export const buildTagSetup = (setupId: string, tag: SetupTag): SprintCommand => ({ type: 'setups.tag', setupId, ...tag })

/** A variant a track can have: dry or wet, esport or safe. */
export type Variant = { conditions: SetupConditions; style: SetupStyle }

export const VARIANTS: readonly Variant[] = [
  { conditions: 'Dry', style: 'Esport' },
  { conditions: 'Dry', style: 'Safe' },
  { conditions: 'Wet', style: 'Esport' },
  { conditions: 'Wet', style: 'Safe' },
]

export const variantText = (variant: { conditions: SetupConditions | null; style: SetupStyle | null }): string | null =>
  [variant.conditions, variant.style].filter((part): part is SetupConditions | SetupStyle => part !== null).join(' · ') || null

export const buildNewVariant = (setupId: string, variant: Variant): SprintCommand => ({ type: 'setups.newVariant', setupId, ...variant })

/**
 * One car in the sidebar. The ELMS and the WEC LMP2 are both the Oreca 07 but two cars here: the
 * class tag ("LMP2 ELMS") is part of what a car is.
 */
export type SetupCar = { key: string; car: string; classTag: string; make: string | null; setups: SetupItem[] }

const newer = (a: SetupItem, b: SetupItem) => b.savedAt.localeCompare(a.savedAt)

/** The cars the setups are for, newest saved first; each car's setups newest first. */
export function setupCars(setups: readonly SetupItem[]): SetupCar[] {
  const cars = new Map<string, SetupCar>()
  for (const setup of [...setups].sort(newer)) {
    const key = `${setup.classTag}\u0000${setup.car}`
    const car = cars.get(key) ?? { key, car: setup.car, classTag: setup.classTag, make: setup.make, setups: [] }
    car.setups.push(setup)
    cars.set(key, car)
  }
  return [...cars.values()]
}

/** Setups whose name, car or track holds every word of `query` (the sidebar's search). */
export function searchSetupItems(setups: readonly SetupItem[], query: string): SetupItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return setups.filter((setup) => {
    const haystack = `${setup.name} ${setup.car} ${setup.trackName} ${setup.circuitName} ${setup.classTag}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}

/** What Filter narrows the list by: the track, the category, the conditions and the style. */
export const SETUP_FILTERS: ReadonlyArray<FilterProperty<SetupItem>> = [
  { id: 'track', label: 'Track', valuesOf: (setup) => [setup.trackName] },
  { id: 'category', label: 'Category', valuesOf: (setup) => [setup.category ?? 'Not sorted'] },
  { id: 'conditions', label: 'Conditions', valuesOf: (setup) => (setup.conditions ? [setup.conditions] : []) },
  { id: 'style', label: 'Style', valuesOf: (setup) => (setup.style ? [setup.style] : []) },
]

/** One variant pill in a track's row: its setup and what the pill says. */
export type SetupPill = { setup: SetupItem; label: string }

/** One track in a category: its variants as pills, Dry · Esport first. */
export type SetupTrackRow = { key: string; trackName: string; country: string | null; pills: SetupPill[] }

export type SetupGroupKey = SetupCategory | 'none'

/** A category's tracks: Race setups, Quali setups, or Not sorted. */
export type SetupGroup = { key: SetupGroupKey; title: string; count: number; rows: SetupTrackRow[] }

/** How the rows are ordered within a group (Display). */
export type SetupOrder = 'newest' | 'track'

/** A row's figures Display can show or hide. */
export type SetupColumn = 'laps' | 'best' | 'saved'

export type SetupsDisplay = { order: SetupOrder; shown: readonly SetupColumn[] }

export const SETUP_ORDERS: ReadonlyArray<{ id: SetupOrder; label: string }> = [
  { id: 'newest', label: 'Newest first' },
  { id: 'track', label: 'Track' },
]

export const SETUP_COLUMNS: ReadonlyArray<{ id: SetupColumn; label: string }> = [
  { id: 'laps', label: 'Laps' },
  { id: 'best', label: 'Best lap' },
  { id: 'saved', label: 'Saved' },
]

export const SPRINT_SETUPS_DISPLAY: SetupsDisplay = { order: 'newest', shown: ['laps', 'best', 'saved'] }

const GROUPS: ReadonlyArray<{ key: SetupGroupKey; title: string }> = [
  { key: 'Race', title: 'Race setups' },
  { key: 'Quali', title: 'Quali setups' },
  { key: 'none', title: 'Not sorted' },
]

const variantRank = (setup: SetupItem): number => {
  const index = VARIANTS.findIndex((variant) => variant.conditions === setup.conditions && variant.style === setup.style)
  return index < 0 ? VARIANTS.length : index
}

/**
 * A row's pills: each says its variant ("Dry · Esport"), or the setup's name when it has none. Two
 * that would say the same tell themselves apart by the name's version ("Dry · Esport v3"), else
 * the name.
 */
function rowPills(setups: readonly SetupItem[]): SetupPill[] {
  const sorted = [...setups].sort((a, b) => variantRank(a) - variantRank(b) || newer(a, b))
  const base = sorted.map((setup) => variantText(setup) ?? setup.name)
  return sorted.map((setup, index) => {
    const label = base[index]
    if (base.filter((other) => other === label).length < 2) return { setup, label }
    return { setup, label: setup.version ? `${label} v${setup.version}` : variantText(setup) ? `${label} · ${setup.name}` : label }
  })
}

/**
 * One car's setups as the list shows them: Race, then Quali, then those with no category under Not
 * sorted, each a row per track (Silverstone National apart from Silverstone, as the game files
 * them) with its variants as pills. Rows newest first or by track name; empty groups are left out.
 */
export function groupSetups(setups: readonly SetupItem[], order: SetupOrder): SetupGroup[] {
  return GROUPS.flatMap(({ key, title }) => {
    const inGroup = setups.filter((setup) => (setup.category ?? 'none') === key)
    if (inGroup.length === 0) return []
    const byTrack = new Map<string, SetupItem[]>()
    for (const setup of inGroup) byTrack.set(setup.trackName, [...(byTrack.get(setup.trackName) ?? []), setup])
    const rows = [...byTrack].map(([trackName, onTrack]): SetupTrackRow & { newest: string } => ({
      key: `${key}\u0000${trackName}`,
      trackName,
      country: onTrack[0]?.country ?? null,
      pills: rowPills(onTrack),
      newest: onTrack.reduce((latest, setup) => (setup.savedAt > latest ? setup.savedAt : latest), ''),
    }))
    rows.sort((a, b) => (order === 'track' ? a.trackName.localeCompare(b.trackName) : b.newest.localeCompare(a.newest) || a.trackName.localeCompare(b.trackName)))
    return [{ key, title, count: inGroup.length, rows: rows.map(({ newest: _newest, ...row }) => row) }]
  })
}

/** The variants a row's track has no setup for yet, which + offers. */
export const missingVariants = (row: SetupTrackRow): Variant[] =>
  VARIANTS.filter((variant) => !row.pills.some((pill) => pill.setup.conditions === variant.conditions && pill.setup.style === variant.style))

/** How the picked setup drove against one other variant of its track: its laps and the gap of the two bests. */
export type VariantAgainst = { setup: SetupItem; label: string; laps: number; bestGap: string | null }

/** The other variants of `setup`'s row, each with its laps and how far the picked one's best is off its best ("−0.290 s"). */
export function againstVariants(row: SetupTrackRow, setup: SetupItem, driven: ReadonlyMap<string, SetupLaps>): VariantAgainst[] {
  const best = driven.get(setup.id)?.bestLapSeconds ?? null
  return row.pills
    .filter((pill) => pill.setup.id !== setup.id)
    .map((pill) => {
      const other = driven.get(pill.setup.id)
      const otherBest = other?.bestLapSeconds ?? null
      return { setup: pill.setup, label: pill.label, laps: other?.laps ?? 0, bestGap: best !== null && otherBest !== null ? formatGap(best - otherBest) : null }
    })
}

/** "Race setup · Dry · Esport", over a setup's name in the property panels. */
export const setupOrigin = (setup: SetupItem): string => [setup.category ? `${setup.category} setup` : 'Setup', variantText(setup)].filter(Boolean).join(' · ')

/** "42 laps", "1 lap", or empty with none: a row's figure. */
export const lapsText = (laps: number): string => (laps === 0 ? '' : laps === 1 ? '1 lap' : `${laps} laps`)

/** "42 on 3 sessions". */
export const lapsLine = (laps: SetupLaps): string => (laps.laps === 0 ? 'None yet' : `${laps.laps} on ${laps.sessions === 1 ? '1 session' : `${laps.sessions} sessions`}`)

export const lapTime = formatLapSeconds

// ── The setup page ─────────────────────────────────────────────────────────────────────

/** What a stepper sets: one value, or an axle's two corners moved together. */
export type SetupCell = { readings: SetupReading[] }

/** A row of a section: an axle setting with its Front and Rear, or a setting of its own. */
export type SheetRow =
  | { kind: 'axle'; label: string; front: SetupCell | null; rear: SetupCell | null }
  | { kind: 'single'; label: string; cell: SetupCell }

/** A run of rows: the axle settings (Front, Rear) first, then a titled block per other part (Engine, Gearbox…). */
export type SheetBlock = { title: string | null; axle: boolean; rows: SheetRow[] }

export type SheetSection = { tab: SetupTab; title: string; blocks: SheetBlock[] }

const AXLE = /^(Front|Rear)(?: (left|right))?$/

/** The setup's values as the page runs them down one sheet: a section per tab, in the order the game wrote them. */
export function sheetSections(readings: readonly SetupReading[]): SheetSection[] {
  return TABS.flatMap((tab) => {
    const axle = new Map<string, { front: SetupReading[]; rear: SetupReading[] }>()
    const others = new Map<string, Map<string, SetupReading[]>>()
    for (const reading of readings) {
      if (reading.tab !== tab.id) continue
      const side = AXLE.exec(reading.group)
      if (side) {
        const row = axle.get(reading.label) ?? { front: [], rear: [] }
        ;(side[1] === 'Front' ? row.front : row.rear).push(reading)
        axle.set(reading.label, row)
      } else {
        const block = others.get(reading.group) ?? new Map<string, SetupReading[]>()
        block.set(reading.label, [...(block.get(reading.label) ?? []), reading])
        others.set(reading.group, block)
      }
    }
    const blocks: SheetBlock[] = []
    if (axle.size > 0) {
      blocks.push({
        title: null,
        axle: true,
        rows: [...axle].map(([label, { front, rear }]): SheetRow => ({
          kind: 'axle',
          label,
          front: front.length > 0 ? { readings: front } : null,
          rear: rear.length > 0 ? { readings: rear } : null,
        })),
      })
    }
    for (const [title, rows] of others) {
      blocks.push({ title, axle: false, rows: [...rows].map(([label, cell]): SheetRow => ({ kind: 'single', label, cell: { readings: cell } })) })
    }
    return blocks.length > 0 ? [{ tab: tab.id, title: tab.label, blocks }] : []
  })
}

/** The rows whose name (or block, or section) holds `query`; sections left with none drop out. */
export function findValues(sections: readonly SheetSection[], query: string): SheetSection[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...sections]
  const matches = (...texts: Array<string | null>) => {
    const haystack = texts.filter(Boolean).join(' ').toLowerCase()
    return words.every((word) => haystack.includes(word))
  }
  return sections.flatMap((section) => {
    const blocks = section.blocks.flatMap((block) => {
      const rows = block.rows.filter((row) => matches(section.title, block.title, row.label))
      return rows.length > 0 ? [{ ...block, rows }] : []
    })
    return blocks.length > 0 ? [{ ...section, blocks }] : []
  })
}

/**
 * How a step reads: as a setup for the car named it, else from the nearest step that has a name
 * ("P2 + 1", "P2 − 1"; the lower one on a tie) until the game names it; the bare step with none.
 */
export function stepName(known: readonly StepName[], step: number): string {
  const exact = known.find((name) => name.step === step)
  if (exact) return exact.display
  let nearest: StepName | null = null
  for (const name of known) {
    if (nearest === null || Math.abs(name.step - step) < Math.abs(nearest.step - step)) nearest = name
  }
  if (nearest === null) return String(step)
  const off = step - nearest.step
  return `${nearest.display} ${off > 0 ? '+' : '\u2212'} ${Math.abs(off)}`
}

/** The driver's changes: per setting (`readingKey`), the step it is set to now. */
export type SetupDraft = ReadonlyMap<string, number>

/** A stepper as the page shows it: the value, what it was before a change, and whether it can step. */
export type CellView = { display: string; was: string | null; changed: boolean; steppable: boolean }

const shown = (reading: SetupReading, draft: SetupDraft, known: SetupSheet['known']): string => {
  const step = draft.get(readingKey(reading))
  return step === undefined || step === reading.step ? reading.display : stepName(known.get(readingKey(reading)) ?? [], step)
}

const joined = (displays: string[]): string => [...new Set(displays)].join(' · ')

export function cellView(cell: SetupCell, draft: SetupDraft, known: SetupSheet['known']): CellView {
  const changed = cell.readings.some((reading) => {
    const step = draft.get(readingKey(reading))
    return step !== undefined && step !== reading.step
  })
  return {
    display: joined(cell.readings.map((reading) => shown(reading, draft, known))),
    was: changed ? joined(cell.readings.map((reading) => reading.display)) : null,
    changed,
    steppable: cell.readings.every((reading) => reading.step !== null),
  }
}

/**
 * The highest step a setting at `current` may go to: one past the highest step a setup for the car
 * was saved at (`known`), since Sprint cannot tell where the game's range ends; never below where it
 * is. The host refuses a save past it (SetupLibrary.HighestStep).
 */
export const highestStep = (current: number, known: readonly StepName[]): number =>
  Math.max((known.length > 0 ? Math.max(...known.map((name) => name.step)) : current) + 1, current)

/** Whether a stepper is at its top: a corner of it already at `highestStep`. */
export const atTop = (cell: SetupCell, draft: SetupDraft, known: SetupSheet['known']): boolean =>
  cell.readings.some((reading) => reading.step !== null && (draft.get(readingKey(reading)) ?? reading.step) >= highestStep(reading.step, known.get(readingKey(reading)) ?? []))

/**
 * The draft with `cell` moved `delta` steps (each corner alike, between 0 and `highestStep`); a
 * value back where it was leaves the draft.
 */
export function stepCell(draft: SetupDraft, cell: SetupCell, delta: number, known: SetupSheet['known']): SetupDraft {
  const next = new Map(draft)
  for (const reading of cell.readings) {
    if (reading.step === null) return draft
    const key = readingKey(reading)
    const step = Math.min(highestStep(reading.step, known.get(key) ?? []), Math.max(0, (draft.get(key) ?? reading.step) + delta))
    if (step === reading.step) next.delete(key)
    else next.set(key, step)
  }
  return next
}

const cellsOf = (sections: readonly SheetSection[]): Array<{ tab: SetupTab; cell: SetupCell }> =>
  sections.flatMap((section) =>
    section.blocks.flatMap((block) =>
      block.rows.flatMap((row) => (row.kind === 'single' ? [row.cell] : [row.front, row.rear].filter((cell): cell is SetupCell => cell !== null)).map((cell) => ({ tab: section.tab, cell }))),
    ),
  )

/** How many steppers the draft changed ("2 unsaved"), and which sections hold one (the index's dots). */
export function draftSummary(sections: readonly SheetSection[], draft: SetupDraft): { count: number; tabs: ReadonlySet<SetupTab> } {
  const changed = cellsOf(sections).filter(({ cell }) => cell.readings.some((reading) => draft.has(readingKey(reading))))
  return { count: changed.length, tabs: new Set(changed.map(({ tab }) => tab)) }
}

/**
 * The version a draft is made on, which a save names as `basedOn`: the one shown when its first
 * change is made, kept while it has changes, even when the sheet is fetched again after the game saved.
 */
export const draftBase = (draft: SetupDraft, base: string | null, shown: string): string => (draft.size > 0 && base !== null ? base : shown)

/** What the page says of a stale draft, as the host says when it refuses its save (SetupLibrary.SavedSince). */
export const SAVED_SINCE = 'The game saved this setup since you changed it here. Discard your changes to see its values.'

/** Whether the game saved the setup since the draft was started: the draft is on a version the file no longer holds. */
export const draftStale = (draft: SetupDraft, base: string | null, shown: string): boolean => draft.size > 0 && base !== null && base !== shown

/** The draft as the values to write: each changed setting with its step and how it reads, for the file. */
export const draftValues = (readings: readonly SetupReading[], draft: SetupDraft, known: SetupSheet['known']): Array<{ section: string; key: string; step: number; display: string }> =>
  readings.flatMap((reading) => {
    const step = draft.get(readingKey(reading))
    return step === undefined || step === reading.step ? [] : [{ section: reading.section, key: reading.key, step, display: stepName(known.get(readingKey(reading)) ?? [], step) }]
  })

export const buildSaveSetup = (setupId: string, basedOn: string, values: ReturnType<typeof draftValues>): SprintCommand => ({ type: 'setups.save', setupId, basedOn, values })

/** "Ride height front 52 mm → 50 mm" — a change's setting with its side, as a version lists it. */
export const changeText = (change: SetupChange): string => {
  const side = AXLE.test(change.group) ? ` ${change.group.toLowerCase()}` : ''
  return `${change.label}${side} ${change.from} → ${change.to}`
}

/** What a version changed: "Rear wing P7 → P6, Camber front left … and 3 more", "First save", "No values changed". */
export function versionLine(version: SetupVersion): string {
  if (version.changeCount === null) return 'First save'
  if (version.changeCount === 0) return 'No values changed'
  const listed = version.changes.map(changeText).join(', ')
  const more = version.changeCount - version.changes.length
  return more > 0 ? `${listed} and ${more} more` : listed
}

/** The draft as the versions list's first entry says it: an axle's corners changed alike read as one change. */
export function draftLine(readings: readonly SetupReading[], draft: SetupDraft, known: SetupSheet['known']): string {
  const changes = new Map<string, SetupChange>()
  for (const reading of readings) {
    const step = draft.get(readingKey(reading))
    if (step === undefined || step === reading.step) continue
    const change = { label: reading.label, group: reading.group.replace(/ (left|right)$/, ''), from: reading.display, to: stepName(known.get(readingKey(reading)) ?? [], step) }
    changes.set(`${change.label}\u0000${change.group}\u0000${change.from}\u0000${change.to}`, change)
  }
  const all = [...changes.values()]
  return versionLine({ id: 'draft', savedAt: '', isCurrent: false, bySprint: true, changes: all.slice(0, 3), changeCount: all.length })
}

// ── Analysis: a run's setup ────────────────────────────────────────────────────────────

/** One row of a block: an axle's two sides fold into one, `sides` set when they differ. */
export type SetupRow = { label: string; display: string; sides: [string, string] | null; steps: Array<number | null> }

export type SetupBlock = { title: string; rows: SetupRow[] }

const CORNER = /^(.+) (left|right)$/

/**
 * A tab's values in blocks ("Front", "Rear", "Gearbox"…), in the order the game wrote them. A
 * corner's value joins its axle ("Front left" + "Front right" → "Front"): one value when both
 * sides match, both ("left · right") when they don't.
 */
export function sheetBlocks(readings: readonly SetupReading[], tab: SetupTab): SetupBlock[] {
  const blocks = new Map<string, Map<string, { left: SetupReading | null; right: SetupReading | null; only: SetupReading | null }>>()
  for (const reading of readings) {
    if (reading.tab !== tab) continue
    const corner = CORNER.exec(reading.group)
    const title = corner ? corner[1] : reading.group
    const rows = blocks.get(title) ?? new Map()
    blocks.set(title, rows)
    const row = rows.get(reading.label) ?? { left: null, right: null, only: null }
    if (corner?.[2] === 'left') row.left = reading
    else if (corner?.[2] === 'right') row.right = reading
    else row.only = reading
    rows.set(reading.label, row)
  }

  return [...blocks].map(([title, rows]) => ({
    title,
    rows: [...rows].map(([label, { left, right, only }]): SetupRow => {
      if (only || !left || !right) {
        const reading = only ?? left ?? right
        return { label, display: reading?.display ?? '', sides: null, steps: [reading?.step ?? null] }
      }
      const same = left.display === right.display
      return {
        label,
        display: same ? left.display : `${left.display} · ${right.display}`,
        sides: same ? null : [left.display, right.display],
        steps: [left.step, right.step],
      }
    }),
  }))
}

/** Two values differ when the game's steps do; without steps, when their words do. */
const rowsDiffer = (a: SetupRow | undefined, b: SetupRow | undefined): boolean => {
  if (!a || !b) return true
  const stepped = a.steps.every((step) => step !== null) && b.steps.every((step) => step !== null)
  return stepped ? a.steps.join() !== b.steps.join() : a.display !== b.display
}

/** One setting that differs between several setups: each one's value, null where that setup has no such setting. */
export type DifferenceRow = { label: string; values: Array<string | null> }

/** The differing settings of one block, titled by tab and block: "Suspension · Rear". */
export type DifferenceBlock = { title: string; rows: DifferenceRow[] }

/**
 * Only what differs between several setups (Compare runs: one per run), tab by tab. A setting
 * differs when any setup holds it differently from the first; a setup that is null (a run with no
 * setup put on it) has no say. Empty with fewer than two setups.
 */
export function setupDifferences(setups: ReadonlyArray<readonly SetupReading[] | null>): DifferenceBlock[] {
  const known = setups.filter((readings): readings is readonly SetupReading[] => readings !== null)
  if (known.length < 2) return []
  return TABS.flatMap((tab) => {
    const sheets = setups.map((readings) => (readings ? sheetBlocks(readings, tab.id) : null))
    const titles = [...new Set(sheets.flatMap((blocks) => (blocks ?? []).map((block) => block.title)))]
    return titles
      .map((title): DifferenceBlock => {
        const rowsOf = sheets.map((blocks) => (blocks ? (blocks.find((block) => block.title === title)?.rows ?? []) : null))
        const labels = [...new Set(rowsOf.flatMap((rows) => (rows ?? []).map((row) => row.label)))]
        const rows = labels.flatMap((label) => {
          const cells = rowsOf.map((rows) => (rows ? (rows.find((row) => row.label === label) ?? null) : undefined))
          const present = cells.filter((cell): cell is SetupRow | null => cell !== undefined)
          const differs = present.some((cell) => rowsDiffer(cell ?? undefined, present[0] ?? undefined))
          return differs ? [{ label, values: cells.map((cell) => cell?.display ?? null) }] : []
        })
        return { title: `${tab.label} · ${title}`, rows }
      })
      .filter((block) => block.rows.length > 0)
  })
}

const squash = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Whether a setup is for `car`. The game names the driven car with more than the model (a team,
 * a number), so either name containing the other counts. Only ever used to order a list.
 */
export function sameCar(setupCar: string, car: string | null): boolean {
  if (car === null) return false
  const a = squash(setupCar)
  const b = squash(car)
  return a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a))
}

/**
 * The setups a session can have been driven with: for its car (as laps are filed, "LMP2 ELMS") at
 * its circuit, whatever the layout.
 */
export const setupsForSession = (setups: readonly SetupItem[], carModel: string, circuitId: string): SetupItem[] =>
  setups.filter((setup) => setup.carName.toLowerCase() === carModel.toLowerCase() && setup.circuitId === circuitId)

/** Setups matching every word of `query` in their name, car or track: `car`'s first, then newest first; at most `limit`. */
export function searchSetups(setups: readonly SetupItem[], query: string, car: string | null, limit = 100): SetupItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return setups
    .filter((setup) => words.every((word) => `${setup.name} ${setup.car} ${setup.trackName}`.toLowerCase().includes(word)))
    .sort((x, y) => Number(sameCar(y.car, car)) - Number(sameCar(x.car, car)) || y.savedAt.localeCompare(x.savedAt))
    .slice(0, limit)
}

// ── Words ──────────────────────────────────────────────────────────────────────────────

const DAY = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const DAY_TIME = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

/** "Oct 30". */
export const shortDate = (iso: string): string => DAY.format(new Date(iso))

/** "Oct 30, 19:12". */
export const dateTime = (iso: string): string => DAY_TIME.format(new Date(iso))
