const TEXT: Record<string, string> = {
  'name-taken': 'That name is already taken. Try another.',
  'bad-name': 'Use 1 to 16 characters for your name.',
  room: 'This game code is not running. Scan the QR code on the TV again.',
  version: 'The game was updated. Please reload the page.',
  'local-only': 'The host screen only opens on the quiz Mac. Set a host PIN there to allow other devices.',
  'pin-required': 'Enter the host PIN.',
  'bad-pin': 'Wrong PIN. Try again.',
  'no-resume': 'Could not continue as that player. Join as someone new.',
}

export const errorText = (code?: string): string => (code && TEXT[code]) || 'Something went wrong. Please try again.'
