import { roomCode } from '@quiz/shared'
import type { Hub } from './hub'
import type { Store } from './store'

/** One library and its game engine. With accounts off the server has exactly one. */
export interface Tenant {
  store: Store
  hub: Hub
}

/** Every library this server runs, and the room codes they hold. */
export class Tenants {
  private list: Tenant[] = []
  constructor(private gen: () => string = roomCode) {}

  add(t: Tenant): Tenant {
    this.list.push(t)
    return t
  }
  all(): readonly Tenant[] {
    return this.list
  }
  /** Accounts off: the one library of this server. */
  only(): Tenant {
    return this.list[0]!
  }
  byRoom(code: string): Tenant | undefined {
    const c = code.toUpperCase()
    return this.list.find((t) => t.hub.session.roomCode === c)
  }
  /** A room code no hub here uses. An arrow, so it can be passed to a Hub as is. */
  newRoom = (): string => {
    for (;;) {
      const c = this.gen()
      if (!this.byRoom(c)) return c
    }
  }
  close(): void {
    for (const t of this.list) {
      t.hub.close()
      t.store.close()
    }
  }
}
