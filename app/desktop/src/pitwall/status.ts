import type { LiveLink } from '../bridge'
import type { StatusTone } from '../shell/Status'
import { playerOf } from './timing'

/**
 * What a pit wall window's status bar says about the link: linked to the driver followed, with the
 * round trip and the telemetry frames arriving per second, and whether they share a plan;
 * reconnecting; or not linked. Figures are null while they do not apply.
 */
export type LinkStatus = { tone: StatusTone; label: string; roundTrip: string | null; tfps: string | null; planShared: boolean }

export function linkStatus(link: LiveLink): LinkStatus {
  if (link.phase === 'Connected') {
    const player = link.pitWall ? playerOf(link.pitWall.field) : null
    const { roundTripMs, sampleRate } = link.health
    return {
      tone: 'success',
      label: player ? `Linked to ${player.driver}` : 'Linked',
      roundTrip: roundTripMs !== null ? `${roundTripMs} ms` : null,
      tfps: `${sampleRate.toFixed(0)} TFPS`,
      planShared: link.pitWall !== null && link.pitWall.plan !== null,
    }
  }
  if (link.phase === 'Interrupted') return { tone: 'warning', label: 'Reconnecting', roundTrip: null, tfps: null, planShared: false }
  return { tone: 'neutral', label: 'Not linked', roundTrip: null, tfps: null, planShared: false }
}
