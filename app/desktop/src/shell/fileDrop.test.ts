import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sortDrop } from './fileDrop'

const files = (...names: string[]) => names.map((name) => ({ name }))

test('a drop takes setups and zips together, leaving out what is neither', () => {
  assert.deepEqual(sortDrop(files('Spa.SVM', 'shop.zip', 'readme.txt')), { kind: 'setups', files: files('Spa.SVM', 'shop.zip') })
})

test('a drop takes one lap file', () => {
  for (const name of ['ada.sprintlap', 'telemetry-L5.csv']) assert.deepEqual(sortDrop(files(name)), { kind: 'lap', file: { name } })
})

test('a drop is refused with several laps, setups and a lap at once, or nothing Sprint knows', () => {
  for (const dropped of [files('a.sprintlap', 'b.sprintlap'), files('a.svm', 'b.sprintlap'), files('photo.png', 'a folder')]) {
    assert.equal(sortDrop(dropped).kind, 'refused')
  }
})
