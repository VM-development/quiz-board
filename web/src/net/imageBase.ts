// Accounts on: every picture address starts with `/u/<userId>`, which the server sends in the runtime.
// A page has one connection to one hub, so one module value serves every component that shows a picture.
let base = ''

export const setImageBase = (b: string | undefined): void => {
  base = b ?? ''
}

/** Clue images are stored per game (`images/x.svg` → `<base>/games/<id>/images/x.svg`); absolute paths pass through. */
export function imageUrl(gameId: string | undefined, path: string | undefined): string | null {
  if (!path) return null
  if (/^(\/|https?:|data:|blob:)/.test(path)) return path
  return gameId ? `${base}/games/${encodeURIComponent(gameId)}/${path}` : null
}
