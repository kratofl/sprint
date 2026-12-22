import assert from 'node:assert/strict'
import { test } from 'node:test'
import { primaryNav } from './nav'

test('each rail group is one run of pages, so the space before it shows once', () => {
  const runs = primaryNav.map((item) => item.group).filter((group, index, all) => group !== all[index - 1])
  assert.deepEqual(runs, [...new Set(runs)])
})

test('the rail fits the Alt+1..8 keys', () => {
  assert.ok(primaryNav.length <= 8)
})

test('every area has its own letter after G', () => {
  const keys = primaryNav.map((item) => item.goKey)
  assert.ok(keys.every((key) => /^[a-z]$/.test(key)))
  assert.equal(new Set(keys).size, keys.length)
})
