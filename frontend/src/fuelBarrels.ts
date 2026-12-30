import * as THREE from 'three'
import type { Octree } from 'three/examples/jsm/math/Octree.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { paint, paintedMaterial } from './paint'
import { settings } from './settings'
import { shared } from './shaders'
import { BARREL, BARRELS, barrelCenter, barrelSolid } from './shared/barrels'
import type { CollisionWorld } from './shared/collisionWorld'

const BACK_AFTER = 12_000 // ms, in practice
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0)

function createShape() {
  const { radius, height } = BARREL
  const ring = (y: number, color: string, tall = 0.05, wide = 0.03) => paint(new THREE.CylinderGeometry(radius + wide, radius + wide, tall, 20).translate(0, y, 0), color)
  const stripes = Array.from({ length: 10 }, (_, i) =>
    paint(new THREE.CylinderGeometry(radius + 0.012, radius + 0.012, 0.26, 3, 1, true, (i / 10) * Math.PI * 2, Math.PI / 10).translate(0, height / 2, 0), i % 2 ? '#1d2430' : '#ffd23d'))
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(radius, radius, height, 20).translate(0, height / 2, 0), '#e0301e'),
    ring(0.04, '#5b1a14'), ring(0.32, '#a82216'), ring(height - 0.32, '#a82216'), ring(height - 0.03, '#5b1a14', 0.06),
    ...stripes,
    paint(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10).translate(0.2, height + 0.02, 0), '#2b3444'),
  ])
}

/** The barrels of fuel. In a match the server says when one explodes; in practice it is decided here. */
export class FuelBarrels {
  readonly mesh: THREE.InstancedMesh
  onExplode: (center: THREE.Vector3) => void = () => {}
  private world: CollisionWorld
  private health: number[] = []
  private timers = new Set<ReturnType<typeof setTimeout>>()

  constructor(world: CollisionWorld) {
    this.world = world
    const low = settings.get().graphics === 'low'
    this.mesh = new THREE.InstancedMesh(createShape(), paintedMaterial(low, { roughness: 0.42 }), BARRELS.length)
    this.mesh.castShadow = this.mesh.receiveShadow = !low
    this.mesh.frustumCulled = false
    this.reset()
  }

  /** Puts all of them back. */
  reset() {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    BARRELS.forEach((_, id) => this.place(id))
  }

  damage(solid: Octree, amount: number) {
    const id = BARRELS.findIndex((_, i) => barrelSolid(i) === solid)
    if (id < 0 || this.health[id] <= 0) return
    this.health[id] -= amount
    if (this.health[id] > 0) return
    this.explode(id)
    this.later(BACK_AFTER, () => this.place(id))
    BARRELS.forEach((_, other) => {
      if (this.health[other] > 0 && barrelCenter(other).distanceTo(barrelCenter(id)) < BARREL.blast) this.later(BARREL.fuse, () => this.damage(barrelSolid(other), BARREL.damage))
    })
  }

  explode(id: number) {
    this.health[id] = 0
    this.world.remove(barrelSolid(id))
    this.mesh.setMatrixAt(id, NOWHERE)
    this.changed()
    this.onExplode(barrelCenter(id))
  }

  private place(id: number) {
    this.health[id] = BARREL.health
    this.world.add(barrelSolid(id))
    this.mesh.setMatrixAt(id, new THREE.Matrix4().makeRotationY(id * 1.7).setPosition(...BARRELS[id]))
    this.changed()
  }

  private changed() {
    this.mesh.instanceMatrix.needsUpdate = true
    shared.shadowsDirty = true
  }

  private later(time: number, what: () => void) {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      what()
    }, time)
    this.timers.add(timer)
  }
}
