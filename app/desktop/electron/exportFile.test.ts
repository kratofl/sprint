import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { replaceFile, resolvedDestination } from './exportFile.js'

test('an export over a hard link to a game setup replaces the link and leaves the game file alone', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sprint-export-'))
  try {
    const game = path.join(root, 'game.svm')
    const exported = path.join(root, 'out', 'Race.svm')
    await mkdir(path.dirname(exported))
    await writeFile(game, 'game')
    await link(game, exported)

    await replaceFile(exported, new TextEncoder().encode('export'))

    assert.equal(await readFile(game, 'utf8'), 'game')
    assert.equal(await readFile(exported, 'utf8'), 'export')
    assert.deepEqual(await readdir(path.dirname(exported)), ['Race.svm'], 'no temporary file is left behind')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a folder reached through a junction is checked as the folder it leads to', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sprint-export-'))
  try {
    const settings = path.join(root, 'Le Mans Ultimate', 'UserData', 'player', 'Settings')
    const setups = path.join(root, 'Setups')
    await mkdir(settings, { recursive: true })
    // A junction needs no special rights on Windows; elsewhere this makes a folder symlink.
    await symlink(settings, setups, 'junction')

    assert.equal(await resolvedDestination(path.join(setups, 'Race.svm')), path.join(await realpath(settings), 'Race.svm'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
