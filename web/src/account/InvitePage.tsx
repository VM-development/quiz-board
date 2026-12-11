import { useEffect, useState, type FormEvent } from 'react'
import { PALETTES } from '@quiz/shared'
import { api, apiErrorText } from '../net/api'
import { LangProvider, useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { GlassShell } from '../glass/GlassProvider'

function InviteForm({ token }: { token: string }) {
  const { lang, t } = useT()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [dead, setDead] = useState<unknown>(null) // the link itself is no good: no form
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.inviteInfo(token).catch(setDead)
  }, [token])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.accept(token, name, password)
      location.href = '/host'
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }
  if (dead !== null)
    return (
      <main className="center">
        <Glass variant="card">
          <h1 data-testid="invite-dead">{apiErrorText(dead, lang)}</h1>
        </Glass>
      </main>
    )
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>{t('host.signUp.title')}</h1>
        <label>
          {t('host.signIn.name')}
          <input value={name} autoComplete="username" autoFocus maxLength={32} data-testid="invite-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('host.signUp.password')}
          <input type="password" value={password} autoComplete="new-password" minLength={8} data-testid="invite-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="muted">{t('host.signUp.notice')}</p>
        {error !== null && (
          <p className="warn" role="alert">
            {apiErrorText(error, lang)}
          </p>
        )}
        <Glass variant="button" as="button" type="submit" pressable level="primary" disabled={busy} data-testid="invite-submit">
          {t('host.signUp.submit')}
        </Glass>
      </Glass>
    </main>
  )
}

/** The page behind an invite link: choose a name and a password. The language follows the browser. */
export function InvitePage({ token }: { token: string }) {
  return (
    <GlassShell settings={undefined} palette={PALETTES[0]} calm>
      <LangProvider lang={undefined}>
        <InviteForm token={token} />
      </LangProvider>
    </GlassShell>
  )
}
