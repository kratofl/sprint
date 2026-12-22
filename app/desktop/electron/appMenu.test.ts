import assert from 'node:assert/strict'
import test from 'node:test'
import { macMenuTemplate, readWindowAction } from './appMenu'

test('the macOS menu bar keeps only the standard menus; dev builds add the Developer menu', () => {
  const packaged = macMenuTemplate({ packaged: true, onOpenDebug: () => {} })
  assert.deepEqual(packaged.map((menu) => menu.role ?? menu.label), ['appMenu', 'fileMenu', 'editMenu', 'windowMenu'])
  const dev = macMenuTemplate({ packaged: false, onOpenDebug: () => {} })
  assert.deepEqual(dev.map((menu) => menu.role ?? menu.label), ['appMenu', 'fileMenu', 'editMenu', 'windowMenu', 'Developer'])
})

test('only the known window actions get through', () => {
  assert.equal(readWindowAction('paste'), 'paste')
  assert.equal(readWindowAction('zoomIn'), 'zoomIn')
  assert.equal(readWindowAction('reload'), null)
  assert.equal(readWindowAction(1), null)
})
