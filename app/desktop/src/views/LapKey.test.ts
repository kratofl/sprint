import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LapChannelTrace } from './AnalysisDomain'
import { timeGained } from './LapKey'

// A lap at 11 points; elapsed time from `seconds` at each point.
const trace = (seconds: number[] | null): LapChannelTrace => ({
  version: 2,
  positionStep: 0.1,
  trackLengthMeters: 7000,
  channels: seconds ? { speedKph: [250, 250, 200, 100, 200, 250, 250, 150, 250, 250, 250], elapsedSeconds: seconds } : { speedKph: [250] },
  car: null,
})

test('time gained is how far ahead the lap is at each point, and needs elapsed time on both laps', () => {
  const quick = trace([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  const slow = trace([0, 1, 2, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5])

  const gained = timeGained(quick, slow, 11)
  assert.ok(gained)
  assert.equal(gained[0].y, 0)
  assert.equal(Math.round(gained[10].y * 1000) / 1000, 0.5)
  assert.equal(timeGained(quick, trace(null)), null)
})
