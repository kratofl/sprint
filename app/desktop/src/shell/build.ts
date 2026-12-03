/**
 * Which build is running, for the status bar's tag and version. A dev run (Vite's dev
 * server) names its git branch, since its version is always the 0.1.0 placeholder and the
 * branch tells worktrees apart. A packaged build is a pre-release when its version carries a
 * suffix (0.2.1-alpha.1), stable otherwise. Stable builds get no tag.
 */
export type RunningBuild =
  | { kind: 'development'; branch: string | null }
  | { kind: 'pre-release'; version: string }
  | { kind: 'stable'; version: string }

/** Null while a packaged build's version is still unknown (the host has not answered yet). */
export function describeBuild(dev: boolean, branch: string | null, version: string | null): RunningBuild | null {
  if (dev) return { kind: 'development', branch }
  if (version === null) return null
  return version.includes('-') ? { kind: 'pre-release', version } : { kind: 'stable', version }
}

/** A Sprint mark the driver picked (host `AppSettings.Logo`); none picked is null, the build's own. */
export type AppLogo = 'Stable' | 'Beta' | 'Dev'

/** A Sprint mark by its colour: red for dev, green for beta, orange for a release. */
export type SprintMark = 'dev' | 'beta' | 'stable'

/** The mark to wear: the picked one, or the build's own (orange while a packaged build's version is unknown). */
export function markFor(build: RunningBuild | null, logo: AppLogo | null): SprintMark {
  if (logo === 'Dev') return 'dev'
  if (logo === 'Beta') return 'beta'
  if (logo === 'Stable') return 'stable'
  return build?.kind === 'development' ? 'dev' : build?.kind === 'pre-release' ? 'beta' : 'stable'
}
