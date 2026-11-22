import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { GameSchema, newId, imageRefs, referencedImages, type Game } from '@quiz/shared'
import { SAFE_FILE, SAFE_ID } from './store'

/** A `.quizboard.zip` that cannot be imported; the message is shown to the host. */
export class ZipError extends Error {}

/** `game.json` (pretty) plus only the images the game references (spec §11.3). */
export function exportZip(game: Game, readImage: (name: string) => Uint8Array): Uint8Array {
  const files: Zippable = { 'game.json': strToU8(JSON.stringify(game, null, 2)) }
  for (const ref of referencedImages(game)) files[ref] = [readImage(ref.slice('images/'.length)), { level: 0 }] // images are already compressed
  return zipSync(files)
}

/** Unpack and check a `.quizboard.zip`. Images come back keyed by file name. Throws ZipError. */
export function importZip(bytes: Uint8Array, takenIds: Set<string>, limitBytes = 200 * 1024 * 1024): { game: Game; images: Record<string, Uint8Array> } {
  let declared = 0
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        if (f.name.includes('..') || f.name.startsWith('/') || f.name.includes('\\')) throw new ZipError(`Unsafe file name in the zip: ${f.name}`)
        if (f.name !== 'game.json' && !f.name.startsWith('images/')) return false // e.g. __MACOSX/ or folder entries
        declared += f.originalSize
        if (declared > limitBytes) throw new ZipError('The zip unpacks to more than the size limit')
        return true
      },
    })
  } catch (e) {
    if (e instanceof ZipError) throw e
    throw new ZipError('Not a valid zip file')
  }
  // fflate inflates into a buffer of the declared size, so this only catches a lying stored entry
  if (Object.values(entries).reduce((n, d) => n + d.length, 0) > limitBytes) throw new ZipError('The zip unpacks to more than the size limit')

  const json = entries['game.json']
  if (!json) throw new ZipError('game.json is missing from the zip')
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(json))
  } catch {
    throw new ZipError('game.json is not valid JSON')
  }
  const parsed = GameSchema.safeParse(raw)
  if (!parsed.success) throw new ZipError(`game.json is invalid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
  const game = parsed.data

  const images: Record<string, Uint8Array> = {}
  for (const ref of imageRefs(game)) {
    const name = ref.slice('images/'.length)
    if (!ref.startsWith('images/')) throw new ZipError(`Image must be under images/: ${ref}`)
    if (!SAFE_FILE.test(name)) throw new ZipError(`Unsafe image name: ${ref}`)
    const data = entries[ref]
    if (!data) throw new ZipError(`Missing image: ${ref}`)
    images[name] = data
  }
  if (takenIds.has(game.id) || !SAFE_ID.test(game.id)) game.id = newId()
  return { game, images }
}
