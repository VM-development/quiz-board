import { useCallback } from 'react'
import type { ClientMsg, Tier } from '@quiz/shared'

/** The GlassShell `onStepDown` handler for the board: tells the host the glass stepped down (spec §9.3). */
export function useStepDownReport(send: (m: ClientMsg) => void): (tier: Tier, fps: number) => void {
  return useCallback((tier: Tier, fps: number) => send({ type: 'boardHealth', tier, fps: Math.min(1000, Math.round(fps)) }), [send])
}
