#!/usr/bin/env node
// Captures what readme-shots.mjs shows from a real run of the app on the committed recordings
// (app/recordings: real laps, no real names), so the README's screenshots show real tracks, laps
// and traces while the preview harness draws them with release chrome (capture=1 in the stub).
//
//   node scripts/preview/capture-run.mjs <out.json>     from app/desktop
//
// Files every recording into a scratch data folder (make dev-data), starts an agent run on it
// replaying the Monza race (agent-app.mjs), and drives it through `window.sprint`, the bridge the
// views use: finishes first run as Player, opens the race in Analysis and, once the car is out on
// a racing lap, chases the fastest lap here On track and makes a Quick plan for the race with the
// fastest qualifying lap as its target. Then it writes the state, the traces of every lap Analysis
// and On track can open, each plan's targets and the label of the race's fastest lap (the lap the
// Analysis shot opens). Anything it cannot find fails the capture rather than giving a wrong shot.
// The run and the .NET build servers are stopped afterwards, also on failure, when the app dies
// mid-drive or when a call into it hangs.
//
// The game's own folder never reaches the capture: the run reads setups and results from an empty
// stand-in folder (game.setFolder) before anything else happens, and the capture is refused if
// the state still counts a setup, a results file or a session that was not recorded.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { connect } from '../cdp-client.mjs'
import { stopTree, treeSpawnOptions } from '../process-tree.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(here, '..', '..')
const repoRoot = path.resolve(desktopRoot, '..', '..')
const work = path.join(desktopRoot, '.dev', 'readme-capture')
const dataRoot = path.join(work, 'data')
const gameFolder = path.join(work, 'game')
const REPLAY = '20261114-174059-Autodromo-Nazionale-Monza-Race-2.jsonl.gz'
// Formation lap and the first racing lap take about four and a half minutes of the replay.
const ON_TRACK_TIMEOUT_MS = 10 * 60_000
// The longest one call into the page may take before the capture gives up on the app.
const CALL_TIMEOUT_MS = 30_000

const out = process.argv[2]
if (!out) {
  console.error('usage: node scripts/preview/capture-run.mjs <out.json>')
  process.exit(1)
}

const log = (message) => console.log(`[capture] ${message}`)
// Builds and their MSBuild nodes end with the command that started them (the dev PC is also a gaming PC).
const env = { ...process.env, MSBUILDDISABLENODEREUSE: '1' }

/** The scratch data: the laps of every recording, filed fresh, and an empty stand-in for the game's folder. */
function prepareData() {
  // A fixed folder under app/desktop/.dev (gitignored), never a computed one.
  rmSync(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  mkdirSync(path.join(gameFolder, 'UserData'), { recursive: true })
  const filed = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'make-tasks.mjs'), 'dev-data'], {
    cwd: repoRoot,
    env: { ...env, SPRINT_DESKTOP_DATA_ROOT: dataRoot },
    stdio: 'inherit',
  })
  if (filed.status !== 0) throw new Error('make dev-data failed')
}

/** Starts the agent run and resolves its folder and CDP port once agent-app.mjs reports it ready. */
function startRun(agent) {
  return new Promise((resolve, reject) => {
    agent.once('exit', (code) => reject(new Error(`the agent run exited before it was ready (${code})`)))
    createInterface({ input: agent.stdout }).on('line', (line) => {
      console.log(line)
      const ready = /ready\s+run=(.+?)\s+cdp=(\d+)/.exec(line)
      if (ready) resolve({ folder: ready[1], port: Number(ready[2]) })
    })
  })
}

let runEnded = false
/**
 * `page` with each call bounded: it fails once the agent run has exited (`runGone` rejects) or
 * after CALL_TIMEOUT_MS, so an app that dies or hangs mid-drive ends the capture, and its cleanup
 * runs, instead of leaving a call that never settles.
 */
function bounded(page, runGone) {
  const bound =
    (call) =>
    (...args) => {
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`the app did not answer within ${CALL_TIMEOUT_MS / 1000}s`)), CALL_TIMEOUT_MS)
      })
      return Promise.race([call(...args), runGone, timeout]).finally(() => clearTimeout(timer))
    }
  return { ...page, evaluate: bound(page.evaluate), click: bound(page.click) }
}

/** Polls `expression` in the page until it is truthy; throws after `timeoutMs`, or at once when the run has ended. */
async function waitFor(page, expression, what, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const met = await page.evaluate(expression).catch((error) => {
      if (runEnded) throw error
      return false
    })
    if (met) return
    await delay(500)
  }
  throw new Error(`timed out waiting for ${what}`)
}

/** Sends one command through the bridge, as a view does. */
const send = (page, command) => page.evaluate(`window.sprint.sendCommand(${JSON.stringify(command)})`)
const state = (page) => page.evaluate('window.sprint.getState()')

/** Opens a page from the sidebar by its label; throws when the sidebar has no such page. */
async function openPage(page, label) {
  const opened = await page.evaluate(
    `(() => { const item = [...document.querySelectorAll('.sidebar-item')].find((item) => item.querySelector('.sidebar-item-label')?.textContent?.trim() === ${JSON.stringify(label)}); item?.click(); return Boolean(item) })()`,
  )
  if (!opened) throw new Error(`the sidebar has no page named ${label}`)
}

/** The fastest of `laps` that has a trace, or null. */
const fastestTraced = (laps) => laps.filter((lap) => lap.hasChannels).sort((a, b) => a.lapTimeSeconds - b.lapTimeSeconds)[0] ?? null

/** Every string a replay names itself with ("Replay · <file>") reads as the game the laps came from. */
function asGame(value) {
  if (typeof value === 'string') return value.startsWith('Replay · ') ? 'Le Mans Ultimate' : value
  if (Array.isArray(value)) return value.map(asGame)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, asGame(entry)]))
  return value
}

/** Throws when anything in the state could have come from the game's own folder rather than the recordings. */
function assertOnlyRecordings(captured) {
  const game = captured.firstRun?.game
  if (game && (game.setupCount > 0 || game.resultsCount > 0)) throw new Error('the run still reads a game folder with setups or results')
  const foreign = (captured.analysis?.sessions ?? []).filter((session) => session.origin !== 'Recorded')
  if (foreign.length > 0) throw new Error(`the run holds sessions that were not recorded: ${foreign.map((session) => session.label).join(', ')}`)
}

async function drive(port, runGone) {
  const connection = await connect(port)
  const page = bounded(connection, runGone)
  try {
    // The stand-in game folder first, so neither setups nor the results archive are read from the real one.
    await send(page, { type: 'game.setFolder', folder: gameFolder })
    await send(page, { type: 'firstRun.complete', driverName: 'Player' })
    await waitFor(page, `Boolean(document.querySelector('.app.ready'))`, 'the app shell')

    // Analysis on the Monza race.
    let current = await state(page)
    const race = current.analysis.sessions
      .filter((session) => session.kind === 'Race' && session.context?.trackCourse === 'Autodromo Nazionale Monza')
      .sort((a, b) => b.lapCount - a.lapCount)[0]
    if (!race) throw new Error('no Monza race among the filed recordings')
    await send(page, { type: 'analysis.selectSession', sessionId: race.id })

    log('waiting for the car to start a racing lap')
    await waitFor(
      page,
      `window.sprint.getState().then((s) => { const f = s.telemetry.frame; return Boolean(f && f.session.inCar && f.session.phase === 'Green' && f.lap.currentLap >= 1 && f.car.speedMetersPerSecond > 15) })`,
      'the car on a racing lap',
      ON_TRACK_TIMEOUT_MS,
    )

    // On track chasing the fastest lap here: Live Compare knows the course only once the car is out.
    const fastest = fastestTraced((await state(page)).compare.laps)
    if (!fastest) throw new Error('Live Compare offers no lap with a trace to chase here')
    await send(page, { type: 'compare.target.set', sessionId: fastest.sessionId, lapNumber: fastest.lapNumber })

    // Quick plan for the race being driven (the game names its length only once it is under way),
    // made through the planner's own dialog, then the fastest qualifying lap here as its target.
    await openPage(page, 'Session planner')
    await page.click('.command-bar .button.primary')
    await waitFor(page, `Boolean(document.querySelector('.content-dialog input')?.value)`, 'Quick plan to fill in from the laps')
    await page.click('.content-dialog .button.primary')
    await waitFor(page, `window.sprint.getState().then((s) => s.plans.length > 0)`, 'the plan')
    const [plan] = (await state(page)).plans
    const { scopes } = await page.evaluate(`window.sprint.planTargets(${JSON.stringify(plan.id)})`)
    const qualifying = scopes.flatMap((scope) => scope.options).find((option) => /Qualifying/.test(option.scope) && option.statistic === 'Fastest')
    if (!qualifying) throw new Error('the plan offers no fastest qualifying lap as a target')
    await send(page, { type: 'plan.setTarget', planId: plan.id, kind: 'Qualifying', scope: qualifying.scope, statistic: 'Fastest', ...(qualifying.programType !== null ? { programType: qualifying.programType } : {}) })
    await openPage(page, 'Overview')

    current = await state(page)
    assertOnlyRecordings(current)
    // The race lap the Analysis shot opens (readme-shots.mjs picks it by this label).
    if (current.analysis.session?.id !== race.id) throw new Error('Analysis no longer has the Monza race open')
    const raceLap = fastestTraced(current.analysis.laps)
    if (!raceLap) throw new Error('the Monza race has no lap with a trace')
    const laps = [...(current.analysis.courseLaps ?? []), ...(current.compare.laps ?? [])].filter((lap) => lap.hasChannels)
    const traces = {}
    for (const lap of laps) {
      const key = `${lap.sessionId}/${lap.lapNumber}`
      traces[key] ??= await page.evaluate(`window.sprint.analysisTrace(${JSON.stringify(lap.sessionId)}, ${lap.lapNumber})`)
    }
    const planTargets = {}
    for (const plan of current.plans) planTargets[plan.id] = await page.evaluate(`window.sprint.planTargets(${JSON.stringify(plan.id)})`)
    return { state: asGame(current), traces, planTargets, fastestRaceLap: raceLap.label }
  } finally {
    connection.close()
  }
}

let agent = null
let run = null
/** Stops the run by the PID it recorded (agent-app.mjs stop), or its starter while it was coming up. */
async function doStop() {
  if (run) spawnSync(process.execPath, [path.join(desktopRoot, 'scripts', 'agent-app.mjs'), 'stop', run.folder], { stdio: 'inherit' })
  await stopTree(agent)
  spawnSync('dotnet', ['build-server', 'shutdown'], { stdio: 'ignore' })
}
// A signal during the `finally` below must not stop the run a second time.
let stopping
const stopRun = () => (stopping ??= doStop())
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, async () => {
    await stopRun()
    process.exit(1)
  })
}

try {
  prepareData()
  agent = spawn(process.execPath, [path.join(desktopRoot, 'scripts', 'agent-app.mjs'), '--data', dataRoot, '--replay', REPLAY], {
    ...treeSpawnOptions,
    cwd: desktopRoot,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const runGone = new Promise((_, reject) =>
    agent.once('exit', (code) => {
      runEnded = true
      reject(new Error(`the app run exited mid-capture (${code ?? 'signal'})`))
    }),
  )
  // Only page calls race it; once the capture is done, the run exiting is the cleanup.
  runGone.catch(() => {})
  run = await startRun(agent)
  const captured = await drive(run.port, runGone)
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
  writeFileSync(out, JSON.stringify(captured))
  log(`wrote ${path.resolve(out)} (${Object.keys(captured.traces).length} lap traces)`)
} catch (error) {
  console.error(`[capture] ${error.message}`)
  process.exitCode = 1
} finally {
  await stopRun()
}
