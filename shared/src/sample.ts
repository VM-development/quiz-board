import { DEFAULT_SETTINGS, type ChoiceMode, type Clue, type Game } from './types'

const open = (id: string, value: number, q: string, a: string, extra: Partial<Clue> = {}): Clue => ({
  id,
  value,
  kind: 'open',
  question: { text: q },
  answer: { text: a },
  ...extra,
})

const mc = (id: string, value: number, mode: ChoiceMode, q: string, opts: string[], correct: number, extra: Partial<Clue> = {}): Clue => {
  const options = opts.map((text, i) => ({ id: 'abcdef'[i]!, text }))
  return {
    id,
    value,
    kind: 'choice',
    choiceMode: mode,
    question: { text: q },
    answer: { text: opts[correct]! },
    options,
    correctOptionId: options[correct]!.id,
    ...extra,
  }
}

function hex(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, k) => {
    const a = (Math.PI / 180) * (60 * k - 30)
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`
  }).join(' ')
}

const SVG = 'xmlns="http://www.w3.org/2000/svg"'
const IMAGES: Record<string, string> = {
  'planet.svg':
    `<svg ${SVG} viewBox="0 0 400 300"><rect width="400" height="300" fill="#0b1026"/>` +
    `<g transform="rotate(-15 200 150)"><ellipse cx="200" cy="150" rx="170" ry="40" fill="none" stroke="#e8c98a" stroke-width="14"/>` +
    `<circle cx="200" cy="150" r="80" fill="#d9a65b"/>` +
    `<path d="M127 125h146M122 150h156M128 175h144" stroke="#b9853f" stroke-width="10" stroke-linecap="round"/>` +
    `<path d="M30 150A170 40 0 0 0 370 150" fill="none" stroke="#e8c98a" stroke-width="14"/></g></svg>`,
  'honeycomb.svg':
    `<svg ${SVG} viewBox="0 0 400 300"><rect width="400" height="300" fill="#2a1a05"/>` +
    [[200, 150], [96, 150], [304, 150], [148, 60], [252, 60], [148, 240], [252, 240]]
      .map(([x, y]) => `<polygon points="${hex(x!, y!, 58)}" fill="#f4b41a" stroke="#8a5a00" stroke-width="6"/>`)
      .join('') +
    `</svg>`,
  'flag-red-disc.svg': `<svg ${SVG} viewBox="0 0 900 600"><rect width="900" height="600" fill="#ffffff"/><circle cx="450" cy="300" r="180" fill="#bc002d"/></svg>`,
}

/** A ready-to-play 5 × 5 game plus a final, mixing open and MC clues (both modes), with generated SVG images. */
export function sampleGame(): { game: Game; images: Record<string, string> } {
  const game: Game = {
    id: 'sample',
    version: 1,
    title: 'Пробна вікторина',
    settings: { ...DEFAULT_SETTINGS },
    rounds: [
      {
        id: 'r1',
        name: 'Раунд 1',
        categories: [
          {
            id: 'space',
            name: 'Космос',
            clues: [
              open('space-100', 100, 'Яку планету називають Червоною?', 'Марс'),
              mc('space-200', 200, 'all', 'Скільки планет у Сонячній системі?', ['7', '8', '9', '10'], 1),
              open('space-300', 300, 'Назвіть цю планету з кільцями, шосту від Сонця.', 'Сатурн', { question: { text: 'Назвіть цю планету з кільцями, шосту від Сонця.', image: 'images/planet.svg' } }),
              mc('space-400', 400, 'buzz', 'Яка зоря найближча до Землі?', ['Проксима Центавра', 'Сонце', 'Сіріус', 'Полярна зоря'], 1),
              open('space-500', 500, "Який зонд 2012 року першим із створених людиною об'єктів вийшов у міжзоряний простір?", 'Вояджер-1', { hostNote: 'Запущений 1977 року.' }),
            ],
          },
          {
            id: 'animals',
            name: 'Тварини',
            clues: [
              open('animals-100', 100, 'Яка наземна тварина найбільша у світі?', 'Африканський слон'),
              mc('animals-200', 200, 'all', 'Скільки ніг у павука?', ['6', '8', '10', '12'], 1),
              open('animals-300', 300, 'Яка крихітна пташка вміє літати задом наперед?', 'Колібрі', { dailyDouble: true }),
              mc('animals-400', 400, 'buzz', 'Хто з цих ссавців справді вміє літати?', ['Білка-летяга', 'Кажан', 'Цукровий посум', 'Шерстокрил'], 1),
              open('animals-500', 500, 'Якої геометричної форми комірки бджолиних стільників?', 'Шестикутник', { question: { text: 'Якої геометричної форми комірки бджолиних стільників?', image: 'images/honeycomb.svg' } }),
            ],
          },
          {
            id: 'food',
            name: 'Їжа та напої',
            clues: [
              open('food-100', 100, 'Який довгий жовтий плід росте гронами, а з погляду ботаніки є ягодою?', 'Банан'),
              mc('food-200', 200, 'all', 'З чого переважно готують гуакамоле?', ['Авокадо', 'Лайм', 'Помідори', 'Перець'], 0),
              open('food-300', 300, 'Який італійський сир кладуть на класичну піцу «Маргарита»?', 'Моцарела'),
              mc('food-400', 400, 'buzz', 'Який горіх — основа марципану?', ['Мигдаль', "Кеш'ю", 'Фундук', 'Волоський горіх'], 0),
              open('food-500', 500, 'Яку спецію, найдорожчу у світі за вагою, отримують із приймочок крокусу?', 'Шафран', { hostNote: 'Crocus sativus — шафран посівний.' }),
            ],
          },
          {
            id: 'geo',
            name: 'Географія',
            clues: [
              open('geo-100', 100, 'Якій країні належить цей прапор?', 'Японія', { question: { text: 'Якій країні належить цей прапор?', image: 'images/flag-red-disc.svg' } }),
              mc('geo-200', 200, 'all', 'Яка столиця Австралії?', ['Сідней', 'Мельбурн', 'Канберра', 'Перт'], 2),
              open('geo-300', 300, 'Яка річка найдовша в Південній Америці?', 'Амазонка'),
              mc('geo-400', 400, 'buzz', 'Який океан найбільший?', ['Атлантичний', 'Індійський', 'Північний Льодовитий', 'Тихий'], 3),
              open('geo-500', 500, 'Яка країна найменша у світі за площею?', 'Ватикан', { hostNote: 'Близько 0,44 км².' }),
            ],
          },
          {
            id: 'science',
            name: 'Наука',
            clues: [
              open('science-100', 100, 'Яку речовину позначає хімічна формула H2O?', 'Вода'),
              mc('science-200', 200, 'all', 'Який газ рослини поглинають із повітря для фотосинтезу?', ['Кисень', 'Вуглекислий газ', 'Азот', 'Водень'], 1),
              open('science-300', 300, 'Яка сила утримує планети на орбітах навколо Сонця?', 'Гравітація'),
              mc('science-400', 400, 'buzz', 'Який із цих газів інертний?', ['Кисень', 'Неон', 'Азот', 'Хлор', 'Водень', 'Фтор'], 1, { shuffle: true }),
              open('science-500', 500, 'Який учений сформулював три закони механіки?', 'Ісаак Ньютон'),
            ],
          },
        ],
      },
    ],
    final: {
      category: 'Винаходи',
      kind: 'open',
      question: { text: 'Хто 1876 року отримав у США патент на телефон?' },
      answer: { text: 'Александер Грейам Белл' },
    },
  }
  return { game, images: { ...IMAGES } }
}
