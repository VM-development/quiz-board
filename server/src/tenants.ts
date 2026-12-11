import { roomCode, type Id } from '@quiz/shared'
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

  private byUser = new Map<Id, Tenant>()

  add(t: Tenant, userId?: Id): Tenant {
    this.list.push(t)
    if (userId) this.byUser.set(userId, t)
    return t
  }
  /** Accounts on: the library of that user. */
  ofUser(id: Id): Tenant | undefined {
    return this.byUser.get(id)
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
