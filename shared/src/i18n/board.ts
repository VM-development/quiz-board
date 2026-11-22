import { messages } from './define'

export const board = messages({
  uk: {
    'board.answered': '{done}/{total} відповіли',
    'board.lockedIn': '{done}/{total} готові',
    'board.wifi': 'Wi-Fi: {ssid}',
    'board.password': 'Пароль: {password}',
  },
  en: {
    'board.answered': '{done}/{total} answered',
    'board.lockedIn': '{done}/{total} locked in',
    'board.wifi': 'Wi-Fi: {ssid}',
    'board.password': 'Password: {password}',
  },
})
