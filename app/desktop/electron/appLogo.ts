import { isRecord } from './frames.js'

/** A Sprint mark the driver picked (host `AppSettings.Logo`, in the state's settings); null: the build's own. */
export type AppLogo = 'Stable' | 'Beta' | 'Dev'

/** The running build by the mark it ships with: red dev, green beta, orange release. */
export type BuildMark = 'dev' | 'beta' | 'stable'

/** The logo the state's settings name; null (the build's own) until the host has answered, or when none was picked. */
export function readLogo(state: unknown): AppLogo | null {
  if (!isRecord(state) || !isRecord(state.settings)) return null
  const logo = state.settings.logo
  return logo === 'Stable' || logo === 'Beta' || logo === 'Dev' ? logo : null
}

/** The window icon (a file in resources/) for a logo on a build. */
export function iconFile(logo: AppLogo | null, build: BuildMark): string {
  const mark: BuildMark = logo === null ? build : logo === 'Dev' ? 'dev' : logo === 'Beta' ? 'beta' : 'stable'
  return mark === 'dev' ? 'icon-dev.png' : mark === 'beta' ? 'icon-beta.png' : 'icon.png'
}
