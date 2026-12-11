import { blankFinal, clueProblems, OPTION_IDS, setFinal, type Final, type Game, type Kind } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { GameChange } from './ClueEditor'
import { Btn, SideFields, withImage } from './ImageField'
import { useT } from '../i18n'
import { KindSwitch, OptionsEditor, Problems } from './OptionsEditor'

/** Open/MC switch for the final, with the same defaults as setKind for clues (4 blank options, A correct). */
function finalKind(f: Final, kind: Kind): Final {
  if (kind === 'open') {
    const { options: _, correctOptionId: __, ...rest } = f
    return { ...rest, kind }
  }
  if (f.options?.length) return { ...f, kind }
  return { ...f, kind, options: OPTION_IDS.slice(0, 4).map((id) => ({ id, text: '' })), correctOptionId: 'a' }
}

/** The final round (spec §7): category, Open/MC, question and answer with images, options; remove. */
export function FinalEditor({ game, readOnly, onChange, onClose }: { game: Game; readOnly: boolean; onChange: GameChange; onClose: () => void }) {
  const { t } = useT()
  const f = game.final
  const set = (patch: Partial<Final>) => f && onChange(setFinal(game, { ...f, ...patch }))
  // async results (image uploads): patch the latest final, if there still is one
  const setLatest = (fn: (l: Final) => Partial<Final> | null) =>
    onChange((latest) => {
      if (latest.id !== game.id) return latest // the upload belongs to the game that was open when it started
      const patch = latest.final && fn(latest.final)
      return patch ? setFinal(latest, { ...latest.final!, ...patch }) : latest
    })
  return (
    <Glass variant="panel" as="section" className="ce-panel" aria-label={t('editor.final')} data-paste data-testid="final-editor">
      <header className="ce-head">
        <h2>{t('editor.final')}</h2>
        <Btn onClick={onClose}>{t('editor.close')}</Btn>
      </header>
      {!f ? (
        <Btn disabled={readOnly} onClick={() => onChange(setFinal(game, blankFinal()))}>
          {t('editor.addFinalLong')}
        </Btn>
      ) : (
        <fieldset className="ce-form" disabled={readOnly}>
          <Problems list={clueProblems(f)} />
          <label>
            {t('editor.noCategory')}
            <input value={f.category} onChange={(e) => set({ category: e.target.value })} />
          </label>
          <KindSwitch kind={f.kind} onChange={(k) => onChange(setFinal(game, finalKind(f, k)))} />
          <SideFields
            gameId={game.id}
            kind="question"
            side={f.question}
            readOnly={readOnly}
            onText={(text) => set({ question: { ...f.question, text } })}
            onImage={(img) => setLatest((l) => ({ question: withImage(l.question, img) }))}
          />
          <SideFields
            gameId={game.id}
            kind="answer"
            side={f.answer}
            readOnly={readOnly}
            onText={(text) => set({ answer: { ...f.answer, text } })}
            onImage={(img) => setLatest((l) => ({ answer: withImage(l.answer, img) }))}
            paste
          />
          {f.kind === 'choice' && <OptionsEditor item={f} gameId={game.id} readOnly={readOnly} onChange={set} onLatest={setLatest} />}
          <Btn level="danger"
            className="danger"
            onClick={() => {
              if (confirm(t('editor.confirmFinal'))) {
                onChange(setFinal(game, undefined))
                onClose()
              }
            }}
          >
            {t('editor.removeFinal')}
          </Btn>
        </fieldset>
      )}
    </Glass>
  )
}
