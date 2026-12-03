import assert from 'node:assert/strict'
import test from 'node:test'
import { iconFile, readLogo } from './appLogo'

test('the logo is the build\'s own until the settings name another', () => {
  assert.equal(readLogo(null), null)
  assert.equal(readLogo({ settings: {} }), null)
  assert.equal(readLogo({ settings: { logo: 'Beta' } }), 'Beta')
  assert.equal(readLogo({ settings: { logo: 'beta' } }), null)
  assert.equal(readLogo({ settings: { logo: 'Build' } }), null)
})

test('the window icon follows the picked logo, else the build', () => {
  assert.equal(iconFile(null, 'beta'), 'icon-beta.png')
  assert.equal(iconFile(null, 'stable'), 'icon.png')
  assert.equal(iconFile('Dev', 'stable'), 'icon-dev.png')
  assert.equal(iconFile('Stable', 'dev'), 'icon.png')
})
