import { useState } from 'react'
import { tp, type HostView, type Runtime } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { Qr } from '../ui/Qr'
import { BuzzerTest } from './BuzzerTest'
import type { Send } from './CluePanel'
import { PlayersTable } from './ScoresPanel'
import { TeamsPanel } from './TeamsPanel'

/** The lobby in three steps: how players join, who has joined, and whether the game is ready to start. */
export function HostLobby({
  view,
  rt,
  send,
  problems,
  onStart,
  accounts,
}: {
  view: HostView
  rt: Runtime
  send: Send
  problems: number
  onStart: () => void
  /** Accounts on: the host can ask for a new room code. */
  accounts: boolean
}) {
  const { lang, t } = useT()
  const { state } = view
  const [copied, setCopied] = useState(false)
  const [showTest, setShowTest] = useState(false)
  const copy = () =>
    void (navigator.clipboard?.writeText(rt.joinUrl) ?? Promise.reject(new Error('no clipboard'))).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 2000)
      },
      () => window.prompt(t('host.copyLink'), rt.joinUrl), // no clipboard access (plain http from another device): show it to copy by hand
    )
  const offline = state.players.filter((p) => !rt.connected.includes(p.id)).map((p) => p.name)
  const checks: { ok: boolean; text: string }[] = [
    { ok: problems === 0, text: problems === 0 ? t('host.ready.noProblems') : tp(lang, 'host.problems', problems) },
    { ok: (rt.host?.boards ?? 0) > 0, text: t((rt.host?.boards ?? 0) > 0 ? 'host.ready.boardOpen' : 'host.ready.boardClosed') },
    state.players.length === 0
      ? { ok: false, text: t('host.ready.nobody') }
      : { ok: offline.length === 0, text: offline.length === 0 ? t('host.ready.allOnline') : t('host.ready.offline', { names: offline.join(', ') }) },
  ]

  return (
    <div className="h-lobby">
      <Glass variant="panel" as="section" className="h-join">
        <span className="h-label">{t('host.joinHere')}</span>
        <Qr text={rt.joinUrl} size={200} />
        <div className="h-code">{rt.roomCode}</div>
        <div className="h-joinlink" data-testid="host-join-link">
          {rt.joinUrl}
        </div>
        <div className="h-row">
          <Glass variant="button" as="button" pressable data-testid="host-copy-link" onClick={copy}>
            {copied ? t('host.copied') : t('host.copyLink')}
          </Glass>
          {accounts && (
            <Glass variant="button" as="button" level="quiet" data-testid="host-new-room" onClick={() => window.confirm(t('host.newRoomConfirm')) && send({ type: 'newRoom' })}>
              {t('host.newRoom')}
            </Glass>
          )}
        </div>
      </Glass>

      <div className="h-lobby-main">
        <Glass variant="panel" as="section">
          <h2>
            {t('host.playersStep')} <span className="muted">({state.players.length})</span>
          </h2>
          <PlayersTable state={state} rt={rt} send={send} />
        </Glass>
        {view.game.settings.teamMode && <TeamsPanel state={state} send={send} />}

        <Glass variant="panel" as="section" className="h-ready" data-testid="host-ready">
          <h2>{t('host.readyStep')}</h2>
          <ul className="h-checks">
            {checks.map((c) => (
              <li key={c.text} className={c.ok ? 'ok' : 'todo'}>
                <span aria-hidden="true">{c.ok ? '✓' : '!'}</span> {c.text}
              </li>
            ))}
          </ul>
          <div className="h-row">
            <Glass variant="button" as="button" pressable hero level="primary" size="big" data-testid="host-action-start" onClick={onStart}>
              {t('host.start')}
            </Glass>
            {!rt.buzzTest && (
              <Glass variant="button" as="button" level="quiet" onClick={() => send({ type: 'buzzTest', action: 'on' })}>
                {t('host.testBuzzers')}
              </Glass>
            )}
          </div>
        </Glass>

        <details className="h-fold" open={showTest || !!rt.buzzTest} onToggle={(e) => setShowTest(e.currentTarget.open)}>
          <summary>{t('host.buzzerTiming')}</summary>
          <BuzzerTest state={state} rt={rt} send={send} />
        </details>
      </div>
    </div>
  )
}
