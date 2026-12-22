import type { SetupItem } from './SetupsDomain'
import { ClassTag, Flag, MakerLogo } from './CarBadges'

/** The setup's car (logo, name, class) over its track (flag, name), under its name in a panel. */
export function SetupWhere({ setup }: { setup: SetupItem }) {
  return (
    <span className="setups-where">
      <span className="setups-where-line">
        <MakerLogo make={setup.make} small />
        {setup.car}
        <ClassTag tag={setup.classTag} />
      </span>
      <span className="setups-where-line">
        <Flag country={setup.country} />
        {setup.trackName}
      </span>
    </span>
  )
}
