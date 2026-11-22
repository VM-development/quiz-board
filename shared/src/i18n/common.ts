import { messages } from './define'

export const common = messages({
  uk: {
    'common.language': 'Мова',
    'common.lang.uk': 'Українська',
    'common.lang.en': 'English',
    'common.appName': 'Quiz Board',
    'common.hostScreen': 'Екран ведучого',
    'common.boardTv': 'Табло (ТВ)',
    'common.sec': '{n} с',
    'common.secondsLeft': 'Залишилось секунд: {n}',
    'common.correct': 'правильно',
    'common.wrong': 'неправильно',
    'common.eliminated': 'виключено',
    'common.players': { one: '{count} гравець', few: '{count} гравці', many: '{count} гравців', other: '{count} гравця' },
  },
  en: {
    'common.language': 'Language',
    'common.lang.uk': 'Українська',
    'common.lang.en': 'English',
    'common.appName': 'Quiz Board',
    'common.hostScreen': 'Host screen',
    'common.boardTv': 'Board (TV)',
    'common.sec': '{n} s',
    'common.secondsLeft': '{n} seconds left',
    'common.correct': 'correct',
    'common.wrong': 'wrong',
    'common.eliminated': 'eliminated',
    'common.players': { one: '{count} player', other: '{count} players' },
  },
})
