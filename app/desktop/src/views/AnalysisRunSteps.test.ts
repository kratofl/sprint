import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runStep, type RunSide } from './AnalysisRunSteps'
import type { SetupReading } from './SetupsDomain'

const reading = (key: string, group: string, label: string, display: string, step: number, tab: SetupReading['tab'] = 'Suspension'): SetupReading => ({
  section: 'SUSPENSION',
  key,
  tab,
  group,
  label,
  display,
  step,
})

// Imola on one Bealien file: v1 as it came; v2 saved after rear ARB 4 → 3 and the ride height.
const v1 = [reading('RearAntiSwaySetting', 'Rear', 'Anti-roll bar', '4', 4), reading('RideHeightSetting', 'Rear left', 'Ride height', '62 mm', 6), reading('RideHeightSetting', 'Rear right', 'Ride height', '62 mm', 6)]
const v2 = [reading('RearAntiSwaySetting', 'Rear', 'Anti-roll bar', '3', 3), reading('RideHeightSetting', 'Rear left', 'Ride height', '60 mm', 4), reading('RideHeightSetting', 'Rear right', 'Ride height', '60 mm', 4)]
const file = (version: string) => ({ setupId: 'ba-imola', snapshotId: version, name: 'bA Imola Race' })

const side = (version: string | null, readings: SetupReading[] | null, settings: Record<string, number> | null): RunSide => ({ setup: version ? file(version) : null, readings, settings })

test('a change made in the garage and not saved shows from the car', () => {
  const run1 = side('v1', v1, { arbRear: 4, brakeBiasRear: 0.46 })
  const run2 = side('v1', v1, { arbRear: 3, brakeBiasRear: 0.466 })

  assert.deepEqual(runStep(null, run1), { kind: 'first' })
  assert.deepEqual(runStep(run1, run2), {
    kind: 'car',
    changes: [
      { label: 'Brake bias', from: '54.0 %', to: '53.4 %' },
      { label: 'ARB rear', from: '4', to: '3' },
    ],
  })
})

test('saving it afterwards tells only what the save changed, not the garage change again', () => {
  const run2 = side('v1', v1, { arbRear: 3 })
  const run3 = side('v2', v2, { arbRear: 3 })

  assert.deepEqual(runStep(run2, run3), { kind: 'saved', changes: [{ label: 'Rear ride height', from: '62 mm', to: '60 mm' }] })
  // Without the car's word for it, the file's own row tells the ARB.
  assert.deepEqual(runStep(side('v1', v1, null), side('v2', v2, null)), {
    kind: 'saved',
    changes: [
      { label: 'Rear anti-roll bar', from: '4', to: '3' },
      { label: 'Rear ride height', from: '62 mm', to: '60 mm' },
    ],
  })
})

test('the same file and the same settings changed nothing; knowing neither says nothing', () => {
  assert.deepEqual(runStep(side('v1', v1, { arbRear: 3 }), side('v1', v1, { arbRear: 3 })), { kind: 'same' })
  assert.deepEqual(runStep(side(null, null, null), side('v1', v1, null)), { kind: 'unknown' })
  // A newer save whose values have not been read yet still says it was saved.
  assert.deepEqual(runStep(side('v1', null, null), side('v2', null, null)), { kind: 'saved', changes: [] })
})
