import type { SprintState } from '../bridge'
import sprintMark from '../assets/sprint-mark.svg'
import sprintMarkBeta from '../assets/sprint-mark-beta.svg'
import sprintMarkDev from '../assets/sprint-mark-dev.svg'
import { parseUpdatesInfo } from '../views/SettingsUpdates'
import { describeBuild, type RunningBuild, type SprintMark } from './build'

/** The build this window runs: Vite's dev flag and branch, else the host's version. Null until a packaged build's version is known. */
export const currentBuild = (sprint: SprintState | null): RunningBuild | null =>
  describeBuild(import.meta.env.DEV, __SPRINT_DEV_BRANCH__, sprint ? (parseUpdatesInfo(sprint)?.version ?? null) : null)

/** Each mark's picture and name. */
export const MARKS: Record<SprintMark, { src: string; alt: string }> = {
  dev: { src: sprintMarkDev, alt: 'Sprint, development build' },
  beta: { src: sprintMarkBeta, alt: 'Sprint beta' },
  stable: { src: sprintMark, alt: 'Sprint' },
}

/**
 * The Sprint mark at the top of a rail, as the window's icon is: the build's colour (red for a dev
 * run, green for a beta, orange for a release) unless Settings › Appearance picked another
 * (`markFor` in build.ts).
 */
export function BuildMark({ mark }: { mark: SprintMark }) {
  return <img src={MARKS[mark].src} alt={MARKS[mark].alt} />
}
