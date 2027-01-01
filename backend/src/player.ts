import type { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { MAX_HEALTH } from '../../frontend/src/shared/constants.ts'
import { ALL_GUNS } from '../../frontend/src/shared/loot.ts'
import { POWER_OF } from '../../frontend/src/shared/powers.ts'
import type { Mode } from '../../frontend/src/shared/modes.ts'
import type { Input, Stance } from '../../frontend/src/shared/player.ts'
import { PlayerBody } from '../../frontend/src/shared/playerPhysics.ts'
import type { ServerMessage } from '../../frontend/src/shared/protocol.ts'
import type { SkinId } from '../../frontend/src/shared/skins.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { WeaponControl } from '../../frontend/src/shared/weaponControl.ts'
import type { Bot } from './bot.ts'

/** Where a player's messages go. */
export interface Peer {
  name: string
  skin: SkinId
  level: number
  rating: number
  /** Signed in as. */
  account: string | null
  /** Round trip and how much it varies, in ms; null until measured. */
  ping: number | null
  jitter: number | null
  send(message: ServerMessage): void
  sendBinary(data: ArrayBuffer): void
}

/** How far back shots can be checked, in milliseconds. */
const HISTORY = 600
const MAX_QUEUE = 40
const MAX_BUDGET = 20

export class Player {
  readonly id: number
  readonly team: number
  readonly name: string
  readonly skin: SkinId
  readonly peer: Peer | null
  readonly bot: Bot | null
  readonly body: PlayerBody
  control = new WeaponControl()

  readonly eye = new THREE.Vector3()
  input: Input = { seq: 0, buttons: 0, weapon: 0, yaw: 0, pitch: 0 }
  /** How far in the past (ms) this player sees everybody else. */
  lag = 0
  health = MAX_HEALTH
  /** Takes damage before your health does. */
  armour = 0
  /** One bit for every gun this player has. */
  guns = ALL_GUNS
  alive = false
  gone = false
  beaming = false
  lastHurt = -Infinity
  walls = 0
  wallCharge = 0
  wallCooldown = 0
  arcTimer = 0
  kills = 0
  damage = 0
  /** Final position of the team in the last round played; 1 is best. */
  place = 1

  /** Kills with a shot to the head, uses of a jump pad, and barrels blown up. */
  headshots = 0
  pads = 0
  barrels = 0
  /** When they last pointed something out, and last said something. */
  lastMark = -Infinity
  lastSaying = -Infinity

  /** Ticks in which input was due, and how much has come. Both fade, so only the last seconds count. */
  private due = 0
  private came = 0
  private queue: Input[] = []
  private budget = MAX_BUDGET
  private idleTicks = 0
  private history: (Stance & { time: number })[] = []

  constructor(id: number, team: number, name: string, skin: SkinId, world: CollisionWorld, peer: Peer | null, bot: Bot | null) {
    this.id = id
    this.team = team
    this.name = name
    this.skin = skin
    this.peer = peer
    this.bot = bot
    this.body = new PlayerBody(world, new THREE.Vector3(0, 2.1, 8))
    this.body.power = POWER_OF[skin]
  }

  respawn(eye: THREE.Vector3, yaw: number, { walls, drop, loot }: Mode) {
    if (drop) this.body.dropFrom(eye)
    else this.body.teleport(eye)
    this.eye.copy(eye)
    this.input = { ...this.input, buttons: 0, yaw, pitch: 0 }
    this.control = new WeaponControl()
    this.health = MAX_HEALTH
    this.armour = 0
    this.guns = loot ? 0 : ALL_GUNS
    this.alive = !this.gone
    this.beaming = false
    this.lastHurt = -Infinity
    this.walls = walls
    this.wallCharge = this.wallCooldown = this.arcTimer = 0
    this.history = []
  }

  receive(inputs: Input[], lag: number) {
    this.lag = lag
    this.came += inputs.length
    this.queue.push(...inputs)
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE)
  }

  /**
   * The inputs to apply this tick. Clients earn one input per tick, so sending them faster
   * than real time doesn't make anyone move faster.
   */
  nextInputs(): Input[] {
    this.budget = Math.min(MAX_BUDGET, this.budget + 1.02)
    const inputs = this.queue.splice(0, Math.floor(this.budget))
    this.budget -= inputs.length
    if (inputs.length > 0) {
      this.idleTicks = 0
      return inputs
    }
    // Connection trouble: after half a second, stand still rather than hang in the air
    return ++this.idleTicks > 30 ? [{ ...this.input, buttons: 0 }] : []
  }

  /** Call once for every tick someone is alive. */
  expectInput() {
    this.due++
  }

  /** Percentage of the input that didn't make it here. Call once a second. */
  measureLoss() {
    // A few are always still on their way
    const loss = this.due > 0 ? Math.max(0, 1 - (this.came + 3) / this.due) : 0
    this.due *= 0.7
    this.came *= 0.7
    return Math.round(loss * 100)
  }

  remember(time: number) {
    const { x, y, z } = this.eye
    this.history.push({ time, x, y, z, height: this.body.eyeHeight })
    while (this.history[0].time < time - HISTORY) this.history.shift()
  }

  /** Where this player was at a moment in the recent past. */
  stanceAt(time: number): Stance {
    const { history } = this
    for (let i = history.length - 1; i > 0; i--) {
      const a = history[i - 1]
      const b = history[i]
      if (time >= b.time) return b
      if (time < a.time) continue
      const t = (time - a.time) / (b.time - a.time)
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        height: a.height + (b.height - a.height) * t,
      }
    }
    return history[0] ?? { x: this.eye.x, y: this.eye.y, z: this.eye.z, height: this.body.eyeHeight }
  }
}
