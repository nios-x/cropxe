import * as THREE from 'three'
import { Capsule } from 'three/examples/jsm/math/Capsule.js'
import type { Octree } from 'three/examples/jsm/math/Octree.js'

/** Rules out most things at once. */
const isApart = ({ min, max }: THREE.Box3, { start, end, radius }: Capsule) =>
  start.x + radius < min.x || start.x - radius > max.x || start.z + radius < min.z || start.z - radius > max.z || end.y + radius < min.y || start.y - radius > max.y

/** The fixed map plus anything solid that comes and goes, queried as if it were one octree. */
export class CollisionWorld {
  private map: Octree
  private extras = new Set<Octree>()
  private moved = new Capsule()

  constructor(map: Octree) {
    this.map = map
  }

  add(solid: Octree) {
    this.extras.add(solid)
  }

  remove(solid: Octree) {
    this.extras.delete(solid)
  }

  capsuleIntersect(capsule: Capsule) {
    this.moved.copy(capsule)
    let touched = false
    for (const solid of [this.map, ...this.extras]) {
      if (solid !== this.map && isApart(solid.box!, this.moved)) continue
      const hit = solid.capsuleIntersect(this.moved)
      if (!hit) continue
      touched = true
      this.moved.translate(hit.normal.multiplyScalar(hit.depth))
    }
    if (!touched) return false
    const normal = this.moved.start.clone().sub(capsule.start)
    const depth = normal.length()
    return { normal: normal.normalize(), depth }
  }

  /** Nearest hit; `solid` is the added object that was hit, or null for the map. */
  rayIntersect(ray: THREE.Ray) {
    const mapHit = this.map.rayIntersect(ray)
    let nearest = mapHit ? { ...mapHit, solid: null as Octree | null } : null
    for (const solid of this.extras) {
      if (!ray.intersectsBox(solid.box!)) continue
      const hit = solid.rayIntersect(ray)
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { ...hit, solid }
    }
    return nearest
  }
}
