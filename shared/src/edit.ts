import { newId } from './ids'
import { DEFAULT_SETTINGS, type Clue, type Final, type Game, type Kind, type Round, type Settings } from './types'

export const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'] as const

const edit = (g: Game, f: (d: Game) => void): Game => {
  const d = structuredClone(g)
  f(d)
  return d
}
const clueIn = (g: Game, id: string): Clue | null => {
  for (const r of g.rounds) for (const c of r.categories) for (const x of c.clues) if (x.id === id) return x
  return null
}

export const blankClue = (value: number, kind: Kind = 'open'): Clue => ({
  id: newId(),
  value,
  kind,
  question: { text: '' },
  answer: { text: '' },
})
export const blankRound = (name: string, cats: number, rows: number, start: number, step: number): Round => ({
  id: newId(),
  name,
  categories: Array.from({ length: cats }, (_, i) => ({
    id: newId(),
    name: `Category ${i + 1}`,
    clues: Array.from({ length: rows }, (_, r) => blankClue(start + r * step)),
  })),
})
export const blankGame = (title: string): Game => ({
  id: newId(),
  version: 1,
  title,
  rounds: [blankRound('Round 1', 5, 5, 100, 100)],
  settings: structuredClone(DEFAULT_SETTINGS),
})
export const blankFinal = (): Final => ({ category: '', kind: 'open', question: { text: '' }, answer: { text: '' } })

export const addRound = (g: Game): Game =>
  edit(g, (d) => {
    const last = d.rounds.at(-1)
    const first = last?.categories[0]?.clues ?? []
    const r = blankRound(`Round ${d.rounds.length + 1}`, last?.categories.length ?? 5, first.length || 5, 100, 100)
    if (first.length) for (const c of r.categories) c.clues.forEach((x, i) => (x.value = first[i]!.value * 2))
    d.rounds.push(r)
  })
export const removeRound = (g: Game, ri: number): Game =>
  g.rounds.length < 2 || !g.rounds[ri] ? g : edit(g, (d) => void d.rounds.splice(ri, 1))
export const renameRound = (g: Game, ri: number, name: string): Game =>
  !g.rounds[ri] ? g : edit(g, (d) => void (d.rounds[ri]!.name = name))

export const addCategory = (g: Game, ri: number): Game =>
  !g.rounds[ri] ? g : edit(g, (d) => {
    const r = d.rounds[ri]!
    const vals = r.categories[0]?.clues.map((c) => c.value) ?? [100, 200, 300, 400, 500]
    r.categories.push({ id: newId(), name: `Category ${r.categories.length + 1}`, clues: vals.map((v) => blankClue(v)) })
  })
export const removeCategory = (g: Game, ri: number, ci: number): Game =>
  (g.rounds[ri]?.categories.length ?? 0) < 2 || !g.rounds[ri]!.categories[ci] ? g : edit(g, (d) => void d.rounds[ri]!.categories.splice(ci, 1))
export const renameCategory = (g: Game, ri: number, ci: number, name: string): Game =>
  !g.rounds[ri]?.categories[ci] ? g : edit(g, (d) => void (d.rounds[ri]!.categories[ci]!.name = name))

export const addRow = (g: Game, ri: number): Game =>
  !g.rounds[ri] ? g : edit(g, (d) => {
    for (const c of d.rounds[ri]!.categories) {
      const [b, a] = [c.clues.at(-2)?.value, c.clues.at(-1)?.value]
      const last = a ?? 0
      c.clues.push(blankClue(last + (b === undefined ? 100 : last - b)))
    }
  })
export const removeRow = (g: Game, ri: number): Game =>
  (g.rounds[ri]?.categories[0]?.clues.length ?? 0) < 2
    ? g
    : edit(g, (d) => {
        for (const c of d.rounds[ri]!.categories) c.clues.pop()
      })
export const applyLadder = (g: Game, ri: number, start: number, step: number): Game =>
  !g.rounds[ri] ? g : edit(g, (d) => {
    for (const c of d.rounds[ri]!.categories) c.clues.forEach((x, r) => (x.value = start + r * step))
  })

export const updateClue = (g: Game, clueId: string, patch: Partial<Omit<Clue, 'id'>>): Game =>
  !clueIn(g, clueId)
    ? g
    : edit(g, (d) => void Object.assign(clueIn(d, clueId)!, patch))
export const setKind = (g: Game, clueId: string, kind: Kind): Game =>
  !clueIn(g, clueId) ? g : edit(g, (d) => {
    const c = clueIn(d, clueId)!
    c.kind = kind
    if (kind === 'choice') {
      if (!c.options?.length) {
        c.options = OPTION_IDS.slice(0, 4).map((id) => ({ id, text: '' }))
        c.correctOptionId = 'a'
      }
    } else {
      delete c.options
      delete c.correctOptionId
      delete c.choiceMode
      delete c.shuffle
    }
  })

export function addOption(c: Clue | Final): Clue | Final {
  const id = OPTION_IDS.find((x) => !c.options?.some((o) => o.id === x))
  if ((c.options?.length ?? 0) >= 6 || !id) return c
  const d = structuredClone(c)
  ;(d.options ??= []).push({ id, text: '' })
  return d
}
export function removeOption(c: Clue | Final, optionId: string): Clue | Final {
  if (!c.options || c.options.length <= 2 || !c.options.some((o) => o.id === optionId)) return c
  const d = structuredClone(c)
  d.options = d.options!.filter((o) => o.id !== optionId)
  if (d.correctOptionId === optionId) d.correctOptionId = d.options[0]!.id
  return d
}
export function moveOption(c: Clue | Final, optionId: string, dir: -1 | 1): Clue | Final {
  const i = c.options?.findIndex((x) => x.id === optionId) ?? -1
  const j = i + dir
  if (i < 0 || j < 0 || j >= c.options!.length) return c
  const d = structuredClone(c)
  const o = d.options!
  ;[o[i], o[j]] = [o[j]!, o[i]!]
  return d
}

export const setFinal = (g: Game, final: Final | undefined): Game =>
  edit(g, (d) => {
    if (final) d.final = final
    else delete d.final
  })
export const updateSettings = (g: Game, patch: Partial<Settings>): Game =>
  edit(g, (d) => {
    Object.assign(d.settings, patch)
    // ponytail: playedImage is the only optional setting; clearing it drops the key
    if ('playedImage' in patch && !patch.playedImage) delete d.settings.playedImage
  })
export const addCsvRound = (g: Game, round: Round): Game => edit(g, (d) => void d.rounds.push(round))

export const clueOrder = (g: Game): string[] =>
  g.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues.map((x) => x.id)))
export function neighbour(g: Game, clueId: string, dir: -1 | 1): string | null {
  const o = clueOrder(g)
  const i = o.indexOf(clueId)
  return i < 0 ? null : (o[i + dir] ?? null)
}
