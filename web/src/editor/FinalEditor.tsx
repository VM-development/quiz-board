import { blankFinal, clueProblems, OPTION_IDS, setFinal, type Final, type Game, type Kind } from '@quiz/shared'
import { Glass } from '../glass/Glass'
import type { GameChange } from './ClueEditor'
import { Btn, SideFields, withImage } from './ImageField'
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
    <Glass variant="panel" as="section" className="ce-panel" aria-label="Final round" data-paste data-testid="final-editor">
      <header className="ce-head">
        <h2>Final round</h2>
        <Btn onClick={onClose}>Close</Btn>
      </header>
      {!f ? (
        <Btn disabled={readOnly} onClick={() => onChange(setFinal(game, blankFinal()))}>
          Add a final round
        </Btn>
      ) : (
        <fieldset className="ce-form" disabled={readOnly}>
          <Problems list={clueProblems(f)} />
          <label>
            Category
            <input value={f.category} onChange={(e) => set({ category: e.target.value })} />
          </label>
          <KindSwitch kind={f.kind} onChange={(k) => onChange(setFinal(game, finalKind(f, k)))} />
          <SideFields
            gameId={game.id}
            name="Question"
            side={f.question}
            readOnly={readOnly}
            onText={(text) => set({ question: { ...f.question, text } })}
            onImage={(img) => setLatest((l) => ({ question: withImage(l.question, img) }))}
          />
          <SideFields
            gameId={game.id}
            name="Answer"
            side={f.answer}
            readOnly={readOnly}
            onText={(text) => set({ answer: { ...f.answer, text } })}
            onImage={(img) => setLatest((l) => ({ answer: withImage(l.answer, img) }))}
            paste
          />
          {f.kind === 'choice' && <OptionsEditor item={f} gameId={game.id} readOnly={readOnly} onChange={set} onLatest={setLatest} />}
          <Btn
            className="danger"
            onClick={() => {
              if (confirm('Remove the final round?')) {
                onChange(setFinal(game, undefined))
                onClose()
              }
            }}
          >
            Remove final round
          </Btn>
        </fieldset>
      )}
    </Glass>
  )
}
