import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { paletteForRound, t, viewFor, type PublicView } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'
import { HostDock } from '../host/HostDock'
import { readPin } from '../host/pin'
import { useServer } from '../net/useServer'
import { errorText } from '../ui/errors'
import { LangProvider, pickLang } from '../i18n'
import { ScoreStrip } from '../ui/ScoreStrip'
import './board.css'
import { ClueCard } from './ClueCard'
import { FinalStage } from './FinalStage'
import { Grid } from './Grid'
import { Lobby } from './Lobby'
import { Podium } from './Podium'
import { useStepDownReport } from './useStepDownReport'

const SPRING_FALLBACK = 'cubic-bezier(.2,.9,.3,1.2)'
const CARD = '[data-testid="clue-card"]'

/**
 * Tile → card morph (spec §9.4). The shown view trails the server's by one swap so the swap can be wrapped:
 * a View Transition with the tile and the card sharing `view-transition-name: clue`, else a WAAPI FLIP from the
 * tile's rect. Reduced motion: a plain cross-fade (View Transition without the shared name) or no animation.
 */
function useMorph(next: PublicView | null): PublicView | null {
  const [shown, setShown] = useState(next)
  const latest = useRef(next)
  latest.current = next
  const pending = useRef(false)
  const flipFrom = useRef<DOMRect | null>(null)

  useLayoutEffect(() => {
    if (next === shown || pending.current) return
    const clueId = shown?.phase === 'board' && next?.phase === 'clue' ? next.current?.clueId : undefined
    const tile = clueId ? document.querySelector<HTMLElement>(`[data-testid="tile-${clueId}"]`) : null
    if (!tile) return setShown(next)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    if ('startViewTransition' in document) {
      if (!reduce) tile.style.setProperty('view-transition-name', 'clue')
      pending.current = true
      let card: HTMLElement | null = null
      const t = document.startViewTransition(() => {
        pending.current = false
        flushSync(() => setShown(latest.current))
        card = document.querySelector<HTMLElement>(CARD)
        if (!reduce) card?.style.setProperty('view-transition-name', 'clue')
      })
      void t.finished
        .finally(() => {
          tile.style.removeProperty('view-transition-name')
          card?.style.removeProperty('view-transition-name')
        })
        .catch(() => {})
      return
    }
    if (!reduce) flipFrom.current = tile.getBoundingClientRect()
    setShown(next)
  }, [next, shown])

  useLayoutEffect(() => {
    const from = flipFrom.current
    flipFrom.current = null // consumed or not, it never animates a later unrelated card
    const card = from && document.querySelector<HTMLElement>(CARD)
    if (!from || !card) return
    const to = card.getBoundingClientRect()
    const frames = [
      { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
      { transformOrigin: '0 0', transform: 'none' },
    ]
    const spring = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim()
    try {
      card.animate(frames, { duration: 400, easing: spring || SPRING_FALLBACK })
    } catch {
      card.animate(frames, { duration: 400, easing: SPRING_FALLBACK })
    }
  })

  return shown
}

export function BoardPage({ host }: { host: boolean }) {
  // accounts on: the room in the address says whose board this is. Without accounts there is one game and no room is needed.
  const room = host ? undefined : new URLSearchParams(location.search).get('room')?.toUpperCase() || undefined
  const s = useServer(host ? 'host' : 'board', { pin: host ? readPin() : undefined, room, board: host })
  const onStepDown = useStepDownReport(s.send)
  const hostView = s.view?.role === 'host' ? s.view : null
  const pub = useMemo(() => (s.view?.role === 'host' ? (viewFor(s.view.game, s.view.state, 'board') as PublicView) : s.view), [s.view])
  const view = useMorph(pub)
  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} palette={paletteForRound(view?.roundIndex ?? 0)} onStepDown={host ? undefined : onStepDown}>
      <LangProvider lang={s.runtime?.lang}>{node}</LangProvider>
    </GlassShell>
  )
  if (s.status === 'refused')
    return shell(
      <main className="center">
        <Glass variant="card">
          <h1>{errorText(s.error?.code, pickLang(s.runtime?.lang))}</h1>
        </Glass>
      </main>,
    )
  if (!view || !s.runtime)
    return shell(
      <main className="center">
        <Glass variant="pill" as="p">
          {t(pickLang(s.runtime?.lang), 'board.connecting')}
        </Glass>
      </main>,
    )
  const rt = s.runtime
  const gameId = view.board.gameId
  const cur = view.current
  // who is answering now (same rule as the phones): nobody once the clue is done
  const done = !cur || cur.revealed || (cur.ddPlayerId !== null ? Object.keys(cur.judgments).length > 0 : Object.values(cur.judgments).some(Boolean))
  const answerer = done
    ? undefined
    : cur.ddPlayerId !== null
      ? cur.ddConfirmed
        ? view.players.find((p) => p.id === cur.ddPlayerId)?.scorerId
        : undefined
      : cur.buzzLocked
        ? cur.queue.find((q) => !(q.scorerId in cur.judgments))?.scorerId
        : undefined
  const dock = hostView && <HostDock view={hostView} runtime={rt} send={s.send} clock={s.clock} />
  if (view.phase === 'lobby')
    return shell(
      <>
        <Lobby view={view} runtime={rt} />
        {dock}
      </>,
    )
  return shell(
    <main className="board">
      {view.phase === 'podium' ? (
        <Podium view={view} />
      ) : (
        <>
          {view.phase === 'board' && <Grid view={view} />}
          {view.phase === 'clue' && cur && <ClueCard key={cur.clueId} view={view} runtime={rt} clock={s.clock} gameId={gameId} />}
          {view.phase === 'final' && view.final && <FinalStage view={view} runtime={rt} clock={s.clock} gameId={gameId} />}
          <div className="b-scores">
            <ScoreStrip players={view.players} teams={view.teams} teamMode={view.board.teamMode} scores={view.scores} highlight={answerer ? [answerer] : undefined} marks={cur?.revealed ? cur.judgments : undefined} />
          </div>
        </>
      )}
      {dock}
    </main>,
  )
}
