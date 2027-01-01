import { THREE, type Octree } from '../../frontend/src/shared/three.ts'
import { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { DROP_HEIGHT, HEADSHOT, MAX_HEALTH, ORB_SPLASH_RADIUS, TICK, WALLS_PER_PLAYER, WALL_HEALTH } from '../../frontend/src/shared/constants.ts'
import { BARREL, BARRELS, barrelCenter, barrelSolid, blastDamage } from '../../frontend/src/shared/barrels.ts'
import { ARMOUR, MAX_ARMOUR, MAX_WALLS, MEDKIT, MEDKIT_HEALTH, WALLS_IN_PACK, WALL_PACK, hasGun, type LootItem } from '../../frontend/src/shared/loot.ts'
import { MODES, type Mode, type ModeId } from '../../frontend/src/shared/modes.ts'
import { BUTTON, aimDirection, allowedButtons, hitPlayer, shotRandom, spreadDirection, stepMovement, type Input } from '../../frontend/src/shared/player.ts'
import { encodeSnapshot, type PlayerInfo, type Standing, type ServerMessage } from '../../frontend/src/shared/protocol.ts'
import { POWERS, REPAIR, REVEAL_RADIUS, SHIELD, SHOCKWAVE } from '../../frontend/src/shared/powers.ts'
import { DANCE, SAYINGS } from '../../frontend/src/shared/sayings.ts'
import { SKIN_IDS, type SkinId } from '../../frontend/src/shared/skins.ts'
import { ORB_RADIUS, SHOT_RANGE, launchOrb, stepOrb, traceShot, type Hit, type Orb } from '../../frontend/src/shared/trace.ts'
import { buildWallSolid, findWallPlace } from '../../frontend/src/shared/wallShape.ts'
import { isStab } from '../../frontend/src/shared/weaponControl.ts'
import { BACKSTAB, EXPLOSION, HELD, MELEE, SHOCK, WEAPONS } from '../../frontend/src/shared/weapons.ts'
import { zoneAt, type Zone } from '../../frontend/src/shared/zone.ts'
import { pickArena } from './arena.ts'
import { Bot } from './bot.ts'
import { scatterLoot } from './loot.ts'
import type { Nav } from './nav.ts'
import { Player, type Peer } from './player.ts'

const COUNTDOWN = 4000
const ROUND_BREAK = 4500
const SNAPSHOT_EVERY = 2 // ticks
const NET_EVERY = 60 // ticks
const MAX_LAG = 350
const ARC_TICKS = 5 // the arc hurts 12 times a second
const WALL_COOLDOWN = 0.5
const HEAL_DELAY = 8000
const HEAL_RATE = 6
const PICKUP_REACH = 1.6
const DOWN = new THREE.Vector3(0, -1, 0)
const SUPPLY = { first: 25_000, every: 45_000, falls: 9000, most: 4 }
const BETWEEN_MARKS = 400
const BETWEEN_SAYINGS = 1500
/** Directions a knife reaches in, relative to where you look: to the side and up, in radians. */
const SWEEP = [[0, 0], [0.16, 0], [-0.16, 0], [0.32, 0], [-0.32, 0], [0, 0.2], [0, -0.25]]
const BOT_NAMES = [
  'Nova', 'Rook', 'Pixel', 'Ember', 'Vortex', 'Kestrel', 'Onyx', 'Turbo', 'Mango', 'Cipher',
  'Blitz', 'Sable', 'Comet', 'Drift', 'Fable', 'Gizmo', 'Halo', 'Jinx', 'Falcon', 'Zephyr',
]

type Wall = { id: number; at: THREE.Vector3; owner: Player; solid: Octree; health: number }
type Barrel = { id: number; solid: Octree; health: number; /** When it goes off, and because of whom. */ fuse: number; by: Player | null }
type Bolt = { owner: Player; from: THREE.Vector3; direction: THREE.Vector3; wall: Hit; travelled: number; speed: number; damage: number; weapon: number; lag: number }
type FlyingOrb = { owner: Player; orb: Orb; damage: number; weapon: number; lag: number }
type Damage = { from: Player; target: Player; amount: number; head: boolean; weapon: number }

/** One match. The server simulates everything; clients only send which buttons they press. */
export class Room {
  readonly modeId: ModeId
  readonly mode: Mode
  readonly nav: Nav
  readonly world: CollisionWorld
  readonly players: Player[]
  closed = false
  /** Set when the match has been played to the end. */
  results: { winner: number; standings: Standing[] } | null = null
  phase: 'countdown' | 'live' | 'break' = 'countdown'
  zone!: Zone
  /** What lies on the ground, by id. */
  readonly loot = new Map<number, LootItem>()
  /** Time of the current tick (ms). */
  now: number

  private ticks = 0
  private round = 0
  private scores: number[]
  private phaseEnds = 0
  private zonePhase = 0
  private walls: Wall[] = []
  private barrels: Barrel[] = []
  private supplies: { at: number; x: number; y: number; z: number }[] = []
  private nextSupply = Infinity
  private suppliesLeft = 0
  private nextWallId = 1
  private nextLootId = 1
  private bolts: Bolt[] = []
  private orbs: FlyingOrb[] = []
  private pendingDamage: Damage[] = []

  /** Counts for everyone's rank. */
  readonly ranked: boolean

  /** `peers` by seat; seat number modulo the number of teams gives the team. Bots take the empty ones. */
  constructor(modeId: ModeId, peers: (Peer | null)[], map: Octree, nav: Nav, now: number, ranked = false) {
    this.ranked = ranked
    this.modeId = modeId
    this.mode = MODES[modeId]
    this.nav = nav
    this.world = new CollisionWorld(map)
    this.now = now
    const names = BOT_NAMES.toSorted(() => Math.random() - 0.5)
    // Bots dress up as whoever is played least
    const taken = peers.flatMap((peer) => peer?.skin ?? [])
    const pickSkin = () => {
      const uses = (skin: SkinId) => taken.filter((other) => other === skin).length
      const [skin] = SKIN_IDS.toSorted(() => Math.random() - 0.5).sort((a, b) => uses(a) - uses(b))
      taken.push(skin)
      return skin
    }
    const { teams, teamSize } = this.mode
    this.players = Array.from({ length: teams * teamSize }, (_, id) => {
      const peer = peers[id] ?? null
      const bot = peer ? null : new Bot()
      return new Player(id, id % teams, peer?.name ?? names[id % names.length], peer?.skin ?? pickSkin(), this.world, peer, bot)
    })
    this.scores = Array.from({ length: teams }, () => 0)
    const players = this.players.map(info)
    for (const { id, peer } of this.players) peer?.send({ t: 'match', you: id, mode: modeId, players })
    this.startRound()
  }

  get startsAt() {
    return this.phase === 'countdown' ? this.phaseEnds : 0
  }

  receive(peer: Peer, viewTime: number, inputs: Input[]) {
    const player = this.players.find((candidate) => candidate.peer === peer)
    player?.receive(inputs, Math.min(MAX_LAG, Math.max(0, this.now - viewTime)))
  }

  leave(peer: Peer) {
    const player = this.players.find((candidate) => candidate.peer === peer)
    if (!player || player.gone) return
    player.gone = true
    this.broadcast({ t: 'left', id: player.id })
    if (!this.players.some(({ peer, gone }) => peer && !gone)) {
      this.closed = true
      return
    }
    if (player.alive) this.kill(player, null, null, false)
    this.checkForfeit()
  }

  tick(now: number) {
    if (this.closed) return
    this.now = now
    this.ticks++
    if (this.phase === 'countdown' && now >= this.phaseEnds) this.phase = 'live'
    if (this.phase === 'break' && now >= this.phaseEnds) {
      if (Math.max(...this.scores) >= this.mode.roundsToWin) return this.finish()
      this.startRound()
    }

    for (const player of this.players) {
      if (!player.alive) {
        player.nextInputs().forEach((input) => (player.input = input))
        continue
      }
      player.expectInput()
      const inputs = player.bot ? [player.bot.think(this, player)] : player.nextInputs()
      if (inputs.length > 0) player.beaming = false
      for (const input of inputs) this.apply(player, input)
      player.remember(now)
    }
    this.moveBolts()
    this.moveOrbs()
    this.explodeBarrels()
    if (this.phase === 'live') {
      this.updateZone()
      if (this.mode.loot) {
        this.dropSupplies()
        this.pickUp()
      }
      else this.heal()
    }
    this.settleDamage()
    if (this.phase === 'live') this.checkRoundOver()
    if (this.ticks % SNAPSHOT_EVERY === 0) this.sendSnapshots()
    if (this.ticks % NET_EVERY === 0) this.sendNetStats()
  }

  isEnemy(a: Player, b: Player) {
    return a.team !== b.team
  }

  private startRound() {
    this.round++
    this.phase = 'countdown'
    this.phaseEnds = this.now + COUNTDOWN
    for (const wall of this.walls) this.world.remove(wall.solid)
    this.walls = []
    this.bolts = []
    this.orbs = []
    this.pendingDamage = []
    for (const { solid } of this.barrels) this.world.remove(solid)
    this.barrels = BARRELS.map((_, id) => ({ id, solid: barrelSolid(id), health: BARREL.health, fuse: Infinity, by: null }))
    for (const { solid } of this.barrels) this.world.add(solid)
    this.supplies = []
    this.suppliesLeft = SUPPLY.most
    this.nextSupply = this.phaseEnds + SUPPLY.first

    const arena = pickArena(this.nav, this.mode, this.players.map(({ team }) => team))
    this.zonePhase = 0
    const circle = { fromX: arena.x, fromZ: arena.z, fromRadius: arena.radius }
    this.zone = this.nextZone(circle, this.phaseEnds)
    for (const player of this.players) {
      const yaw = arena.yaws[player.id]
      const spawn = arena.spawns[player.id]
      if (this.mode.drop) spawn.y += DROP_HEIGHT
      player.respawn(spawn, yaw, this.mode)
      const { round, scores, zone, phaseEnds: startsAt } = this
      player.peer?.send({ t: 'round', round, scores, startsAt, yaw, zone })
    }
    this.loot.clear()
    if (this.mode.loot) this.addLoot(scatterLoot(this.nav))
  }

  private addLoot(items: Omit<LootItem, 'id'>[]) {
    const added = items.map((item) => ({ id: this.nextLootId++, ...item }))
    for (const item of added) this.loot.set(item.id, item)
    this.broadcast({ t: 'loot', items: added })
  }

  /** Whether an item would do this player any good. */
  canUse({ guns, armour, health, walls }: Player, kind: number) {
    if (kind < WEAPONS.length) return !hasGun(guns, kind)
    if (kind === ARMOUR) return armour < MAX_ARMOUR
    return kind === MEDKIT ? health < MAX_HEALTH : walls < MAX_WALLS
  }

  /** Players take whatever they walk over, if they can use it. */
  private pickUp() {
    for (const player of this.players) {
      if (!player.alive || player.body.dropping) continue
      const { eye } = player
      const feet = eye.y - player.body.eyeHeight
      for (const { id, kind, x, y, z } of this.loot.values()) {
        if (Math.abs(x - eye.x) > PICKUP_REACH || Math.hypot(x - eye.x, z - eye.z) > PICKUP_REACH) continue
        if (Math.abs(y - feet) > 1.3 || !this.canUse(player, kind)) continue
        if (kind < WEAPONS.length) player.guns |= 1 << kind
        else if (kind === ARMOUR) player.armour = MAX_ARMOUR
        else if (kind === MEDKIT) player.health = Math.min(MAX_HEALTH, player.health + MEDKIT_HEALTH)
        else player.walls = Math.min(MAX_WALLS, player.walls + WALLS_IN_PACK)
        this.loot.delete(id)
        this.broadcast({ t: 'taken', id, by: player.id })
      }
    }
  }

  /** Now and then a crate with good things comes down where the zone is heading. */
  private dropSupplies() {
    if (this.now >= this.nextSupply && this.suppliesLeft > 0) {
      this.suppliesLeft--
      this.nextSupply = this.now + SUPPLY.every
      const { toX, toZ, toRadius } = this.zone
      const cells = this.nav.cellsWithin(toX, toZ, Math.max(12, toRadius * 0.8))
      const cell = cells[Math.floor(Math.random() * cells.length)]
      if (cell !== undefined) {
        const { x, z } = this.nav.center(cell)
        const supply = { at: this.now + SUPPLY.falls, x, y: this.nav.floor(cell), z }
        this.supplies.push(supply)
        this.broadcast({ t: 'supply', x, y: supply.y, z, landsAt: supply.at })
      }
    }
    for (const { at, x, y, z } of this.supplies) {
      if (at > this.now) continue
      const guns = [...WEAPONS.keys()].toSorted(() => Math.random() - 0.5).slice(0, 2)
      const kinds = [...guns, ARMOUR, ARMOUR, MEDKIT, MEDKIT, WALL_PACK]
      this.addLoot(kinds.map((kind, i) => {
        const angle = (i / kinds.length) * Math.PI * 2
        const [itemX, itemZ] = [x + Math.cos(angle) * 1.5, z + Math.sin(angle) * 1.5]
        const floor = this.world.rayIntersect(new THREE.Ray(new THREE.Vector3(itemX, y + 1.2, itemZ), DOWN))?.position.y ?? y
        return { kind, x: itemX, y: Math.abs(floor - y) < 1 ? floor : y, z: itemZ }
      }))
    }
    this.supplies = this.supplies.filter(({ at }) => at > this.now)
  }

  /** Leaves everything someone carried where they fell. */
  private dropLoot({ eye, guns }: Player) {
    const floor = this.world.rayIntersect(new THREE.Ray(eye.clone(), DOWN))?.position.y
    if (floor === undefined) return
    const kinds = [...WEAPONS.keys()].filter((weapon) => hasGun(guns, weapon))
    kinds.push(MEDKIT)
    this.addLoot(kinds.map((kind, i) => {
      const angle = (i / kinds.length) * Math.PI * 2
      const away = kinds.length > 1 ? 0.8 : 0
      return { kind, x: eye.x + Math.cos(angle) * away, y: floor, z: eye.z + Math.sin(angle) * away }
    }))
  }

  private apply(player: Player, received: Input) {
    const buttons = allowedButtons(received.buttons, this.phase === 'countdown', player.body.dropping)
    const weapon = hasGun(player.guns, received.weapon) ? received.weapon : MELEE
    const input = { ...received, buttons, weapon }
    player.input = input
    const { launched } = player.body
    stepMovement(player.body, input)
    if (!launched && player.body.launched) player.pads++
    if (player.body.activated) this.usePower(player)
    player.body.getEye(player.eye)
    if (player.control.step(input.buttons, input.weapon)) this.fire(player, input)
    player.arcTimer--

    player.wallCooldown -= TICK
    if (player.walls < this.mode.walls) {
      player.wallCharge += TICK / this.mode.wallRecharge
      if (player.wallCharge >= 1) {
        player.wallCharge = 0
        player.walls++
      }
    }
    if (input.buttons & BUTTON.wall && player.walls > 0 && player.wallCooldown <= 0) this.raiseWall(player, input.yaw)
  }

  /** Moving faster and further is up to the body; the rest happens here. */
  private usePower(player: Player) {
    const { power } = player.body
    this.broadcast({ t: 'power', by: player.id }, player)
    if (power === 'shield') player.armour = Math.min(player.armour + SHIELD, this.mode.loot ? MAX_ARMOUR + SHIELD : SHIELD)
    if (power === 'repair') player.health = Math.min(MAX_HEALTH, player.health + REPAIR)
    if (power === 'reveal') {
      const ids = this.players.filter((other) => other.alive && this.isEnemy(player, other) && other.eye.distanceTo(player.eye) < REVEAL_RADIUS).map(({ id }) => id)
      for (const mate of this.players) if (mate.team === player.team && !mate.gone) mate.peer?.send({ t: 'reveal', ids, time: POWERS.reveal.time * 1000 })
    }
    if (power !== 'shockwave') return
    const center = player.eye.clone().setY(player.eye.y - 0.8)
    this.blast(player, center, SHOCKWAVE.radius, (distance) => SHOCKWAVE.damage * (1 - (distance / SHOCKWAVE.radius) * 0.5), SHOCK)
  }

  /** Hurts everyone around a point who isn't behind something, and whatever can break. */
  private blast(by: Player | null, center: THREE.Vector3, radius: number, damageAt: (distance: number) => number, weapon: number) {
    for (const target of this.players) {
      if (!by || !target.alive || !this.isEnemy(by, target)) continue
      const toward = target.eye.clone().setY(target.eye.y - target.body.eyeHeight / 2).sub(center)
      const distance = toward.length()
      if (distance >= radius || traceShot(this.world, center, toward.normalize(), distance).normal) continue
      this.hurt(by, target, damageAt(distance), false, weapon)
    }
    for (const wall of [...this.walls]) if (wall.at.distanceTo(center) < radius) this.damageWall(wall, WALL_HEALTH)
    // Sets off barrels a moment later
    if (this.phase === 'live') for (const barrel of this.barrels) if (barrelCenter(barrel.id).distanceTo(center) < radius) this.damageBarrel(barrel, BARREL.damage, by, BARREL.fuse)
  }

  private raiseWall(owner: Player, yaw: number) {
    const place = findWallPlace(this.world, owner.eye, yaw)
    if (!place) return
    owner.walls--
    owner.wallCooldown = WALL_COOLDOWN
    const mine = this.walls.filter((wall) => wall.owner === owner)
    if (mine.length >= WALLS_PER_PLAYER) this.damageWall(mine[0], Infinity)
    const wall: Wall = { id: this.nextWallId++, at: new THREE.Vector3(place.x, place.y + 1, place.z), owner, solid: buildWallSolid(place), health: WALL_HEALTH }
    this.walls.push(wall)
    this.world.add(wall.solid)
    this.broadcast({ t: 'wall', id: wall.id, owner: owner.id, ...place })
  }

  private damageWall(wall: Wall, amount: number) {
    if (wall.health <= 0) return
    wall.health = Math.max(0, wall.health - amount)
    if (wall.health === 0) {
      this.world.remove(wall.solid)
      this.walls = this.walls.filter((other) => other !== wall)
    }
    this.broadcast({ t: 'wallHealth', id: wall.id, health: wall.health })
  }

  /** A shot has landed on something solid. */
  private strike({ solid }: Hit, damage: number, by: Player) {
    if (!solid) return
    const wall = this.walls.find((candidate) => candidate.solid === solid)
    if (wall) return this.damageWall(wall, damage)
    const barrel = this.barrels.find((candidate) => candidate.solid === solid)
    if (barrel && this.phase === 'live') this.damageBarrel(barrel, damage, by, 0)
  }

  private damageBarrel(barrel: Barrel, damage: number, by: Player | null, fuse: number) {
    if (barrel.health <= 0) return
    barrel.health -= damage
    if (barrel.health > 0) return
    barrel.fuse = this.now + fuse
    barrel.by = by
  }

  private explodeBarrels() {
    for (const { id, solid, by } of this.barrels.filter(({ fuse }) => fuse <= this.now)) {
      this.barrels = this.barrels.filter((barrel) => barrel.id !== id)
      this.world.remove(solid)
      this.broadcast({ t: 'barrel', id })
      if (by) by.barrels++
      this.blast(by, barrelCenter(id), BARREL.blast, blastDamage, EXPLOSION)
    }
  }

  /** Points something out to the player's own team. */
  mark(peer: Peer, x: number, y: number, z: number, enemy: boolean) {
    const player = this.players.find((candidate) => candidate.peer === peer)
    if (!player || this.now - player.lastMark < BETWEEN_MARKS || ![x, y, z].every((value) => Math.abs(value) < 400)) return
    player.lastMark = this.now
    for (const mate of this.players) if (mate.team === player.team && !mate.gone) mate.peer?.send({ t: 'mark', by: player.id, x, y, z, enemy })
  }

  say(peer: Peer, saying: number) {
    const player = this.players.find((candidate) => candidate.peer === peer)
    if (!player || !(saying in SAYINGS) || this.now - player.lastSaying < BETWEEN_SAYINGS || (saying === DANCE && !player.alive)) return
    player.lastSaying = this.now
    this.broadcast({ t: 'say', by: player.id, saying })
  }

  private fire(player: Player, { seq, buttons, yaw, pitch, weapon }: Input) {
    const { fire, damage } = HELD[weapon]
    const ads = fire.kind === 'melee' ? Number(isStab(buttons)) : player.control.ads
    const { lag } = player
    const eye = player.eye.clone()
    const aim = aimDirection(yaw, pitch)

    if (fire.kind === 'arc') {
      player.beaming = true
      if (player.arcTimer > 0) return
      player.arcTimer = ARC_TICKS
    } else {
      this.broadcast({ t: 'shot', id: player.id, seq, weapon, x: eye.x, y: eye.y, z: eye.z, yaw, pitch, ads }, player)
    }

    if (fire.kind === 'melee') return this.slash(player, aim, yaw, pitch, fire.range, ads ? fire.stab.damage : damage)
    if (fire.kind === 'bolt') {
      const random = shotRandom(player.id, seq)
      for (let i = 0; i < fire.pellets; i++) {
        const direction = spreadDirection(aim, fire.spread * (1 - ads * 0.6), random)
        const wall = traceShot(this.world, eye, direction)
        this.bolts.push({ owner: player, from: eye, direction, wall, travelled: 0, speed: fire.speed, damage, weapon, lag })
      }
    } else if (fire.kind === 'orb') {
      this.orbs.push({ owner: player, orb: launchOrb(eye, aim, fire.speed, fire.bounces), damage, weapon, lag })
    } else {
      const wall = traceShot(this.world, eye, aim, fire.kind === 'arc' ? fire.range : SHOT_RANGE)
      const hit = this.findTarget(player, eye, aim, wall.distance, lag)
      if (hit) this.hurt(player, hit.target, damage * (hit.head ? HEADSHOT : 1), hit.head, weapon)
      else this.strike(wall, damage, player)
    }
  }

  /** A blade is wider than a bullet: it hits whoever is closest within a small arc. */
  private slash(player: Player, aim: THREE.Vector3, yaw: number, pitch: number, range: number, damage: number) {
    const { eye, lag } = player
    let nearest: { target: Player; distance: number } | null = null
    for (const [side, up] of SWEEP) {
      const direction = aimDirection(yaw + side, pitch + up)
      const wall = traceShot(this.world, eye, direction, range)
      const hit = this.findTarget(player, eye, direction, wall.distance, lag)
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit
    }
    if (!nearest) return this.strike(traceShot(this.world, eye, aim, range), damage, player)
    const { target } = nearest
    // From behind: they look the same way as the blade goes
    const behind = Math.cos(target.input.yaw - yaw) > 0.5
    this.hurt(player, target, damage * (behind ? BACKSTAB : 1), false, MELEE)
  }

  /**
   * First enemy on a line. Enemies are checked where the shooter saw them, `lag` ms ago, so
   * you hit what you aim at whatever your ping.
   */
  private findTarget(owner: Player, from: THREE.Vector3, direction: THREE.Vector3, range: number, lag: number) {
    let nearest: { target: Player; distance: number; head: boolean } | null = null
    for (const target of this.players) {
      if (!target.alive || !this.isEnemy(owner, target)) continue
      const hit = hitPlayer(from, direction, target.stanceAt(this.now - lag))
      if (hit && hit.distance <= range && (!nearest || hit.distance < nearest.distance)) nearest = { target, ...hit }
    }
    return nearest
  }

  private moveBolts() {
    this.bolts = this.bolts.filter((bolt) => {
      const { owner, direction, wall, damage, weapon } = bolt
      const from = bolt.from.clone().addScaledVector(direction, bolt.travelled)
      const step = Math.min(bolt.speed * TICK, wall.distance - bolt.travelled)
      const hit = this.findTarget(owner, from, direction, step, bolt.lag)
      if (hit) {
        this.hurt(owner, hit.target, damage * (hit.head ? HEADSHOT : 1), hit.head, weapon)
        return false
      }
      bolt.travelled += step
      if (bolt.travelled < wall.distance - 1e-6) return true
      this.strike(wall, damage, owner)
      return false
    })
  }

  private moveOrbs() {
    this.orbs = this.orbs.filter(({ owner, orb, damage, weapon, lag }) => {
      const direction = orb.velocity.clone().normalize()
      const reach = orb.velocity.length() * TICK + ORB_RADIUS
      const direct = this.findTarget(owner, orb.position, direction, reach, lag)
      if (direct) {
        this.hurt(owner, direct.target, damage, false, weapon)
        this.splash(owner, orb.position, damage, weapon, lag, direct.target)
        return false
      }
      const contact = stepOrb(this.world, orb, TICK)
      if (contact === 'gone') return false
      if (!contact) return true
      this.strike(contact, damage, owner)
      if (contact.burst) this.splash(owner, contact.point, damage, weapon, lag)
      return !contact.burst
    })
  }

  private splash(owner: Player, center: THREE.Vector3, damage: number, weapon: number, lag: number, except?: Player) {
    for (const target of this.players) {
      if (target === except || !target.alive || !this.isEnemy(owner, target)) continue
      const { x, y, z, height } = target.stanceAt(this.now - lag)
      const middle = new THREE.Vector3(x, y - height / 2, z)
      const distance = middle.distanceTo(center)
      if (distance >= ORB_SPLASH_RADIUS) continue
      const toward = middle.sub(center).normalize()
      if (traceShot(this.world, center.clone().addScaledVector(toward, 0.05), toward, distance).normal) continue
      this.hurt(owner, target, damage * (1 - distance / ORB_SPLASH_RADIUS), false, weapon)
    }
  }

  private hurt(from: Player, target: Player, amount: number, head: boolean, weapon: number) {
    if (this.phase === 'live') this.pendingDamage.push({ from, target, amount, head, weapon })
  }

  /** Applies a tick's worth of hits together, so a shotgun blast counts as one. */
  private settleDamage() {
    const groups = new Map<string, Damage>()
    for (const hit of this.pendingDamage) {
      const key = `${hit.from.id}>${hit.target.id}`
      const group = groups.get(key)
      if (group) {
        group.amount += hit.amount
        group.head ||= hit.head
      } else groups.set(key, { ...hit })
    }
    this.pendingDamage = []
    for (const { from, target, amount, head, weapon } of groups.values()) {
      if (!target.alive) continue
      const damage = Math.min(target.health + target.armour, amount)
      const absorbed = Math.min(target.armour, damage)
      from.damage += damage
      target.armour -= absorbed
      target.health -= damage - absorbed
      target.lastHurt = this.now
      const kill = target.health <= 0
      from.peer?.send({ t: 'hit', target: target.id, damage: Math.round(damage), head, kill })
      target.peer?.send({ t: 'hurt', from: from.id, damage: Math.round(damage), x: from.eye.x, z: from.eye.z })
      target.bot?.alert(from)
      if (kill) this.kill(target, from, weapon, head)
    }
  }

  private kill(victim: Player, killer: Player | null, weapon: number | null, head: boolean) {
    // A team gets as far as the last of its players
    const place = this.aliveTeams().length
    for (const mate of this.players) if (mate.team === victim.team) mate.place = place
    victim.alive = false
    victim.health = 0
    victim.beaming = false
    if (killer) killer.kills++
    if (killer && head) killer.headshots++
    const alive = this.players.filter((player) => player.alive).length
    if (this.mode.loot) this.dropLoot(victim)
    this.broadcast({ t: 'kill', killer: killer?.id ?? null, victim: victim.id, weapon, head, alive })
  }

  private heal() {
    for (const player of this.players) {
      if (!player.alive || this.now - player.lastHurt < HEAL_DELAY) continue
      player.health = Math.min(MAX_HEALTH, player.health + HEAL_RATE * TICK)
    }
  }

  private nextZone(from: Pick<Zone, 'fromX' | 'fromZ' | 'fromRadius'>, now: number): Zone {
    const phase = this.mode.zone[this.zonePhase]
    const toRadius = phase.radius * this.mode.radius
    const room = from.fromRadius - toRadius
    let [toX, toZ] = [from.fromX, from.fromZ]
    for (let i = 0; i < 20; i++) {
      const angle = Math.random() * Math.PI * 2
      const distance = room * Math.sqrt(Math.random())
      const cell = this.nav.nearest(from.fromX + Math.cos(angle) * distance, from.fromZ + Math.sin(angle) * distance)
      if (cell < 0) continue
      const { x, z } = this.nav.center(cell)
      if (Math.hypot(x - from.fromX, z - from.fromZ) > room) continue
      ;[toX, toZ] = [x, z]
      break
    }
    const start = now + phase.wait * 1000
    return { ...from, toX, toZ, toRadius, start, end: start + phase.shrink * 1000, damage: phase.damage, phase: this.zonePhase }
  }

  private updateZone() {
    const { zone } = this
    if (this.now >= zone.end && this.zonePhase < this.mode.zone.length - 1) {
      this.zonePhase++
      this.zone = this.nextZone({ fromX: zone.toX, fromZ: zone.toZ, fromRadius: zone.toRadius }, this.now)
      this.broadcast({ t: 'zone', zone: this.zone })
    }
    const circle = zoneAt(this.zone, this.now)
    for (const player of this.players) {
      if (!player.alive) continue
      if (Math.hypot(player.eye.x - circle.x, player.eye.z - circle.z) <= circle.radius) continue
      player.health -= this.zone.damage * TICK
      player.lastHurt = this.now
      if (player.health <= 0) this.kill(player, null, null, false)
    }
  }

  private aliveTeams() {
    return [...new Set(this.players.filter(({ alive }) => alive).map(({ team }) => team))]
  }

  private checkRoundOver() {
    const alive = this.aliveTeams()
    if (alive.length > 1) return
    this.endRound(alive[0] ?? this.bestTeam())
  }

  /** Breaks a tie when the last players fall together. */
  private bestTeam() {
    const last = this.players.filter(({ place }) => place === Math.min(...this.players.map((p) => p.place)))
    return last.reduce((best, player) => (player.damage > best.damage ? player : best)).team
  }

  private endRound(winner: number) {
    this.scores[winner]++
    for (const player of this.players) if (player.team === winner) player.place = 1
    this.phase = 'break'
    this.phaseEnds = this.now + ROUND_BREAK
    this.broadcast({ t: 'roundEnd', winner, scores: this.scores })
    for (const { id, bot, alive, team } of this.players) if (bot && alive && team === winner) this.broadcast({ t: 'say', by: id, saying: DANCE })
  }

  /** A match is over early when only one team still has anyone in it. */
  private checkForfeit() {
    const present = [...new Set(this.players.filter(({ gone }) => !gone).map(({ team }) => team))]
    if (present.length > 1 || Math.max(...this.scores) >= this.mode.roundsToWin) return
    this.scores[present[0]] = this.mode.roundsToWin
    for (const player of this.players) if (player.team === present[0]) player.place = 1
    this.finish()
  }

  private finish() {
    const winner = this.scores.indexOf(Math.max(...this.scores))
    const standings = this.players
      .map((player) => ({ ...info(player), kills: player.kills, damage: Math.round(player.damage), place: player.place }))
      .sort((a, b) =>
        (this.mode.teams > 2 ? a.place - b.place : Number(b.team === winner) - Number(a.team === winner)) || b.kills - a.kills || b.damage - a.damage,
      )
    this.broadcast({ t: 'matchEnd', winner, standings })
    this.results = { winner, standings }
    this.closed = true
  }

  private sendSnapshots() {
    const visible = this.players.filter(({ alive }) => alive)
    for (const me of this.players) {
      if (!me.peer || me.gone) continue
      me.peer.sendBinary(
        encodeSnapshot({
          time: this.now,
          ack: me.input.seq,
          body: me.body.getState(),
          health: Math.max(0, me.health),
          walls: me.walls,
          armour: me.armour,
          guns: me.guns,
          players: visible
            .filter((player) => player !== me)
            .map(({ id, team, eye, body, input, health, beaming, control }) => ({
              id, x: eye.x, y: eye.y, z: eye.z, height: body.eyeHeight,
              yaw: input.yaw, pitch: input.pitch, weapon: input.weapon, beaming,
              reloading: control.reloading > 0, dropping: body.dropping, parachute: body.parachute, zipping: body.zipping, cloaked: body.cloaked,
              health: team === me.team ? health : null,
            })),
        }),
      )
    }
  }

  private sendNetStats() {
    const players = this.players.map((player) => {
      const { id, peer, kills, alive } = player
      const round = (value?: number | null) => (value == null ? null : Math.round(value))
      return { id, ping: round(peer?.ping), jitter: round(peer?.jitter), loss: peer && player.measureLoss(), kills, alive }
    })
    this.broadcast({ t: 'net', players })
  }

  private broadcast(message: ServerMessage, except?: Player) {
    for (const player of this.players) if (player !== except && !player.gone) player.peer?.send(message)
  }
}

const info = ({ id, name, team, bot, skin }: Player): PlayerInfo => ({ id, name, team, bot: bot !== null, skin })
