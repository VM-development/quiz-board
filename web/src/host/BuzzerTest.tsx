import { Glass } from '../glass/Glass'
import { useT } from '../i18n'
import { secText } from './CluePanel'
import { buzzLines, type ClientMsg, type Runtime, type State } from '@quiz/shared'

/** Lobby tool: everyone presses; the host sees each phone's timing quality and the press order (spec §5.6). Nothing is scored. */
export function BuzzerTest({ state, rt, send }: { state: State; rt: Runtime; send: (m: ClientMsg) => void }) {
  const { t } = useT()
  const test = rt.buzzTest
  const health = rt.host?.health ?? {}
  const name = (id: string) => state.players.find((p) => p.id === id)?.name ?? t('host.unknown')
  const action = (a: 'on' | 'off' | 'arm') => send({ type: 'buzzTest', action: a })
  return (
    <Glass variant="panel" as="section" className="buzzer-test">
      <h2>{t('host.buzzerTest')}</h2>
      <p className="muted">{t('host.buzzerTestHint')}</p>
      <div className="row">
        {!test ? (
          <Glass variant="button" as="button" pressable onClick={() => action('on')}>
            {t('host.buzzerTestStart')}
          </Glass>
        ) : (
          <>
            <Glass variant="button" as="button" pressable onClick={() => action('arm')}>
              {t(test.openAt === null ? 'host.openBuzzers' : 'host.buzzerTestAgain')}
            </Glass>
            <Glass variant="button" as="button" pressable onClick={() => action('off')}>
              {t('host.buzzerTestEnd')}
            </Glass>
          </>
        )}
      </div>
      <table className="health-table">
        <thead>
          <tr>
            <th>{t('host.player')}</th>
            <th>{t('host.rtt')}</th>
            <th>{t('host.jitter')}</th>
            <th>{t('host.uncertainty')}</th>
            <th>{t('host.drift')}</th>
          </tr>
        </thead>
        <tbody>
          {state.players.map((p) => {
            const h = health[p.id]
            return (
              <tr key={p.id}>
                <td>{p.name}</td>
                {h ? (
                  <>
                    <td>{t('host.ms', { n: h.rttMs })}</td>
                    <td>{t('host.ms', { n: h.jitterMs })}</td>
                    <td>±{t('host.ms', { n: h.uncertaintyMs })}</td>
                    <td>{t('host.ms', { n: h.offsetSpreadMs })}</td>
                  </>
                ) : (
                  <td colSpan={4} className="muted">
                    {t('host.noData')}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {test && test.presses.length > 0 && (
        <ol className="order">
          {buzzLines(test.presses).map((l) => (
            <li key={l.playerId}>
              <b>{name(l.playerId)}</b> {secText(t, l.text)}
              {l.tie ? ' ≈' : ''}
            </li>
          ))}
        </ol>
      )}
    </Glass>
  )
}
