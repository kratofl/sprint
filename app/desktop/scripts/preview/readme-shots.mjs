// Retakes the screenshots of the README and the driver guide (docs/drivers/), repo-root
// assets/screenshots/<name>-dark|light.png, in the preview harness, so they wear release chrome.
// The pages that show laps draw a capture of a real run on the committed recordings
// (capture-run.mjs: real tracks, laps and traces, no real names); the device, the dashes and the
// pit wall stay on the made-up sample (no wheel is attached, the dashes page shows no laps, and a
// pit wall needs a second Sprint linked as the engineer). Build the preview first
// (node scripts/preview/build-preview.mjs), then run from app/desktop:
//   node scripts/preview/readme-shots.mjs [--dist dist-<slug>]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = resolve(here, '../../../../assets/screenshots')
// Regenerated every run, gitignored (app/desktop/.dev).
const capture = resolve(here, '../../.dev/readme-capture/capture.json')
const distAt = process.argv.indexOf('--dist')
const dist = distAt >= 0 ? ['--dist', process.argv[distAt + 1]] : []

const node = (script, args) => spawnSync(process.execPath, [join(here, script), ...args], { stdio: 'inherit' }).status === 0

if (!node('capture-run.mjs', [capture])) process.exit(1)
// The race lap the Analysis shot opens: the capture names the race's fastest lap with a trace.
const { fastestRaceLap } = JSON.parse(readFileSync(capture, 'utf8'))
if (typeof fastestRaceLap !== 'string') {
  console.error('the capture names no fastest race lap')
  process.exit(1)
}
const raceLap = encodeURIComponent(`.analysis-lap-open[aria-label=${JSON.stringify(`Open ${fastestRaceLap}`)}]`)

/**
 * Each shot: its file name, the page, the clicks that set it up (preview README → Query parameters)
 * and whether it draws the capture.
 */
const SHOTS = [
  { name: 'overview', view: 'Home', capture: true },
  { name: 'session-plan', view: 'SessionPlanner', query: 'click=.planner-row-name', capture: true },
  { name: 'on-track', view: 'OnTrack', capture: true },
  // The race's fastest lap compared with the fastest lap here, from qualifying.
  { name: 'analysis', view: 'Analysis', query: `click=${raceLap}&click=.analysis-lap-actions [aria-haspopup=menu]&click=.analysis-pick-row`, capture: true },
  { name: 'dashes', view: 'Dashes' },
  { name: 'device', view: 'Devices', query: 'click=.devices-tile' },
  { name: 'pit-wall', view: 'Home', query: 'pitwall=main', size: '1920,1080' },
]

if (!node('build-preview.mjs', ['--skip-build', '--sample', '--capture', capture, ...dist])) process.exit(1)

// The status bar shows the newest release, not the placeholder version in package.json and the sample.
const tag = spawnSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', '--exclude', '*-*'], { encoding: 'utf8' })
const version = tag.status === 0 ? tag.stdout.trim().replace(/^v/, '') : null
if (!version) console.warn('no release tag found: the screenshots show the sample version')

mkdirSync(out, { recursive: true })
let failed = false
for (const shot of SHOTS) {
  for (const theme of ['dark', 'light']) {
    const file = join(out, `${shot.name}-${theme}.png`)
    const args = ['--view', shot.view, '--theme', theme, '--size', shot.size ?? '1440,900', '--out', file, ...dist]
    const query = [shot.query, shot.capture && 'capture=1', version && `version=${version}`].filter(Boolean).join('&')
    if (query) args.push('--query', query)
    if (!node('screenshot.mjs', args)) {
      console.error(`failed: ${shot.name} (${theme})`)
      failed = true
    }
  }
}
process.exit(failed ? 1 : 0)
