import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EMPTY_HUD_STATE, buildHudRange, buildToggleReading, compareHudOf, formatRange, hudStateOf } from './HudDomain'

test('a reading turned on takes its place in the column, not the end of it', () => {
  const readings = { panelIds: ['throttle', 'speed'], showDelta: true }

  assert.deepEqual(buildToggleReading(readings, 'brake'), { type: 'compare.readings', panelIds: ['throttle', 'brake', 'speed'], showDelta: true })
  assert.deepEqual(buildToggleReading(readings, 'throttle'), { type: 'compare.readings', panelIds: ['speed'], showDelta: true })
  assert.deepEqual(buildToggleReading(readings, 'delta'), { type: 'compare.readings', panelIds: ['throttle', 'speed'], showDelta: false })
})

test('the HUD range reads as metres or kilometres and goes out as compare.range', () => {
  assert.deepEqual([formatRange(600), formatRange(1000), formatRange(1500)], ['600 m', '1 km', '1.5 km'])
  assert.deepEqual(buildHudRange(100, 800), { type: 'compare.range', metersBehind: 100, metersAhead: 800 })
})

test('the HUD state keeps the host’s range and target, and falls back to its defaults', () => {
  const hud = hudStateOf({ target: { sessionId: 's1', lapNumber: 4, label: 'Lap 4', lapTimeSeconds: 125.3 }, hudOpen: true, metersAhead: 800, metersBehind: -1 })

  assert.deepEqual(hud.target, { sessionId: 's1', lapNumber: 4, label: 'Lap 4', lapTimeSeconds: 125.3 })
  assert.equal(hud.metersAhead, 800)
  assert.equal(hud.metersBehind, EMPTY_HUD_STATE.metersBehind)
  assert.deepEqual(compareHudOf(hud), { open: true, arranging: false, target: true })
  assert.deepEqual(hudStateOf(null), EMPTY_HUD_STATE)
})
