import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchShortcut, sameShortcut, shortcutAria, shortcutLabel, targetKeeps, type ShellShortcut, type ShortcutKey } from './shortcuts'

const key = (overrides: Partial<ShortcutKey>): ShortcutKey => ({
  key: '',
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
})

test('windows: Ctrl+K opens the palette, Alt+1..8 (digit row or numpad) navigate, Alt+Left goes back', () => {
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: 'k', code: 'KeyK' })), { kind: 'palette' })
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: 'K', code: 'KeyK' })), { kind: 'palette' })
  assert.deepEqual(matchShortcut('windows', key({ altKey: true, key: '1', code: 'Digit1' })), { kind: 'navigate', index: 0 })
  assert.deepEqual(matchShortcut('windows', key({ altKey: true, key: '8', code: 'Numpad8' })), { kind: 'navigate', index: 7 })
  assert.deepEqual(matchShortcut('windows', key({ altKey: true, key: 'ArrowLeft', code: 'ArrowLeft' })), { kind: 'back', key: 'arrow' })
})

test('windows: the menu bindings — Ctrl+H, Ctrl+, and Ctrl+/; F11 full screen, F10 the menu strip; Ctrl+B is no longer the shell\'s', () => {
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, key: 'b', code: 'KeyB' })), null)
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: 'h', code: 'KeyH' })), { kind: 'hud' })
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: ',', code: 'Comma' })), { kind: 'settings' })
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: '/', code: 'Slash' })), { kind: 'shortcuts' })
  assert.deepEqual(matchShortcut('windows', key({ key: 'F11', code: 'F11' })), { kind: 'fullScreen' })
  assert.deepEqual(matchShortcut('windows', key({ key: 'F10', code: 'F10' })), { kind: 'menuBar' })
  // Shift+F10 is the context-menu key, not the strip.
  assert.equal(matchShortcut('windows', key({ shiftKey: true, key: 'F10', code: 'F10' })), null)
})

test('mac: ⌘, and ⌘/ as on Windows, ⌃⌘F full screen, F10 the menu strip; ⌘H stays the system Hide', () => {
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: ',', code: 'Comma' })), { kind: 'settings' })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, ctrlKey: true, key: 'f', code: 'KeyF' })), { kind: 'fullScreen' })
  assert.equal(matchShortcut('mac', key({ metaKey: true, key: 'h', code: 'KeyH' })), null)
  assert.deepEqual(matchShortcut('mac', key({ key: 'F10', code: 'F10' })), { kind: 'menuBar' })
})

test('Ctrl+/ and ⌘/ work where `/` is Shift+7 (German and other layouts)', () => {
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, shiftKey: true, key: '/', code: 'Digit7' })), { kind: 'shortcuts' })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: '/', code: 'Slash' })), { kind: 'shortcuts' })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, shiftKey: true, key: '/', code: 'Digit7' })), { kind: 'shortcuts' })
})

test('a matched key finds its command by kind, and a page key by its place', () => {
  assert.equal(sameShortcut({ kind: 'navigate', index: 2 }, { kind: 'navigate', index: 2 }), true)
  assert.equal(sameShortcut({ kind: 'navigate', index: 2 }, { kind: 'navigate', index: 3 }), false)
  assert.equal(sameShortcut({ kind: 'zoom', step: 'in' }, { kind: 'hud' }), false)
  assert.equal(sameShortcut(null, { kind: 'palette' }), false)
})

test('mac: ⌘K opens the palette, ⌘1..8 (digit row or numpad) navigate, ⌘[ goes back', () => {
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: 'k', code: 'KeyK' })), { kind: 'palette' })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: '1', code: 'Digit1' })), { kind: 'navigate', index: 0 })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: '8', code: 'Numpad8' })), { kind: 'navigate', index: 7 })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: '[', code: 'BracketLeft' })), { kind: 'back', key: 'arrow' })
})

test('mac ignores the Windows bindings: Ctrl+K stays a text-field key, Option+digit types a character', () => {
  assert.equal(matchShortcut('mac', key({ ctrlKey: true, key: 'k', code: 'KeyK' })), null)
  assert.equal(matchShortcut('mac', key({ altKey: true, key: '¡', code: 'Digit1' })), null)
  assert.equal(matchShortcut('mac', key({ altKey: true, key: 'ArrowLeft', code: 'ArrowLeft' })), null)
})

test('windows ignores ⌘-style bindings and shifted variants', () => {
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, key: '1', code: 'Digit1' })), null)
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, key: '[', code: 'BracketLeft' })), null)
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, shiftKey: true, key: 'K', code: 'KeyK' })), null)
  assert.equal(matchShortcut('mac', key({ metaKey: true, shiftKey: true, key: '1', code: 'Digit1' })), null)
})

test('labels use each platform\'s own notation', () => {
  assert.equal(shortcutLabel('windows', { kind: 'palette' }), 'Ctrl+K')
  assert.equal(shortcutLabel('windows', { kind: 'navigate', index: 2 }), 'Alt+3')
  assert.equal(shortcutLabel('windows', { kind: 'back', key: 'arrow' }), 'Alt+←')
  assert.equal(shortcutLabel('windows', { kind: 'zoom', step: 'out' }), 'Ctrl+−')
  assert.equal(shortcutLabel('mac', { kind: 'fullScreen' }), '⌃⌘F')
  assert.equal(shortcutLabel('mac', { kind: 'palette' }), '⌘K')
  assert.equal(shortcutLabel('mac', { kind: 'navigate', index: 2 }), '⌘3')
  assert.equal(shortcutLabel('mac', { kind: 'back', key: 'arrow' }), '⌘[')
})

test('aria-keyshortcuts values name the modifier keys the way ARIA spells them', () => {
  assert.equal(shortcutAria('windows', { kind: 'palette' }), 'Control+K')
  assert.equal(shortcutAria('windows', { kind: 'back', key: 'arrow' }), 'Alt+ArrowLeft')
  assert.equal(shortcutAria('mac', { kind: 'palette' }), 'Meta+K')
  assert.equal(shortcutAria('mac', { kind: 'back', key: 'arrow' }), 'Meta+[')
})

test('F and D alone open Filter and Display on both platforms; with a modifier they are not theirs', () => {
  for (const platform of ['windows', 'mac'] as const) {
    assert.deepEqual(matchShortcut(platform, key({ key: 'f', code: 'KeyF' })), { kind: 'filter' })
    assert.deepEqual(matchShortcut(platform, key({ key: 'd', code: 'KeyD' })), { kind: 'display' })
  }
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: 'f', code: 'KeyF' })), { kind: 'find' })
  assert.equal(matchShortcut('windows', key({ shiftKey: true, key: 'D', code: 'KeyD' })), null)
})

test('the lap detail: [ and ] step laps, 1–9 pick a page, Ctrl+L (⌘L) adds a lap; Alt+digit stays navigation', () => {
  for (const platform of ['windows', 'mac'] as const) {
    assert.deepEqual(matchShortcut(platform, key({ key: '[', code: 'BracketLeft' })), { kind: 'lapStep', step: 'before' })
    assert.deepEqual(matchShortcut(platform, key({ key: ']', code: 'BracketRight' })), { kind: 'lapStep', step: 'after' })
    assert.deepEqual(matchShortcut(platform, key({ key: '3', code: 'Digit3' })), { kind: 'pageTab', index: 2 })
  }
  assert.deepEqual(matchShortcut('windows', key({ ctrlKey: true, key: 'l', code: 'KeyL' })), { kind: 'addLap' })
  assert.deepEqual(matchShortcut('mac', key({ metaKey: true, key: 'l', code: 'KeyL' })), { kind: 'addLap' })
  assert.deepEqual(matchShortcut('windows', key({ altKey: true, key: '3', code: 'Digit3' })), { kind: 'navigate', index: 2 })
  assert.equal(sameShortcut({ kind: 'pageTab', index: 2 }, { kind: 'pageTab', index: 3 }), false)
  assert.equal(sameShortcut({ kind: 'lapStep', step: 'after' }, { kind: 'lapStep', step: 'after' }), true)
  assert.deepEqual([shortcutLabel('windows', { kind: 'addLap' }), shortcutLabel('mac', { kind: 'addLap' })], ['Ctrl+L', '⌘L'])
})

test('on a German layout the keys where [ and ] sit step laps too, unmodified', () => {
  for (const platform of ['windows', 'mac'] as const) {
    assert.deepEqual(matchShortcut(platform, key({ key: 'ü', code: 'BracketLeft' })), { kind: 'lapStep', step: 'before' })
    assert.deepEqual(matchShortcut(platform, key({ key: '+', code: 'BracketRight' })), { kind: 'lapStep', step: 'after' })
  }
  // AltGr+8 types [ there but is Ctrl+Alt to the browser: not a bare key, and no shell binding either.
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, altKey: true, key: '[', code: 'Digit8' })), null)
})

test('G then an area’s letter goes there, as Alt+digit does; G alone only waits for the letter', () => {
  assert.deepEqual(matchShortcut('windows', key({ key: 'g', code: 'KeyG' })), { kind: 'goPrefix' })
  assert.deepEqual(matchShortcut('windows', key({ key: 's', code: 'KeyS' }), true), { kind: 'goTo', index: 1 })
  assert.deepEqual(matchShortcut('mac', key({ key: 'w', code: 'KeyW' }), true), { kind: 'goTo', index: 5 })
  // Without G first, D is Display; after G it is Dashes.
  assert.deepEqual(matchShortcut('windows', key({ key: 'd', code: 'KeyD' })), { kind: 'display' })
  assert.deepEqual(matchShortcut('windows', key({ key: 'd', code: 'KeyD' }), true), { kind: 'goTo', index: 4 })
  // A letter that is no area's after G is the key it always is.
  assert.deepEqual(matchShortcut('windows', key({ key: 'f', code: 'KeyF' }), true), { kind: 'filter' })
  assert.equal(sameShortcut({ kind: 'goTo', index: 1 }, { kind: 'navigate', index: 1 }), true)
  assert.equal(sameShortcut({ kind: 'goTo', index: 1 }, { kind: 'goTo', index: 2 }), false)
  assert.equal(shortcutLabel('windows', { kind: 'goTo', index: 1 }), 'G S')
})

test('the list keys: ↓ or J and ↑ or K move, Enter opens, T folds, Escape goes up a level', () => {
  for (const platform of ['windows', 'mac'] as const) {
    assert.deepEqual(matchShortcut(platform, key({ key: 'ArrowDown', code: 'ArrowDown' })), { kind: 'listStep', step: 1 })
    assert.deepEqual(matchShortcut(platform, key({ key: 'j', code: 'KeyJ' })), { kind: 'listStep', step: 1 })
    assert.deepEqual(matchShortcut(platform, key({ key: 'k', code: 'KeyK' })), { kind: 'listStep', step: -1 })
    assert.deepEqual(matchShortcut(platform, key({ key: 'Enter', code: 'Enter' })), { kind: 'listOpen' })
    assert.deepEqual(matchShortcut(platform, key({ key: 't', code: 'KeyT' })), { kind: 'listFold' })
    assert.deepEqual(matchShortcut(platform, key({ key: 'Escape', code: 'Escape' })), { kind: 'back', key: 'escape' })
  }
  // Shift+Enter, Ctrl+J and Alt+↓ are not the list's.
  assert.equal(matchShortcut('windows', key({ shiftKey: true, key: 'Enter', code: 'Enter' })), null)
  assert.equal(matchShortcut('windows', key({ ctrlKey: true, key: 'j', code: 'KeyJ' })), null)
  assert.equal(matchShortcut('windows', key({ altKey: true, key: 'ArrowDown', code: 'ArrowDown' })), null)
  // Escape and Alt+← both run Back, which shows Esc.
  assert.equal(sameShortcut({ kind: 'back', key: 'escape' }, { kind: 'back', key: 'arrow' }), true)
  assert.equal(shortcutLabel('mac', { kind: 'back', key: 'escape' }), 'Esc')
})

test('a key on its own stays with a field; Enter with a button; the arrows with a tab or a radio', () => {
  const down: ShellShortcut = { kind: 'listStep', step: 1 }
  assert.equal(targetKeeps(down, 'field'), true)
  assert.equal(targetKeeps({ kind: 'back', key: 'escape' }, 'field'), true)
  assert.equal(targetKeeps({ kind: 'listOpen' }, 'control'), true)
  assert.equal(targetKeeps(down, 'control'), false, 'a picked row is a button: ↓ still moves on')
  assert.equal(targetKeeps(down, 'arrows'), true)
  assert.equal(targetKeeps({ kind: 'listFold' }, 'arrows'), false)
  assert.equal(targetKeeps({ kind: 'listOpen' }, 'page'), false)
  // A key with a modifier is the shell's wherever the keyboard is.
  assert.equal(targetKeeps({ kind: 'back', key: 'arrow' }, 'field'), false)
  assert.equal(targetKeeps({ kind: 'palette' }, 'field'), false)
})
