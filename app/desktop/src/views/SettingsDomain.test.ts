import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchesQuery } from './SettingsDomain'

const units = 'Units Dashes show km/h, °C, kPa and litres metric imperial'

test('the settings search finds a row by any of its words, in any case', () => {
  assert.ok(matchesQuery(units, 'uni'))
  assert.ok(matchesQuery(units, 'KPA'))
  assert.ok(matchesQuery(units, 'imperial'))
})

test('every word of the search has to match', () => {
  assert.ok(matchesQuery(units, 'metric  litres'))
  assert.ok(!matchesQuery(units, 'metric storage'))
})

test('an empty search matches everything', () => {
  assert.ok(matchesQuery(units, '   '))
})
