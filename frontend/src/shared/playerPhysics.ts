import * as THREE from 'three'
import { Capsule } from 'three/examples/jsm/math/Capsule.js'
import { Octree } from 'three/examples/jsm/math/Octree.js'
import { buildingColliders } from './buildings.ts'
import type { CollisionWorld } from './collisionWorld.ts'
import { PAD_SPEED, onPad } from './pads.ts'
import { DASH_SPEED, LEAP_SPEED, POWERS, SPRINT_PACE, type PowerId } from './powers.ts'
import { HANG, STOP, ZIPLINES, ZIP_SPEED, ziplineColliders, ziplineNear } from './ziplines.ts'

const EYE_HEIGHT = 2
const CROUCH_EYE_HEIGHT = 1.15
const CROUCH_RATE = 6 // units per second
const CROUCH_SPEED = 3
const HEAD_ROOM = 0.1
const RADIUS = 0.4
const WALK_SPEED = 6
const JUMP_SPEED = 8 // about 1.4 units high
const GRAVITY = 22
const MAX_FALL_SPEED = 40
const MAX_STEP = 1 / 120 // small steps, so thin fences can't be skipped over
const COYOTE_TIME = 0.1 // still allow a jump just after leaving the ground
const WEDGED_SPEED = 3
const MAX_PUSH = 1
const FLOOR_NORMAL_Y = 0.6 // anything steeper than about 53 degrees is a wall
const SKY = 60 // above everything solid
const DEEP_WATER = -2.5 // wading depth: any lower and the camera would go under

const TRIANGLES_PER_LEAF = 16
const MAX_DEPTH = 7

// Collision shapes that ship with the map.
const HELPER = /collider|invis_coll/i
// Tall grass should be walkable. The dish and pyramid ground shapes were exported at the
// wrong scale: they cover large parts of the map, far from the objects they belong to.
const IGNORED = /GrassTall|Dish_Collider|PyramidGround_Collider/i
// Solid scenery the map has no collision shapes for.
const BOX_SHAPED = /Box_Cube|BoxWood|Barrel(Red|Wood)|GasTank|^MetalBox|^Car\d?_|^Cactus|^PotteryCracked|^PierTable/
const MESH_SHAPED =
  /^TopdownQuarry\d|TdMineStructures|^PortRailing|MountainsLow|^PyramidGround|^BrickWalls|^CheckpointHut|^BarnWalls|^Map4Ramp1M/

/** True for collision-only meshes, which shouldn't be drawn. */
export const isCollisionHelper = (name: string) => HELPER.test(name)

class BoundedTriangle extends THREE.Triangle {
  readonly bounds = new THREE.Box3().setFromPoints([this.a, this.b, this.c])
}

/**
 * Octree that sorts triangles by bounding box. The stock version runs an exact triangle/box
 * test at every level, which freezes the page for seconds on a map this size.
 */
class FastOctree extends Octree {
  split(level: number) {
    const triangles = this.triangles as BoundedTriangle[]
    const { box } = this
    if (!box || triangles.length <= TRIANGLES_PER_LEAF || level >= MAX_DEPTH) return this

    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
    for (let i = 0; i < 8; i++) {
      const min = new THREE.Vector3(i & 1, (i >> 1) & 1, i >> 2).multiply(half).add(box.min)
      const childBox = new THREE.Box3(min, min.clone().add(half))
      const child = new FastOctree(childBox)
      child.triangles = triangles.filter((triangle) => triangle.bounds.intersectsBox(childBox))
      if (child.triangles.length > 0) this.subTrees.push(child.split(level + 1))
    }
    this.triangles = []
    return this
  }
}

/** Matrix that takes `matrixWorld` of objects in the map to where they are when it is placed at `position`. */
export function mapToWorld(map: THREE.Object3D, position: THREE.Vector3Tuple) {
  map.updateWorldMatrix(true, true)
  return new THREE.Matrix4()
    .makeTranslation(...position)
    .multiply(map.matrixWorld.clone().invert())
}

/** Collects everything solid in the map, as if the map were placed at `position`. */
export function buildCollisionWorld(map: THREE.Object3D, position: THREE.Vector3Tuple) {
  const octree = new FastOctree()
  const toWorld = mapToWorld(map, position)
  const matrix = new THREE.Matrix4()

  map.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || IGNORED.test(object.name)) return

    let geometry: THREE.BufferGeometry = object.geometry
    if (BOX_SHAPED.test(object.name)) {
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const size = geometry.boundingBox!.getSize(new THREE.Vector3())
      const center = geometry.boundingBox!.getCenter(new THREE.Vector3())
      geometry = new THREE.BoxGeometry(...size.toArray()).translate(...center.toArray())
    } else if (!HELPER.test(object.name) && !MESH_SHAPED.test(object.name)) {
      return
    }

    matrix.multiplyMatrices(toWorld, object.matrixWorld)
    addTriangles(octree, geometry, matrix)
  })
  matrix.identity()
  for (const geometry of [...buildingColliders(), ...ziplineColliders()]) addTriangles(octree, geometry, matrix)

  return octree.build()
}

/** Collision shape for a single object. */
export const buildSolid = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) =>
  addTriangles(new FastOctree(), geometry, matrix).build()

function addTriangles(octree: FastOctree, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const { position } = geometry.attributes
  const { index } = geometry
  const vertex = (i: number) =>
    new THREE.Vector3()
      .fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(matrix)
  const count = index ? index.count : position.count
  for (let i = 0; i < count; i += 3) {
    octree.addTriangle(new BoundedTriangle(vertex(i), vertex(i + 1), vertex(i + 2)))
  }
  return octree
}

/** Speeds in free fall and under a parachute. */
const DROP = [{ fall: 26, glide: 16 }, { fall: 7, glide: 12 }]
const DROP_ACCELERATION = 45
const OPEN_HEIGHT = 26
const ZIP_ACCELERATION = 24
const LET_GO = 0.3 // seconds on a zipline before you can get off again
const HOP_SPEED = 6

export class PlayerBody {
  private world: CollisionWorld
  private spawn: THREE.Vector3
  private capsule = new Capsule()
  private probe = new Capsule()
  private previous = new THREE.Vector3()
  private ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0))
  private fallSpeed = 0
  private airTime = 0
  /** Falling from the sky: 1 in free fall, 2 under a parachute. */
  private drop = 0
  /** The zipline you are on, counted from 1; negative on the way back to where it begins. */
  private zip = 0
  /** Seconds that the power still works, and until it can be used again. */
  private boost = 0
  private rest = 0
  /** Which power this body has. */
  power: PowerId = 'dash'
  /** The power was used in the last update. */
  activated = false

  /** `spawn` is the eye position to start from. */
  constructor(world: CollisionWorld, spawn: THREE.Vector3) {
    this.world = world
    this.spawn = spawn.clone()
    this.teleport(spawn)
  }

  teleport(eye: THREE.Vector3) {
    this.capsule.radius = RADIUS
    this.capsule.end.copy(eye).setY(eye.y + HEAD_ROOM - RADIUS)
    this.capsule.start.copy(eye).setY(eye.y - EYE_HEIGHT + RADIUS)
    this.fallSpeed = 0
    this.drop = 0
    this.zip = 0
    this.boost = 0
    this.rest = 0
  }

  /** Starts falling from the sky. */
  dropFrom(eye: THREE.Vector3) {
    this.teleport(eye)
    this.drop = 1
    this.airTime = 1
  }

  get dropping() {
    return this.drop > 0
  }

  get zipping() {
    return this.zip !== 0
  }

  /** On the way up from a jump pad. */
  get launched() {
    return this.zip === 0 && this.fallSpeed < -LEAP_SPEED - 1
  }

  /** Seconds until the power can be used again. */
  get resting() {
    return this.rest
  }

  get powered() {
    return this.boost > 0
  }

  get cloaked() {
    return this.boost > 0 && this.power === 'cloak'
  }

  /** Whoever attacks can be seen again. */
  uncloak() {
    if (this.power === 'cloak') this.boost = 0
  }

  get parachute() {
    return this.drop === 2
  }

  /** Everything needed to continue the simulation from this exact moment. */
  getState() {
    const { start, end } = this.capsule
    return [start.x, start.y, start.z, end.y, this.fallSpeed, this.airTime, this.drop, this.zip, this.boost, this.rest]
  }

  setState([x, y, z, top, fallSpeed, airTime, drop, zip, boost, rest]: number[]) {
    this.boost = boost
    this.rest = rest
    this.zip = ZIPLINES[Math.abs(zip) - 1] ? zip : 0
    this.drop = drop
    this.capsule.start.set(x, y, z)
    this.capsule.end.set(x, top, z)
    this.fallSpeed = fallSpeed
    this.airTime = airTime
  }

  /** Height of the eyes above the feet. */
  get eyeHeight() {
    return this.capsule.end.y - this.capsule.start.y + 2 * RADIUS - HEAD_ROOM
  }

  get grounded() {
    return this.airTime === 0
  }

  getEye(target: THREE.Vector3) {
    return target.copy(this.capsule.end).setY(this.capsule.end.y + RADIUS - HEAD_ROOM)
  }

  /**
   * `direction` is a horizontal vector of length 0 or 1, `pace` how fast to walk. With `use` you
   * get on a zipline, in the direction you look (`yaw`).
   */
  update(delta: number, direction: THREE.Vector3, jump: boolean, crouch = false, pace = 1, use = false, yaw = 0, power = false) {
    this.boost = Math.max(0, this.boost - delta)
    this.rest = Math.max(0, this.rest - delta)
    this.activated = power && this.rest === 0 && this.drop === 0 && this.zip === 0
    if (this.activated) this.usePower()
    if (this.power === 'dash' && this.boost > 0 && direction.lengthSq() === 0) direction = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    if (use && this.zip === 0 && this.drop === 0) this.grab(yaw)
    else if ((use || jump) && this.zip !== 0 && this.airTime > LET_GO) this.letGo(jump)
    const time = Math.min(delta, 0.1)
    const steps = Math.ceil(time / MAX_STEP)
    for (let i = 0; i < steps; i++) this.step(time / steps, direction, jump, crouch, pace)
  }

  private usePower() {
    const { time, rest } = POWERS[this.power]
    this.boost = time
    this.rest = rest
    if (this.power !== 'leap') return
    this.fallSpeed = -LEAP_SPEED
    this.airTime = COYOTE_TIME
  }

  private grab(yaw: number) {
    const near = ziplineNear(this.getEye(new THREE.Vector3()))
    if (!near) return
    const { a, b, length } = ZIPLINES[near.index]
    const ahead = -Math.sin(yaw) * (b.x - a.x) - Math.cos(yaw) * (b.z - a.z) >= 0
    const forth = near.along < 6 ? true : near.along > length - 6 ? false : ahead
    this.zip = (near.index + 1) * (forth ? 1 : -1)
    this.fallSpeed = 0 // the speed along the cable, while you are on it
    this.airTime = 1e-3
  }

  private letGo(hop: boolean) {
    this.zip = 0
    this.fallSpeed = hop ? -HOP_SPEED : 0
    this.airTime = COYOTE_TIME
  }

  private ride(dt: number) {
    const { a, b, length } = ZIPLINES[Math.abs(this.zip) - 1]
    const [from, to] = this.zip > 0 ? [a, b] : [b, a]
    const way = to.clone().sub(from).divideScalar(length)
    const eye = this.getEye(new THREE.Vector3())
    this.fallSpeed = Math.min(ZIP_SPEED, this.fallSpeed + ZIP_ACCELERATION * dt)
    this.airTime += dt
    const along = eye.clone().sub(from).dot(way)
    const target = from.clone().addScaledVector(way, along).setY(from.y + way.y * along - HANG)
    // Swings in under the cable while it takes you along
    const move = target.sub(eye).multiplyScalar(1 - Math.exp(-9 * dt)).addScaledVector(way, this.fallSpeed * dt)
    this.capsule.translate(move)
    const hit = this.world.capsuleIntersect(this.capsule)
    if (hit && hit.depth > 0.3) {
      this.capsule.translate(move.negate())
      this.letGo(false)
    } else {
      if (hit) this.capsule.translate(hit.normal.multiplyScalar(hit.depth))
      if (along > length - STOP) this.letGo(false)
    }
  }

  private step(dt: number, direction: THREE.Vector3, jump: boolean, crouch: boolean, pace: number) {
    if (this.zip !== 0) {
      this.changeHeight(dt, false)
      return this.ride(dt)
    }
    this.changeHeight(dt, crouch)
    if (jump && this.airTime < COYOTE_TIME) {
      this.fallSpeed = -JUMP_SPEED
      this.airTime = COYOTE_TIME
    }
    if (this.drop > 0) {
      if (jump) this.drop = 2
      const { fall } = DROP[this.drop - 1]
      this.fallSpeed += THREE.MathUtils.clamp(fall - this.fallSpeed, -DROP_ACCELERATION * dt, DROP_ACCELERATION * dt)
    } else {
      this.fallSpeed = Math.min(this.fallSpeed + GRAVITY * dt, MAX_FALL_SPEED)
    }

    this.previous.copy(this.capsule.start)
    const dashing = this.power === 'dash' && this.boost > 0
    if (dashing) this.fallSpeed = Math.min(this.fallSpeed, 0)
    const speed = this.drop > 0 ? DROP[this.drop - 1].glide
      : dashing ? DASH_SPEED
      : crouch ? CROUCH_SPEED
      : WALK_SPEED * pace * (this.power === 'sprint' && this.boost > 0 ? SPRINT_PACE : 1)
    const move = direction.clone().multiplyScalar(speed * dt)
    move.y = -this.fallSpeed * dt
    this.capsule.translate(move)

    const hit = this.world.capsuleIntersect(this.capsule)
    if (hit && hit.depth > MAX_PUSH) {
      this.capsule.translate(this.previous.clone().sub(this.capsule.start))
      this.fallSpeed = Math.max(this.fallSpeed, 0)
    } else if (hit) {
      this.capsule.translate(hit.normal.multiplyScalar(hit.depth))
      if (hit.normal.y < -FLOOR_NORMAL_Y * hit.depth) this.fallSpeed = Math.max(this.fallSpeed, 0)
    }

    const { start } = this.capsule
    this.ray.origin.set(start.x, SKY, start.z)
    const below = this.world.rayIntersect(this.ray)
    if (!below || below.position.y < DEEP_WATER) {
      this.capsule.translate(
        new THREE.Vector3(this.previous.x - start.x, 0, this.previous.z - start.z),
      )
    }

    // The parachute opens by itself before it is too late
    if (this.drop === 1 && below && start.y - below.position.y < OPEN_HEIGHT) this.drop = 2

    // Wedged in a gap too narrow to fall through: count it as standing, so you can jump out.
    const wedged = this.fallSpeed > WEDGED_SPEED && start.y > this.previous.y - 1e-3

    if (this.fallSpeed >= 0 && (wedged || this.isOnFloor())) {
      this.fallSpeed = 0
      this.airTime = 0
      this.drop = 0
      if (onPad(start.x, start.y - RADIUS, start.z)) {
        this.fallSpeed = -PAD_SPEED
        this.airTime = COYOTE_TIME
      }
    } else {
      this.airTime += dt
    }

    if (start.y < -60) this.teleport(this.spawn)
  }

  private changeHeight(dt: number, crouch: boolean) {
    const { start, end } = this.capsule
    const extra = HEAD_ROOM - 2 * RADIUS // from eye height to the length of the capsule's core
    const target = (crouch ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) + extra
    const length = end.y - start.y
    if (length === target) return
    const next = length + THREE.MathUtils.clamp(target - length, -CROUCH_RATE * dt, CROUCH_RATE * dt)
    if (next > length) {
      // Stay down while there is something overhead
      this.probe.radius = RADIUS - 0.05
      this.probe.start.copy(end)
      this.probe.end.copy(end).setY(start.y + next + 0.05)
      if (this.world.capsuleIntersect(this.probe)) return
    }
    end.y = start.y + next
  }

  private isOnFloor() {
    this.probe.copy(this.capsule)
    this.probe.translate(new THREE.Vector3(0, -0.05, 0))
    const hit = this.world.capsuleIntersect(this.probe)
    return hit !== false && hit.normal.y > FLOOR_NORMAL_Y
  }
}
