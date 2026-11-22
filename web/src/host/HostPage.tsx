import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { PALETTES, gameProblems, type EventPayload } from '@quiz/shared'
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
import { Library } from './library/Library'
import './host.css'
import './library/library.css'

function PinForm({ wrong, onPin }: { wrong: boolean; onPin: (pin: string) => void }) {
  const { lang } = useT()
  const [pin, setPin] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pin) onPin(pin)
  }
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>Host PIN</h1>
        <input value={pin} inputMode="numeric" onChange={(e) => setPin(e.target.value)} autoFocus />
        {wrong && <p className="warn">{errorText('bad-pin', lang)}</p>}
        <Glass variant="button" as="button" type="submit" pressable>
          Open host screen
        </Glass>
      </Glass>
    </main>
  )
}

type Tab = 'play' | 'edit' | 'library'
const readTab = (): Tab => {
  try {
    const t = localStorage.getItem('host-tab')
    if (t === 'edit' || t === 'library') return t
  } catch {
    /* storage blocked: default tab */
  }
  return 'play'
}

export function HostPage() {
  const [tab, setTabState] = useState<Tab>(readTab)
  const setTab = (t: Tab) => {
    setTabState(t)
    try {
      localStorage.setItem('host-tab', t)
    } catch {
      /* ignore */
    }
  }
  const [confirmStart, setConfirmStart] = useState(false)
  const anyway = useRef<HTMLElement>(null)
  const [pin, setPin] = useState(readPin)
  const s = useServer('host', { pin })
  const lang = pickLang(s.runtime?.lang)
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
    const t = window.setTimeout(() => setHidden(err), 4000) // each error is a new object, so a repeat shows again
    return () => window.clearTimeout(t)
  }, [err])

  const shell = (node: ReactNode) => (
    <GlassShell settings={s.runtime?.glass} palette={PALETTES[0]}>
      <LangProvider lang={s.runtime?.lang}>{node}</LangProvider>
    </GlassShell>
  )

  if (s.status === 'refused') {
    const code = s.error?.code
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
          Connecting…
        </Glass>
      </main>,
    )

  const { state } = s.view
  const rt = s.runtime
  const board = rt.host?.board // set only after the board stepped its glass down
  const cmd = (c: EventPayload) => s.send({ type: 'cmd', cmd: c })
  const problems = gameProblems(s.view.game).length
  const start = () => {
    setConfirmStart(false)
    cmd({ type: 'gameStart' })
  }

  return shell(
    <main className={`host${state.phase === 'lobby' ? '' : ' host--game'}${tab === 'edit' ? ' host--wide' : ''}`}>
      <Glass variant="panel" as="header" hero className="host-bar">
        <h1>Quiz Board · host</h1>
        <span>
          Room <b>{rt.roomCode}</b>
        </span>
        <a href="/board" target="_blank" rel="noreferrer">
          Open board
        </a>
        {board && (
          <Glass variant="pill" as="span" className="h-health" title="The board lowered its glass effect to keep up">
            Board: tier {board.tier}, {Math.round(board.fps)} fps
          </Glass>
        )}
        {state.phase === 'lobby' && (
          <Glass variant="button" as="button" pressable hero data-testid="host-action-start" onClick={() => (problems ? setConfirmStart(true) : start())}>
            Start game
          </Glass>
        )}
      </Glass>
      <Glass variant="panel" as="section" className="host-tabs" aria-label="Host sections">
        {(['play', 'edit', 'library'] as const).map((t) => (
          <Glass key={t} variant="button" as="button" pressable aria-pressed={tab === t} data-testid={`tab-${t}`} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </Glass>
        ))}
      </Glass>
      {confirmStart && state.phase === 'lobby' && (
        <Glass variant="panel" as="section" role="group" aria-label="Start warning">
          <p>
            {problems === 1 ? '1 clue has problems' : `${problems} clues have problems`}. Start anyway?
          </p>
          <Glass variant="button" as="button" pressable ref={anyway} data-testid="host-start-anyway" onClick={start}>
            Start anyway
          </Glass>{' '}
          <Glass
            variant="button"
            as="button"
            pressable
            onClick={() => {
              setConfirmStart(false)
              setTab('edit')
            }}
          >
            Edit
          </Glass>
        </Glass>
      )}
      {err && err !== hidden && (
        <Glass variant="pill" className="warn">
          {errorText(err.code, lang)}
        </Glass>
      )}
      {tab === 'edit' ? (
        <Editor view={s.view} />
      ) : tab === 'library' ? (
        <Library view={s.view} />
      ) : state.phase === 'lobby' ? (
        <>
          <Glass variant="panel" as="section">
            <h2>Players ({state.players.length})</h2>
            <PlayersTable state={state} rt={rt} send={s.send} />
          </Glass>
          {s.view.game.settings.teamMode && <TeamsPanel state={state} send={s.send} />}
          <BuzzerTest state={state} rt={rt} send={s.send} />
        </>
      ) : (
        <GameControl view={s.view} runtime={rt} send={s.send} clock={s.clock} />
      )}
      {tab === 'play' && <SettingsForm host={s.runtime.host} send={s.send} />}
    </main>,
  )
}
