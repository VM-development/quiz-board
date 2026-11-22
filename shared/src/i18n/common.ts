import { messages } from './define'

export const common = messages({
  uk: {
    'common.language': 'Мова',
    'common.lang.uk': 'Українська',
    'common.lang.en': 'English',
    'common.players': { one: '{count} гравець', few: '{count} гравці', many: '{count} гравців', other: '{count} гравця' },
  },
  en: {
    'common.language': 'Language',
    'common.lang.uk': 'Українська',
    'common.lang.en': 'English',
    'common.players': { one: '{count} player', other: '{count} players' },
  },
})
