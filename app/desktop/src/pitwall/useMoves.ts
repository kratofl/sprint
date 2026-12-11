import { useEffect, useState } from 'react'
import { bridge } from '../bridge'
import { EMPTY_MOVES, type PitWallMoves } from './pitWallData'

/** How often the moves are asked for: 30 fps, the rate the driver's desktop sends them at. */
const MOVES_MS = 33

/**
 * What moved since the newest board, asked of the host 30 times a second while `enabled` and the
 * window is not minimised, so the map and the tyres move between the state polls (`withMoves`).
 * One request at a time; nothing moved while disabled.
 */
export function useMoves(enabled: boolean): PitWallMoves {
  const [moves, setMoves] = useState<PitWallMoves>(EMPTY_MOVES)

  useEffect(() => {
    if (!enabled) {
      setMoves(EMPTY_MOVES)
      return
    }
    let alive = true
    let inFlight = false
    const load = () => {
      if (document.hidden || inFlight) return
      inFlight = true
      bridge
        .pitWallMoves()
        .then((next) => {
          if (alive) setMoves(next)
        })
        .catch((failure: unknown) => console.error('Pit wall moves failed', failure))
        .finally(() => {
          inFlight = false
        })
    }
    load()
    const timer = window.setInterval(load, MOVES_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [enabled])

  return moves
}
