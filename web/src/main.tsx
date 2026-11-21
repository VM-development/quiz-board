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
import { PlayPage } from './play/PlayPage'

function Home() {
  return (
    <main className="center">
      <h1>Quiz Board</h1>
      <p>
        <a href="/host">Host screen</a> · <a href="/board">Board (TV)</a>
      </p>
    </main>
  )
}

const path = location.pathname
const page =
  path === '/host' ? (
    <HostPage />
  ) : path === '/board' ? (
    <BoardPage host={new URLSearchParams(location.search).get('host') === '1'} />
  ) : path === '/play' ? (
    <PlayPage />
  ) : path === '/style' ? (
    <StylePage />
  ) : (
    <Home />
  )

createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>)
