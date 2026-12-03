import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeBuild, markFor } from './build'

test('a dev run is a development build whatever version the host reports', () => {
  assert.deepEqual(describeBuild(true, 'feat/x', '0.1.0'), { kind: 'development', branch: 'feat/x' })
})

test('a packaged version with a suffix is a pre-release, a plain one is stable', () => {
  assert.deepEqual(describeBuild(false, null, '0.2.1-alpha.1'), { kind: 'pre-release', version: '0.2.1-alpha.1' })
  assert.deepEqual(describeBuild(false, null, '1.0.0'), { kind: 'stable', version: '1.0.0' })
})

test('a packaged build shows nothing until its version is known', () => {
  assert.equal(describeBuild(false, null, null), null)
})

test("the mark is the build's own until Settings picks another", () => {
  assert.equal(markFor({ kind: 'development', branch: null }, null), 'dev')
  assert.equal(markFor({ kind: 'pre-release', version: '2.0.0-beta.1' }, null), 'beta')
  assert.equal(markFor(null, null), 'stable')
  assert.equal(markFor({ kind: 'development', branch: null }, 'Stable'), 'stable')
  assert.equal(markFor({ kind: 'stable', version: '2.0.0' }, 'Dev'), 'dev')
})
