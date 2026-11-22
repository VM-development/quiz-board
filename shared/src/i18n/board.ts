import { messages } from './define'

export const board = messages({
  uk: {
    // count = total; the noun after "з" agrees with it (з 1 / 21 гравця, з 2 / 5 гравців)
    'board.answered': { one: '{done}/{total} відповіли', other: '{done}/{total} відповіли' },
    'board.lockedIn': '{done}/{total} готові',
    'board.wifi': 'Wi-Fi: {ssid}',
    'board.password': 'Пароль: {password}',
  },
  en: {
    'board.answered': { one: '{done}/{total} answered', other: '{done}/{total} answered' },
    'board.lockedIn': '{done}/{total} locked in',
    'board.wifi': 'Wi-Fi: {ssid}',
    'board.password': 'Password: {password}',
  },
})
