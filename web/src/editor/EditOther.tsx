import { useEffect, useState } from 'react'
import type { Game } from '@quiz/shared'
import { api, apiErrorText } from '../net/api'
import { useT } from '../i18n'
import { Glass } from '../glass/Glass'
import { Editor } from './Editor'

/** The editor on a library game that is not on the board: loaded and saved over HTTP by id, with no live view behind it. */
export function EditOther({ id, onBack }: { id: string; onBack: () => void }) {
  const { lang, t } = useT()
  const [loaded, setLoaded] = useState<{ game: Game; rev?: string } | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let live = true
    setLoaded(null)
    setError(null)
    api.fresh(id).then(
      (f) => live && setLoaded(f),
      (e) => live && setError(e),
    )
    return () => {
      live = false
    }
  }, [id])

  return (
    <>
      <Glass variant="pill" as="p" className="ed-banner" role="note" data-testid="editor-other">
        {t('editor.banner.other')}{' '}
        <Glass variant="button" as="button" pressable data-testid="editor-back" onClick={onBack}>
          {t('editor.backToBoard')}
        </Glass>
      </Glass>
      {error ? (
        <p className="warn" role="alert">
          {apiErrorText(error, lang)}
        </p>
      ) : (
        loaded && <Editor key={id} game={loaded.game} rev={loaded.rev} started={false} />
      )}
    </>
  )
}
