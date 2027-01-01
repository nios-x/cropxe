import { TICK } from '../../frontend/src/shared/constants.ts'
import { hasGun } from '../../frontend/src/shared/loot.ts'
import { BUTTON, type Input } from '../../frontend/src/shared/player.ts'
import { traceShot } from '../../frontend/src/shared/trace.ts'
import { HELD, MELEE, WEAPONS } from '../../frontend/src/shared/weapons.ts'
import { zoneAt } from '../../frontend/src/shared/zone.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import type { Player } from './player.ts'
import type { Room } from './room.ts'

const THINK_EVERY = 12 // ticks
// Raise or lower these to change how good bots are
const SIGHT = 46
const FIELD_OF_VIEW = 1.1 // radians to either side
const HEARING = 7 // notices anyone this close, even behind
const REACTION = 1.4 // seconds
const TURN_RATE = 2 // radians per second
const AIM_ERROR = 0.12
const BURST = [0.25, 0.65] // seconds of shooting
const REST = 1.3 // seconds between bursts
const CLOAK_SIGHT = 4
const POWER_CHANCE = 0.002 // per tick, while fighting
const ATTACKERS = 2 // bots that go for the same player at once
const ENOUGH_GUNS = 3
const CLOSE = 7 // how near to the one they follow bots walk around in a battleground with teams
const TOO_FAR = 30 // from here they come back before they look for enemies or more things
const KNIFE_FIGHT = 5 // how close someone has to be to go for them with a knife

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const feet = ({ eye, body }: Player) => ({ x: eye.x, y: eye.y - body.eyeHeight, z: eye.z })
const between = (low: number, high: number) => low + Math.random() * (high - low)

/** A place to stand near someone, or below them while they are still in the air. */
function beside(player: Player) {
  const { x, y, z } = feet(player)
  const angle = Math.random() * Math.PI * 2
  const distance = CLOSE * Math.sqrt(Math.random())
  return { x: x + Math.cos(angle) * distance, y: player.body.dropping ? 0 : y, z: z + Math.sin(angle) * distance }
}

const gunsOf = ({ guns }: Player) => [...WEAPONS.keys()].filter((weapon) => hasGun(guns, weapon))

/** Plays when there aren't enough people. It gives the same kind of input a person does. */
export class Bot {
  private seq = 0
  private yaw = 0
  private pitch = 0
  private weapon = 0
  target: Player | null = null
  private seen = 0
  /** Where an enemy was last noticed, at foot height. */
  private suspect: { x: number; y: number; z: number } | null = null
  private path: { x: number; z: number }[] = []
  private strafe = 1
  private strafeFor = 0
  private errorYaw = 0
  /** Counts down while firing, then below zero while resting. */
  private burst = 0
  private errorPitch = 0
  private wantsWall = false
  private jumpFor = 0
  private stuckAt = { x: 0, z: 0 }
  private stuckChecks = 0
  private round: unknown = null
  /** The item it is walking to, how often it has set out for it, and those it couldn't reach. */
  private wanted = -1
  private tries = 0
  private given = new Set<number>()

  /** Called when someone hurts this bot. */
  alert(from: Player) {
    this.suspect = feet(from)
    if (Math.random() < 0.12) this.wantsWall = true
  }

  think(room: Room, me: Player): Input {
    this.seq++
    if (this.round !== room.startsAt && room.phase === 'countdown') this.reset(room, me)
    if (me.body.dropping) return { seq: this.seq, buttons: 0, weapon: this.weapon, yaw: this.yaw, pitch: this.pitch }
    if ((this.seq + me.id) % THINK_EVERY === 0) this.look(room, me)
    if ((this.seq + me.id) % 40 === 0) this.checkStuck(me)

    if (!hasGun(me.guns, this.weapon)) this.weapon = gunsOf(me)[0] ?? MELEE
    let buttons = 0
    // Without a gun, finding one comes first, unless someone is close enough for the knife
    const near = this.target && this.target.eye.distanceTo(me.eye) < KNIFE_FIGHT
    const target = this.weapon === MELEE && !near ? null : this.target
    if (target?.alive) {
      this.seen += TICK
      buttons |= this.fight(me, target)
    }
    buttons |= this.move(room, me, target?.alive ? target : null)
    if (this.jumpFor > 0) {
      this.jumpFor--
      buttons |= BUTTON.jump
    }
    if (this.wantsWall && target?.alive) {
      this.wantsWall = false
      buttons |= BUTTON.wall
    }
    return { seq: this.seq, buttons, weapon: this.weapon, yaw: this.yaw, pitch: this.pitch }
  }

  private reset(room: Room, me: Player) {
    this.round = room.startsAt
    this.yaw = me.input.yaw
    this.pitch = 0
    this.target = this.suspect = null
    this.path = []
    this.wantsWall = false
    this.wanted = -1
    this.given.clear()
  }

  /** Looks for the nearest enemy in plain sight. */
  private look(room: Room, me: Player) {
    const enemies = room.players
      .filter((other) => other.alive && room.isEnemy(me, other))
      .map((other) => ({ other, distance: other.eye.distanceTo(me.eye) }))
      .filter(({ other, distance }) => {
        if (distance > SIGHT || (other.body.cloaked && distance > CLOAK_SIGHT)) return false
        const angle = Math.atan2(me.eye.x - other.eye.x, me.eye.z - other.eye.z)
        if (distance > HEARING && other !== this.target && Math.abs(wrap(angle - this.yaw)) > FIELD_OF_VIEW) return false
        return room.players.filter(({ bot, alive }) => alive && bot && bot !== this && bot.target === other).length < ATTACKERS
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 3)
    const visible = enemies.find(({ other, distance }) => {
      const direction = other.eye.clone().sub(me.eye).normalize()
      return traceShot(room.world, me.eye, direction, distance).normal === null
    })
    if (!visible) {
      if (this.target) this.suspect = feet(this.target)
      this.target = null
      return
    }
    if (this.target !== visible.other) {
      this.target = visible.other
      this.seen = 0
      this.path = []
    }
    this.pickWeapon(me, visible.distance)
    this.errorYaw = between(-AIM_ERROR, AIM_ERROR)
    this.errorPitch = between(-AIM_ERROR, AIM_ERROR) * 0.7
  }

  private pickWeapon(me: Player, distance: number) {
    const guns = gunsOf(me)
    const suited = distance < 10 ? [2, 0] : distance < 28 ? [0, 5, 4] : distance < 55 ? [3, 0] : [3]
    const best = suited.filter((weapon) => guns.includes(weapon))
    if (best.length > 0 && !best.includes(this.weapon)) this.weapon = best[Math.floor(Math.random() * best.length)]
  }

  private fight(me: Player, target: Player) {
    const { fire, automatic } = HELD[this.weapon]
    const to = target.eye.clone().sub(me.eye)
    to.y -= target.body.eyeHeight * 0.3 // aim for the chest
    const distance = to.length()
    if (fire.kind === 'orb') to.y += (16 / 2) * (distance / fire.speed) ** 2 - (2 * distance) / fire.speed
    const yaw = Math.atan2(-to.x, -to.z) + this.errorYaw
    const pitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) + this.errorPitch
    const offBy = this.turn(yaw, pitch)

    let buttons = distance > 25 ? BUTTON.aim : 0
    if (Math.random() < POWER_CHANCE && (me.body.power !== 'repair' || me.health < 60)) buttons |= BUTTON.power
    const reaches = fire.kind !== 'melee' || distance < fire.range
    this.burst -= TICK
    if (this.burst < -REST) this.burst = between(BURST[0], BURST[1])
    const steady = offBy < 0.06 + 0.6 / Math.max(distance, 1)
    if (this.seen > REACTION && this.burst > 0 && steady && reaches && (automatic || this.seq % 2)) buttons |= BUTTON.fire
    return buttons
  }

  private turn(yaw: number, pitch: number) {
    const most = TURN_RATE * TICK
    const dYaw = wrap(yaw - this.yaw)
    const dPitch = pitch - this.pitch
    const clamp = (value: number) => THREE.MathUtils.clamp(value * 0.25, -most, most)
    this.yaw = wrap(this.yaw + clamp(dYaw))
    this.pitch = THREE.MathUtils.clamp(this.pitch + clamp(dPitch), -1.4, 1.4)
    return Math.hypot(dYaw, dPitch)
  }

  private move(room: Room, me: Player, target: Player | null) {
    const { eye } = me
    const circle = zoneAt(room.zone, room.now)
    const fromCenter = Math.hypot(eye.x - circle.x, eye.z - circle.z)
    const shrinking = room.now > room.zone.start - 8000
    const { toX, toZ, toRadius } = room.zone
    const late = shrinking && Math.hypot(eye.x - toX, eye.z - toZ) > toRadius * 0.85
    const unsafe = fromCenter > circle.radius * 0.92 || late

    if (target && !unsafe) {
      this.strafeFor -= TICK
      if (this.strafeFor <= 0) {
        this.strafe = Math.random() < 0.5 ? -1 : 1
        this.strafeFor = between(0.4, 1.2)
        if (Math.random() < 0.06) this.jumpFor = 2
      }
      const distance = eye.distanceTo(target.eye)
      const side = this.strafe > 0 ? BUTTON.right : BUTTON.left
      if (this.weapon === MELEE) return side | (distance > 1.5 ? BUTTON.forward : 0)
      return side | (distance > 22 ? BUTTON.forward : distance < 6 ? BUTTON.back : 0)
    }

    // Knocked or carried away from the route: think again
    if (this.path.length > 0 && Math.hypot(this.path[0].x - eye.x, this.path[0].z - eye.z) > 10) this.path = []
    while (this.path.length > 0 && Math.hypot(this.path[0].x - eye.x, this.path[0].z - eye.z) < 1.2) this.path.shift()
    if (this.path.length === 0 && (this.seq + me.id) % 6 === 0) this.plan(room, me, unsafe)
    const next = this.path[0]
    if (!next) return 0
    const heading = Math.atan2(-(next.x - eye.x), -(next.z - eye.z))
    if (!target) this.turn(heading, 0)

    // Press whichever of the eight directions is closest to the way we want to go
    const relative = Math.round(wrap(heading - this.yaw) / (Math.PI / 4))
    let buttons = 0
    if (Math.abs(relative) <= 1) buttons |= BUTTON.forward
    if (Math.abs(relative) >= 3) buttons |= BUTTON.back
    if (relative >= 1 && relative <= 3) buttons |= BUTTON.left
    if (relative <= -1 && relative >= -3) buttons |= BUTTON.right
    return buttons
  }

  private plan(room: Room, me: Player, unsafe: boolean) {
    const { nav, zone } = room
    const from = nav.nearest(me.eye.x, me.eye.z, feet(me).y)
    if (from < 0) return
    const armed = this.weapon !== MELEE
    const leader = this.leader(room, me)
    const lost = leader && armed && leader.eye.distanceTo(me.eye) > TOO_FAR
    let goal = armed && !lost ? this.suspect : null
    this.suspect = null
    if (!goal && !unsafe) goal = (lost ? null : this.findLoot(room, me)) ?? (leader && beside(leader))
    if (!goal || unsafe) {
      // Somewhere in the next circle, no further than a short walk unless the zone is coming
      const angle = Math.random() * Math.PI * 2
      const distance = zone.toRadius * 0.8 * Math.sqrt(Math.random())
      goal = { x: zone.toX + Math.cos(angle) * distance, y: 0, z: zone.toZ + Math.sin(angle) * distance }
    }
    const to = nav.nearest(goal.x, goal.z, goal.y)
    if (to >= 0) this.path = nav.path(from, to).slice(0, unsafe ? 60 : 25)
  }

  /** Whom to stay with in a battleground with teams: a person, or else the first bot, who goes their own way. */
  private leader(room: Room, me: Player) {
    if (room.mode.teams === 2) return null
    const team = room.players.filter(({ alive, team }) => alive && team === me.team)
    const leader = team.find(({ bot }) => !bot) ?? team[0]
    return leader === me ? null : leader
  }

  /** The nearest thing on the ground worth walking to. */
  private findLoot(room: Room, me: Player) {
    if (room.loot.size === 0) return null
    const { x, z, radius } = zoneAt(room.zone, room.now)
    const from = feet(me)
    const reach = this.weapon === MELEE ? 150 : 35
    const enough = gunsOf(me).length >= ENOUGH_GUNS
    let best = null
    let bestDistance = reach
    for (const item of room.loot.values()) {
      const distance = Math.hypot(item.x - from.x, (item.y - from.y) * 3, item.z - from.z)
      if (distance >= bestDistance || this.given.has(item.id) || !room.canUse(me, item.kind)) continue
      if ((enough && item.kind < WEAPONS.length) || Math.hypot(item.x - x, item.z - z) > radius * 0.85) continue
      ;[best, bestDistance] = [item, distance]
    }
    if (!best) return null
    this.tries = best.id === this.wanted ? this.tries + 1 : 0
    this.wanted = best.id
    if (this.tries > 5) this.given.add(best.id)
    return best
  }

  private checkStuck({ eye }: Player) {
    const moved = Math.hypot(eye.x - this.stuckAt.x, eye.z - this.stuckAt.z)
    this.stuckAt = { x: eye.x, z: eye.z }
    if (this.path.length === 0 || moved > 0.8) {
      this.stuckChecks = 0
      return
    }
    this.jumpFor = 3
    if (++this.stuckChecks > 1) this.path = []
  }
}
