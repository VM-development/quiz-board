import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import './glass/glass.css'
import './ui/game.css'
import { StylePage } from './style/StylePage'
import './app.css'
import { BoardPage } from './board/BoardPage'
import { HostPage } from './host/HostPage'
import { InvitePage } from './account/InvitePage'
import { LangProvider, useT } from './i18n'
import { PlayPage } from './play/PlayPage'

function HomeBody() {
  const { t } = useT()
  return (
    <main className="center">
      <h1>{t('common.appName')}</h1>
      <p>
        <a href="/host">{t('common.hostScreen')}</a> · <a href="/board">{t('common.boardTv')}</a>
      </p>
    </main>
  )
}

const Home = () => (
  <LangProvider lang={undefined}>
    <HomeBody />
  </LangProvider>
)

const path = location.pathname
const page =
  path === '/host' ? (
    <HostPage />
  ) : path === '/board' ? (
    <BoardPage host={new URLSearchParams(location.search).get('host') === '1'} />
  ) : path === '/play' ? (
    <PlayPage />
  ) : path.startsWith('/invite/') ? (
    <InvitePage token={path.slice('/invite/'.length)} />
  ) : path === '/style' ? (
    <StylePage />
  ) : (
    <Home />
  )

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>)
