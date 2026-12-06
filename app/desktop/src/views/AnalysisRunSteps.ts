import type { RunSetup } from './AnalysisDomain'
import { CAR_SETTINGS, formatSettingValue, settingValue } from './AnalysisLapMarks'
import { setupDifferences, type SetupReading } from './SetupsDomain'

/**
 * What changed on the car from one run to the next, the Runs card's run sheet. Two sources, as
 * far as Sprint can see them: the setup file each run left the garage on (another file, or a newer
 * save of the same one), and the in-car settings the car itself reported out of the garage — the
 * only trace of a setup changed in the garage and not saved. Pure: runs in, steps out.
 */

/** One setting that changed, as the driver reads it: "ARB rear 4 → 3". */
export type RunChange = { label: string; from: string; to: string }

export type RunStep =
  /** The session's first run: where it started. */
  | { kind: 'first' }
  /** Another file, or a newer save of the same one, with what it changed. */
  | { kind: 'saved'; changes: RunChange[] }
  /** The same file (or none known), but the car reported other settings: changed in the garage, not saved. */
  | { kind: 'car'; changes: RunChange[] }
  /** Nothing Sprint can see changed. */
  | { kind: 'same' }
  /** Too little known of one of the two runs to say. */
  | { kind: 'unknown' }

/** What Sprint knows of one run's car: its setup (picked or guessed), that version's values once read, its settings out of the garage. */
export type RunSide = {
  setup: RunSetup | null
  readings: readonly SetupReading[] | null
  settings: Readonly<Record<string, number>> | null
}

/**
 * The setup-file key each in-car setting is saved under (LMU's .svm). Where both runs report a
 * setting, the car's value speaks for it and the file's row is left out, so a change made in the
 * garage and saved later is not told twice.
 */
const FILE_KEYS: Readonly<Record<string, string>> = {
  arbFront: 'FrontAntiSwaySetting',
  arbRear: 'RearAntiSwaySetting',
  brakeBiasRear: 'RearBrakeSetting',
  migration: 'BrakeMigrationSetting',
  tc: 'TractionControlMapSetting',
  abs: 'AntilockBrakeSystemMapSetting',
}

/** How `run` differs from `before` (null for the session's first run). */
export function runStep(before: RunSide | null, run: RunSide): RunStep {
  if (before === null) return { kind: 'first' }

  const carSpeaksFor = new Set<string>()
  const fromCar: RunChange[] = []
  for (const setting of CAR_SETTINGS) {
    const was = before.settings?.[setting.channel]
    const now = run.settings?.[setting.channel]
    if (was === undefined || now === undefined) continue
    const key = FILE_KEYS[setting.channel]
    if (key) carSpeaksFor.add(key)
    const from = formatSettingValue(setting.channel, settingValue(setting.channel, was), before.settings?.motorMapMax ?? null)
    const to = formatSettingValue(setting.channel, settingValue(setting.channel, now), run.settings?.motorMapMax ?? null)
    if (from !== to) fromCar.push({ label: setting.name, from, to })
  }

  const otherSetup = before.setup !== null && run.setup !== null && (before.setup.setupId !== run.setup.setupId || before.setup.snapshotId !== run.setup.snapshotId)
  if (otherSetup) {
    const fromFile = before.readings && run.readings ? fileChanges(before.readings, run.readings, carSpeaksFor) : []
    return { kind: 'saved', changes: [...fromFile, ...fromCar] }
  }
  if (fromCar.length > 0) return { kind: 'car', changes: fromCar }
  const sameSetup = before.setup !== null && run.setup !== null
  return sameSetup || (before.settings !== null && run.settings !== null) ? { kind: 'same' } : { kind: 'unknown' }
}

/**
 * The file rows that differ, but those the car speaks for: "Rear ride height 62 mm → 60 mm". An
 * axle's block ("Suspension · Rear") says which end; any other block's name ("Fuel and energy")
 * would only crowd the label.
 */
function fileChanges(before: readonly SetupReading[], run: readonly SetupReading[], carSpeaksFor: ReadonlySet<string>): RunChange[] {
  const kept = (readings: readonly SetupReading[]) => readings.filter((reading) => !carSpeaksFor.has(reading.key))
  return setupDifferences([kept(before), kept(run)]).flatMap((block) => {
    const axle = /· (Front|Rear)$/.exec(block.title)?.[1]
    return block.rows.map((row) => ({ label: axle ? `${axle} ${lowerFirst(row.label)}` : row.label, from: row.values[0] ?? '—', to: row.values[1] ?? '—' }))
  })
}

/** "Ride height" → "ride height", but "ARB" stays. */
const lowerFirst = (text: string): string => (/^[A-Z][A-Z]/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1))
