import type { ReactNode } from 'react'
import { guard, STATE_COLORS, type EventPayload, type HostView, type Step, type StepId } from '@quiz/shared'
import { useT } from '../i18n'
import { Act, type Send } from './CluePanel'

export const DONE_TINT = '#34c759' // keep in sync with the green in host.css (.h-step-n)
export const CURRENT_TINT = STATE_COLORS.accent // the one main action; host.css uses var(--accent) for the step number

/** One step's control: a command button, or (no `cmd`) a text row that points to another panel. */
export type StepDef = { label: ReactNode; hint: string } & ({ cmd: EventPayload; testId: string; off?: boolean } | { cmd?: undefined })

/** Numbered checklist of the host's next actions plus the "Other" group (host-step-checklist spec §2–3). */
export function StepList({ view, send, steps, defs, other }: { view: HostView; send: Send; steps: Step[]; defs: Partial<Record<StepId, StepDef>>; other: ReactNode }) {
  const { t } = useT()
  return (
    <div className="h-flow">
      <ol className="h-steps" aria-label={t('host.steps')}>
        {steps.map((s, i) => {
          const d = defs[s.id]
          if (!d) return null
          // the current step is filled only when it can be pressed; otherwise it shows the dashed "can't press" look
          const live = !!d.cmd && !d.off && guard(view.game, view.state, d.cmd, 'host') === null
          const tint = s.status === 'done' ? DONE_TINT : s.status === 'current' && live ? CURRENT_TINT : undefined
          return (
            <li key={s.id} className="h-step" data-status={s.status} aria-current={s.status === 'current' ? 'step' : undefined} data-testid={`step-${s.id}`}>
              <span className="h-step-n" aria-hidden="true">
                {s.status === 'done' ? '✓' : i + 1}
              </span>
              {d.cmd ? (
                <Act view={view} send={send} cmd={d.cmd} testId={d.testId} off={!!d.off} tint={tint} {...(s.status === 'current' && live ? { size: 'big' as const } : {})}>
                  {d.label}
                </Act>
              ) : (
                <span className="h-step-text">{d.label}</span>
              )}
              <small className="h-step-hint">{d.hint}</small>
            </li>
          )
        })}
      </ol>
      <div className="h-other" role="group" aria-label={t('host.other')}>
        <small className="h-other-head">{t('host.other')}</small>
        {other}
      </div>
    </div>
  )
}
