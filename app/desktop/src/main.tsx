// Shared primitives first, so every view's CSS (imported through App) lands after them
// in the bundle and can adjust a primitive with an ordinary selector.
import './styles.css'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { HudWindow } from './hud/HudWindow'
import { DashDesigner } from './designer/DashDesigner'
import { PitWallRoot } from './pitwall/PitWallRoot'
import { pitWallRoute } from './pitwall/route'
import { platform } from './platform'
import { keepKeysInOpenSelect } from './shell/selectKeys'
import { SplashWindow } from './splash/SplashWindow'

// One bundle serves every surface: the app shell, the training HUD's windows (electron/hud.ts),
// the dash designer's windows (electron/designerWindows.ts), the pit wall's
// (electron/pitWallWindows.ts), the launch splash (electron/main.ts) and, in dev runs, the debug
// window (electron/debugWindow.ts). The query string picks.
const hudWindow = new URLSearchParams(window.location.search).has('hud')
const designerDashId = new URLSearchParams(window.location.search).get('designer')
const pitWall = pitWallRoute(window.location.search)
const splash = new URLSearchParams(window.location.search).has('splash')

// The dev debug window (?debug=1, electron/debugWindow.ts). Like the mockups, only a dev run and the
// preview harness build it; a packaged build drops the window and everything in it.
const DebugWindow = import.meta.env.DEV || import.meta.env.MODE === 'preview' ? lazy(() => import('./debug/DebugWindow')) : null
const debugWindow = DebugWindow !== null && new URLSearchParams(window.location.search).has('debug')

// A design mockup (?mockup=<name>&variant=A|B|C, mockup/mockup.ts). The mode is a build-time
// constant, so every build but the preview harness's (--mode preview) drops this, mockups and all.
const MockupRoot = import.meta.env.MODE === 'preview' ? lazy(() => import('./mockup/MockupRoot')) : null
const mockupName = MockupRoot ? new URLSearchParams(window.location.search).get('mockup') : null

// The HUD sits on a game image, not on the app, so it is dark glass whatever the OS theme is.
if (hudWindow) {
  document.documentElement.dataset.theme = 'dark'
  document.documentElement.dataset.surface = 'hud'
}

// The designer fills its own window edge to edge: no app minimum width, no page scrollbar.
if (designerDashId) document.documentElement.dataset.surface = 'designer'

// The pit wall fills its window too, from a full screen down to one tile.
if (pitWall) document.documentElement.dataset.surface = 'pitwall'

// The splash is a small window of its own: no app minimum width.
if (splash) document.documentElement.dataset.surface = 'splash'

// The debug window is narrow: no app minimum width.
if (debugWindow) document.documentElement.dataset.surface = 'debug'

// On a Mac the title bars leave room for the traffic lights (styles.css, end of file). The lights keep
// their size in screen pixels while the page zooms, so the insets divide by the page zoom: the
// window's outer width (screen pixels; the frame is hidden) over its inner width (page pixels).
document.documentElement.dataset.platform = platform
if (platform === 'mac') {
  const fitChromeZoom = (): void => {
    // An offscreen or not yet shown window can report 0: anything outside the zoom range counts as 1.
    const ratio = window.innerWidth > 0 ? window.outerWidth / window.innerWidth : 1
    const zoom = ratio >= 0.25 && ratio <= 5 ? ratio : 1
    document.documentElement.style.setProperty('--chrome-zoom', String(Math.round(zoom * 100) / 100))
  }
  fitChromeZoom()
  window.addEventListener('resize', fitChromeZoom)
}

// A dev run's window says so (the page title is the window's title in the taskbar); Electron gives it
// its own app id and icon (electron/main.ts).
if (import.meta.env.DEV && document.title === 'Sprint') document.title = 'Sprint Dev'

keepKeysInOpenSelect()

createRoot(document.getElementById('root')!).render(
  MockupRoot && mockupName ? (
    <Suspense>
      <MockupRoot name={mockupName} variant={new URLSearchParams(window.location.search).get('variant')} />
    </Suspense>
  ) : hudWindow ? (
    <HudWindow />
  ) : designerDashId ? (
    <DashDesigner dashId={designerDashId} />
  ) : pitWall ? (
    <PitWallRoot route={pitWall} />
  ) : splash ? (
    <SplashWindow />
  ) : DebugWindow && debugWindow ? (
    <Suspense>
      <DebugWindow />
    </Suspense>
  ) : (
    <App />
  ),
)
