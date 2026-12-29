import * as THREE from 'three'
import type { Octree } from 'three/examples/jsm/math/Octree.js'
import type { CollisionWorld } from './collisionWorld.ts'
import { SEA_LEVEL } from './constants.ts'

export const SHOT_RANGE = 150
export const ORB_RADIUS = 0.28
const ORB_GRAVITY = 16
const ORB_LIFE = 6
const UP = new THREE.Vector3(0, 1, 0)

/** `normal` is null when nothing was hit; `solid` is the gloo wall that was hit, if any. */
export type Hit = {
  point: THREE.Vector3
  normal: THREE.Vector3 | null
  distance: number
  solid?: Octree | null
}

/** Follows a shot until it meets the map, a gloo wall or the sea. */
export function traceShot(
  world: CollisionWorld,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  range = SHOT_RANGE,
): Hit {
  const hit = world.rayIntersect(new THREE.Ray(origin, direction))
  // Anything below sea level is under water, so the shot stops at the surface.
  const toWater = (SEA_LEVEL - origin.y) / direction.y
  if (toWater > 0 && toWater <= range && (!hit || hit.position.y < SEA_LEVEL)) {
    const point = origin.clone().addScaledVector(direction, toWater)
    return { point, normal: UP, distance: toWater }
  }
  if (hit && hit.distance <= range) {
    return {
      point: hit.position.clone(),
      normal: hit.triangle.getNormal(new THREE.Vector3()),
      distance: hit.distance,
      solid: hit.solid,
    }
  }
  return { point: origin.clone().addScaledVector(direction, range), normal: null, distance: range }
}

export type Orb = {
  position: THREE.Vector3
  velocity: THREE.Vector3
  bounces: number
  age: number
}

export function launchOrb(eye: THREE.Vector3, aim: THREE.Vector3, speed: number, bounces: number): Orb {
  const velocity = aim.clone().multiplyScalar(speed)
  velocity.y += 2
  return { position: eye.clone(), velocity, bounces, age: 0 }
}

/** Moves a plasma orb. Returns what it touched, and whether that made it burst. */
export function stepOrb(world: CollisionWorld, orb: Orb, delta: number): (Hit & { burst: boolean }) | 'gone' | null {
  orb.age += delta
  if (orb.age > ORB_LIFE) return 'gone'
  if (orb.position.y < SEA_LEVEL) {
    return { point: orb.position.clone().setY(SEA_LEVEL), normal: UP, distance: 0, burst: true }
  }
  orb.velocity.y -= ORB_GRAVITY * delta
  const distance = orb.velocity.length() * delta
  const direction = orb.velocity.clone().normalize()
  const hit = world.rayIntersect(new THREE.Ray(orb.position, direction))
  if (!hit || hit.distance >= distance + ORB_RADIUS) {
    orb.position.addScaledVector(orb.velocity, delta)
    return null
  }
  const normal = hit.triangle.getNormal(new THREE.Vector3())
  const burst = orb.bounces-- <= 0
  if (!burst) {
    orb.position.addScaledVector(direction, Math.max(0, hit.distance - ORB_RADIUS))
    orb.velocity.reflect(normal).multiplyScalar(0.78)
  }
  return { point: hit.position.clone(), normal, distance: hit.distance, solid: hit.solid, burst }
}
