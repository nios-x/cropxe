import * as THREE from 'three'
import type { Octree } from 'three/examples/jsm/math/Octree.js'
import { audio } from './audio'
import type { CollisionWorld } from './shared/collisionWorld'
import { TICK } from './shared/constants'
import { ORB_RADIUS, SHOT_RANGE, launchOrb, stepOrb, traceShot, type Orb } from './shared/trace'
import { PULSE_COUNT, RIBBON, SPRITE, createRibbonMaterial, createSpriteMaterial, shared } from './shaders'

const GRAVITY = 16
const PULSE_LIFE = 1.3
const UP = new THREE.Vector3(0, 1, 0)
const FIRE = ['#ffd27a', '#ff8a2a', '#ff4a1c'].map((color) => new THREE.Color(color))

/** `solid` is the gloo wall that was hit, if any. */
type Hit = { point: THREE.Vector3; normal: THREE.Vector3 | null; solid?: Octree | null }
type Bolt = Hit & { shooter: number; from: THREE.Vector3; direction: THREE.Vector3; length: number; travelled: number; speed: number; color: THREE.Color; wave: boolean; damage: number }
type Spark = { position: THREE.Vector3; velocity: THREE.Vector3; age: number; life: number; color: THREE.Color }
/** Flies from the eye; `offset` starts it at the muzzle and shrinks away. */
type FlyingOrb = { shooter: number; orb: Orb; offset: THREE.Vector3; late: number; seed: number; damage: number; color: THREE.Color }
type Beam = { from: THREE.Vector3; to: THREE.Vector3; age: number; life: number; seed: number; color: THREE.Color }
type Sprite = { position: THREE.Vector3; normal: THREE.Vector3; size: number; age: number; life: number; seed: number; kind: number; color: THREE.Color }

/** One draw call for many quads, refilled from scratch every frame. */
class QuadBatch {
  readonly mesh: THREE.Mesh
  private geometry = new THREE.InstancedBufferGeometry()
  private attributes: THREE.InstancedBufferAttribute[]
  private capacity: number
  private count = 0

  constructor(material: THREE.Material, capacity: number, layout: [name: string, size: number][]) {
    const quad = new THREE.PlaneGeometry(1, 1)
    this.capacity = capacity
    this.geometry.index = quad.index
    this.geometry.setAttribute('position', quad.attributes.position)
    this.geometry.setAttribute('uv', quad.attributes.uv)
    this.attributes = layout.map(([name, size]) => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size)
      attribute.setUsage(THREE.DynamicDrawUsage)
      this.geometry.setAttribute(name, attribute)
      return attribute
    })
    this.geometry.instanceCount = 0
    this.mesh = new THREE.Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
  }

  begin() {
    this.count = 0
  }

  add(a: THREE.Vector3, b: THREE.Vector3, color: THREE.Color, size: number, age: number, seed: number, kind: number) {
    if (this.count >= this.capacity) return
    const i = this.count++
    this.attributes[0].setXYZ(i, a.x, a.y, a.z)
    this.attributes[1].setXYZ(i, b.x, b.y, b.z)
    this.attributes[2].setXYZ(i, color.r, color.g, color.b)
    this.attributes[3].setXYZW(i, size, age, seed, kind)
  }

  end() {
    this.geometry.instanceCount = this.count
    for (const attribute of this.attributes) attribute.needsUpdate = true
  }
}

/** Simulates and draws everything that leaves a gun barrel. */
export class WeaponFx {
  readonly group = new THREE.Group()
  /** Called when a shot lands on a gloo wall. */
  onWallHit: (solid: Octree, damage: number) => void = () => {}
  /** Distance along a line to the first player a shot from `shooter` would hit. */
  findPlayer: (shooter: number, from: THREE.Vector3, direction: THREE.Vector3, range: number, aiming?: boolean) => number | null = () => null
  private world: CollisionWorld
  private ribbons = new QuadBatch(createRibbonMaterial(), 512, [
    ['iStart', 3],
    ['iEnd', 3],
    ['iColor', 3],
    ['iParams', 4],
  ])
  private quads = new QuadBatch(createSpriteMaterial(), 256, [
    ['iPosition', 3],
    ['iNormal', 3],
    ['iColor', 3],
    ['iParams', 4],
  ])
  private bolts: Bolt[] = []
  private sparks: Spark[] = []
  private orbs: FlyingOrb[] = []
  private beams: Beam[] = []
  private sprites: Sprite[] = []
  private arcs: Beam[] = []
  private nextArcImpact = new Map<number, number>()
  private nextPulse = 0

  constructor(world: CollisionWorld) {
    this.world = world
    this.ribbons.mesh.renderOrder = this.quads.mesh.renderOrder = 1 // after the ocean
    this.group.add(this.ribbons.mesh, this.quads.mesh)
  }

  /** `shooter` is whose shot it is, so it can't hit them. */
  bolt(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, muzzle: THREE.Vector3, speed: number, color: THREE.Color, damage: number, wave: boolean) {
    const hit = traceShot(this.world, eye, aim)
    const direction = hit.point.clone().sub(muzzle)
    const length = direction.length()
    // Point-blank: the muzzle may already be past the wall
    if (hit.normal && hit.distance < 1.5) {
      this.strike(hit, damage)
      return this.impact(hit, color, 0.8)
    }
    this.bolts.push({ ...hit, shooter, from: muzzle.clone(), direction: direction.normalize(), length, travelled: 0, speed, color, wave, damage })
  }

  rail(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, muzzle: THREE.Vector3, color: THREE.Color, damage: number) {
    const to = this.beamEnd(shooter, eye, aim, SHOT_RANGE, color, damage, true)
    this.beams.push({ from: muzzle.clone(), to, age: 0, life: 0.7, seed: Math.random() * 10, color })
  }

  orb(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, muzzle: THREE.Vector3, speed: number, bounces: number, color: THREE.Color, damage: number) {
    const orb = launchOrb(eye, aim, speed, bounces)
    this.orbs.push({ shooter, orb, offset: muzzle.clone().sub(eye), late: 0, seed: Math.random() * 10, damage, color })
  }

  /** Call every frame while a lightning gun is firing. */
  lightning(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, muzzle: THREE.Vector3, range: number, color: THREE.Color, damage: number, delta: number) {
    const wait = (this.nextArcImpact.get(shooter) ?? 0) - delta
    this.nextArcImpact.set(shooter, wait <= 0 ? 0.08 : wait)
    const to = this.beamEnd(shooter, eye, aim, range, color, damage, wait <= 0, 0.7)
    this.arcs.push({ from: muzzle.clone(), to, age: 0, life: 1, seed: 0, color })
  }

  /** A knife, which marks whatever it reaches. */
  slash(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, range: number, color: THREE.Color, damage: number) {
    this.beamEnd(shooter, eye, aim, range, color, damage, true, 0.6)
  }

  /** Whether a straight shot would reach another player. */
  onTarget(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, range: number) {
    return this.findPlayer(shooter, eye, aim, traceShot(this.world, eye, aim, range).distance, true) !== null
  }

  /** Where an instant beam stops. `strike` also makes it hit whatever is there. */
  private beamEnd(shooter: number, eye: THREE.Vector3, aim: THREE.Vector3, range: number, color: THREE.Color, damage: number, strike: boolean, size = 2.2) {
    const hit = traceShot(this.world, eye, aim, range)
    const player = this.findPlayer(shooter, eye, aim, hit.distance)
    if (player !== null) {
      const point = eye.clone().addScaledVector(aim, player)
      if (strike) this.hitPlayer(point, aim, color)
      return point
    }
    if (strike) {
      this.strike(hit, damage)
      this.impact(hit, color, size, size > 1 ? 26 : 4)
      if (size > 1) this.pulse(hit, color)
    }
    return hit.point
  }

  private hitPlayer(point: THREE.Vector3, direction: THREE.Vector3, color: THREE.Color) {
    this.impact({ point, normal: direction.clone().negate() }, color, 0.5, 6)
  }

  /** Someone was knocked out. */
  defeat(center: THREE.Vector3, color: THREE.Color) {
    for (let i = 0; i < 3; i++) this.impact({ point: center.clone().setY(center.y - 0.5 + i * 0.5), normal: UP }, color, 1.2, 14)
    this.pulse({ point: center, normal: UP }, color)
  }

  /** Forgets everything in flight. */
  clear() {
    this.bolts = []
    this.orbs = []
    this.beams = []
    this.sparks = []
    this.sprites = []
  }

  flash(muzzle: THREE.Vector3, size: number, color: THREE.Color) {
    this.sprite(SPRITE.flash, muzzle, new THREE.Vector3(0, 1, 0), size, 0.07, color)
  }

  /** Ice breaking apart. */
  shatter(center: THREE.Vector3, color: THREE.Color) {
    for (let i = 0; i < 4; i++) {
      const point = center.clone().add(new THREE.Vector3().randomDirection())
      this.impact({ point, normal: UP }, color, 0.8, 18)
    }
    this.pulse({ point: center, normal: UP }, color)
  }

  /** A barrel of fuel goes off. */
  explode(center: THREE.Vector3) {
    audio.explosion(center)
    this.sprite(SPRITE.flash, center, UP, 7, 0.16, FIRE[0])
    for (let i = 0; i < 9; i++) {
      const point = center.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.4 + Math.random() * 1.6))
      this.sprite(SPRITE.flash, point, UP, 2.2 + Math.random() * 2.4, 0.18 + Math.random() * 0.34, FIRE[i % FIRE.length])
    }
    this.sprite(SPRITE.shockwave, center, UP, 9, 0.75, FIRE[1])
    for (let i = 0; i < 70; i++) {
      const velocity = new THREE.Vector3().randomDirection().add(UP).multiplyScalar(4 + Math.random() * 11)
      this.sparks.push({ position: center.clone(), velocity, age: 0, life: 0.4 + Math.random() * 0.8, color: FIRE[i % FIRE.length] })
    }
    this.pulse({ point: center, normal: UP }, FIRE[1])
  }

  /** Someone uses their power. */
  power(center: THREE.Vector3, color: THREE.Color, size: number) {
    this.sprite(SPRITE.shockwave, center.clone().setY(center.y - 0.7), UP, size, 0.45, color)
    for (let i = 0; i < 16; i++) {
      const velocity = new THREE.Vector3().randomDirection().setY(0.4 + Math.random()).multiplyScalar(size * (0.5 + Math.random() * 0.6))
      this.sparks.push({ position: center.clone(), velocity, age: 0, life: 0.3 + Math.random() * 0.4, color })
    }
    this.pulse({ point: center, normal: UP }, color)
  }

  /** Sends an energy wave over the surroundings. */
  pulse({ point, normal }: Hit, color: THREE.Color) {
    if (!normal) return
    shared.uPulses.value[this.nextPulse].set(point.x, point.y, point.z, 0)
    shared.uPulseColors.value[this.nextPulse].copy(color)
    this.nextPulse = (this.nextPulse + 1) % PULSE_COUNT
  }

  update(delta: number) {
    for (const pulse of shared.uPulses.value) pulse.w = Math.min(1, pulse.w + delta / PULSE_LIFE)
    this.ribbons.begin()
    this.quads.begin()

    this.bolts = this.bolts.filter((bolt) => {
      const from = bolt.from.clone().addScaledVector(bolt.direction, bolt.travelled)
      const hit = this.findPlayer(bolt.shooter, from, bolt.direction, Math.min(bolt.speed * delta, bolt.length - bolt.travelled))
      if (hit !== null) {
        this.hitPlayer(from.addScaledVector(bolt.direction, hit), bolt.direction, bolt.color)
        return false
      }
      bolt.travelled += bolt.speed * delta
      if (bolt.travelled >= bolt.length) {
        this.strike(bolt, bolt.damage)
        this.impact(bolt, bolt.color, 0.9)
        if (bolt.wave) this.pulse(bolt, bolt.color)
        return false
      }
      const head = bolt.from.clone().addScaledVector(bolt.direction, bolt.travelled)
      const tail = bolt.from.clone().addScaledVector(bolt.direction, Math.max(0, bolt.travelled - 3))
      this.ribbons.add(tail, head, bolt.color, 0.5, 0, bolt.length, RIBBON.bolt)
      return true
    })

    this.orbs = this.orbs.filter((flying) => this.updateOrb(flying, delta))

    this.beams = this.beams.filter((beam) => {
      beam.age += delta / beam.life
      if (beam.age >= 1) return false
      this.ribbons.add(beam.from, beam.to, beam.color, 0.7, beam.age, beam.seed, RIBBON.rail)
      return true
    })

    for (const arc of this.arcs) this.ribbons.add(arc.from, arc.to, arc.color, 2, 0, 0, RIBBON.lightning)
    this.arcs = []

    this.sparks = this.sparks.filter((spark) => {
      spark.age += delta / spark.life
      if (spark.age >= 1) return false
      spark.velocity.y -= GRAVITY * delta
      spark.position.addScaledVector(spark.velocity, delta)
      const tail = spark.position.clone().addScaledVector(spark.velocity, -0.035)
      this.ribbons.add(tail, spark.position, spark.color, 0.07, spark.age, 0, RIBBON.bolt)
      return true
    })

    this.sprites = this.sprites.filter((sprite) => {
      this.quads.add(sprite.position, sprite.normal, sprite.color, sprite.size, sprite.age, sprite.seed, sprite.kind)
      sprite.age += delta / sprite.life
      return sprite.age < 1
    })

    this.ribbons.end()
    this.quads.end()
  }

  private updateOrb(flying: FlyingOrb, delta: number) {
    const { orb, color } = flying
    flying.offset.multiplyScalar(Math.exp(-9 * delta))
    flying.late += delta
    // The server moves orbs in the same steps, so they bounce the same way for everybody
    for (; flying.late >= TICK; flying.late -= TICK) {
      const direction = orb.velocity.clone().normalize()
      const reach = orb.velocity.length() * TICK + ORB_RADIUS
      if (this.findPlayer(flying.shooter, orb.position, direction, reach) !== null) {
        this.burst({ point: orb.position, normal: UP }, color)
        return false
      }
      const contact = stepOrb(this.world, orb, TICK)
      if (contact === 'gone') return false
      if (!contact) continue
      this.strike(contact, flying.damage)
      if (contact.burst) {
        this.burst(contact, color)
        return false
      }
      this.impact(contact, color, 0.9, 6)
    }
    const position = orb.position.clone().addScaledVector(orb.velocity, flying.late).add(flying.offset)
    this.quads.add(position, orb.velocity, color, ORB_RADIUS * 1.6, 0, flying.seed, SPRITE.orb)
    return true
  }

  private burst(hit: Hit, color: THREE.Color) {
    this.impact(hit, color, 2.4, 24)
    this.pulse(hit, color)
  }

  private strike({ solid }: Hit, damage: number) {
    if (solid) this.onWallHit(solid, damage)
  }

  private impact({ point, normal }: Hit, color: THREE.Color, size: number, sparks = 8) {
    if (!normal) return // hit nothing but sky
    audio.impact(point, size)
    this.sprite(SPRITE.shockwave, point, normal, size, 0.3 + size * 0.15, color)
    for (let i = 0; i < sparks; i++) {
      const velocity = new THREE.Vector3().randomDirection().add(normal).multiplyScalar(2 + Math.random() * 5)
      this.sparks.push({ position: point.clone(), velocity, age: 0, life: 0.25 + Math.random() * 0.4, color })
    }
  }

  private sprite(kind: number, position: THREE.Vector3, normal: THREE.Vector3, size: number, life: number, color: THREE.Color) {
    this.sprites.push({ position: position.clone(), normal, size, age: 0, life, seed: Math.random() * 10, kind, color })
  }
}
