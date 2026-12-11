import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { PALETTES, gameProblems, t, tp, type EventPayload, type Me, type MsgKey, type Values } from '@quiz/shared'
import { api } from '../net/api'
import { SignInForm } from '../account/SignInForm'
import { useServer } from '../net/useServer'
import { errorText } from '../ui/errors'
import { LangProvider, pickLang, useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'
import { readPin, savePin } from './pin'
import { BuzzerTest } from './BuzzerTest'
import { SettingsForm } from './SettingsForm'
import { GameControl } from './GameControl'
import { PlayersTable } from './ScoresPanel'
import { TeamsPanel } from './TeamsPanel'
import { Editor } from '../editor/Editor'
import { EditOther } from '../editor/EditOther'
import { Library } from './library/Library'
import './host.css'
import './library/library.css'

function PinForm({ wrong, onPin }: { wrong: boolean; onPin: (pin: string) => void }) {
  const { lang, t } = useT()
  const [pin, setPin] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pin) onPin(pin)
  }
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>{t('host.pinTitle')}</h1>
        <input type="password" aria-label={t('host.pinTitle')} value={pin} inputMode="numeric" onChange={(e) => setPin(e.target.value)} autoFocus />
        {wrong && <p className="warn">{errorText('bad-pin', lang)}</p>}
        <Glass variant="button" as="button" type="submit" pressable>
          {t('host.pinOpen')}
        </Glass>
      </Glass>
    </main>
  )
}

type Tab = 'play' | 'edit' | 'library'
const readTab = (): Tab => {
  try {
    const v = localStorage.getItem('host-tab')
    if (v === 'edit' || v === 'library') return v
  } catch {
    /* storage blocked: default tab */
  }
  return 'play'
}

export function HostPage() {
  const [tab, setTabState] = useState<Tab>(readTab)
  const setTab = (v: Tab) => {
    setTabState(v)
    try {
      localStorage.setItem('host-tab', v)
    } catch {
      /* ignore */
    }
  }
  const [confirmStart, setConfirmStart] = useState(false)
  const [editId, setEditId] = useState<string | null>(null) // a library game open in the editor; null = the game on the board
  const [me, setMe] = useState<Me | null>(null) // accounts on: who is signed in; null without accounts
  const anyway = useRef<HTMLElement>(null)
  const [pin, setPin] = useState(readPin)
  const s = useServer('host', { pin })
  const lang = pickLang(s.runtime?.lang)
  const T = (key: MsgKey, values?: Values) => t(lang, key, values) // outside LangProvider: the provider wraps what this returns
  const phase = s.view?.role === 'host' ? s.view.state.phase : undefined
  useEffect(() => {
    if (phase !== 'lobby') setConfirmStart(false)
  }, [phase])
  useEffect(() => {
    if (confirmStart) anyway.current?.focus()
  }, [confirmStart])
  const err = s.error
  const [hidden, setHidden] = useState<typeof err>(null)
  useEffect(() => {
    if (!err) return
    const id = window.setTimeout(() => setHidden(err), 4000) // each error is a new object, so a repeat shows again
    return () => window.clearTimeout(id)
  }, [err])

  const signedIn = s.status === 'open' && s.view?.role === 'host' && !!s.runtime?.imageBase
  useEffect(() => {
    if (signedIn) api.me().then(setMe, () => setMe(null))
  }, [signedIn])

  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} palette={PALETTES[0]}>
      <LangProvider lang={s.runtime?.lang}>{node}</LangProvider>
    </GlassShell>
  )

  if (s.status === 'refused') {
    const code = s.error?.code
    if (code === 'signed-out') return shell(<SignInForm />)
    if (code === 'pin-required' || code === 'bad-pin')
      return shell(
        <PinForm
          wrong={code === 'bad-pin'}
          onPin={(p) => {
            savePin(p)
            setPin(p)
          }}
        />,
      )
    return shell(
      <main className="center">
        <Glass variant="card">
          <h1>{errorText(code, lang)}</h1>
        </Glass>
      </main>,
    )
  }
  if (s.view?.role !== 'host' || !s.runtime?.host)
    return shell(
      <main className="center">
        <Glass variant="pill" as="p">
          {T('host.connecting')}
        </Glass>
      </main>,
    )

  const { state } = s.view
  const rt = s.runtime
  const board = rt.host?.board // set only after the board stepped its glass down
  const cmd = (c: EventPayload) => s.send({ type: 'cmd', cmd: c })
  const problems = gameProblems(s.view.game).length
  const boardGameId = s.view.game.id
  const start = () => {
    setConfirmStart(false)
    cmd({ type: 'gameStart' })
  }

  return shell(
    <main className={`host${state.phase === 'lobby' ? '' : ' host--game'}${tab === 'edit' ? ' host--wide' : ''}`}>
      <Glass variant="panel" as="header" hero className="host-bar">
        <h1>{T('host.title')}</h1>
        <span>
          {T('host.room')} <b>{rt.roomCode}</b>
        </span>
        {s.runtime.imageBase && state.phase === 'lobby' && (
          <Glass variant="button" as="button" pressable data-testid="host-new-room" onClick={() => window.confirm(T('host.newRoomConfirm')) && s.send({ type: 'newRoom' })}>
            {T('host.newRoom')}
          </Glass>
        )}
        <a href={`/board?room=${rt.roomCode}`} target="_blank" rel="noreferrer">
          {T('host.openBoard')}
        </a>
        {me && (
          <span className="host-me">
            <b data-testid="host-me">{me.name}</b>{' '}
            {me.role === 'admin' && (
              <Glass
                variant="button"
                as="button"
                pressable
                data-testid="host-invite"
                onClick={() => void api.invite().then(({ link }) => window.prompt(T('host.invitePrompt'), link), () => {})}
              >
                {T('host.invite')}
              </Glass>
            )}{' '}
            <Glass variant="button" as="button" pressable data-testid="host-signout" onClick={() => void api.logout().then(() => location.reload())}>
              {T('host.signOut')}
            </Glass>
          </span>
        )}
        {board && (
          <Glass variant="pill" as="span" className="h-health" title={T('host.boardHealthHint')}>
            {T('host.boardHealth', { tier: board.tier, fps: Math.round(board.fps) })}
          </Glass>
        )}
        {state.phase === 'lobby' && (
          <Glass variant="button" as="button" pressable hero data-testid="host-action-start" onClick={() => (problems ? setConfirmStart(true) : start())}>
            {T('host.start')}
          </Glass>
        )}
      </Glass>
      <Glass variant="panel" as="section" className="host-tabs" aria-label={T('host.sections')}>
        {(['play', 'edit', 'library'] as const).map((k) => (
          <Glass key={k} variant="button" as="button" pressable aria-pressed={tab === k} data-testid={`tab-${k}`} onClick={() => setTab(k)}>
            {T(`host.tab.${k}`)}
          </Glass>
        ))}
      </Glass>
      {confirmStart && state.phase === 'lobby' && (
        <Glass variant="panel" as="section" role="group" aria-label={T('host.startWarning')}>
          <p>
            {tp(lang, 'host.problems', problems)}. {T('host.startAnywayAsk')}
          </p>
          <Glass variant="button" as="button" pressable ref={anyway} data-testid="host-start-anyway" onClick={start}>
            {T('host.startAnyway')}
          </Glass>{' '}
          <Glass
            variant="button"
            as="button"
            pressable
            onClick={() => {
              setConfirmStart(false)
              setEditId(null) // the problems are in the game on the board
              setTab('edit')
            }}
          >
            {T('host.edit')}
          </Glass>
        </Glass>
      )}
      {err && err !== hidden && (
        <Glass variant="pill" className="warn">
          {errorText(err.code, lang)}
        </Glass>
      )}
      {tab === 'edit' ? (
        editId && editId !== s.view.game.id ? (
          <EditOther id={editId} onBack={() => setEditId(null)} />
        ) : (
          // keyed: on a game switch the old editor unmounts and flushes its last edit with its own revision
          <Editor key={s.view.game.id} game={s.view.game} rev={s.runtime.host?.gameRev} started={state.phase !== 'lobby'} />
        )
      ) : tab === 'library' ? (
        <Library
          view={s.view}
          onEdit={(id) => {
            setEditId(id === boardGameId ? null : id)
            setTab('edit')
          }}
        />
      ) : state.phase === 'lobby' ? (
        <>
          <Glass variant="panel" as="section">
            <h2>{T('host.playersCount', { count: state.players.length })}</h2>
            <PlayersTable state={state} rt={rt} send={s.send} />
          </Glass>
          {s.view.game.settings.teamMode && <TeamsPanel state={state} send={s.send} />}
          <BuzzerTest state={state} rt={rt} send={s.send} />
        </>
      ) : (
        <GameControl view={s.view} runtime={rt} send={s.send} clock={s.clock} />
      )}
      {tab === 'play' && <SettingsForm host={s.runtime.host} phase={state.phase} send={s.send} ownServer={!s.runtime.imageBase} />}
    </main>,
  )
}
