import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { CollisionWorld } from './collisionWorld.ts'
import { SEA_LEVEL } from './constants.ts'
import { buildSolid } from './playerPhysics.ts'

const DISTANCE = 3
const MIN_DISTANCE = 1.3
const ARC_RADIUS = 3.2
const SLAB_HEIGHTS = [2.15, 2.5, 2.7, 2.45, 2.2]

export type WallPlace = { x: number; y: number; z: number; yaw: number }

/** Five leaning ice slabs on an arc that curls around the player (who is towards +Z). */
function createWallGeometry() {
  const slabs = SLAB_HEIGHTS.map((height, i) => {
    const buried = 0.6 // so there is no gap on slopes
    const slab = new THREE.BoxGeometry(1, height + buried, 0.46, 1, 1, 1).toNonIndexed()
    slab.translate(0, (height - buried) / 2, 0)
    const { position } = slab.attributes
    for (let v = 0; v < position.count; v++) {
      if (position.getY(v) < height - 0.01) continue
      // Narrow, slanted tops make each slab look like a crystal
      const slant = (i % 2 ? 1 : -1) * position.getX(v) * 0.35
      position.setXYZ(v, position.getX(v) * 0.88, height + slant, position.getZ(v) * 0.5)
    }
    const angle = (i - 2) * 0.24
    slab.rotateZ((i - 2) * -0.03)
    slab.rotateY(-angle)
    slab.translate(Math.sin(angle) * ARC_RADIUS, 0, (1 - Math.cos(angle)) * ARC_RADIUS)
    slab.computeVertexNormals()
    return slab
  })
  return mergeGeometries(slabs)
}

export const wallGeometry = createWallGeometry()

/** Finds the spot for a gloo wall in front of a player, or null if there is no room. */
export function findWallPlace(world: CollisionWorld, eye: THREE.Vector3, yaw: number): WallPlace | null {
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const ahead = world.rayIntersect(new THREE.Ray(eye, forward))
  const distance = Math.min(DISTANCE, (ahead?.distance ?? Infinity) - 0.4)
  if (distance < MIN_DISTANCE) return null
  const base = eye.clone().addScaledVector(forward, distance)
  const floor = world.rayIntersect(new THREE.Ray(base, new THREE.Vector3(0, -1, 0)))
  if (!floor || floor.distance > 6 || floor.position.y < SEA_LEVEL - 1) return null
  return { x: base.x, y: floor.position.y, z: base.z, yaw }
}

/** Collision shape of a gloo wall. */
export function buildWallSolid({ x, y, z, yaw }: WallPlace) {
  const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z)
  return buildSolid(wallGeometry, matrix)
}
