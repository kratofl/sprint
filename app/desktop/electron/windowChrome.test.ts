import assert from 'node:assert/strict'
import test from 'node:test'
import { windowChrome } from './windowChrome'

test('every OS paints the solid brand background, caption buttons on the strip or toolbar colour in the label colour', () => {
  assert.deepEqual(windowChrome(false), { background: '#fafafa', caption: { strip: '#fafafa', toolbar: '#ffffff' }, symbol: '#181819' })
  assert.deepEqual(windowChrome(true), { background: '#09090a', caption: { strip: '#09090a', toolbar: '#121213' }, symbol: '#ededee' })
})
