import { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import type { Tally } from '../../frontend/src/shared/challenges.ts'
import type { ModeId } from '../../frontend/src/shared/modes.ts'
import { decodeSnapshot, type ServerMessage } from '../../frontend/src/shared/protocol.ts'
import { loadMap } from '../src/map.ts'
import { Nav } from '../src/nav.ts'
import type { Peer } from '../src/player.ts'
import { Room } from '../src/room.ts'

export const map = await loadMap()
export const world = new CollisionWorld(map)
export const nav = new Nav(world)

export class FakePeer implements Peer {
  name = 'Tester'
  skin = 'kite' as const
  level = 1
  rating = 0
  account = null
  ping: number | null = null
  jitter: number | null = null
  messages: ServerMessage[] = []
  snapshot: ReturnType<typeof decodeSnapshot> | null = null
  send(message: ServerMessage) {
    this.messages.push(message)
  }
  sendBinary(data: ArrayBuffer) {
    this.snapshot = decodeSnapshot(data)
  }
  all<T extends ServerMessage['t']>(type: T) {
    return this.messages.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === type)
  }
}

export const tally = (some: Partial<Tally>): Tally => ({ matches: 1, wins: 0, kills: 0, headshots: 0, damage: 0, pads: 0, barrels: 0, ...some })

export class Match {
  now = 1000
  room: Room
  constructor(mode: ModeId, peers: Peer[]) {
    this.room = new Room(mode, peers, map, nav, this.now)
  }
  run(seconds: number) {
    for (let i = 0; i < seconds / TICK && !this.room.closed; i++) this.room.tick((this.now += TICK * 1000))
  }
}
