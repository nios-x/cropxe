import * as THREE from 'three'
import type { PlayerBody } from './playerPhysics.ts'
import { TICK } from './constants.ts'
import { KNIFE_PACE, MELEE } from './weapons.ts'

export const BUTTON = {
  forward: 1,
  back: 2,
  left: 4,
  right: 8,
  jump: 16,
  crouch: 32,
  fire: 64,
  aim: 128,
  wall: 256,
  reload: 512,
  /** Gets you on a zipline, and off it. */
  use: 1024,
  /** What only this agent can do, see powers.ts. */
  power: 2048,
} as const

const STEERING = BUTTON.forward | BUTTON.back | BUTTON.left | BUTTON.right | BUTTON.jump
/** What counts of the pressed buttons before a round starts, and while falling from the sky. */
export const allowedButtons = (buttons: number, waiting: boolean, dropping: boolean) =>
  dropping ? buttons & STEERING : waiting ? 0 : buttons

/** Everything a player does in one tick. This is all a client ever tells the server. */
export type Input = { seq: number; buttons: number; weapon: number; yaw: number; pitch: number }

const direction = new THREE.Vector3()

/** Moves a player by one tick. */
export function stepMovement(body: PlayerBody, { buttons, yaw, weapon }: Input) {
  const has = (bit: number) => Number((buttons & bit) !== 0)
  const x = has(BUTTON.right) - has(BUTTON.left)
  const z = has(BUTTON.forward) - has(BUTTON.back)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  direction.set(x * cos - z * sin, 0, -x * sin - z * cos)
  if (x && z) direction.multiplyScalar(Math.SQRT1_2)
  body.update(TICK, direction, has(BUTTON.jump) === 1, has(BUTTON.crouch) === 1, weapon === MELEE ? KNIFE_PACE : 1, has(BUTTON.use) === 1, yaw, has(BUTTON.power) === 1)
  if (buttons & BUTTON.fire) body.uncloak()
}

export const aimDirection = (yaw: number, pitch: number) =>
  new THREE.Vector3(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  )

/** Random numbers both sides can reproduce from the shooter and the input that fired. */
export function shotRandom(playerId: number, seq: number) {
  let state = (Math.imul(seq, 0x9e3779b1) ^ Math.imul(playerId + 1, 0x85ebca6b)) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function spreadDirection(aim: THREE.Vector3, amount: number, random: () => number) {
  const u = random() * 2 - 1
  const angle = random() * Math.PI * 2
  const ring = Math.sqrt(1 - u * u)
  const size = amount * Math.sqrt(random())
  return new THREE.Vector3(ring * Math.cos(angle), u, ring * Math.sin(angle))
    .multiplyScalar(size)
    .add(aim)
    .normalize()
}

const BODY_RADIUS = 0.37
const HEAD_RADIUS = 0.23

/** Where a player stands: eye position and how high the eyes are above the feet. */
export type Stance = { x: number; y: number; z: number; height: number }

/** Distance along a ray to a player's head or body, or null if it misses. */
export function hitPlayer(origin: THREE.Vector3, dir: THREE.Vector3, target: Stance) {
  const head = raySphere(origin, dir, target.x, target.y + 0.02, target.z, HEAD_RADIUS)
  const feet = target.y - target.height
  const body = rayCapsule(origin, dir, target, feet + BODY_RADIUS, target.y - 0.25 - BODY_RADIUS * 0.6)
  if (head !== null && (body === null || head <= body + 0.15)) return { distance: head, head: true }
  return body === null ? null : { distance: body, head: false }
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, x: number, y: number, z: number, r: number) {
  const ox = o.x - x
  const oy = o.y - y
  const oz = o.z - z
  const b = ox * d.x + oy * d.y + oz * d.z
  const c = ox * ox + oy * oy + oz * oz - r * r
  const disc = b * b - c
  if (disc < 0) return null
  const t = -b - Math.sqrt(disc)
  return t >= 0 ? t : c <= 0 ? 0 : null
}

/** Upright capsule: a cylinder with a sphere at each end. */
function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, at: Stance, low: number, high: number) {
  const top = Math.max(low, high)
  const ox = o.x - at.x
  const oz = o.z - at.z
  const a = d.x * d.x + d.z * d.z
  let nearest: number | null = null
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z
    const disc = b * b - a * (ox * ox + oz * oz - BODY_RADIUS * BODY_RADIUS)
    if (disc < 0) return null
    const t = (-b - Math.sqrt(disc)) / a
    const y = o.y + d.y * t
    if (t >= 0 && y >= low && y <= top) nearest = t
  }
  for (const y of [low, top]) {
    const t = raySphere(o, d, at.x, y, at.z, BODY_RADIUS)
    if (t !== null && (nearest === null || t < nearest)) nearest = t
  }
  return nearest
}
