import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stepKey, toggleFold } from './pageList'

test('↓ and ↑ move one row and stop at the ends', () => {
  const keys = ['a', 'b', 'c']
  assert.equal(stepKey(keys, 'a', 1), 'b')
  assert.equal(stepKey(keys, 'b', -1), 'a')
  assert.equal(stepKey(keys, 'c', 1), 'c')
  assert.equal(stepKey(keys, 'a', -1), 'a')
})

test('with nothing picked, or the pick folded away, ↓ starts at the top and ↑ at the bottom', () => {
  assert.equal(stepKey(['a', 'b', 'c'], null, 1), 'a')
  assert.equal(stepKey(['a', 'b', 'c'], 'gone', -1), 'c')
  assert.equal(stepKey([], null, 1), null)
})

test('T folds an open group and opens a folded one', () => {
  const once = toggleFold(new Set(), 'Done')
  assert.deepEqual([...once], ['Done'])
  assert.deepEqual([...toggleFold(once, 'Done')], [])
})
