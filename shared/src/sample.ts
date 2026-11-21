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
    title: 'Sample Quiz',
    settings: { ...DEFAULT_SETTINGS },
    rounds: [
      {
        id: 'r1',
        name: 'Round 1',
        categories: [
          {
            id: 'space',
            name: 'Space',
            clues: [
              open('space-100', 100, 'This planet is known as the Red Planet.', 'Mars'),
              mc('space-200', 200, 'all', 'How many planets are in our Solar System?', ['7', '8', '9', '10'], 1),
              open('space-300', 300, 'Name this ringed planet, sixth from the Sun.', 'Saturn', { question: { text: 'Name this ringed planet, sixth from the Sun.', image: 'images/planet.svg' } }),
              mc('space-400', 400, 'buzz', 'What is the closest star to Earth?', ['Proxima Centauri', 'The Sun', 'Sirius', 'Polaris'], 1),
              open('space-500', 500, 'This probe became the first human-made object to reach interstellar space, in 2012.', 'Voyager 1', { hostNote: 'Launched in 1977.' }),
            ],
          },
          {
            id: 'animals',
            name: 'Animals',
            clues: [
              open('animals-100', 100, 'The largest land animal alive today.', 'African elephant'),
              mc('animals-200', 200, 'all', 'How many legs does a spider have?', ['6', '8', '10', '12'], 1),
              open('animals-300', 300, 'This small bird can fly backwards.', 'Hummingbird', { dailyDouble: true }),
              mc('animals-400', 400, 'buzz', 'Which of these mammals can truly fly?', ['Flying squirrel', 'Bat', 'Sugar glider', 'Colugo'], 1),
              open('animals-500', 500, 'Bees build their honeycomb cells in this six-sided shape.', 'Hexagon', { question: { text: 'Bees build their honeycomb cells in this six-sided shape.', image: 'images/honeycomb.svg' } }),
            ],
          },
          {
            id: 'food',
            name: 'Food & Drink',
            clues: [
              open('food-100', 100, 'Botanically a berry, this long yellow fruit grows in bunches.', 'Banana'),
              mc('food-200', 200, 'all', 'Guacamole is made mainly from which fruit?', ['Avocado', 'Lime', 'Tomato', 'Pepper'], 0),
              open('food-300', 300, 'This Italian cheese tops a classic Margherita pizza.', 'Mozzarella'),
              mc('food-400', 400, 'buzz', 'Which nut is the main ingredient of marzipan?', ['Almond', 'Cashew', 'Hazelnut', 'Walnut'], 0),
              open('food-500', 500, 'Taken from the stigmas of a crocus, it is the most expensive spice by weight.', 'Saffron', { hostNote: 'Crocus sativus.' }),
            ],
          },
          {
            id: 'geo',
            name: 'Geography',
            clues: [
              open('geo-100', 100, 'Which country has this flag?', 'Japan', { question: { text: 'Which country has this flag?', image: 'images/flag-red-disc.svg' } }),
              mc('geo-200', 200, 'all', 'What is the capital of Australia?', ['Sydney', 'Melbourne', 'Canberra', 'Perth'], 2),
              open('geo-300', 300, 'The longest river in South America.', 'Amazon'),
              mc('geo-400', 400, 'buzz', 'Which is the largest ocean?', ['Atlantic', 'Indian', 'Arctic', 'Pacific'], 3),
              open('geo-500', 500, 'The smallest country in the world by area.', 'Vatican City', { hostNote: 'About 0.44 km².' }),
            ],
          },
          {
            id: 'science',
            name: 'Science',
            clues: [
              open('science-100', 100, 'H2O is the chemical formula for this.', 'Water'),
              mc('science-200', 200, 'all', 'Which gas do plants take from the air for photosynthesis?', ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Hydrogen'], 1),
              open('science-300', 300, 'This force keeps the planets in orbit around the Sun.', 'Gravity'),
              mc('science-400', 400, 'buzz', 'Which of these is a noble gas?', ['Oxygen', 'Neon', 'Nitrogen', 'Chlorine', 'Hydrogen', 'Fluorine'], 1, { shuffle: true }),
              open('science-500', 500, 'This scientist set out the three laws of motion.', 'Isaac Newton'),
            ],
          },
        ],
      },
    ],
    final: {
      category: 'Inventions',
      kind: 'open',
      question: { text: 'In 1876 he was granted a U.S. patent for the telephone.' },
      answer: { text: 'Alexander Graham Bell' },
    },
  }
  return { game, images: { ...IMAGES } }
}
