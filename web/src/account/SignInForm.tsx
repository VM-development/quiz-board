import { useState, type FormEvent } from 'react'
import { api, apiErrorText } from '../net/api'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'

/** Name and password. On success the page reloads, so every connection starts again with the cookie. */
export function SignInForm() {
  const { lang, t } = useT()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.login(name, password)
      location.reload()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }
  return (
    <main className="center">
      <Glass variant="panel" as="form" onSubmit={submit} className="pin">
        <h1>{t('host.signIn.title')}</h1>
        <label>
          {t('host.signIn.name')}
          <input value={name} autoComplete="username" autoFocus data-testid="signin-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('host.signIn.password')}
          <input type="password" value={password} autoComplete="current-password" data-testid="signin-password" onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error !== null && (
          <p className="warn" role="alert">
            {apiErrorText(error, lang)}
          </p>
        )}
        <Glass variant="button" as="button" type="submit" pressable level="primary" disabled={busy} data-testid="signin-submit">
          {t('host.signIn.submit')}
        </Glass>
      </Glass>
    </main>
  )
}
