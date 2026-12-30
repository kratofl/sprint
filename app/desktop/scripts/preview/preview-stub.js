// Preview stand-in for Electron's preload (electron/preload.ts): defines
// `window.sprint` from a static state payload so the built renderer runs in a
// plain browser. Loaded as a classic script before the app's module bundle, so
// bridge.ts sees it exactly like the real bridge. Nothing here ships in the app.
//
// Query parameters (all optional):
//   view=Devices          open that page (any AppView name) once the shell is up
//   theme=dark|light      force a theme; omitted = follow the OS
//   palette=1             open the command palette
//   update=available|downloading|ready|failed|unsupported
//                         the self-update status (Settings row, the rail's Settings dot, notification);
//                         update=1 is available. Default: up to date
//   loading=1             nothing ever arrives: the state, the setups and lap traces stay pending, so every
//                         page shows its loading skeleton (the console logs one failed state load)
//   frame=none            drop the live telemetry frame (dash previews then render their no-data state)
//   import=offer          the startup results scan finds sessions (opens the import prompt);
//                         otherwise every scan finds nothing new
//   telemetry=unsupported the Windows-only LMU source as a Mac reports it (Overview game card, the status bar's game link and Help's Checks)
//   sprintWeb=1           the Sprint web feature flag is on (accounts, setup, sync). Off by default, as
//                         shipped; any of account/setup/servers/storage/live/discord turns it on too
//   account=signed-in     the desktop is signed in to Sprint (the account row shows the name);
//                         otherwise it is signed out and the row reads "Sign in"
//   setup=first-run       Sprint web setup not done yet, so the setup opens on its welcome step
//   servers=none          the network scan finds no server (default: one at 192.168.1.20)
//   storage=Both|Remote   where data lives (default: This PC only); Both also reports a last upload
//   live=<status>         the live uplink's status (Off, WaitingForGame, Connecting, Streaming, Reconnecting);
//                         default: WaitingForGame when signed in with storage Both/Remote, otherwise Off
//   link=<phase>          the live link's phase (Off, Preparing, Inviting, Joining, Connecting, Connected,
//                         Interrupted, Failed, Ended); linkRole=Engineer shows the engineer's side of
//                         Connected/Interrupted/Failed/Ended (default: Driver). Default: Off.
//                         linkPeer=older|newer: the other side runs an older (on the engineer's side:
//                         no pit wall arrives) or newer Sprint 0.4.2. linkPeer=noFuel (engineer): the
//                         driver's Sprint takes the radio but not a fuel target
//   version=<x.y.z>       the version the status bar shows (default: the sample's); readme-shots.mjs passes the latest release tag
//   laps=expiring|none    Settings' Storage: old laps' telemetry is deleted after 90 days (expiring), or
//                         no lap is stored yet (none); default: 1,284 laps, all kept
//   found=<id,id>         the USB scan finds these catalog ids plugged in and not added yet (Add device's
//                         "Plugged in now"); default: nothing new
//   discord=1|fail        the server offers Discord sign-in; "Continue with Discord" then waits until
//                         Cancel (1) or fails at once with a server error (fail)
//   click=<css selector>  after the view opens, click the first match (waits up to 2s for it);
//                         repeat the parameter to click several things in order. A trailing @0.46
//                         clicks that far across the element instead of at its left edge (a place
//                         along a chart)
//   focus=<css selector>  after the clicks, focus the first match and point at it: what only focus or
//                         hover shows (the hidden screenshot window never has focus, so it does both);
//                         `selector@0.46` points that far across it, e.g. a place along the lap charts
//   clear=<css selector>  after the clicks, empty that text box as the driver deleting what it holds;
//                         blur=1 then leaves it, as tabbing away does
//   type=<css selector>=<text>  after the clicks, type that text into the text box as the driver would
//                         (Settings' search: type=.explorer-search%20input=delta)
//   key=<key>             after the focus, press that key on the focused element (KeyboardEvent.key,
//                         URL-encoded: %2B for +); repeat it to press several, e.g. zooming the lap charts
//   lapFile=duplicate|damaged|csv|csvRefused  the lap file a friend sent, opened from Import…: already
//                         in your laps (duplicate), unreadable (damaged), or a telemetry CSV that asks for
//                         its car and track (csv; csvRefused turns Add away); default: Ada's new lap at Spa
//   setupExport=refused   a setup's Export… is saved into the game's folder and turned away; default:
//                         saved as "<name>.svm". A setup's oldest kept version (of two or more) has no
//                         original, so its Export… is unavailable
//   detect=partial|none   Quick plan: the game names the car and track but not the race length and
//                         there are no laps here (partial), or nothing is detected (none); default:
//                         everything, so Quick plan is a summary and Create
//   training=on|arrange|none  the HUD: driving against Ada's lap (on), up to arrange (arrange), or no lap
//                         picked (none); default: Ada's lap picked, HUD off. fullscreen=1 has a game in
//                         exclusive fullscreen (the HUD settings' warning, and a toast while it is on)
//   hud=<windowId>        mount one training HUD window instead of the app: delta, throttle, brake, speed,
//                         steering, gear, or arrange (the palette); hudArranging=1 shows a window being
//                         arranged (edge, ×, grip). Screenshot it at its window size
//   designer=<dashId>     mount the dash designer window for that dash instead of the app (click= works in it)
//   pitwall=main|page:<id>|tile:<id>  mount a pit wall window instead of the app, linked as the engineer
//                         to a made-up Spa race (pages race, car, traces; click= works in it). plan=none:
//                         the driver shares no plan. pitwallAway=car: the Car page is in its own window.
//                         pitwallStack=1: Relative, Radar and Damage stacked behind Windows on the Race page.
//   radio=none|showing    the engineer's radio: none sent yet (none); on the driver's side "Box now" on
//                         the wheel (showing). Default: three sent, the newest on the wheel
//                         pitwallRace=control: the Race page with Race control and Pit stop in view.
//                         pitwallFlags=none: a quiet green race, no feed, no stop seen yet (the track's typical pit loss)
//   capture=1             the payload build-preview.mjs --capture loaded (capture-run.mjs: a real run on the
//                         recordings) instead of the sample: its state, lap traces and plan targets, and
//                         none of the laps, friends, setups and sessions the stub makes up for the sample
;(() => {
  const params = new URLSearchParams(window.location.search)
  // capture=1: what capture-run.mjs read from a real run, as { state, traces: { "<sessionId>/<lap>": trace },
  // planTargets: { <planId>: targets } }. Real and made-up data never share a screen, so with it the
  // sample shaping below is skipped and anything not captured comes back empty.
  const capture = params.get('capture') === '1' ? (window.__SPRINT_PREVIEW_CAPTURE__ ?? null) : null

  // The host's `link` state (PeerLinkState) for one phase. Inviting is always the driver, Joining the engineer.
  const previewLink = (phase, role) => {
    const code =
      'SPRINT-INVITE-AQH-ZsIo9Kx2LwQEkS7d0bLrP1x8cPTPvcN3Hk-1o1fJYTz0hk2Ww2oL6vVtH4gbqZK9x3Wn1sD7kUu8YBjtP0cJsmV5AxPGM2RkdAEBwKgBFNIr'
    const latest = {
      lap: 14, position: 3, lastLapTime: 138.412, bestLapTime: 137.905, delta: -0.214, lapValid: true,
      speedKph: 287.4, gear: 6, fuel: 41.6,
      tyreTempFl: 88.2, tyreTempFr: 91.6, tyreTempRl: 84.9, tyreTempRr: 86.3,
      tyreWearFl: 18.4, tyreWearFr: 22.1, tyreWearRl: 12.7, tyreWearRr: 14.0,
    }
    const session = { sessionKey: 's1', game: 'Le Mans Ultimate', track: 'Circuit de Spa-Francorchamps', car: 'Porsche 963', sessionType: 'Race' }
    // The radio (PeerRadioState): three messages sent, the newest on the wheel. radio=none sends
    // nothing yet; on the driver's side radio=showing puts "Box now" on the wheel.
    const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString()
    const radio = role === 'Engineer'
      ? {
          canSend: params.get('linkPeer') !== 'older',
          canSendFuel: params.get('linkPeer') !== 'older' && params.get('linkPeer') !== 'noFuel',
          sent: params.get('radio') === 'none' ? [] : [
            { id: 3, text: 'Target lap 2:04.5', targetLapSeconds: 124.5, targetFuelPerLapLiters: null, sentAt: minutesAgo(0.2), delivery: 'OnWheel' },
            { id: 2, text: 'Target fuel 3.40 L/lap', targetLapSeconds: null, targetFuelPerLapLiters: 3.4, sentAt: minutesAgo(1.5), delivery: 'Seen' },
            { id: 1, text: 'Yellow ahead', targetLapSeconds: null, targetFuelPerLapLiters: null, sentAt: minutesAgo(4), delivery: 'Unanswered' },
          ],
        }
      : (() => {
          const box = { id: 4, text: 'Box now', targetLapSeconds: null, targetFuelPerLapLiters: null, receivedAt: minutesAgo(0.1), seen: false }
          const earlier = [
            { id: 3, text: 'Target lap 2:04.5', targetLapSeconds: 124.5, targetFuelPerLapLiters: null, receivedAt: minutesAgo(1), seen: true },
            { id: 2, text: 'Target fuel 3.40 L/lap', targetLapSeconds: null, targetFuelPerLapLiters: 3.4, receivedAt: minutesAgo(3), seen: true },
          ]
          const showing = params.get('radio') === 'showing'
          return { received: showing ? [box, ...earlier] : earlier, showing: showing ? box : null, targetLapSeconds: 124.5, targetFuelPerLapLiters: 3.4 }
        })()
    switch (phase) {
      case 'Preparing':
        return { phase, role, reachability: 'Unknown' }
      case 'Inviting':
        return { phase, role: 'Driver', code, reachability: 'Open' }
      case 'Joining':
        return { phase, role: 'Engineer', code: code.replace('INVITE', 'REPLY'), reachability: 'Open' }
      case 'Connecting':
        return { phase, role: 'Driver', reachability: 'Strict' }
      case 'Connected':
      case 'Interrupted':
        return {
          phase, role, reachability: 'Open',
          health: { path: 'Ipv4', roundTripMs: phase === 'Connected' ? 38 : null, sampleRate: phase === 'Connected' ? 30 : 0, lossPercent: phase === 'Connected' ? 0.5 : null },
          session,
          latest: role === 'Engineer' ? latest : null,
          peer: { app: '0.4.2', match: params.get('linkPeer') === 'older' ? 'PeerOlder' : params.get('linkPeer') === 'newer' ? 'PeerNewer' : 'Same' },
          pitWall: role === 'Engineer' && params.get('linkPeer') !== 'older' ? samplePitWall(params.get('plan') !== 'none') : null,
          sharingPlan: params.get('plan') !== 'none',
          sharedPlan: role === 'Driver' && params.get('plan') !== 'none' ? { id: 'plan-spa-6h', name: 'Spa 6h · Stint 2' } : null,
          radio,
        }
      case 'Failed':
        return { phase, role, reachability: 'Strict', detail: 'No direct path between your PCs. One of your networks blocks it, or the reply went stale. Try again with fresh codes.' }
      case 'Ended':
        return { phase, role, reachability: 'Open', detail: role === 'Driver' ? 'Your engineer disconnected.' : 'The driver ended the link.' }
      default:
        return { phase: 'Off', reachability: 'Unknown' }
    }
  }

  const theme = params.get('theme')
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme

  // The pit wall's sample (state.link.pitWall): a made-up Spa 6 Hours race at lap 34, our car #63
  // third. The field and numbers follow the approved mockups in .dev/mockups.
  const SPA_LOOP = [[60, 200], [40, 160], [70, 120], [130, 110], [170, 70], [230, 40], [300, 50], [340, 90], [330, 140], [360, 180],
    [420, 190], [470, 230], [450, 280], [390, 290], [330, 270], [270, 290], [200, 300], [130, 280], [80, 250]]
  const alongLoop = (t) => {
    const next = (index) => SPA_LOOP[(index + 1) % SPA_LOOP.length]
    const lengths = SPA_LOOP.map((point, index) => Math.hypot(next(index)[0] - point[0], next(index)[1] - point[1]))
    let left = (t % 1) * lengths.reduce((a, b) => a + b, 0)
    for (let index = 0; index < SPA_LOOP.length; index++) {
      const [a, b] = [SPA_LOOP[index], next(index)]
      if (left <= lengths[index]) return { x: a[0] + ((b[0] - a[0]) * left) / lengths[index], z: a[1] + ((b[1] - a[1]) * left) / lengths[index] }
      left -= lengths[index]
    }
    return { x: SPA_LOOP[0][0], z: SPA_LOOP[0][1] }
  }
  const samplePitWall = (withPlan) => {
    // place, class, number, driver, compound, gap [s, laps], interval [s, laps], last lap, last sectors
    // [time, class best?], best lap, pit (stops, PIT or OUT), start place, lap fraction, sector
    const rows = [
      [1, 'Hypercar', 12, 'D. Novak', 'Medium', [0, 0], [0, 0], 124.9, [[35.9, 1], [53.6, 1], [35.4, 0]], 124.3, 1, 3, 0.31, 2],
      [2, 'Hypercar', 41, 'R. Lindqvist', 'Medium', [4.2, 0], [4.2, 0], 125.3, [[36.1, 0], [53.9, 0], [35.3, 1]], 124.6, 1, 1, 0.27, 1],
      [3, 'Hypercar', 63, 'E. Varga', 'Medium', [9.8, 0], [5.6, 0], 125.1, [[35.8, 1], [54.0, 0], [35.3, 1]], 124.8, 1, 7, 0.22, 1],
      [4, 'Hypercar', 17, 'T. Okafor', 'Hard', [10.6, 0], [0.8, 0], 125.0, [[36.0, 0], [53.7, 1], [35.3, 0]], 124.7, 1, 4, 0.214, 1],
      [5, 'Hypercar', 28, 'J. Marchetti', 'Soft', [21.4, 0], [10.8, 0], null, [[36.4, 0], [null, 0], [null, 0]], 124.9, 1, 2, 0.52, 2],
      [6, 'Hypercar', 35, 'A. Duval', 'Medium', [0, 1], [0, 1], 126.2, [[36.3, 0], [54.4, 0], [35.5, 0]], 125.4, 2, 6, 0.62, 2],
      [7, 'LMGT3', 88, 'S. Brandt', 'Medium', [0, 3], [0, 2], 140.4, [[40.2, 1], [60.1, 0], [40.1, 0]], 139.8, 1, 10, 0.48, 2],
      [8, 'LMGT3', 21, 'M. Haas', 'Medium', [0, 3], [6.1, 0], 140.9, [[40.4, 0], [60.0, 1], [40.5, 0]], 140.1, 1, 8, 0.47, 2],
      [9, 'LMGT3', 46, 'L. Ferreira', 'Soft', [0, 3], [2.8, 0], 141.3, [[40.9, 0], [60.4, 0], [40.0, 1]], 140.6, 'OUT', 9, 0.2, 1],
      [10, 'LMGT3', 70, 'K. Sato', 'Hard', [0, 4], [0, 1], 141.0, [[40.6, 0], [60.2, 0], [40.2, 0]], 140.5, 1, 11, 0.78, 3],
      [11, 'LMGT3', 33, 'P. Ivanova', 'Medium', [0, 4], [3.4, 0], 141.4, [[40.7, 0], [60.5, 0], [40.2, 0]], 140.9, 1, 7, 0.9, 3],
      [12, 'LMGT3', 59, 'B. Coleman', 'Medium', [0, 4], [0.9, 0], 141.2, [[40.5, 0], [60.3, 0], [40.4, 0]], 141.0, 1, 12, 0.55, 2],
    ]
    // Round 5 (flags, penalties, out of the race; .dev/mockups/_pitwall5.py): #28 stopped in S2,
    // penalties to serve, blue flags, a retirement and a disqualification.
    const quiet = params.get('pitwallFlags') === 'none'
    const flags = quiet
      ? {}
      : { 28: { stopped: true }, 35: { penalties: 1 }, 21: { penalties: 2 }, 88: { blueFlag: true }, 46: { blueFlag: true },
          33: { finishStatus: 'Dnf', lapsCompleted: 21 }, 59: { finishStatus: 'Disqualified', lapsCompleted: 14 } }
    const field = rows.map(([place, carClass, number, driver, compound, gap, interval, last, sectors, best, pit, start, fraction, sector]) => {
      const at = alongLoop(fraction)
      const model = number === 63 ? 'Porsche 963' : carClass === 'Hypercar' ? 'Hypercar' : 'GT3'
      return {
        id: number, driver, car: `${model} #${number}`, carClass, classTag: carClass === 'Hypercar' ? 'HYP' : 'LMGT3', isPlayer: number === 63,
        place, classPlace: carClass === 'Hypercar' ? place : place - 6, startPlace: start,
        lapsCompleted: carClass === 'Hypercar' ? 33 - gap[1] : 33 - gap[1], lapFraction: fraction, sector,
        lastLap: last, bestLap: best,
        lastSectors: sectors.map(([time]) => time),
        // A class-best sector is the car's best too; the others beat the last lap by a little.
        bestSectors: sectors.map(([time, classBest]) => (time === null ? null : classBest ? time : Math.round((time - 0.1) * 1000) / 1000)),
        gapToLeader: gap[0], lapsToLeader: gap[1], gapToNext: interval[0], lapsToNext: interval[1],
        inPit: pit === 'PIT' || pit === 'OUT', pitState: pit === 'PIT' ? 'Stopped' : pit === 'OUT' ? 'Exiting' : 'None',
        pitStops: typeof pit === 'number' ? pit : 1, penalties: 0, blueFlag: false, finishStatus: 'None', stopped: false,
        compound, x: at.x, z: at.z, ...(flags[number] ?? {}),
      }
    })
    const elapsed = 21600 - 13140
    const event = (ago, kind, number, extra = {}) => {
      const entry = field.find((candidate) => candidate.id === number)
      return { time: elapsed - ago, kind, carId: entry?.id ?? null, driver: entry?.driver ?? '', car: entry?.car ?? '', sector: null, lap: entry ? entry.lapsCompleted + 1 : null, ...extra }
    }
    const raceControl = quiet
      ? []
      : [event(4700, 'Disqualified', 59), event(3300, 'FullCourseYellow', null), event(2950, 'Green', null), event(640, 'Retired', 33),
          event(130, 'BlueFlag', 88), event(80, 'Penalty', 35), event(23, 'CarStopped', 28, { sector: 2 }), event(20, 'SectorYellow', null, { sector: 2 })]
    const tyre = (position, [inner, middle, outer], core, brake, wearPercent, pressureKPa) => ({ position, inner, middle, outer, core, brake, pressureKPa, wearPercent, compound: 'Medium' })
    const plan = (state.plans ?? []).find((candidate) => candidate.id === 'plan-spa-6h')
    return {
      session: {
        track: 'Circuit de Spa-Francorchamps', trackLengthMeters: 7004, sessionType: 'Race', timeRemaining: 13140, totalTime: 21600,
        maxLaps: 2147483647, airTemp: 22, trackTemp: 31, wetness: 0, raining: 0, grip: null, gripLevel: 1,
        elapsed, phase: 'Green', yellowSectors: [false, !quiet, false],
      },
      field,
      car: {
        tyres: [tyre('FrontLeft', [92, 88, 84], 95, 610, 82, 171), tyre('FrontRight', [99, 95, 90], 101, 640, 76, 173),
          tyre('RearLeft', [68, 80, 82], 86, 480, 85, 170), tyre('RearRight', [89, 87, 84], 91, 495, 83, 171)],
        fuelLiters: 38.6, fuelPerLapLiters: 3.51, fuelCapacityLiters: 90, virtualEnergy: 0.42, virtualEnergyPerLap: 0.039, battery: 0.63,
        damage: { dents: [1, 2, 1, 0, 0, 0, 1, 0], lastImpact: { sessionTime: 7900, magnitude: 14, lap: 29 }, overheating: false, detachedParts: false },
      },
      radar: [{ id: 17, driver: 'T. Okafor', right: 3.4, ahead: -2.6 }, { id: 41, driver: 'R. Lindqvist', right: -1.5, ahead: 13 }],
      outline: Array.from({ length: 160 }, (_, index) => alongLoop(index / 160)),
      pressures: [[163, 164, 162, 163], [166, 168, 165, 166], [168, 170, 167, 168], [169, 171, 168, 169], [170, 172, 169, 170],
        [171, 173, 170, 171], [171, 173, 170, 171], [171, 173, 170, 171], [171, 173, 170, 171]].map(([fl, fr, rl, rr], index) => ({ lap: 26 + index, fl, fr, rl, rr })),
      // As the driver's host shares it: the plan with its state.planFuel entry as raceFuel.
      plan: withPlan && plan ? { ...plan, status: 'Tracking', raceFuel: state.planFuel?.[plan.id] ?? null } : null,
      raceControl,
      // Quiet: no stop seen yet, so Spa's typical Hypercar stop (the bundled track data: dt 23 s, pit 78 s).
      pitLoss: quiet
        ? { lane: null, laneStops: 0, standing: null, standingStops: 0, standingFromOwn: false, typical: { lane: 23, standing: 55 }, seconds: 78 }
        : { lane: 24.6, laneStops: 41, standing: 37.2, standingStops: 1, standingFromOwn: true, typical: null, seconds: 61.8 },
      receivedAt: Date.now(),
    }
  }
  // The host's default pit wall layout (PitWallLayouts.Default), with the preview's variations.
  const pitWallTile = (id, layers, x, y, w, h) => ({ id, layers, x, y, w, h, cycleSeconds: null, pauseOnHover: true, jumpRadar: false, jumpDamage: false, detached: false, bounds: null, timingColumns: null })
  const samplePitWallLayout = () => ({
    mainBounds: null,
    pages: [
      { id: 'race', name: 'Race', detached: false, bounds: null, tiles: params.get('pitwallRace') === 'control'
        ? [
            pitWallTile('race-timing', ['timing'], 0, 0, 7, 5),
            pitWallTile('race-track', ['track'], 7, 0, 5, 5), pitWallTile('race-control', ['control'], 0, 5, 4, 3),
            pitWallTile('race-pitstop', ['pitstop'], 4, 5, 4, 3), pitWallTile('race-relative', ['relative'], 8, 5, 4, 3),
          ]
        : [
            pitWallTile('race-timing', ['timing'], 0, 0, 6, 6),
            pitWallTile('race-track', ['track'], 6, 0, 3, 5), pitWallTile('race-radio', ['radio'], 9, 0, 3, 6),
            pitWallTile('race-stint', ['stint', 'pitstop'], 6, 5, 3, 3),
            params.get('pitwallStack') === '1'
              ? { ...pitWallTile('race-windows', ['windows', 'relative', 'radar', 'damage'], 9, 6, 3, 2), cycleSeconds: 10, jumpRadar: true, jumpDamage: true }
              : pitWallTile('race-windows', ['windows'], 9, 6, 3, 2),
            pitWallTile('race-target', ['target', 'control'], 0, 6, 3, 2), pitWallTile('race-fuel', ['fuel'], 3, 6, 3, 2),
          ] },
      { id: 'car', name: 'Car', detached: params.get('pitwallAway') === 'car', bounds: null, tiles: [
        pitWallTile('car-tyres', ['tyres'], 0, 0, 7, 4), pitWallTile('car-pressure', ['pressure'], 7, 0, 5, 4),
        pitWallTile('car-damage', ['damage'], 0, 4, 5, 4), pitWallTile('car-radar', ['radar'], 5, 4, 3, 4), pitWallTile('car-relative', ['relative'], 8, 4, 4, 4),
      ] },
      { id: 'traces', name: 'Traces', detached: false, bounds: null, tiles: [
        pitWallTile('traces-traces', ['traces'], 0, 0, 8, 8), pitWallTile('traces-pressure', ['pressure'], 8, 0, 4, 4), pitWallTile('traces-track', ['track'], 8, 4, 4, 4),
      ] },
    ],
  })
  // One lap's channels (GET /api/pitwall/trace): smooth made-up waves; the current lap stops where the car is.
  const samplePitWallTrace = (lap) => {
    const shift = { current: 0, last: 0.006, best: -0.004, target: 0.008 }[lap] ?? 0
    const count = lap === 'current' ? 372 : 600
    const distance = Array.from({ length: count }, (_, index) => index / 599)
    const wave = (cycles, phase) => distance.map((d) => Math.max(-1, Math.min(1, Math.sin((d + shift) * cycles * 2 * Math.PI + phase) * 1.6)))
    return {
      lap: { current: 34, last: 33, best: 21, target: null }[lap] ?? null,
      lapTime: { last: 125.1, best: 124.8, target: 124.9 }[lap] ?? null,
      distance,
      speed: wave(7, 0).map((v) => 200 + v * 95),
      throttle: wave(7, 0.4).map((v) => (v + 1) / 2),
      brake: wave(7, 2.6).map((v) => Math.max(0, v)),
      steering: wave(5, 1).map((v) => v * 0.6),
    }
  }

  const state = structuredClone(capture?.state ?? window.__SPRINT_PREVIEW_STATE__ ?? {})

  // The New plan dialog's tiles (host: PlanPicker): a sample of the game's cars and tracks, the
  // payload's own laps on them (driven first) and its last pairings; the live car and track too.
  const previewPicker = (live) => {
    const sessions = state.lapHistory ?? []
    const lapsWhere = (match) => sessions.filter((session) => match(session.context ?? {})).reduce((sum, session) => sum + (session.laps ?? []).filter((lap) => lap.isValid && lap.lapTimeSeconds > 0).length, 0)
    const sampleCars = [
      ['Hypercar Porsche', 'Porsche 963', 'HYP', 'Porsche'], ['Hypercar Ferrari', 'Ferrari 499P', 'HYP', 'Ferrari'], ['Hypercar Toyota', 'Toyota GR010 Hybrid', 'HYP', 'Toyota'],
      ['Hypercar Cadillac', 'Cadillac V-Series.R', 'HYP', 'Cadillac'], ['Hypercar BMW', 'BMW M Hybrid V8', 'HYP', 'BMW'], ['Hypercar Peugeot', 'Peugeot 9x8', 'HYP', 'Peugeot'],
      ['Hypercar Alpine', 'Alpine A424', 'HYP', 'Alpine'], ['Hypercar Lamborghini', 'Lamborghini SC63', 'HYP', 'Lamborghini'], ['Hypercar Aston Martin', 'Aston Martin Valkyrie AMR-LMH', 'HYP', 'Aston Martin'],
      ['LMP2 WEC', 'Oreca 07', 'LMP2', 'Oreca'], ['LMP2 ELMS', 'Oreca 07', 'LMP2 ELMS', 'Oreca'], ['LMP3 Ligier', 'Ligier JS P325', 'LMP3', 'Ligier'],
      ['LMGT3 Porsche', 'Porsche 911 GT3 R LMGT3', 'LMGT3', 'Porsche'], ['LMGT3 Ferrari', 'Ferrari 296 LMGT3', 'LMGT3', 'Ferrari'], ['LMGT3 BMW', 'BMW M4 LMGT3', 'LMGT3', 'BMW'],
      ['LMGT3 McLaren', 'McLaren 720S LMGT3 Evo', 'LMGT3', 'McLaren'], ['LMGTE Ferrari', 'Ferrari 488 GTE Evo', 'GTE', 'Ferrari'],
      ['Innovative Chevrolet', 'Chevrolet Camaro ZL1', 'IC', 'Chevrolet'],
    ]
    const sampleTracks = [
      ['Circuit de Spa-Francorchamps', 'spa', 'Spa-Francorchamps', 'Grand Prix', 'BE'], ['Circuit de Spa-Francorchamps Endurance', 'spa', 'Spa-Francorchamps', 'Endurance', 'BE'],
      ['Fuji Speedway', 'fuji', 'Fuji', 'Grand Prix', 'JP'], ['Circuit de la Sarthe', 'le-mans', 'Le Mans', '24 Heures du Mans', 'FR'],
      ['Autodromo Nazionale Monza', 'monza', 'Monza', 'Grand Prix', 'IT'], ['Autodromo Enzo e Dino Ferrari', 'imola', 'Imola', 'Grand Prix', 'IT'],
      ['Bahrain International Circuit', 'bahrain', 'Bahrain', 'Grand Prix', 'BH'], ['Sebring International Raceway', 'sebring', 'Sebring', 'International', 'US'],
      ['Algarve International Circuit', 'algarve', 'Portimão', 'Grand Prix', 'PT'], ['Autódromo José Carlos Pace', 'interlagos', 'Interlagos', 'Grand Prix', 'BR'],
      ['Lusail International Circuit', 'lusail', 'Lusail', 'Grand Prix', 'QA'], ['Silverstone Grand Prix Circuit', 'silverstone', 'Silverstone', 'Grand Prix', 'GB'],
      ['Circuit Paul Ricard', 'paul-ricard', 'Paul Ricard', 'Grand Prix', 'FR'], ['Circuit de Barcelona', 'barcelona', 'Barcelona', 'Grand Prix', 'ES'],
      ['Michelin Raceway Road Atlanta', 'road-atlanta', 'Road Atlanta', 'Grand Prix', 'US'],
      ['Watkins Glen International', 'watkins-glen', 'Watkins Glen', 'Grand Prix', 'US'],
    ]
    // The sample payload files laps under the model ("Porsche 963"), as Sprint did before car names.
    const nameOf = (carModel) => sampleCars.find(([name, car]) => carModel === name || carModel === car)?.[0] ?? carModel
    const cars = sampleCars.map(([name, car, classTag, make]) => ({ name, marks: { car, classTag, make, country: null }, laps: lapsWhere((context) => nameOf(context.carModel) === name) }))
    const liveCar = live.car ? nameOf(live.car) : ''
    if (liveCar && !cars.some((entry) => entry.name === liveCar)) cars.push({ name: liveCar, marks: { car: liveCar, classTag: null, make: null, country: null }, laps: 0 })
    const tracks = sampleTracks.map(([track, circuitId, circuit, layout, country]) => ({ track, circuitId, circuit, layout, country, laps: lapsWhere((context) => context.trackCourse === track) }))
    if (live.track && !tracks.some((entry) => entry.track === live.track)) tracks.push({ track: live.track, circuitId: live.track, circuit: live.track, layout: live.track, country: null, laps: 0 })
    const circuitLaps = (id) => tracks.filter((entry) => entry.circuitId === id).reduce((sum, entry) => sum + entry.laps, 0)
    const recent = []
    for (const session of [...sessions].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))) {
      const pair = { car: session.context?.carModel && nameOf(session.context.carModel), track: session.context?.trackCourse }
      if (pair.car && pair.track && !recent.some((entry) => entry.car === pair.car && entry.track === pair.track)) recent.push(pair)
    }
    previewPicker.nameOf = nameOf
    return {
      cars: [...cars].sort((a, b) => b.laps - a.laps),
      tracks: [...tracks].sort((a, b) => circuitLaps(b.circuitId) - circuitLaps(a.circuitId)),
      recent: recent.slice(0, 3),
    }
  }

  if (params.get('units') === 'Imperial') state.settings = { ...state.settings, units: 'Imperial' }
  // Settings › Appearance › Logo: Stable, Beta or Dev (default: none picked, the build's own).
  if (params.has('logo')) state.settings = { ...state.settings, logo: params.get('logo') }
  // A dash file a newer Sprint wrote, left alone: the Dashes page says which Sprint to update to.
  if (params.get('newerDash') === '1') state.incompatibleDashes = [{ id: 'layout-endurance', name: 'Endurance night', savedBy: '2.3.0', hint: '"Endurance night" was saved by Sprint 2.3.0. Update Sprint to 2.3.0 or newer to open it.' }]
  // screenState=<ScreenConnectionState>: every USB screen reports that state, e.g. PermissionDenied (no WinUSB driver).
  const screenState = params.get('screenState')
  if (screenState) for (const screen of state.screens ?? []) if (screen.hardware) screen.hardware.status = { state: screenState, detail: null, isConnected: screenState === 'Connected' }
  state.foundDevices = (params.get('found') ?? '').split(',').filter((id) => id !== '')
  // devices=off: the wheel is turned off (Devices offers Turn on); devices=none: nothing added yet (Devices' empty state).
  if (params.get('devices') === 'off') state.devices = state.devices.map((device, index) => (index === 0 ? { ...device, disabled: true } : device))
  if (params.get('devices') === 'none') state.devices = []
  // listening=<deviceId>:<function>: that function waits for its wheel button (devices.buttonListen).
  const listening = params.get('listening')
  if (listening && state.buttons) {
    const [deviceId, command] = listening.split(/:(.*)/)
    state.buttons = { ...state.buttons, listening: { deviceId, command } }
  }
  if (params.get('frame') === 'none' && state.telemetry) state.telemetry = { ...state.telemetry, frame: null }
  // telemetry=unsupported: what a Mac reports: the LMU source is Windows-only. The status bar's game link and Help's Checks say so.
  if (params.get('telemetry') === 'unsupported' && state.telemetry) {
    state.telemetry = {
      ...state.telemetry,
      frame: null,
      status: { ...state.telemetry.status, state: 'Unsupported', detail: 'The LMU_Data shared-memory provider is only supported on Windows.', lastFrameValid: false, isLive: false },
    }
  }
  // Payloads captured before the results import existed carry no `resultsImport`; preview as LMU does.
  state.resultsImport ??= { available: true, sourceName: 'the Le Mans Ultimate results folder' }
  // The first-run setup: off (done) unless asked for. The host reports the game folder either way; no game
  // on a Mac (platform=mac), as the host reports there.
  const firstRun = params.get('firstRun')
  state.firstRun = {
    done: firstRun === null,
    game:
      params.get('platform') === 'mac'
        ? null
        : firstRun === 'missing'
          ? { folder: '', chosen: false, found: false, setupCount: 0, resultsCount: 0 }
          : { folder: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Le Mans Ultimate', chosen: false, found: true, setupCount: 214, resultsCount: 752 },
  }
  state.account =
    params.get('account') === 'signed-in'
      ? { signedIn: true, serverUrl: 'http://localhost:8080', email: 'alex@sprint.local', displayName: 'Alex Morgan' }
      : { signedIn: false, serverUrl: 'http://localhost:8080', email: '', displayName: '' }

  const storage = params.get('storage')
  state.cloud = {
    setupDone: params.get('setup') !== 'first-run',
    server: state.account.signedIn ? 'SelfHosted' : 'None',
    storage: storage === 'Both' || storage === 'Remote' ? storage : 'Local',
    officialServerUrl: null,
    progress: null,
    lastSync:
      storage === 'Both'
        ? { at: '2026-10-06T09:30:00Z', direction: 'upload', report: { uploaded: 14, downloaded: 0, conflicts: 0, removedLocally: 0 } }
        : null,
  }
  if (params.get('laps') === 'expiring') state.storage = { ...state.storage, traceExpiryDays: 90 }
  if (params.get('laps') === 'none') state.storage = { traceBytes: 0, traceLaps: 0, traceExpiryDays: 0 }
  const liveDefault = state.account.signedIn && state.cloud.storage !== 'Local' ? 'WaitingForGame' : 'Off'
  const live = params.get('live') ?? liveDefault
  state.cloud.live = {
    status: live,
    detail: live === 'Reconnecting' ? 'Could not reach Sprint web.' : null,
  }
  state.link = params.has('pitwall') && !params.has('link')
    ? previewLink('Connected', 'Engineer')
    : previewLink(params.get('link'), params.get('linkRole') === 'Engineer' ? 'Engineer' : 'Driver')
  state.pitWallLayout = samplePitWallLayout()
  // Plans (not in a capture): a daily at Spa, where the game is (in its practice, a car with
  // virtual energy), the 6 hours there coming up, a weekly at Monza in a car without virtual
  // energy, and the Le Mans test done.
  if (!capture && state.plans?.length) {
    const sixHours = state.plans.find((plan) => plan.id === 'plan-spa-6h')
    const monza = state.plans.find((plan) => plan.id === 'plan-monza-sprint')
    const leMans = state.plans.find((plan) => plan.id === 'plan-lemans-test')
    const daily = {
      ...structuredClone(sixHours),
      id: 'plan-daily-spa',
      name: 'Daily · Spa',
      kind: 'Daily',
      status: 'Armed',
      raceLengthValue: 30,
      setupReferences: ['Fixed'],
      notes: 'Short-fill is fine, the daily runs one stint. Watch Eau Rouge on cold tyres.',
      createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    }
    // `planState=tracking`: the daily's race is on (its Finish shows instead of Not this one).
    if (params.get('planState') === 'tracking') {
      const started = new Date(Date.now() - 20 * 60_000).toISOString()
      Object.assign(daily, {
        status: 'Tracking',
        startedAt: started,
        segments: [{ id: 'seg-daily-race', kind: 'Race', source: 'Detected', sourceConfidence: 'Medium', liveSessionType: 'Race', actualStart: started, actualEnd: null, laps: [125.9, 125.4, 125.6].map((lapTimeSeconds, index) => ({ lapNumber: index + 1, lapTimeSeconds, isValid: true, fuelRemainingLiters: null })) }],
      })
    }
    // `planState=declined`: the daily was put back (Not this one) with the game still at its car and
    // track, which the host remembers as the plan names them, so Follow this plan shows.
    if (params.get('planState') === 'declined') {
      daily.status = 'Draft'
      state.settings.lastSeenContext = { game: daily.game, car: daily.car, track: daily.track }
    }
    // `planState=finished`: the daily was finished after qualifying, its race never driven.
    if (params.get('planState') === 'finished') {
      const started = new Date(Date.now() - 50 * 60_000).toISOString()
      const ended = new Date(Date.now() - 30 * 60_000).toISOString()
      Object.assign(daily, {
        status: 'Completed',
        startedAt: started,
        endedAt: ended,
        segments: [{ id: 'seg-daily-quali', kind: 'Qualifying', source: 'Detected', sourceConfidence: 'Medium', liveSessionType: 'Qualify', actualStart: started, actualEnd: ended, laps: [124.9, 124.6].map((lapTimeSeconds, index) => ({ lapNumber: index + 1, lapTimeSeconds, isValid: true, fuelRemainingLiters: null })) }],
      })
    }
    Object.assign(sixHours, { kind: 'Special', status: 'Draft' })
    Object.assign(monza, { car: 'Oreca 07', kind: 'Weekly', mode: 'Planned' })
    Object.assign(leMans, { kind: 'Custom' })
    leMans.segments[0].laps = [215.9, 214.6, 216.2].map((lapTimeSeconds, index) => ({ lapNumber: index + 1, lapTimeSeconds, isValid: true, fuelRemainingLiters: null }))
    // The Spa weekend done: practice, qualifying and the race on Sep 28, in Sessions as one entry.
    // The host names a plan's car as it names the session's (CarNames), the sample's model-named
    // sessions get that name further down.
    const weekend = {
      ...structuredClone(leMans),
      id: 'plan-spa-weekend',
      name: 'Spa 6 Hours prep',
      car: 'Hypercar Porsche',
      track: 'Circuit de Spa-Francorchamps',
      kind: 'Special',
      qualifyingIncluded: true,
      createdAt: '2026-09-28T17:30:00+00:00',
      startedAt: '2026-09-28T19:10:00+00:00',
      endedAt: '2026-09-28T21:30:00+00:00',
    }
    weekend.segments = [{ ...weekend.segments[0], id: 'seg-spa-weekend-race', actualStart: '2026-09-28T20:00:00+00:00', actualEnd: '2026-09-28T20:32:00+00:00', laps: [] }]
    state.plans = [daily, ...state.plans, weekend]
    state.planFuel = {
      ...state.planFuel,
      // ≈14 laps + 1 spare at 6.4 % a lap: 96 % of a full charge.
      'plan-daily-spa': {
        laps: 14,
        lapTime: { value: 125, source: 'History', laps: 14 },
        fuelPerLap: { value: 5.1, source: 'History', laps: 14 },
        reserveLaps: 1,
        totalLiters: 76.5,
        tankLiters: 90,
        stints: { lapsPerStint: 15, liters: [76.5], limitedBy: 'Energy' },
        energyPerLap: { value: 0.064, source: 'History', laps: 14 },
      },
    }
  }
  // How each car and track is shown (CarMarks), as the host adds them from its class and track catalogs.
  const sampleCars = { 'Porsche 963': ['HYP', 'Porsche'], 'Ferrari 499P': ['HYP', 'Ferrari'], 'Oreca 07': ['LMP2 ELMS', 'Oreca'], 'BMW M4 LMGT3': ['LMGT3', 'BMW'] }
  const sampleCountries = { 'Circuit de Spa-Francorchamps': 'BE', 'Autodromo Nazionale Monza': 'IT', 'Circuit de la Sarthe': 'FR' }
  const marksOf = (car, track) => ({ car, classTag: sampleCars[car]?.[0] ?? null, make: sampleCars[car]?.[1] ?? null, country: sampleCountries[track] ?? null })
  // A capture carries the host's own marks.
  if (!capture) {
    state.planMarks = Object.fromEntries((state.plans ?? []).map((plan) => [plan.id, marksOf(plan.car === 'Hypercar Porsche' ? 'Porsche 963' : plan.car, plan.track)]))
  }
  const linkSession = state.link.session
  state.linkMarks = linkSession ? marksOf(linkSession.car, linkSession.track) : null
  if (params.has('version')) state.updates = { ...state.updates, version: params.get('version') }
  const sprintWebParams = ['sprintWeb', 'account', 'setup', 'servers', 'storage', 'live', 'discord']
  state.features = { sprintWeb: sprintWebParams.some((name) => params.has(name)) && params.get('sprintWeb') !== '0' }
  const discord = params.get('discord')
  let pendingDiscord = null
  const syncReport = (uploaded, downloaded) => ({ uploaded, downloaded, conflicts: 0, removedLocally: 0 })

  // The training HUD (state.compare): Ada's shared lap is the one it drives against, the HUD off.
  const training = params.get('training')
  if (!capture) {
    state.compare = {
      target: training === 'none' ? null : { sessionId: 'sample-ada', lapNumber: 1, label: '2:04.380 · Ada Brandt', lapTimeSeconds: 124.38 },
      hudOpen: training === 'on',
      arranging: training === 'arrange',
      fullscreen: params.get('fullscreen') === '1',
      metersBehind: 200,
      metersAhead: 600,
    }
    state.settings = { ...state.settings, liveCompare: { version: 3, panelIds: ['throttle', 'brake', 'speed'], showDelta: true, layouts: [] } }
  }

  // One HUD window's messages (electron/hudFeed.ts): a braking zone 250 m ahead of the car. The
  // delta gets three, 300 m apart, so its gaining/losing trend has track behind it.
  const hudMessages = (windowId, arranging) => {
    const titles = { delta: 'Delta', throttle: 'Throttle', brake: 'Brake', speed: 'Speed', steering: 'Steering', gear: 'Gear', arrange: 'Arrange the HUD' }
    const common = { id: windowId, title: titles[windowId] ?? windowId, arranging, readings: { panelIds: ['throttle', 'brake', 'speed'], showDelta: true } }
    if (windowId === 'arrange') return [{ kind: 'arrange', ...common }]
    if (windowId === 'delta') {
      return [[1400, -0.15], [1700, -0.18], [2000, -0.214]].map(([carMeters, deltaSeconds]) => ({ kind: 'delta', ...common, targetName: '2:04.880 · Ada Brandt', deltaSeconds, carMeters }))
    }
    const car = 2000
    const xs = Array.from({ length: 161 }, (_, index) => 1800 + index * 5)
    const shapes = {
      throttle: { title: 'Throttle', unit: '%', target: (x) => (x > 2220 && x < 2380 ? 0 : x >= 2380 && x < 2430 ? (x - 2380) * 2 : 100), live: () => 100 },
      brake: { title: 'Brake', unit: '%', target: (x) => (x > 2230 && x < 2330 ? Math.max(30, 100 - (x - 2245) * 0.8) : 0), live: () => 0 },
      speed: { title: 'Speed', unit: 'km/h', target: (x) => (x < 2230 ? 285 : x < 2330 ? 285 - (x - 2230) * 1.4 : 145 + (x - 2330) * 0.25), live: (x) => 281 + (x - 1800) * 0.01 },
      steering: { title: 'Steering', unit: '°', target: (x) => (x > 2300 && x < 2450 ? -60 * Math.sin(((x - 2300) / 150) * Math.PI) : 0), live: (x) => 2 * Math.sin(x / 40) },
      gear: { title: 'Gear', unit: null, stepped: true, target: (x) => (x < 2235 ? 6 : x < 2260 ? 5 : x < 2290 ? 4 : x < 2400 ? 3 : x < 2480 ? 4 : 5), live: () => 6 },
    }
    const shape = shapes[windowId]
    if (!shape) return [{ kind: 'chart', ...common, panel: null, domain: null, carMeters: null }]
    const series = (name, role, f, upTo) => ({
      name, role, interpolation: shape.stepped ? 'Stepped' : 'Linear', fillArea: false,
      samples: xs.filter((x) => x <= upTo).map((x) => ({ x, y: f(x) })),
    })
    return [{
      kind: 'chart', ...common, domain: { min: 1800, max: 2600 }, carMeters: car,
      panel: { id: windowId, title: shape.title, unit: shape.unit, series: [series('You', 'Current', shape.live, car), series('Target', 'Comparison', shape.target, Infinity)] },
    }]
  }

  // A made-up line for each lap with one: speed dips at five corners, each lap a little
  // faster or slower in each, and elapsed time integrated from it to the lap's own time. Pedals
  // follow the speed (with what the car got: ABS easing the brake, TC the throttle out of the
  // slow corners), steering and gear follow the corners, and the car drives a lumpy loop.
  const sampleTrace = (sessionId, lapNumber) => {
    const lap = (state.analysis?.courseLaps ?? []).find((candidate) => candidate.sessionId === sessionId && candidate.lapNumber === lapNumber)
    if (!lap || !lap.hasChannels) return null
    let seed = [...`${sessionId}/${lapNumber}`].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    const random = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32)
    const corners = [[0.07, 230, 0.012], [0.25, 40, 0.02], [0.47, 175, 0.015], [0.64, 125, 0.03], [0.88, 225, 0.01]]
      .map(([at, depth, width]) => [at, depth * (0.99 + random() * 0.02), width])
    const count = 1000
    const step = 1 / (count - 1)
    const speedKph = Array.from({ length: count }, (_, index) =>
      corners.reduce((speed, [at, depth, width]) => speed - depth * Math.exp(-(((index * step - at) / width) ** 2)), 300))
    const raw = [0]
    for (let index = 1; index < count; index++) raw.push(raw[index - 1] + (step * 6981.6) / (((speedKph[index] + speedKph[index - 1]) / 2) / 3.6))
    const scale = lap.lapTimeSeconds / raw[count - 1]
    const throttle = speedKph.map((speed, index) => (index > 0 && speed < speedKph[index - 1] - 0.4 ? 0 : Math.max(0.2, Math.min(1, 0.35 + (speed - 120) / 120))))
    const brake = speedKph.map((speed, index) => (index > 0 && speed < speedKph[index - 1] - 1.5 ? 0.85 : 0))
    const angle = (index) => 2 * Math.PI * index * step
    // The in-car settings as steps: [[value, from lap fraction], …]. Yours: TC up at C3, brake
    // bias forward after it, ABS down before the last corner. Ada's (a friend's shared lap): TC 5
    // and ABS 3 all lap, migration up after C4. The laps of the Quali session carry none (older).
    const steps = (pairs) => Array.from({ length: count }, (_, index) => pairs.filter(([, from]) => from <= index * step).at(-1)?.[0] ?? pairs[0][0])
    const ada = Boolean(lap.sharedFrom)
    const settings = sessionId === 'sample-spa-quali'
      ? {}
      : {
          tc: steps(ada ? [[5, 0]] : [[3, 0], [5, 0.455]]),
          abs: steps(ada ? [[3, 0]] : [[4, 0], [3, 0.83]]),
          brakeBiasRear: steps(ada ? [[0.466, 0]] : [[0.46, 0], [0.468, 0.6]]),
          migration: steps(ada ? [[2, 0], [4, 0.66]] : [[2, 0]]),
          motorMap: steps([[3, 0]]),
          arbFront: steps([[3, 0]]),
          arbRear: steps([[2, 0]]),
        }
    // What the car itself reported (LapTraceCar), on its own coarser grid, in the host's units:
    // tyres warm under load and brakes under braking, the fronts more; the left front runs over
    // a kerb at C3 and the car takes a light hit there. The Quali laps carry none (older).
    const carCount = 500
    const carAt = (values, index) => values[Math.round((index / (carCount - 1)) * (count - 1))]
    const along = (read) => Array.from({ length: carCount }, (_, index) => read(index / (carCount - 1), index))
    const heat = (start, gain, decay, rest, drive) => {
      let current = start
      return along((_, index) => (current += gain * drive(index) - decay * (current - rest)))
    }
    const car = {}
    if (sessionId !== 'sample-spa-quali' && params.get('car') !== 'none') {
      const braking = (index) => carAt(brake, index)
      const cornering = (index) => Math.min(1, Math.abs(300 - carAt(speedKph, index)) / 150)
      car.rpm = along((_, index) => 5200 + ((carAt(speedKph, index) % 44) / 44) * 3400)
      car.fuel = along((x) => 62 - 3.1 * x)
      car.virtualEnergy = along((x) => 0.74 - 0.031 * x)
      for (const [corner, front, left] of [['FL', true, true], ['FR', true, false], ['RL', false, true], ['RR', false, false]]) {
        const side = left ? 1.12 : 0.94
        const middle = heat(front ? 88 : 84, 0.9 * side, 0.012, front ? 86 : 83, cornering)
        car[`tyreTempMiddle${corner}`] = middle
        car[`tyreTempInner${corner}`] = middle.map((value) => value + (front ? 7 : 4))
        car[`tyreTempOuter${corner}`] = middle.map((value) => value - (left ? 3 : 8))
        car[`tyreTempCore${corner}`] = along((x) => (front ? 96 : 92) + 2 * x)
        car[`tyrePressure${corner}`] = middle.map((value) => (front ? 168 : 165) + (value - 86) * 0.22)
        car[`tyreWear${corner}`] = along((x) => (front ? 96.4 : 97.8) - (front ? 0.5 : 0.3) * x)
        car[`brakeTemp${corner}`] = heat(front ? 340 : 310, (front ? 34 : 20) * (left ? 1.08 : 1), 0.022, 280, braking)
        car[`rideHeight${corner}`] = along((_, index) => (front ? 0.052 : 0.066) - 0.016 * (carAt(speedKph, index) / 300) ** 2)
        car[`suspension${corner}`] = along((_, index) => 0.024 + 0.012 * (carAt(speedKph, index) / 300) ** 2 + (front ? 0.006 : -0.004) * braking(index))
        car[`wheelLoad${corner}`] = along((_, index) => 2600 + 3400 * (carAt(speedKph, index) / 300) ** 2 + (front ? 1500 : -900) * braking(index))
        car[`slipLong${corner}`] = along((_, index) => (front ? -1.6 : -0.4) * braking(index))
        car[`slipLat${corner}`] = along((_, index) => (left ? 1.4 : 0.9) * cornering(index))
        car[`surface${corner}`] = along((x) => (corner === 'FL' && x > 0.46 && x < 0.475 ? 6 : 1))
        car[`flat${corner}`] = along(() => 0)
        car[`detached${corner}`] = along(() => 0)
      }
      for (let place = 0; place < 8; place++) car[`dent${place}`] = along((x) => (place === 1 && x > 0.47 ? 1 : 0))
      car.detachedParts = along(() => 0)
      car.overheating = along(() => 0)
    }
    return {
      version: 2, positionStep: step, trackLengthMeters: 6981.6,
      car: { positionStep: 1 / (carCount - 1), channels: car },
      channels: {
        ...settings,
        speedKph,
        elapsedSeconds: raw.map((value) => value * scale),
        throttle,
        brake,
        throttleApplied: throttle.map((value, index) => (speedKph[index] < 160 && value > 0.3 ? value * (0.7 + 0.3 * Math.abs(Math.sin(index * 1.7))) : value)),
        brakeApplied: brake.map((value, index) => (value > 0 && speedKph[index] < 200 ? value * (0.75 + 0.25 * Math.abs(Math.sin(index * 2.3))) : value)),
        steering: Array.from({ length: count }, (_, index) =>
          corners.reduce((turn, [at, depth, width], corner) => turn + (corner % 2 ? -1 : 1) * (depth / 260) * Math.exp(-(((index * step - at) / (width * 1.6)) ** 2)), 0)),
        gear: speedKph.map((speed) => Math.max(1, Math.min(7, Math.ceil(speed / 44)))),
        worldX: Array.from({ length: count }, (_, index) => 900 * Math.cos(angle(index)) * (1 + 0.22 * Math.sin(2 * angle(index)))),
        worldZ: Array.from({ length: count }, (_, index) => 620 * Math.sin(angle(index)) * (1 + 0.3 * Math.cos(3 * angle(index)))),
      },
    }
  }

  // Setups: a few cars and tracks, named the way setup shops and drivers name the game's files,
  // each with a made-up sheet (`setups=none` for an empty folder, `setups=unavailable` for no
  // game). "Race v3" keeps two older versions, so its page has a version history.
  const setupsMode = params.get('setups')
  // classTag, make, the circuit, its layout and country are what the host adds from its class and
  // track catalogs. Only bA… names carry their own tags; the rest are the driver's (taggedByDriver)
  // or none yet ("Low drag" sits under Not sorted).
  const setupTags = { Hypercar: 'HYP', GT3: 'LMGT3', LMP2: 'LMP2', 'LMP2 ELMS': 'LMP2 ELMS' }
  const setupTracks = {
    Spa: ['spa', 'Spa-Francorchamps', 'Grand Prix', 'BE'],
    Monza: ['monza', 'Monza', 'Grand Prix', 'IT'],
    'Le Mans': ['le-mans', 'Le Mans', '24 Heures du Mans', 'FR'],
    Silverstone: ['silverstone', 'Silverstone', 'Grand Prix', 'GB'],
    'Silverstone National': ['silverstone', 'Silverstone', 'National', 'GB'],
  }
  const setup = (id, name, car, carClass, trackName, savedAt, category, conditions, style, version, versions = 1) => {
    const [circuitId, circuitName, layout, country] = setupTracks[trackName]
    return {
      // carName is the car as laps are filed (the host's CarNames.Name): class and make, the LMP2s by series.
      id, name, track: trackName, trackName, circuitId, circuitName, layout, car, carClass,
      carName: carClass === 'LMP2 ELMS' ? 'LMP2 ELMS' : carClass === 'LMP2' ? 'LMP2 WEC' : `${carClass === 'GT3' ? 'LMGT3' : carClass} ${car.split(' ')[0]}`,
      season: carClass === 'LMP2 ELMS' ? 'ELMS 2025' : 'WEC 2025', savedAt, versions, category, conditions, style, version,
      taggedByDriver: !name.startsWith('bA') && (category !== null || conditions !== null || style !== null),
      classTag: setupTags[carClass] ?? carClass, make: car.split(' ')[0], country,
    }
  }
  const sampleSetups = setupsMode === 'none' ? [] : [
    setup('race-v3', 'Race v3', 'Porsche 963', 'Hypercar', 'Spa', '2026-10-30T19:12:00Z', 'Race', 'Dry', 'Esport', null, 3),
    setup('ba-963-spa-sr', 'bA2_963_SPA_S_R_V2_0_0', 'Porsche 963', 'Hypercar', 'Spa', '2026-10-29T12:21:00Z', 'Race', 'Dry', 'Safe', '2.0.0'),
    setup('race-wet', 'Race wet', 'Porsche 963', 'Hypercar', 'Spa', '2026-10-20T18:40:00Z', 'Race', 'Wet', 'Safe', null),
    setup('le-mans-low-drag', 'Le Mans low drag', 'Porsche 963', 'Hypercar', 'Le Mans', '2026-10-25T18:40:00Z', 'Race', 'Dry', 'Esport', null),
    setup('quali', 'Quali', 'Porsche 963', 'Hypercar', 'Spa', '2026-10-28T20:05:00Z', 'Quali', 'Dry', 'Esport', null),
    setup('ba-963-lm-eq', 'bA2_963_LM_E_Q_V2_0_0', 'Porsche 963', 'Hypercar', 'Le Mans', '2026-10-18T12:21:00Z', 'Quali', 'Dry', 'Esport', '2.0.0'),
    setup('low-drag', 'Low drag', 'Porsche 963', 'Hypercar', 'Monza', '2026-10-12T17:30:00Z', null, null, null, null, 2),
    setup('ba-499-lm-eq', 'bA2_499P_LM_E_Q_V1_1_0', 'Ferrari 499P', 'Hypercar', 'Le Mans', '2026-10-05T09:00:00Z', 'Quali', 'Dry', 'Esport', '1.1.0'),
    setup('ba-499-lm-er', 'bA2_499P_LM_E_R_V1_1_0', 'Ferrari 499P', 'Hypercar', 'Le Mans', '2026-10-05T09:00:00Z', 'Race', 'Dry', 'Esport', '1.1.0'),
    setup('ba-499-lm-wr', 'bA2_499P_LM_W_R_V1_1_0', 'Ferrari 499P', 'Hypercar', 'Le Mans', '2026-10-05T09:00:00Z', 'Race', 'Wet', null, '1.1.0'),
    setup('m4-spa-race', 'Sprint race', 'BMW M4 LMGT3', 'GT3', 'Spa', '2026-09-21T16:00:00Z', 'Race', 'Dry', null, null),
    setup('m4-spa-safe', 'bA_M4_SPA_S_R06', 'BMW M4 LMGT3', 'GT3', 'Spa', '2026-09-14T11:00:00Z', 'Race', 'Dry', 'Safe', '6'),
    setup('oreca-elms-gp', 'bA2_O07_SIL_E_R_V1_0_0', 'Oreca 07', 'LMP2 ELMS', 'Silverstone', '2026-09-10T10:00:00Z', 'Race', 'Dry', 'Esport', '1.0.0'),
    setup('oreca-elms-nat', 'National test', 'Oreca 07', 'LMP2 ELMS', 'Silverstone National', '2026-09-09T10:00:00Z', null, null, null, null),
    setup('oreca-wec-spa', 'bA2_O07_SPA_S_R_V1_0_0', 'Oreca 07', 'LMP2', 'Spa', '2026-09-08T10:00:00Z', 'Race', 'Dry', 'Safe', '1.0.0'),
  ]
  // How each setup drove over all its versions (the host's SetupDriving.BySetup): the list's figures.
  const setupLaps = {
    'race-v3': { laps: 13, sessions: 2, bestLapSeconds: 125.263, medianLapSeconds: 125.7 },
    'ba-963-spa-sr': { laps: 9, sessions: 1, bestLapSeconds: 125.553, medianLapSeconds: 125.91 },
    quali: { laps: 2, sessions: 1, bestLapSeconds: 126.204, medianLapSeconds: 126.204 },
    'le-mans-low-drag': { laps: 7, sessions: 1, bestLapSeconds: 207.904, medianLapSeconds: 208.6 },
  }
  // What setups.save wrote per setup, oldest first: each a version Sprint saved, its values on top of the one before.
  const setupSaves = {}
  // setupSaved=since: a second after a setup page opens the game saves that setup (a new version on
  // top, setupsRevision moves), so a change made there meanwhile shows "Saved in the game since".
  let stateListener = null
  let gameSaved = params.get('setupSaved') !== 'since'
  const gameSavesSoon = (id) => {
    if (gameSaved) return
    gameSaved = true
    setTimeout(() => {
      ;(setupSaves[id] ??= []).push({ id: `${id}@game`, at: new Date().toISOString(), values: [], byGame: true })
      state.setupsRevision = (state.setupsRevision ?? 0) + 1
      stateListener?.(structuredClone(state))
    }, 1200)
  }
  // Setups put in the recycle bin, for setups.restore (Undo).
  const recycled = {}
  // A start time as the host words it in labels and details (LapCorpusFilter.Label): this machine's
  // local time, not the time zone the sample was captured in.
  const localClock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  // How a run went, as the host works it out (Features/Analysis/RunPace.cs): out-laps, in-laps and
  // laps over 107 % of the run's best do not count; a lap with no pit-lane record that opens a run is its out-lap.
  const runPace = (laps, knowsRuns) => {
    const ordered = laps.filter((lap) => lap.lapTimeSeconds > 0).sort((a, b) => a.lapNumber - b.lapNumber)
    const onTrack = ordered.filter((lap, index) => (lap.pitLane == null ? !(knowsRuns && index === 0) : !lap.pitLane))
    if (onTrack.length === 0) return { counted: 0, paceSeconds: null, spreadSeconds: null, dropOffSecondsPerLap: null, fuelPerLapLiters: null, countedLaps: [] }
    const limit = Math.min(...onTrack.map((lap) => lap.lapTimeSeconds)) * 1.07
    const counted = onTrack.filter((lap) => lap.lapTimeSeconds <= limit)
    const times = counted.map((lap) => lap.lapTimeSeconds)
    const sorted = [...times].sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
    const meanTime = mean(times)
    const meanX = mean(counted.map((lap) => lap.lapNumber))
    const variance = counted.reduce((sum, lap) => sum + (lap.lapNumber - meanX) ** 2, 0)
    const fuel = counted.map((lap) => lap.fuelUsedLiters).filter((liters) => liters > 0)
    return {
      counted: counted.length,
      paceSeconds: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
      spreadSeconds: times.length >= 2 ? Math.sqrt(times.reduce((sum, time) => sum + (time - meanTime) ** 2, 0) / times.length) : null,
      dropOffSecondsPerLap: counted.length >= 3 && variance > 0 ? counted.reduce((sum, lap) => sum + (lap.lapNumber - meanX) * (lap.lapTimeSeconds - meanTime), 0) / variance : null,
      fuelPerLapLiters: fuel.length > 0 ? mean(fuel) : null,
      countedLaps: counted.map((lap) => lap.lapNumber),
    }
  }

  // Analysis: the sample practice session in three runs (out of the garage and back), with the
  // tyres and fuel the recorder keeps per lap; "Race v3" is on run 1 and "Quali" on run 3, run 2
  // has none yet. How those setups drove is in setupDriven below.
  if (state.analysis?.session?.id === 'sample-spa-practice' && Array.isArray(state.analysis.laps)) {
    const outingOf = (lapNumber) => (lapNumber <= 4 ? 1 : lapNumber <= 7 ? 2 : 3)
    const start = Date.parse('2026-09-28T18:04:00Z')
    state.analysis.laps = state.analysis.laps.map((lap) => ({
      ...lap,
      detail: `Practice · ${localClock('2026-09-28T18:02:00+00:00')}`,
      // Every lap has a made-up line but lap 4, so compare opens and one lap shows "Time only".
      tier: lap.lapNumber === 4 ? 'TimeOnly' : 'FullTrace',
      hasChannels: lap.lapNumber !== 4,
      unavailableReason: lap.lapNumber === 4 ? lap.unavailableReason : null,
      outing: outingOf(lap.lapNumber),
      // Every sample lap is a flying lap: none went through the pit lane.
      pitLane: false,
      frontCompound: outingOf(lap.lapNumber) === 2 ? 'Soft' : 'Medium',
      rearCompound: 'Medium',
      fuelUsedLiters: lap.lapNumber === 1 ? null : 3 + ((lap.lapNumber * 7) % 15) / 100,
      completedAt: new Date(start + lap.lapNumber * 140_000 + (outingOf(lap.lapNumber) - 1) * 360_000).toISOString(),
      // Lap 1 carries three of your notes (at C3, where the bias went forward, and a spot marked from the wheel).
      notes: lap.lapNumber === 1
        ? [
            { id: 'note-c3', distanceMeters: 3190, text: 'Lift earlier into C3, the car rotates better with TC 5', author: 'Alex', createdAt: '2026-09-28T19:30:00Z', mine: true },
            { id: 'note-bias', distanceMeters: 4250, text: 'Bias forward helps the stop into C4', author: 'Alex', createdAt: '2026-09-28T19:31:00Z', mine: true },
            { id: 'note-marker', distanceMeters: 5600, text: 'Marked while driving', author: 'Alex', createdAt: '2026-09-28T19:02:00Z', mine: true },
          ]
        : [],
    }))
    // The run sheet: run 1 on Race v3 as it was, run 2 changed in the garage and not saved (only the
    // car says so; its setup is Sprint's guess), run 3 on a newer save of Race v3.
    const picked = { 1: { snapshotId: 'race-v3@1', name: 'Race v3', setupId: 'race-v3' }, 3: { snapshotId: 'race-v3@0', name: 'Race v3', setupId: 'race-v3' } }
    const guessed = { 2: { snapshotId: 'race-v3@1', name: 'Race v3', setupId: 'race-v3' } }
    const outOfTheGarage = {
      1: { tc: 5, abs: 3, arbRear: 4, brakeBiasRear: 0.46 },
      2: { tc: 5, abs: 3, arbRear: 3, brakeBiasRear: 0.466 },
      3: { tc: 5, abs: 3, arbRear: 3, brakeBiasRear: 0.466 },
    }
    state.analysis.runs = [1, 2, 3].map((outing, index) => {
      const laps = state.analysis.laps.filter((lap) => lap.outing === outing)
      const began = Math.min(...laps.map((lap) => Date.parse(lap.completedAt) - lap.lapTimeSeconds * 1000))
      return {
        sessionId: 'sample-spa-practice',
        outing,
        number: index + 1,
        laps: laps.length,
        bestLapSeconds: Math.min(...laps.map((lap) => lap.lapTimeSeconds)),
        startedAt: new Date(began).toISOString(),
        setup: picked[outing] ?? null,
        guess: guessed[outing] ?? null,
        pace: runPace(laps, true),
        startSettings: outOfTheGarage[outing],
      }
    })
  }

  // The sessions list: the sample's sessions with their runs, plus the race that closed the Spa
  // weekend (its plan, "Spa 6 Hours prep", is added with the plans above), a GT3 session and a
  // friend's shared lap, so the list has a weekend, lone sessions and a faster friend.
  // `analysis=list` shows the list instead of the open session; `analysis=lone` opens the GT3
  // session, a lone session's page. The practice's course laps add the rest of its weekend (the
  // quali and the race, out, in and pit laps among them) and Ada's lap, the chart's reference.
  // `recording=<sessionId>` is the session being recorded ("Still running").
  if (!capture && state.analysis) {
    const base = state.analysis.filter?.sessions ?? []
    const runsOf = { 'sample-spa-practice': 3, 'sample-spa-quali': 1, 'sample-spa-race': 2, 'sample-monza-race': 1, 'sample-lemans-practice': 2, 'sample-m4-spa': 1 }
    const spaContext = base.find((entry) => entry.id === 'sample-spa-practice')?.context
    // The race: a standing start, a stop after lap 7, the tyres fading through each stint.
    const raceTimes = [131.42, 126.02, 125.84, 125.91, 126.05, 126.18, 133.6, 139.2, 125.76, 125.69, 125.83, 125.97, 126.08, 126.24]
    const extra = spaContext
      ? [
          { ...base[0], id: 'sample-spa-race', kind: 'Race', origin: 'Recorded', startedAt: '2026-09-28T20:00:00+00:00', lapCount: raceTimes.length, tracedLapCount: raceTimes.length, bestLapSeconds: Math.min(...raceTimes), day: '2026-09-28', label: 'Race · 20:00' },
          { ...base[0], id: 'sample-ada', kind: 'Practice', origin: 'Shared', startedAt: '2026-09-25T12:00:00+00:00', lapCount: 1, tracedLapCount: 1, bestLapSeconds: 124.38, sharedFrom: 'Ada Brandt', day: '2026-09-25', label: 'Shared by Ada Brandt' },
          { ...base[0], id: 'sample-m4-spa', context: { ...spaContext, carModel: 'BMW M4 LMGT3', carClass: 'GT3' }, classTag: 'LMGT3', make: 'BMW', startedAt: '2026-09-26T20:15:00+00:00', lapCount: 12, tracedLapCount: 12, bestLapSeconds: 138.402, day: '2026-09-26', label: 'Practice · 20:15' },
        ]
      : []
    // The Spa weekend was driven dry, under its plan (the id the host stamps on its laps); the rest
    // say nothing of their conditions and had no plan running.
    const spaWeekend = (entry) => entry.id.startsWith('sample-spa-')
    state.analysis.sessions = [...base, ...extra]
      .map((entry) => ({
        ...entry,
        runs: entry.sharedFrom || entry.origin === 'Imported' ? 0 : (runsOf[entry.id] ?? 2),
        wetness: spaWeekend(entry) ? 0 : (entry.wetness ?? null),
        planId: spaWeekend(entry) ? 'plan-spa-weekend' : (entry.planId ?? null),
      }))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    state.analysis.recording = params.get('recording')
    // Each session's CarMarks, as the host adds them (CorpusSession.Marks).
    const sessionMarks = (entry) => ({ car: entry.context?.carType ?? entry.context?.carModel ?? '', classTag: entry.classTag ?? null, make: entry.make ?? null, country: entry.country ?? null })
    for (const entry of state.analysis.sessions) entry.marks ??= sessionMarks(entry)
    if (state.analysis.session) state.analysis.session.marks ??= sessionMarks(state.analysis.session)
    // A lap's three sectors, as the host splits them (CorpusLap.Sectors): Spa's are about 32 %, 45 % and 23 %.
    const sectorsOf = (seconds) => [0.318, 0.452].map((share) => Math.round(seconds * share * 1000) / 1000)
    const withSectors = (lap) => {
      const [first, second] = sectorsOf(lap.lapTimeSeconds)
      return { ...lap, sectors: lap.sectors ?? [first, second, Math.round((lap.lapTimeSeconds - first - second) * 1000) / 1000] }
    }
    const session = state.analysis.session
    const lapOf = (sessionId, lapNumber, lapTimeSeconds, { sharedFrom = null, outing = 1, pitLane = false, startedAt = '2026-09-28T19:10:00+00:00', kind = 'Qualify' } = {}) => ({
      ...state.analysis.laps[0], sessionId, lapNumber, label: `Lap ${lapNumber}`, lapTimeSeconds, tier: 'FullTrace', hasChannels: true,
      detail: sharedFrom ? `Shared by ${sharedFrom} · ${localClock('2026-09-25T12:00:00+00:00')}` : `${kind} · ${localClock(startedAt)}`,
      unavailableReason: null, sharedFrom, traceId: `${sessionId}/${lapNumber}`, outing, pitLane, sessionStartedAt: sharedFrom ? '2026-09-25T12:00:00+00:00' : startedAt,
      // Ada's lap came with her notes, read-only here.
      notes: sharedFrom
        ? [
            { id: 'ada-c1', distanceMeters: 480, text: 'Brake at the 100 board, not before', author: sharedFrom, createdAt: '2026-09-25T12:10:00Z', mine: false },
            { id: 'ada-c3', distanceMeters: 3180, text: 'TC 5 from here: the rear steps out on exit', author: sharedFrom, createdAt: '2026-09-25T12:11:00Z', mine: false },
          ]
        : [],
    })
    const runOf = (sessionId, outing, number, laps, setup = null) => ({
      sessionId, outing, number, laps: laps.length, bestLapSeconds: Math.min(...laps.map((lap) => lap.lapTimeSeconds)), startedAt: null, setup, guess: null, pace: runPace(laps, true), startSettings: null,
    })
    if (params.get('analysis') === 'list' || params.get('analysis') === 'many') {
      state.analysis.session = null
      state.analysis.laps = []
      state.analysis.runs = []
      state.analysis.courseLaps = []
      state.analysis.courseRuns = []
    } else if (params.get('analysis') === 'lone') {
      // The GT3 practice at Spa: one run of twelve laps, out of the garage and back in.
      const m4 = state.analysis.sessions.find((entry) => entry.id === 'sample-m4-spa')
      const times = [146.2, 139.31, 138.402, 138.77, 138.95, 139.4, 138.61, 138.88, 139.12, 139.35, 139.6, 144.9]
      const laps = times.map((seconds, index) =>
        withSectors({
          ...lapOf('sample-m4-spa', index + 1, seconds, { pitLane: index === 0 || index === times.length - 1, startedAt: m4.startedAt, kind: 'Practice' }),
          context: { ...m4.context },
          frontCompound: 'Medium',
          rearCompound: 'Medium',
          notes: [],
        }),
      )
      state.analysis.session = m4
      state.analysis.laps = laps
      state.analysis.runs = [runOf('sample-m4-spa', 1, 1, laps, { snapshotId: 'gt3-quali@0', name: 'GT3 quali', setupId: 'gt3-quali' })]
      state.analysis.courseLaps = [...laps].sort((a, b) => a.lapTimeSeconds - b.lapTimeSeconds)
      state.analysis.courseRuns = state.analysis.runs
    } else if (session?.id === 'sample-spa-practice') {
      state.analysis.laps = state.analysis.laps.map(withSectors)
      const quali = [131.2, 124.877, 124.501, 133.04].map((seconds, index) => withSectors(lapOf('sample-spa-quali', index + 1, seconds, { pitLane: index === 0 || index === 3 })))
      const race = raceTimes.map((seconds, index) =>
        withSectors(lapOf('sample-spa-race', index + 1, seconds, { outing: index < 7 ? 1 : 2, pitLane: index === 6 || index === 7, startedAt: '2026-09-28T20:00:00+00:00', kind: 'Race' })),
      )
      state.analysis.courseLaps = [
        ...state.analysis.laps,
        ...quali,
        ...race,
        withSectors(lapOf('sample-ada', 1, 124.38, { sharedFrom: 'Ada Brandt' })),
      ].sort((a, b) => a.lapTimeSeconds - b.lapTimeSeconds)
      // Compare runs' choice: this session's runs, then the quali's one and the race's two (shared laps have none).
      state.analysis.courseRuns = [
        ...state.analysis.runs,
        runOf('sample-spa-quali', 1, 1, quali),
        runOf('sample-spa-race', 1, 1, race.filter((lap) => lap.outing === 1), { snapshotId: 'race-v3@0', name: 'Race v3', setupId: 'race-v3' }),
        runOf('sample-spa-race', 2, 2, race.filter((lap) => lap.outing === 2), { snapshotId: 'race-v3@0', name: 'Race v3', setupId: 'race-v3' }),
      ]
    }
  }

  // The host names cars by what they are, with the game's model beside it: the sample's older
  // model-named contexts get that shape here.
  if (!capture && state.analysis) {
    const names = { 'Porsche 963': 'Hypercar Porsche', 'BMW M4 LMGT3': 'LMGT3 BMW', 'Ferrari 499P': 'Hypercar Ferrari', 'Oreca 07': 'LMP2 ELMS' }
    const named = (entry) =>
      entry?.context && names[entry.context.carModel]
        ? { ...entry, context: { ...entry.context, carModel: names[entry.context.carModel], carType: entry.context.carModel, livery: null } }
        : entry
    state.analysis.sessions = state.analysis.sessions.map(named)
    state.analysis.laps = (state.analysis.laps ?? []).map(named)
    state.analysis.courseLaps = (state.analysis.courseLaps ?? []).map(named)
    state.analysis.session = named(state.analysis.session)
  }

  // `analysis=many`: years of racing (dozens of cars over every class and circuit, hundreds of
  // sessions) instead of the sample's seven, for the list's classes, Recent and "Show more".
  if (state.analysis && params.get('analysis') === 'many') {
    const template = state.analysis.sessions.find((entry) => !entry.sharedFrom) ?? state.analysis.sessions[0]
    const cars = [
      ['Hyper', 'Hypercar Porsche', 'Porsche 963'], ['Hyper', 'Hypercar Ferrari', 'Ferrari 499P'], ['Hyper', 'Hypercar Toyota', 'Toyota GR010'],
      ['Hyper', 'Hypercar Cadillac', 'Cadillac V-Series.R'], ['Hyper', 'Hypercar BMW', 'BMW M Hybrid V8'], ['Hyper', 'Hypercar Peugeot', 'Peugeot 9x8'],
      ['Hyper', 'Hypercar Alpine', 'Alpine A424'], ['Hyper', 'Hypercar Aston Martin', 'Aston Martin Valkyrie LMH'], ['Hyper', 'Hypercar Lamborghini', 'Lamborghini SC63'],
      ['LMP2', 'LMP2 WEC', 'Oreca 07'], ['LMP2_ELMS', 'LMP2 ELMS', 'Oreca 07'], ['LMP3', 'LMP3 Ligier', 'Ligier JS P325'],
      ['GT3', 'LMGT3 BMW', 'BMW M4 LMGT3'], ['GT3', 'LMGT3 Ferrari', 'Ferrari 296 LMGT3'], ['GT3', 'LMGT3 Porsche', 'Porsche 911 GT3 R LMGT3'],
      ['GT3', 'LMGT3 McLaren', 'McLaren 720S LMGT3 Evo'], ['GT3', 'LMGT3 Mercedes-AMG', 'Mercedes-AMG LMGT3'], ['GT3', 'LMGT3 Ford', 'Ford Mustang LMGT3'],
      ['GTE', 'LMGTE Ferrari', 'Ferrari 488 GTE EVO'], ['GTE', 'LMGTE Porsche', 'Porsche 911 RSR-19'],
      ['Innovative', 'Innovative Chevrolet', 'Chevrolet Camaro ZL1'],
    ]
    const tracks = [
      ['Circuit de Spa-Francorchamps', 125], ['Circuit de Spa-Francorchamps Endurance', 127], ['Circuit de la Sarthe', 206], ['Circuit de la Sarthe Mulsanne', 204],
      ['Autodromo Nazionale Monza', 96], ['Monza Curva Grande Circuit', 98], ['Fuji Speedway Classic', 89], ['Bahrain International Circuit', 110],
      ['Sebring International Raceway', 117], ['Algarve International Circuit', 99], ['Autodromo Enzo e Dino Ferrari', 92], ['Autódromo José Carlos Pace', 82],
    ]
    const kinds = ['Practice', 'Practice', 'Qualifying', 'Race']
    const many = []
    for (let index = 0; index < 340; index += 1) {
      // A few favourite cars and tracks get most of the driving, the rest a session here and there.
      const car = cars[index % 7 === 0 ? index % cars.length : index % 3]
      const [course, lap] = tracks[index % 5 === 0 ? index % tracks.length : index % 4]
      const kind = kinds[index % kinds.length]
      const startedAt = new Date(Date.parse('2026-11-15T20:00:00Z') - index * 2.3 * 86_400_000).toISOString()
      many.push({
        ...template, id: `many-${index}`, kind, origin: 'Recorded', sharedFrom: null, planId: null, startedAt, day: startedAt.slice(0, 10), runs: kind === 'Practice' ? 3 : 1,
        lapCount: kind === 'Race' ? 26 : 9, tracedLapCount: kind === 'Race' ? 26 : 9,
        bestLapSeconds: lap * (car[0] === 'GT3' || car[0] === 'GTE' ? 1.11 : 1) + ((index * 37) % 1000) / 600,
        label: `${kind} · 20:00`,
        context: { ...template.context, carClass: car[0], carModel: car[1], carType: car[2], trackCourse: course },
      })
    }
    state.analysis.sessions = [...many, ...state.analysis.sessions.filter((entry) => entry.sharedFrom)]
    state.analysis.session = null
  }

  // The Overview (`view=Home`): twelve weeks of racing up to today, so every chart has something to
  // draw — the Porsche at Spa most (getting faster), the Oreca at Le Mans, Monza, Imola in the BMW
  // and Bahrain — and friends' laps there (Ada at Spa and Monza, Jonas at Le Mans and Imola). Session
  // `ov-0` is today's: `recording=ov-0` makes it the running one. `overview=new` is a new driver:
  // no sessions and no plans (with `training=none&devices=none`, nothing picked or added either).
  if (!capture && state.analysis && params.get('view') === 'Home') {
    const template = state.analysis.sessions.find((entry) => !entry.sharedFrom) ?? state.analysis.sessions[0]
    const cars = {
      porsche: ['Hyper', 'Hypercar Porsche', 'Porsche 963'],
      oreca: ['LMP2_ELMS', 'LMP2 ELMS', 'Oreca 07'],
      bmw: ['GT3', 'LMGT3 BMW', 'BMW M4 LMGT3'],
    }
    const tracks = { spa: 'Circuit de Spa-Francorchamps', lemans: 'Circuit de la Sarthe', monza: 'Autodromo Nazionale Monza', imola: 'Autodromo Enzo e Dino Ferrari', bahrain: 'Bahrain International Circuit' }
    const countries = { spa: 'BE', lemans: 'FR', monza: 'IT', imola: 'IT', bahrain: 'BH' }
    const tags = { porsche: 'HYP', oreca: 'LMP2 ELMS', bmw: 'LMGT3' }
    const marksOf = (car, track) => ({ car: cars[car][2], classTag: tags[car], make: cars[car][2].split(' ')[0], country: countries[track] })
    const today = new Date()
    const at = (daysAgo, hour) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, 0).toISOString()
    // [days ago, hour, kind, car, track, best lap, laps]
    const driven = [
      [0, 19, 'Practice', 'porsche', 'spa', 125.263, 14], [2, 20, 'Qualifying', 'porsche', 'spa', 125.44, 6], [3, 19, 'Practice', 'porsche', 'spa', 125.81, 22],
      [5, 21, 'Race', 'oreca', 'lemans', 207.904, 18], [6, 20, 'Practice', 'oreca', 'lemans', 208.6, 12], [9, 19, 'Practice', 'porsche', 'spa', 125.97, 26],
      [11, 20, 'Practice', 'porsche', 'monza', 97.86, 30], [13, 18, 'Race', 'porsche', 'spa', 126.52, 24], [16, 19, 'Practice', 'porsche', 'spa', 126.4, 18],
      [17, 21, 'Practice', 'bmw', 'imola', 91.884, 20], [20, 20, 'Practice', 'porsche', 'spa', 126.84, 16], [23, 19, 'Practice', 'porsche', 'bahrain', 111.2, 15],
      [26, 20, 'Practice', 'porsche', 'spa', 127.12, 20], [29, 19, 'Practice', 'porsche', 'spa', 127.91, 12], [33, 20, 'Practice', 'oreca', 'lemans', 209.2, 10],
      [38, 19, 'Practice', 'porsche', 'monza', 98.4, 25], [44, 20, 'Race', 'porsche', 'spa', 128.2, 22], [51, 21, 'Practice', 'bmw', 'imola', 92.6, 18],
      [58, 19, 'Practice', 'porsche', 'spa', 128.6, 28], [64, 20, 'Practice', 'oreca', 'lemans', 210.1, 14], [71, 19, 'Practice', 'porsche', 'bahrain', 112.4, 16],
      [78, 20, 'Practice', 'porsche', 'spa', 129.3, 20],
    ]
    const sessionOf = ([daysAgo, hour, kind, car, track, best, laps], index) => ({
      ...template, id: `ov-${index}`, kind, origin: 'Recorded', sharedFrom: null, planId: null, startedAt: at(daysAgo, hour), day: at(daysAgo, hour).slice(0, 10),
      runs: kind === 'Practice' ? 2 : 1, lapCount: laps, tracedLapCount: laps, bestLapSeconds: best, wetness: 0,
      drivenSeconds: Math.round(laps * best * 1.03), cleanLaps: Math.round(laps * (0.78 + (index % 4) * 0.04)), marks: marksOf(car, track),
      context: { ...template.context, carClass: cars[car][0], carModel: cars[car][1], carType: cars[car][2], trackCourse: tracks[track] },
    })
    const friendOf = (who, car, track, best, index) => ({
      ...template, id: `ov-friend-${index}`, kind: 'Practice', origin: 'Shared', sharedFrom: who, planId: null, startedAt: at(40 + index, 12), day: at(40 + index, 12).slice(0, 10),
      runs: 0, lapCount: 1, tracedLapCount: 1, bestLapSeconds: best, drivenSeconds: best, cleanLaps: 1, marks: marksOf(car, track),
      context: { ...template.context, carClass: cars[car][0], carModel: cars[car][1], carType: cars[car][2], trackCourse: tracks[track] },
    })
    const friends = [friendOf('Ada Brandt', 'porsche', 'spa', 124.88, 0), friendOf('Jonas Weber', 'oreca', 'lemans', 206.992, 1), friendOf('Ada Brandt', 'porsche', 'monza', 97.98, 2), friendOf('Jonas Weber', 'bmw', 'imola', 91.64, 3)]
    state.analysis.sessions = params.get('overview') === 'new' ? [] : [...driven.map(sessionOf), ...friends, ...state.analysis.sessions]
    if (params.get('overview') === 'new') state.plans = []
  }
  // Every sample session's time on track and clean laps, as the host adds them (CorpusSession).
  if (!capture && state.analysis) {
    for (const entry of state.analysis.sessions) {
      entry.drivenSeconds ??= Math.round(entry.lapCount * (entry.bestLapSeconds ?? 0) * 1.03)
      entry.cleanLaps ??= Math.round(entry.lapCount * 0.8)
    }
  }

  // Each session's label as the host words it (LapCorpusFilter.Label): the kind and the start in
  // local time (`localClock`), as the session rows show it.
  if (!capture && state.analysis) {
    const hostLabel = (entry) => (entry.sharedFrom ? `Shared by ${entry.sharedFrom}` : `${entry.kind} · ${localClock(entry.startedAt)}`)
    for (const entry of state.analysis.sessions ?? []) entry.label = hostLabel(entry)
    if (state.analysis.session) state.analysis.session.label = hostLabel(state.analysis.session)
  }

  // What the host adds to every session from its circuit and class catalogs (CorpusSession):
  // the circuit, the layout within it, its country and the class as racing tags it.
  if (!capture && state.analysis) {
    const circuits = {
      'Circuit de Spa-Francorchamps': ['spa', 'Spa-Francorchamps', 'Grand Prix', 'BE'],
      'Circuit de Spa-Francorchamps Endurance': ['spa', 'Spa-Francorchamps', 'Endurance', 'BE'],
      'Circuit de la Sarthe': ['le-mans', 'Le Mans', '24 Heures du Mans', 'FR'],
      'Circuit de la Sarthe Mulsanne': ['le-mans', 'Le Mans', 'Mulsanne', 'FR'],
      'Autodromo Nazionale Monza': ['monza', 'Monza', 'Grand Prix', 'IT'],
      'Monza Curva Grande Circuit': ['monza', 'Monza', 'Curva Grande', 'IT'],
      'Fuji Speedway Classic': ['fuji', 'Fuji', 'Classic', 'JP'],
      'Bahrain International Circuit': ['bahrain', 'Bahrain', 'Grand Prix', 'BH'],
      'Sebring International Raceway': ['sebring', 'Sebring', 'International', 'US'],
      'Algarve International Circuit': ['algarve', 'Portimão', 'Grand Prix', 'PT'],
      'Autodromo Enzo e Dino Ferrari': ['imola', 'Imola', 'Grand Prix', 'IT'],
      'Autódromo José Carlos Pace': ['interlagos', 'Interlagos', 'Grand Prix', 'BR'],
    }
    const tags = { Hyper: 'HYP', Hypercar: 'HYP', LMP2_ELMS: 'LMP2 ELMS', LMP3: 'LMP3', GT3: 'LMGT3', GTE: 'GTE', Innovative: 'IC' }
    const tagOf = (carClass, carModel) => (carClass === 'LMP2' ? (/ELMS/.test(carModel) ? 'LMP2 ELMS' : 'LMP2') : (tags[carClass] ?? carClass ?? 'Other'))
    const withCatalog = (entry) => {
      if (!entry?.context) return entry
      const known = circuits[entry.context.trackCourse]
      const [circuitId, circuitName, layout, country] = known ?? [entry.context.trackCourse, entry.context.trackCourse, entry.context.trackCourse, null]
      const model = entry.context.carType || entry.context.carModel || ''
      const make = model.startsWith('Aston Martin') ? 'Aston Martin' : model.split(' ')[0] || null
      return { ...entry, circuitId, circuitName, layout, country, classTag: tagOf(entry.context.carClass, entry.context.carModel), make }
    }
    state.analysis.sessions = state.analysis.sessions.map(withCatalog)
    state.analysis.session = withCatalog(state.analysis.session)
  }

  // What one sheet holds: [tab, group, label, base step, the display a step reads as].
  const deg = (step) => `${(-2.5 + step * 0.1).toFixed(1)} deg`
  const SHEET = [
    ['Power', 'Fuel and energy', 'Fuel', 0, () => '17.0L (5.1 laps)'],
    ['Power', 'Fuel and energy', 'Virtual energy', 100, (step) => `${step}% (25.8 laps)`],
    ['Power', 'Electronics', 'TC map', 7, (step) => `${step}`],
    ['Power', 'Electronics', 'TC power cut', 6, (step) => `${step}`],
    ['Power', 'Hybrid', 'Regen level', 10, (step) => `${step * 17}kW`],
    ['Power', 'Differential', 'Power', 4, (step) => `${step * 5 + 10}%`],
    ['Power', 'Differential', 'Coast', 10, (step) => `${step * 5 + 10}%`],
    ['Power', 'Gearbox', 'Gear set', 0, (step) => (step > 0 ? 'Long' : 'Short')],
    ['WheelsAndBrakes', 'Brakes', 'Brake bias', 18, (step) => `${(60 - step * 0.45).toFixed(1)}:${(40 + step * 0.45).toFixed(1)}`],
    ['WheelsAndBrakes', 'Brakes', 'Brake migration', 0, (step) => `${(2.5 + step * 0.5).toFixed(1)}% F`],
    ['WheelsAndBrakes', 'Brakes', 'Brake pressure', 80, () => '120 kgf (100%)'],
    ['ChassisAndAero', 'Aero', 'Rear wing', 11, (step) => `P${step + 1}`],
    ['ChassisAndAero', 'Cooling', 'Water radiator', 4, (step) => `${step * 25}%`],
    ['ChassisAndAero', 'Cooling', 'Front brake ducts', 0, (step) => (step > 0 ? `${step * 25}% closed` : 'Open')],
    ['ChassisAndAero', 'Steering', 'Steering lock', 0, () => '527 (20) deg'],
    ['Suspension', 'Front', 'Anti-roll bar', 1, (step) => `P${step}`],
    ['Suspension', 'Rear', 'Anti-roll bar', 4, (step) => `P${step}`],
    ['Suspension', 'Front', 'Third spring', 1, (step) => `${step}`],
    ['Suspension', 'Rear', 'Third spring', 12, (step) => `${step}`],
    ['Dampers', 'Front', 'Third slow bump', 5, (step) => `${step + 1}`],
    ['Dampers', 'Rear', 'Third slow bump', 3, (step) => `${step + 1}`],
    ...['Front left', 'Front right', 'Rear left', 'Rear right'].flatMap((corner) => [
      ['Suspension', corner, 'Camber', corner.startsWith('Front') ? 15 : 10, deg],
      ['Suspension', corner, 'Spring', 3, (step) => `${step + 1}`],
      ['Suspension', corner, 'Ride height', corner.startsWith('Front') ? 0 : 5, (step) => `${(4 + step * 0.5).toFixed(1)} cm`],
      ['WheelsAndBrakes', corner, 'Tyre pressure', 0, (step) => `${131 + step} kPa`],
      ['WheelsAndBrakes', corner, 'Compound', 0, () => 'Medium'],
      ['Dampers', corner, 'Slow bump', 6, (step) => `${step + 1}`],
      ['Dampers', corner, 'Fast bump', 1, (step) => `${step + 1}`],
      ['Dampers', corner, 'Slow rebound', 2, (step) => `${step + 1}`],
      ['Dampers', corner, 'Fast rebound', 3, (step) => `${step + 1}`],
    ]),
  ]
  // One version's values: each setup moves about a third of its values a step or two off the base;
  // the right-hand corner usually follows the left one, so most axles read as one value. A version
  // Sprint saved (setups.save) is the one before it with the saved values on top.
  const sheetReadings = (id, versionId) => {
    const saves = setupSaves[id] ?? []
    const saved = saves.findIndex((save) => save.id === versionId)
    if (saved >= 0) {
      const before = sheetReadings(id, saved > 0 ? saves[saved - 1].id : `${id}@0`)
      const values = new Map(saves[saved].values.map((value) => [`${value.section}/${value.key}`, value]))
      return before.map((reading) => {
        const value = values.get(`${reading.section}/${reading.key}`)
        return value ? { ...reading, step: value.step, display: value.display } : reading
      })
    }
    let seed = [...versionId].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    const random = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32)
    const offsets = new Map()
    return SHEET.map(([tab, group, label, base, display]) => {
      const pair = `${tab}/${group.replace(/ (left|right)$/, '')}/${label}`
      const offset = group.endsWith('right') && offsets.has(pair) && random() < 0.9 ? offsets.get(pair) : random() < 0.35 ? Math.round(random() * 4 - 2) : 0
      offsets.set(pair, offset)
      const step = Math.max(0, base + offset)
      return { section: group.toUpperCase(), key: label, tab, group, label, display: display(step), step }
    })
  }
  // A setup's versions, newest first: Sprint's saves, then the game's (`<id>@<n>`, @0 the newest).
  const setupVersions = (item) => [
    ...(setupSaves[item.id] ?? []).map((save) => ({ id: save.id, savedAt: save.at, bySprint: save.byGame !== true })).reverse(),
    ...Array.from({ length: item.versions }, (_, index) => ({ id: `${item.id}@${index}`, savedAt: new Date(Date.parse(item.savedAt) - index * 86_400_000).toISOString(), bySprint: false })),
  ]
  // What a version changed from the one before it, as the host lists it (SetupLibrary.VersionsWithChanges).
  const versionChanges = (id, newer, older) => {
    if (!older) return { changes: [], changeCount: null }
    const before = new Map(sheetReadings(id, older.id).map((reading) => [`${reading.section}/${reading.key}`, reading]))
    const changes = sheetReadings(id, newer.id).flatMap((reading) => {
      const was = before.get(`${reading.section}/${reading.key}`)
      return was && was.step !== reading.step && was.display !== reading.display ? [{ label: reading.label, group: reading.group, from: was.display, to: reading.display }] : []
    })
    return { changes: changes.slice(0, 3), changeCount: changes.length }
  }
  const sampleSheet = (id, version) => {
    const item = sampleSetups.find((candidate) => candidate.id === id)
    if (!item) return null
    const listed = setupVersions(item)
    const versions = listed.map((each, index) => ({ ...each, isCurrent: index === 0, ...versionChanges(id, each, listed[index + 1]) }))
    const shown = version ? versions.find((candidate) => candidate.id === version) : versions[0]
    if (!shown) return null
    const readings = sheetReadings(id, shown.id)
    // The steps setups for this car have named (SetupLibrary.KnownSteps): this setup's versions, then the car's other setups.
    const known = new Map()
    for (const other of sampleSetups.filter((candidate) => candidate.car === item.car)) {
      for (const each of setupVersions(other)) {
        for (const reading of sheetReadings(other.id, each.id)) {
          const key = `${reading.section}/${reading.key}`
          if (!known.has(key)) known.set(key, { section: reading.section, key: reading.key, steps: new Map() })
          if (!/ [+\u2212] \d+$/.test(reading.display)) known.get(key).steps.set(reading.step, reading.display)
        }
      }
    }
    // The oldest version of a setup with several was kept before Sprint kept files (SetupLibrary.NoOriginal).
    const noOriginal = versions.length > 1 && shown.id === versions[versions.length - 1].id
    const exportUnavailable = noOriginal ? "Sprint kept this version's values but not its file, so it can't be exported." : null
    return {
      setup: item,
      versionId: shown.id,
      file: `${item.name}.svm`,
      readings,
      known: [...known.values()].map((entry) => ({ section: entry.section, key: entry.key, steps: [...entry.steps].map(([step, display]) => ({ step, display })) })),
      versions,
      exportUnavailable,
    }
  }
  // The files an import reviews (electron/main.ts sprint:setup-import-*): a setup shop's zip for the
  // Porsche at Spa, one of them a new version of a setup there, a loose file no track names, and a
  // readme the host skipped (SetupLibrary.ReviewImport: no setup).
  const tracksOfSetups = Object.keys(setupTracks).map((track) => ({ track, name: setupTracks[track][2] === 'National' ? track : setupTracks[track][1] }))
  const importReview = () => ({
    id: 'preview-review',
    files: [
      { key: 'a', fileName: 'Race v3.svm', source: 'Bealien_963_Spa.zip', car: 'Porsche 963', track: 'Spa', category: 'Race', conditions: 'Dry', style: 'Esport', replacesAt: ['Spa'] },
      { key: 'b', fileName: 'bA2_963_SPA_S_R_V3.svm', source: 'Bealien_963_Spa.zip', car: 'Porsche 963', track: 'Spa', category: 'Race', conditions: 'Dry', style: 'Safe', replacesAt: [] },
      { key: 'c', fileName: 'bA2_963_SPA_W_R_V3.svm', source: 'Bealien_963_Spa.zip', car: 'Porsche 963', track: 'Spa', category: 'Race', conditions: 'Wet', style: null, replacesAt: [] },
      { key: 'd', fileName: 'monza_low_df.svm', source: 'Bealien_963_Spa.zip', car: 'Porsche 963', track: null, category: null, conditions: null, style: null, replacesAt: [] },
    ],
    tracks: tracksOfSetups,
    skipped: ['readme.svm is no setup'],
  })

  const loading = params.get('loading') === '1'
  const never = () => new Promise(() => undefined)

  window.sprint = {
    // loading=1: the state load fails, so the shell shows and every page stays on its skeleton.
    getState: async () => {
      if (loading) throw new Error('[preview] loading=1: no state')
      return state
    },
    sendCommand: async (command) => {
      console.info('[preview] command', command)
      // The setups commands land on the sample list, so the next fetch shows them.
      const target = typeof command?.type === 'string' && command.type.startsWith('setups.') ? sampleSetups.find((candidate) => candidate.id === command.setupId) : null
      if (target && command.type === 'setups.tag') Object.assign(target, { category: command.category, conditions: command.conditions, style: command.style, taggedByDriver: true })
      if (target && command.type === 'setups.save') {
        const saves = (setupSaves[target.id] ??= [])
        saves.push({ id: `${target.id}@sprint${saves.length}`, at: new Date().toISOString(), values: command.values })
        target.savedAt = new Date().toISOString()
      }
      if (target && command.type === 'setups.newVariant') {
        const name = `${target.name} ${command.conditions} ${command.style}`
        sampleSetups.push({ ...target, id: `${target.id}-${command.conditions}-${command.style}`.toLowerCase(), name, conditions: command.conditions, style: command.style, version: null, versions: 1, savedAt: new Date().toISOString(), taggedByDriver: true })
      }
      if (command?.type === 'setups.restore' && recycled[command.setupId]) {
        sampleSetups.push(recycled[command.setupId])
        delete recycled[command.setupId]
      }
      if (command?.type === 'setups.import') {
        const review = importReview()
        for (const pick of command.files) {
          const file = review.files.find((candidate) => candidate.key === pick.key)
          const [base] = sampleSetups
          if (!file || !base || file.replacesAt.includes(pick.track)) continue
          const [circuitId, circuitName, layout, country] = setupTracks[pick.track]
          sampleSetups.push({ ...base, id: `imported-${file.key}`, name: file.fileName.replace(/\.svm$/, ''), track: pick.track, trackName: pick.track, circuitId, circuitName, layout, country, category: file.category, conditions: file.conditions, style: file.style, versions: 1, savedAt: new Date().toISOString(), taggedByDriver: false })
        }
      }
      return null
    },
    subscribe: (listener) => {
      stateListener = listener
      return () => {
        stateListener = null
      }
    },
    analysisTrace: async (sessionId, lapNumber) => (loading ? never() : capture ? (capture.traces?.[`${sessionId}/${lapNumber}`] ?? null) : sampleTrace(sessionId, lapNumber)),
    // A friend's lap file (electron/main.ts sprint:lap-open): read by the host, nothing filed yet.
    openLapFile: async () =>
      params.get('lapFile') === 'damaged'
        ? { outcome: 'Failed', error: 'That lap file is damaged and could not be read.' }
        : params.get('lapFile')?.startsWith('csv')
          ? { outcome: 'NeedsDetails', token: 'preview-lap-file', lapNumber: 5, lapTimeSeconds: 91.197, suggestedTrack: 'Watkins Glen International', picker: previewPicker({ game: '', car: '', track: '' }) }
        : {
            outcome: 'Ready', token: 'preview-lap-file', sharedBy: 'Ada Brandt', track: 'Circuit de Spa-Francorchamps', car: 'Porsche 963',
            lapTimeSeconds: 124.88, drivenAt: '2026-10-02T19:10:00+00:00', alreadyPresent: params.get('lapFile') === 'duplicate',
          },
    importLapFile: async () => ({ outcome: 'Imported', sharedBy: 'Ada Brandt', track: 'Circuit de Spa-Francorchamps', car: 'Porsche 963', lapTimeSeconds: 124.88 }),
    importTelemetryCsv: async (token, details) =>
      params.get('lapFile') === 'csvRefused'
        ? { outcome: 'Failed', error: 'This lap is 5448 m long and Monza is 5781 m. Pick the track it was driven on.' }
        : { outcome: 'Imported', sharedBy: details.driver || 'Unknown driver', track: details.track, car: details.car, lapTimeSeconds: 91.197 },
    discardLapFile: async () => null,
    // A capture holds no setups: the run's game folder was an empty stand-in (capture-run.mjs).
    setups: async () => (loading ? never() : capture ? { available: true, folder: null, setups: [] } : setupsMode === 'unavailable' ? { available: false, folder: null, setups: [] } : { available: true, folder: 'C:\\Games\\Le Mans Ultimate\\UserData\\player\\Settings', setups: sampleSetups, driven: setupLaps }),
    setupSheet: async (id, version) => {
      if (loading) return never()
      if (!version) gameSavesSoon(id)
      return sampleSheet(id, version)
    },
    // electron/main.ts sprint:setup-export: the save dialog is skipped; the host's answers are not.
    exportSetup: async (id) => {
      const item = sampleSetups.find((candidate) => candidate.id === id)
      if (!item) return { outcome: 'failed', error: 'That setup is no longer here.' }
      return params.get('setupExport') === 'refused'
        ? { outcome: 'failed', error: "Export saves a copy outside the game. To put a setup in the game, add it on the Setups page." }
        : { outcome: 'saved', fileName: `${item.name}.svm` }
    },
    // electron/main.ts sprint:setup-import-review and -pick: the zip read for review, without a dialog.
    reviewSetupImport: async () => ({ outcome: 'review', review: importReview() }),
    pickSetupImport: async () => ({ outcome: 'review', review: importReview() }),
    // electron/main.ts sprint:setup-delete: the file to the recycle bin; Undo (setups.restore) brings it back.
    deleteSetup: async (id) => {
      const index = sampleSetups.findIndex((candidate) => candidate.id === id)
      if (index < 0) return { outcome: 'failed', error: 'That setup is no longer here.' }
      recycled[id] = sampleSetups.splice(index, 1)[0]
      return { outcome: 'deleted' }
    },
    // How each version drove: "Race v3" on runs in two sessions (its older version too), "Quali" on one.
    setupDriven: async (id) => {
      const item = sampleSetups.find((candidate) => candidate.id === id)
      if (!item) return null
      const driven = {
        'race-v3@0': { laps: 4, sessions: 1, bestLapSeconds: 125.4, medianLapSeconds: 125.817, fuelPerLapLiters: 3.11, tyres: [{ front: 'Medium', rear: 'Medium', laps: 4 }] },
        'race-v3@1': { laps: 9, sessions: 2, bestLapSeconds: 125.263, medianLapSeconds: 125.64, fuelPerLapLiters: 3.09, tyres: [{ front: 'Medium', rear: 'Medium', laps: 6 }, { front: 'Soft', rear: 'Medium', laps: 3 }] },
        'quali@0': { laps: 2, sessions: 1, bestLapSeconds: 126.204, medianLapSeconds: 126.204, fuelPerLapLiters: 3.05, tyres: [{ front: 'Medium', rear: 'Medium', laps: 2 }] },
      }
      const none = { laps: 0, sessions: 0, bestLapSeconds: null, medianLapSeconds: null, fuelPerLapLiters: null, tyres: [] }
      return Array.from({ length: item.versions }, (_, index) => ({ versionId: `${id}@${index}`, ...(driven[`${id}@${index}`] ?? none) }))
    },
    // A few made-up lines, oldest first as the host sends them, so Help's Logs have rows; the level
    // and text filters apply as the host's do.
    diagnosticsLogs: async (level, text) => {
      const order = ['Debug', 'Info', 'Warn', 'Error', 'Fatal']
      const at = (time) => `2026-09-28T${time}Z`
      const lines = [
        { timestamp: at('11:16:01'), level: 'Info', message: 'Sprint 1.0.0 started (Stable).', exception: null },
        { timestamp: at('11:16:02'), level: 'Info', message: 'LMU shared memory opened.', exception: null },
        { timestamp: at('11:16:03'), level: 'Info', message: 'BavarianSimTec Omega PRO V2 connected, sending at 30 fps.', exception: null },
        { timestamp: at('11:16:03'), level: 'Warn', message: 'USBD480 NX50: no USB interface matched VID=0x16C0 PID=0x08A6.', exception: null },
        { timestamp: at('11:18:40'), level: 'Info', message: 'Session started: Circuit de Spa-Francorchamps, Race.', exception: null },
        { timestamp: at('11:24:55'), level: 'Error', message: "Couldn't reach the update server (timed out after 10 s).", exception: null },
      ]
      return lines.filter((line) => order.indexOf(line.level) >= order.indexOf(level) && line.message.toLowerCase().includes((text ?? '').toLowerCase()))
    },
    // A plan's target choices, resolved over the payload's own lap history the way the host's
    // PlanTargetResolver does: per session kind, the fastest/median/slowest valid lap and every lap.
    // `forKind` 'Qualifying' offers only laps with their line, as the host does.
    planTargets: async (planId, forKind) => {
      if (capture) return capture.planTargets?.[planId] ?? { scopes: [] }
      const plan = (state.plans ?? []).find((candidate) => candidate.id === planId)
      if (!plan) return { scopes: [] }
      const sessions = (state.lapHistory ?? []).filter((session) => session.context?.trackCourse === plan.track && session.context?.carModel === plan.car)
      const scopeOf = { Practice: 'Practice', Qualifying: 'Qualifying' }
      const scopes = ['Qualifying', 'Practice'].flatMap((kind) => {
        const laps = sessions
          .filter((session) => session.kind === kind)
          .flatMap((session) => (session.laps ?? []).filter((lap) => lap.isValid && (forKind !== 'Qualifying' || lap.referenceCurve)).map((lap) => ({ session, lap })))
          .sort((a, b) => a.lap.lapTimeSeconds - b.lap.lapTimeSeconds)
        if (laps.length === 0) return []
        const option = ({ session, lap }, statistic) => ({
          scope: scopeOf[kind], programType: null, statistic, lapTimeSeconds: lap.lapTimeSeconds, sampleSize: laps.length,
          lapSessionId: session.id, lapNumber: lap.lapNumber, lapSessionStartedAt: session.startedAt, tierNote: 'time only',
        })
        // As the host: the clean laps are within 7 % of the fastest; their lower median is the pace,
        // the clean lap nearest the average of the five fastest the best-5 figure.
        const clean = laps.filter((entry) => entry.lap.lapTimeSeconds <= laps[0].lap.lapTimeSeconds * 1.07)
        const pace = clean[Math.floor((clean.length - 1) / 2)]
        const average = clean.slice(0, 5).reduce((sum, entry) => sum + entry.lap.lapTimeSeconds, 0) / Math.min(5, clean.length)
        const best5 = clean.reduce((best, entry) => (Math.abs(entry.lap.lapTimeSeconds - average) < Math.abs(best.lap.lapTimeSeconds - average) ? entry : best))
        const fastest = option(laps[0], 'Fastest')
        const options = forKind === 'Qualifying' ? [fastest, option(best5, 'BestFiveAverage'), option(pace, 'CleanPace')] : [option(pace, 'CleanPace'), option(best5, 'BestFiveAverage'), fastest]
        return [{
          scope: scopeOf[kind], programType: null, label: kind, sampleSize: laps.length,
          options,
          laps: laps.map((entry) => option(entry, 'Custom')),
        }]
      })
      return { scopes }
    },
    // The New plan dialog's choices, derived from the payload's own lap history the way the
    // host derives them (distinct, sorted; per game), prefilled from the remembered context.
    planContext: async () => {
      const contexts = (state.lapHistory ?? []).map((session) => session.context ?? {})
      const distinct = (values) => [...new Set(values.filter((value) => typeof value === 'string' && value.length > 0))].sort((a, b) => a.localeCompare(b))
      const games = distinct(contexts.map((context) => context.game))
      const seen = state.settings?.lastSeenContext ?? {}
      // What the host's SessionPlannerController.Detect would say about the payload's live session.
      const session = state.telemetry?.frame?.session ?? {}
      const detect = params.get('detect')
      const context = detect === 'none' ? { game: '', car: '', track: '' } : { game: session.game ?? '', car: session.car ?? '', track: session.track ?? '' }
      const picker = previewPicker(context)
      // The host names the live car as its laps are filed (CarNames); the sample names its model.
      if (context.car) context.car = previewPicker.nameOf(context.car)
      const timed = session.maxLaps > 0 ? ['LapBased', session.maxLaps] : session.totalSessionTime > 0 ? ['TimeBased', session.totalSessionTime / 60] : ['Unknown', 0]
      const [raceLengthFormat, raceLengthValue] = detect ? ['Unknown', 0] : timed
      const hasFuelHistory = !detect
      const missingFields = [
        ...(context.game && context.car && context.track ? [] : ['Context']),
        ...(raceLengthFormat === 'Unknown' ? ['RaceLength'] : []),
        ...(hasFuelHistory ? [] : ['Fuel']),
      ]
      return {
        detection: { context, raceLengthFormat, raceLengthValue, hasFuelHistory, missingFields },
        prefill: { game: seen.game ?? '', car: seen.car ?? '', track: seen.track ?? '' },
        games,
        tracks: distinct(contexts.map((context) => context.trackCourse)),
        cars: distinct(contexts.map((context) => context.carModel)),
        byGame: games.map((game) => {
          const own = contexts.filter((context) => context.game === game)
          return { game, tracks: distinct(own.map((context) => context.trackCourse)), cars: distinct(own.map((context) => context.carModel)) }
        }),
        picker,
      }
    },
    // The plan dialogs' fuel calculator (POST /api/planner/fuel-estimate) over the payload's own lap
    // history, the way the host's RaceFuelEstimate.ForInputs works it out: medians of the valid laps,
    // a typed figure over the history's, the race cut into tanks. `detect=partial` has no laps here.
    planFuelEstimate: async (request) => {
      const median = (values) => {
        const sorted = [...values].sort((a, b) => a - b)
        const middle = Math.floor(sorted.length / 2)
        return sorted.length === 0 ? null : sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
      }
      const sessions = params.get('detect') === 'partial'
        ? []
        : (state.lapHistory ?? []).filter((session) => session.context?.trackCourse === request.track && (previewPicker.nameOf ?? ((name) => name))(session.context?.carModel) === request.car)
      const laps = sessions.flatMap((session) => (session.laps ?? []).filter((lap) => lap.isValid && lap.lapTimeSeconds > 0))
      const times = laps.map((lap) => lap.lapTimeSeconds)
      const used = laps.map((lap) => lap.fuelUsedLiters).filter((liters) => typeof liters === 'number' && liters > 0)
      const tanks = sessions.map((session) => session.context?.fuelCapacityLiters).filter((liters) => typeof liters === 'number' && liters > 0)
      const history = { lapTimeSeconds: median(times), lapTimeLaps: times.length, fuelPerLapLiters: median(used), fuelLaps: used.length, tankLiters: tanks.length > 0 ? Math.max(...tanks) : null }
      // A refused figure still answers the history, as the host does: it depends only on the car and track.
      if (request.avgLapTimeSeconds !== null && (request.avgLapTimeSeconds < 10 || request.avgLapTimeSeconds > 1800)) {
        return { outcome: 'Invalid', error: 'avgLapTimeSeconds must be from 10 to 1800 seconds', history }
      }
      const figure = (typed, value, count) => (typed > 0 ? { value: typed, source: 'Plan', laps: 0 } : value !== null ? { value, source: 'History', laps: count } : null)
      const lapTime = figure(request.avgLapTimeSeconds, history.lapTimeSeconds, history.lapTimeLaps)
      const fuelPerLap = figure(request.fuelPerLapLiters, history.fuelPerLapLiters, history.fuelLaps)
      const reserveLaps = request.fuelReserveLaps
      const length = request.raceLengthValue
      const raceLaps = request.raceLengthFormat === 'LapBased' && length > 0 ? Math.round(length)
        : request.raceLengthFormat === 'TimeBased' && length > 0 && lapTime ? Math.ceil((length * 60) / lapTime.value) : null
      const totalLiters = raceLaps !== null && fuelPerLap ? (raceLaps + reserveLaps) * fuelPerLap.value : null
      // The race's tank limit holds the car's tank (or stands in for it); the energy is not modelled here.
      const limit = request.tankLimitLiters > 0 ? request.tankLimitLiters : null
      const tankLiters = history.tankLiters !== null && limit !== null ? Math.min(history.tankLiters, limit) : history.tankLiters ?? limit
      let stints = null
      if (totalLiters !== null && tankLiters !== null) {
        const perStint = Math.max(1, Math.floor(tankLiters / fuelPerLap.value))
        const liters = []
        for (let left = raceLaps + reserveLaps; left > 0; left -= perStint) liters.push(Math.min(perStint, left) * fuelPerLap.value)
        stints = { lapsPerStint: perStint, liters, limitedBy: 'Fuel' }
      }
      return { outcome: 'Ready', history, estimate: { laps: raceLaps, lapTime, fuelPerLap, reserveLaps, totalLiters, tankLiters, stints, energyPerLap: null } }
    },
    resultsImportScan: async (includeDeclined) =>
      (params.get('import') === 'offer' || firstRun !== null) && !includeDeclined
        ? {
            entries: ['practice-1.xml', 'practice-2.xml', 'quali.xml', 'race.xml'],
            counts: [
              { kind: 'Practice', count: 2 },
              { kind: 'Qualifying', count: 1 },
              { kind: 'Race', count: 1 },
            ],
          }
        : { entries: [], counts: [] },
    resultsImport: async (entries) => ({ outcome: 'Imported', importedCount: entries.length }),
    resultsImportDecline: async () => null,
    subscribeUpdates: (listener) => {
      const update = params.get('update')
      const statuses = {
        1: { kind: 'available', version: '0.3.0' },
        available: { kind: 'available', version: '0.3.0' },
        downloading: { kind: 'downloading', version: '0.3.0', percent: 42 },
        installing: { kind: 'installing', version: '0.3.0' },
        checking: { kind: 'checking' },
        idle: { kind: 'idle' },
        failed: { kind: 'failed', reason: 'net::ERR_INTERNET_DISCONNECTED' },
        unsupported: { kind: 'unsupported' },
      }
      setTimeout(() => listener(statuses[update] ?? { kind: 'up-to-date' }), 0)
      return () => undefined
    },
    checkUpdates: async () => null,
    installUpdate: async () => null,
    // Any password signs in except "wrong", which shows the error.
    signIn: async (serverUrl, email, password) =>
      password === 'wrong' ? { ok: false, error: 'Invalid credentials.' } : { ok: true },
    signInWithDiscord: () =>
      discord === 'fail'
        ? Promise.resolve({ outcome: 'Failed', error: 'Registration is closed on this server.' })
        : new Promise((resolve) => {
            pendingDiscord = resolve
          }),
    cancelDiscordSignIn: async () => {
      pendingDiscord?.({ outcome: 'Cancelled', error: '' })
      pendingDiscord = null
    },
    serverInfo: async () => ({ reachable: true, instanceName: 'Sprint', allowRegistration: true, discordSignIn: discord === '1' || discord === 'fail' }),
    signOut: async () => null,
    // Long enough for the scan bar to show; a real sweep takes a few seconds.
    discoverServers: () =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ servers: params.get('servers') === 'none' ? [] : [{ url: 'http://192.168.1.20:8080', version: '0.1.0' }] }), 1200),
      ),
    syncUp: async () => syncReport(14, 0),
    syncDown: async () => syncReport(0, 3),
    subscribeHud: (listener) => {
      const windowId = params.get('hud')
      if (windowId) hudMessages(windowId, params.get('hudArranging') === '1').forEach((message, index) => setTimeout(() => listener(message), index * 30))
      return () => undefined
    },
    resizeHud: () => undefined,
    openDashDesigner: async (dashId) => {
      console.info('[preview] open dash designer', dashId)
      return null
    },
    openPitWall: async (target) => {
      console.info('[preview] open pit wall', target)
      return null
    },
    pitWallTrace: async (lap) => samplePitWallTrace(lap),
    openDebugWindow: async () => {
      console.info('[preview] open debug window')
      return null
    },
    // The debug window (debug=1): one message, as Electron sends one per state poll.
    subscribeDebug: (listener) => {
      const timer = setTimeout(() => listener(sampleDebugMessage()), 0)
      return () => clearTimeout(timer)
    },
    setDebugOnTop: (onTop) => console.info('[preview] debug window on top', onTop),
  }

  // What /api/debug says mid-race at Spa: a wheel screen sending, a browser display nobody
  // watches, an armed plan and its targets. `debugHost=none` is a Release host without the
  // endpoint, `fullscreen=1` a game in exclusive fullscreen, `onTop=1` the toggle on.
  function sampleDebugMessage() {
    const onTop = params.get('onTop') === '1'
    if (params.get('debugHost') === 'none') return { snapshot: null, error: 'Runtime 404: ', statePollMs: 9, onTop }
    const corner = (position, temps, brake, wear) => ({
      position, tempInner: temps[0], tempMiddle: temps[1], tempOuter: temps[2], tempCore: temps[1] + 6,
      pressureKPa: 172.4, wearPercent: wear, brakeTemp: brake, compound: 'Medium',
    })
    return {
      statePollMs: 9,
      onTop,
      error: null,
      snapshot: {
        telemetry: { source: 'Le Mans Ultimate', state: 'Connected', detail: null, hz: 49.8, frameAgeMs: 23, lastFrameValid: true, invalidReason: null },
        session: {
          game: 'Le Mans Ultimate', track: 'Circuit de Spa-Francorchamps', trackLengthMeters: 7004, car: 'Porsche 963', carClass: 'Hypercar',
          type: 'Race', phase: 'Green', inCar: true, lap: 12, maxLaps: 0, sessionTimeSeconds: 1563.2, timeRemainingSeconds: 4236.8,
          position: 3, totalPositions: 24, currentLapTime: 71.284, lastLapTime: 128.912, bestLapTime: 128.403, targetLapTime: 128.403,
          delta: -0.214, sector: 2, lapValid: true, inPitLane: false, inGarage: false, pitState: 'None',
        },
        car: {
          speedKph: 251.4, gear: 6, rpm: 7820, maxRpm: 8500, throttle: 1, throttleApplied: 0.86, brake: 0, brakeApplied: 0, clutch: 0, steering: -0.04,
          fuelLiters: 54.3, fuelCapacityLiters: 90, fuelPerLapLiters: 3.21, brakeBiasRear: 0.44, pitLimiter: false,
          electronics: { tc: 3, tcMax: 11, tcCut: 2, tcCutMax: 5, tcSlip: 0, tcSlipMax: 0, tcActive: false, abs: 0, absMax: 0, motorMap: 2, motorMapMax: 4, migration: 3, migrationMax: 6 },
          virtualEnergy: 812, stateOfCharge: 0.62,
          corners: [corner('FrontLeft', [88, 91, 86], 612, 96.4), corner('FrontRight', [90, 92, 87], 598, 96.1), corner('RearLeft', [84, 86, 83], 455, 97.2), corner('RearRight', [85, 87, 84], 449, 97)],
        },
        screens: [
          { deviceId: 'sample-vocore', name: 'Wheel screen', driver: 'vocore', width: 800, height: 480, refreshHz: 60, state: 'Connected', detail: null, fps: 29.8, renderMs: 3.1, usbMs: 8.7, totalMs: 11.8, framesSent: 41_286, framesUnchanged: 512, framesFailed: 0, viewers: null },
          { deviceId: 'sample-browser', name: 'Tablet', driver: 'browser', width: 1280, height: 800, refreshHz: 30, state: 'WaitingForViewer', detail: null, fps: 0, renderMs: null, usbMs: null, totalMs: null, framesSent: 0, framesUnchanged: 0, framesFailed: 0, viewers: 0 },
        ],
        sprint: {
          targets: { lapTimeSeconds: 128.403, fuelPerLapLiters: 3.1, referenceLapSeconds: 128.403 },
          plan: { id: 'plan-spa-6h', name: 'Spa 6h', status: 'Tracking', mode: 'Planned', avgLapTimeSeconds: null, fuelPerLapLiters: 3.1 },
          hud: { open: false, arranging: false, exclusiveFullscreen: params.get('fullscreen') === '1' },
          link: { phase: 'Connected', role: 'Driver', path: 'LocalNetwork', roundTripMs: 4, sampleRate: 30, lossPercent: 0, peerApp: '0.4.2', peerMatch: 'Same', detail: null },
          recorder: { sessionId: 'sample-race', kind: 'Race', track: 'Circuit de Spa-Francorchamps', car: 'Porsche 963', startedAt: '2026-11-13T19:30:00+00:00', laps: 11, lastLapFuelLiters: 3.24 },
          timings: { stateAssembledMs: 3.4, publishTickMs: 0.21 },
        },
      },
    }
  }

  // Pages are reached through the app's own input paths, so the preview adds
  // nothing to production code: Alt+1..8 (⌘1..8 with platform=mac) for the
  // primary pages (shell/nav.ts order) and a click on the rail's area for the footer pages.
  // The rail's order (shell/nav.ts primaryNav), which is the Alt+1..7 / ⌘1..7 order.
  const primaryOrder = ['Home', 'Analysis', 'SessionPlanner', 'Setups', 'Dashes', 'Devices', 'RaceEngineer']
  // The modifier the shell listens for (shell/shortcuts.ts): Command on mac, Alt/Ctrl elsewhere.
  const mac = params.get('platform') === 'mac'

  const openView = (view) => {
    const index = primaryOrder.indexOf(view)
    if (index >= 0) {
      window.dispatchEvent(new KeyboardEvent('keydown', { [mac ? 'metaKey' : 'altKey']: true, code: `Digit${index + 1}`, key: String(index + 1), bubbles: true }))
      return
    }
    // By its view, not its name: Settings' name says when an update is out.
    const item = document.querySelector(`.app-rail-item[data-view="${view}"]`)
    if (item instanceof HTMLElement) item.click()
    else console.warn(`[preview] unknown view "${view}"`)
  }

  const whenShellReady = (run) => {
    const timer = setInterval(() => {
      // The app shell, a designer window (designer=<dashId>), a pit wall window, the debug window or the first-run setup, once its state has loaded.
      if (!document.querySelector('.app.ready, .designer.ready, .first-run, .pw-bar, .debug-bar')) return
      clearInterval(timer)
      run()
    }, 20)
  }

  // Clicks each `click=` selector in order, each once it exists (or gives up on it after 2s),
  // so a screenshot can show a state that needs input: a selected row, an open dialog, a tab.
  const clickInOrder = (selectors) => {
    const [step, ...rest] = selectors
    if (!step) return
    // `selector@0.46`: a click that far across the element, e.g. a place along a chart's SVG.
    const at = /^(.*)@(\d*\.?\d+)$/.exec(step)
    const selector = at ? at[1] : step
    const across = at ? Number(at[2]) : null
    const started = Date.now()
    const timer = setInterval(() => {
      // Any element (an SVG too), not only an HTMLElement.
      const element = document.querySelector(selector)
      if (!element && Date.now() - started < 2000) return
      clearInterval(timer)
      if (!element) console.warn(`[preview] nothing matches click selector "${selector}"`)
      else if (across === null && element instanceof HTMLElement) element.click()
      else {
        const box = element.getBoundingClientRect()
        element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + box.width * (across ?? 0.5), clientY: box.top + box.height / 2 }))
      }
      setTimeout(() => clickInOrder(rest), 50)
    }, 20)
  }

  // Focuses the `focus=` selector once the clicks are done and it exists, for what only focus or
  // hover shows: a chart's tooltip, a row's ⋯ button.
  const focusLater = (step) => {
    if (!step) return
    const at = /^(.*)@(\d*\.?\d+)$/.exec(step)
    const selector = at ? at[1] : step
    const started = Date.now()
    const timer = setInterval(() => {
      const element = document.querySelector(selector)
      if (!(element instanceof HTMLElement) && Date.now() - started < 2500) return
      clearInterval(timer)
      if (element instanceof HTMLElement) {
        element.focus()
        const box = element.getBoundingClientRect()
        const where = { bubbles: true, clientX: box.left + box.width * (at ? Number(at[2]) : 0.5), clientY: box.top + box.height / 2 }
        element.dispatchEvent(new PointerEvent('pointerover', where))
        if (at) element.dispatchEvent(new PointerEvent('pointermove', where))
      } else console.warn(`[preview] nothing matches focus selector "${selector}"`)
    }, 20)
  }

  // Empties the `clear=` text box once the clicks are done, through React's own input path (the value
  // setter React tracks, then `input`), as the driver deleting what it holds. `leave` then dispatches
  // `focusout` as tabbing away would: the hidden window never moves focus by itself.
  const clearLater = (selector, leave) => {
    if (!selector) return
    const started = Date.now()
    const timer = setInterval(() => {
      const element = document.querySelector(selector)
      if (!(element instanceof HTMLInputElement) && Date.now() - started < 2500) return
      clearInterval(timer)
      if (!(element instanceof HTMLInputElement)) {
        console.warn(`[preview] nothing matches clear selector "${selector}"`)
        return
      }
      element.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, '')
      element.dispatchEvent(new Event('input', { bubbles: true }))
      if (leave) setTimeout(() => element.dispatchEvent(new FocusEvent('focusout', { bubbles: true })), 50)
    }, 20)
  }

  // Types each `type=<css selector>=<text>` into its text box once the clicks are done, through
  // React's own input path, as clearLater empties one.
  const typeLater = (steps) => {
    steps.forEach((step) => {
      const split = step.lastIndexOf('=')
      const selector = step.slice(0, split)
      const text = step.slice(split + 1)
      const started = Date.now()
      const timer = setInterval(() => {
        const element = document.querySelector(selector)
        if (!(element instanceof HTMLInputElement) && Date.now() - started < 2500) return
        clearInterval(timer)
        if (!(element instanceof HTMLInputElement)) {
          console.warn(`[preview] nothing matches type selector "${selector}"`)
          return
        }
        element.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, text)
        element.dispatchEvent(new Event('input', { bubbles: true }))
      }, 20)
    })
  }

  // Right-clicks the `context=` selector once the clicks are done (`selector@0.3`: that far across),
  // for what only a context menu shows.
  const contextLater = (step) => {
    if (!step) return
    const at = /^(.*)@(\d*\.?\d+)$/.exec(step)
    const selector = at ? at[1] : step
    const started = Date.now()
    const timer = setInterval(() => {
      const element = document.querySelector(selector)
      if (!element && Date.now() - started < 2500) return
      clearInterval(timer)
      if (!element) {
        console.warn(`[preview] nothing matches context selector "${selector}"`)
        return
      }
      const box = element.getBoundingClientRect()
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: box.left + box.width * (at ? Number(at[2]) : 0.5), clientY: box.top + box.height / 2 }))
    }, 20)
  }

  // Presses the pointer on the `press=` selector and lets go (what selects a widget on the dash
  // designer's canvas), or with `drag=<selector>@<dx>,<dy>` presses it and moves that many pixels
  // without letting go, for what only shows mid-drag (a resize's ghost and its tag).
  const pointerLater = (step, hold) => {
    if (!step) return
    const at = /^(.*)@(-?\d+),(-?\d+)$/.exec(step)
    const selector = at ? at[1] : step
    const started = Date.now()
    const timer = setInterval(() => {
      const element = document.querySelector(selector)
      if (!element && Date.now() - started < 2500) return
      clearInterval(timer)
      if (!element) {
        console.warn(`[preview] nothing matches ${hold ? 'drag' : 'press'} selector "${selector}"`)
        return
      }
      const box = element.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      const event = (type, dx, dy) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x + dx, clientY: y + dy })
      element.dispatchEvent(event('pointerdown', 0, 0))
      if (!hold) setTimeout(() => element.dispatchEvent(event('pointerup', 0, 0)), 50)
      else setTimeout(() => element.dispatchEvent(event('pointermove', Number(at?.[2] ?? 0), Number(at?.[3] ?? 0))), 50)
    }, 20)
  }

  // Presses each `key=` on whatever has focus once the focus step ran, through the app's own
  // keyboard handling (React listens at the root, so a bubbling keydown reaches it).
  const pressKeys = (keys) => {
    keys.forEach((key, index) =>
      setTimeout(() => {
        const target = document.activeElement ?? document.body
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      }, 100 * index),
    )
  }

  // Picks an option in each `select=<css selector>=<value>` native select, through React's own
  // change handling (the native value setter, then a bubbling change), e.g. what the dash
  // designer's canvas shows: `select=select[aria-label="Dash shows"]=pit` (URL-encoded).
  const selectLater = (steps) => {
    steps.forEach((step) => {
      const split = step.lastIndexOf('=')
      const selector = step.slice(0, split)
      const value = step.slice(split + 1)
      const started = Date.now()
      const timer = setInterval(() => {
        const element = document.querySelector(selector)
        if (!element && Date.now() - started < 2500) return
        clearInterval(timer)
        if (!(element instanceof HTMLSelectElement)) {
          console.warn(`[preview] no select matches "${selector}"`)
          return
        }
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(element, value)
        element.dispatchEvent(new Event('change', { bubbles: true }))
      }, 20)
    })
  }

  whenShellReady(() => {
    const view = params.get('view')
    if (view && view !== 'Home') openView(view)
    if (params.get('palette') === '1') {
      window.dispatchEvent(new KeyboardEvent('keydown', { [mac ? 'metaKey' : 'ctrlKey']: true, key: 'k', code: 'KeyK', bubbles: true }))
    }
    selectLater(params.getAll('select'))
    clickInOrder(params.getAll('click'))
    const focusAt = 50 * (params.getAll('click').length + 1)
    setTimeout(() => clearLater(params.get('clear'), params.get('blur') === '1'), focusAt)
    setTimeout(() => typeLater(params.getAll('type')), focusAt)
    setTimeout(() => focusLater(params.get('focus')), focusAt)
    setTimeout(() => contextLater(params.get('context')), focusAt)
    setTimeout(() => pointerLater(params.get('press'), false), focusAt)
    setTimeout(() => {
      const selector = params.get('dblclick')
      const element = selector ? document.querySelector(selector) : null
      if (element) element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      else if (selector) console.warn(`[preview] nothing matches dblclick selector "${selector}"`)
    }, focusAt + 150)
    setTimeout(() => pointerLater(params.get('drag'), true), focusAt + 300)
    // The focus step waits up to 2.5s for its element; keys go after it has had time to land.
    if (params.getAll('key').length > 0) setTimeout(() => pressKeys(params.getAll('key')), focusAt + 1500)
  })
})()
