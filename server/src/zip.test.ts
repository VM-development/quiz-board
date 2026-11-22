import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { referencedImages, sampleGame, type Game } from '@quiz/shared'
import { exportZip, importZip, ZipError } from './zip'

const { game, images } = sampleGame()
const read = (name: string) => strToU8(images[name]!)
const gameJson = (g: Game = game) => strToU8(JSON.stringify(g))

describe('zip', () => {
  it('lists every referenced image once, in order', () => {
    const refs = referencedImages(game)
    expect(refs.length).toBeGreaterThan(0)
    expect(new Set(refs).size).toBe(refs.length)
    expect(refs.every((r) => r.startsWith('images/'))).toBe(true)
    expect(refs.map((r) => r.slice(7)).sort()).toEqual(Object.keys(images).sort())
  })

  it('round-trips the sample game with byte-identical images', () => {
    const out = importZip(exportZip(game, read), new Set())
    expect(out.game).toEqual(game)
    expect(Object.keys(out.images).sort()).toEqual(Object.keys(images).sort())
    for (const name of Object.keys(images)) expect(out.images[name]).toEqual(read(name))
  })

  it('exports only referenced images', () => {
    const extra = { ...game, rounds: [], final: undefined }
    const out = importZip(exportZip(extra, read), new Set())
    expect(out.images).toEqual({})
  })

  it('gives a taken id a new one', () => {
    const out = importZip(exportZip(game, read), new Set(['sample']))
    expect(out.game.id).not.toBe('sample')
    expect(out.game.id).toMatch(/^[a-z0-9]{10}$/)
    expect({ ...out.game, id: 'sample' }).toEqual(game)
  })

  it.each(['../x', '/x', 'a\\b', 'images/../../x'])('rejects the entry name %s', (name) => {
    const imgs = Object.fromEntries(Object.keys(images).map((n) => [`images/${n}`, read(n)]))
    const bytes = zipSync({ 'game.json': gameJson(), ...imgs, [name]: strToU8('x') })
    expect(() => importZip(bytes, new Set())).toThrow(/unsafe/i)
  })

  it('rejects a missing referenced image', () => {
    const bytes = zipSync({ 'game.json': gameJson() })
    expect(() => importZip(bytes, new Set())).toThrow(/planet\.svg|images\//)
  })

  it('rejects an unsafe image reference', () => {
    const g = { ...game, rounds: [], final: { ...game.final!, question: { text: 'q', image: 'images/a b.svg' } } }
    const bytes = zipSync({ 'game.json': gameJson(g), 'images/a b.svg': strToU8('x') })
    expect(() => importZip(bytes, new Set())).toThrow(/unsafe/i)
  })

  it('rejects an image reference outside images/', () => {
    const g = { ...game, rounds: [], final: { ...game.final!, question: { text: 'q', image: 'https://evil.example/x.png' } } }
    expect(() => importZip(zipSync({ 'game.json': gameJson(g) }), new Set())).toThrow(/images\//)
  })

  it('rejects a declared size over the cap before inflating', () => {
    expect(() => importZip(exportZip(game, read), new Set(), 100)).toThrow(ZipError)
  })

  it('rejects a lying central directory (declared size over the cap) before inflating', () => {
    const bytes = exportZip(game, read)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let patched = 0
    for (let i = 0; i + 4 <= bytes.length; i++) {
      if (dv.getUint32(i, true) === 0x02014b50) {
        dv.setUint32(i + 24, 0x7fffffff, true) // central directory originalSize
        patched++
      }
    }
    expect(patched).toBeGreaterThan(0)
    expect(() => importZip(bytes, new Set())).toThrow(/size limit/)
  })

  it('rejects a missing, malformed or invalid game.json and non-zip bytes', () => {
    expect(() => importZip(zipSync({ 'x.txt': strToU8('x') }), new Set())).toThrow(/game\.json/)
    expect(() => importZip(zipSync({ 'game.json': strToU8('{') }), new Set())).toThrow(ZipError)
    expect(() => importZip(zipSync({ 'game.json': strToU8('{"id":"x"}') }), new Set())).toThrow(ZipError)
    expect(() => importZip(strToU8('not a zip'), new Set())).toThrow(ZipError)
  })

  it('gives an unsafe id a new one', () => {
    const bytes = zipSync({ 'game.json': gameJson({ ...game, id: '../evil' }), ...Object.fromEntries(Object.keys(images).map((n) => [`images/${n}`, read(n)])) })
    expect(importZip(bytes, new Set()).game.id).toMatch(/^[a-z0-9]{10}$/)
  })
})
