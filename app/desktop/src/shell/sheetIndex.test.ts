import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sectionInView } from './sheetIndex'

const sections = [
  { id: 'driver', top: -300 },
  { id: 'general', top: 40 },
  { id: 'colours', top: 260 },
]

test('the section in view is the last whose heading reached the top', () => {
  assert.equal(sectionInView(sections, false), 'general')
})

test('before any heading reaches the top the first section is in view', () => {
  assert.equal(sectionInView([{ id: 'driver', top: 120 }, { id: 'general', top: 400 }], false), 'driver')
})

test('at the foot of the sheet the last section is in view, however short', () => {
  assert.equal(sectionInView(sections, true), 'colours')
})

test('a sheet with nothing shown has no section in view', () => {
  assert.equal(sectionInView([], false), undefined)
})
