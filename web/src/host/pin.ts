const PIN_KEY = 'quiz:pin'

export function readPin(): string | undefined {
  try {
    return sessionStorage.getItem(PIN_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export function savePin(pin: string): void {
  try {
    sessionStorage.setItem(PIN_KEY, pin)
  } catch {
    // private mode: the PIN lasts until the page reloads
  }
}
