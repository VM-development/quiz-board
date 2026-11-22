import { useEffect, useRef, useState } from 'react'
import { initialState, newRun, viewFor, type Game, type PublicView, type Runtime } from '@quiz/shared'
import { ClueCard } from '../board/ClueCard'
import type { ServerClock } from '../net/useServer'
import '../board/board.css'
import { useT } from '../i18n'

const runtime: Runtime = {
  bootId: '',
  roomCode: '',
  joinUrl: '',
  lang: 'uk', // unused: ClueCard reads the language from the host page's LangProvider
  wifi: null,
  connected: [],
  buzz: { openAt: null, optionsShownAt: 0 },
  lockedUntil: null,
  timer: { endsAt: null },
  buzzTest: null,
  glass: { tier: 'auto', highContrast: false, theme: 'dark' },
}
const clock: ServerClock = { now: () => performance.now(), uncertainty: () => 0 }

/**
 * "Preview as board" (spec §8): the board's own ClueCard, laid out at the window's size and scaled down to the panel.
 * ponytail: ddConfirmed is set so a Daily Double previews its clue instead of the full-screen splash.
 */
export function Preview({ game, clueId, revealed }: { game: Game; clueId: string; revealed: boolean }) {
  const { t } = useT()
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.25)
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setScale(el.clientWidth / window.innerWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const state = { ...initialState(), phase: 'clue' as const, current: { ...newRun(clueId, null), optionsShown: true, revealed, ddConfirmed: true } }
  const view = viewFor(game, state, 'board') as PublicView
  return (
    <div ref={box} className="ce-preview" style={{ aspectRatio: `${window.innerWidth} / ${window.innerHeight}` }} aria-label={t('editor.boardPreview')} role="img">
      <div className="ce-preview-stage" style={{ transform: `scale(${scale})` }} ref={(el) => el?.setAttribute('inert', '')}>
        <div className="board">{view.current && <ClueCard view={view} runtime={runtime} clock={clock} gameId={game.id} />}</div>
      </div>
    </div>
  )
}
