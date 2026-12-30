import * as THREE from 'three'
import type { Octree } from 'three/examples/jsm/math/Octree.js'
import { buildSolid } from './playerPhysics.ts'

/** Barrels of fuel, beside things you might hide behind. They explode when shot. */
export const BARRELS: [x: number, y: number, z: number][] = [
  [63.69, 0, -136.15], [-60.29, 0, 93.19], [126.21, 0.02, 30.85], [59.17, 0, -21.92], [-69.18, 0, -14.76], [33.03, 0.04, -49.49],
  [52.08, 0, -73.64], [-127.44, 2, -14.41], [-99.66, 0.03, -87.51], [-137.9, 0.02, 15.19], [56.8, -0.01, 99.61], [152.74, 0.01, -28.16],
  [40.18, 0, -102.01], [64.3, 0, -93.21], [21.09, 0.98, 61.28], [-22.45, 0.01, 6.79], [13.67, 2.02, 90.66], [-35.32, 0.02, -153.29],
  [-27.9, 0.01, -96.74], [-71.11, 0.02, -81.36], [-29.01, 0.07, -50.87], [6.56, 1, 41.08], [4.29, 0.02, -141.05], [-29.51, 0.01, 87.07],
  [33.64, 0.99, 31.98], [-13.83, 0.01, -128.59], [-2.17, 1.5, -32.84], [103.09, -0.01, 103.94], [5.04, 0.06, -58], [-125.07, 0.03, -58.9],
  [-39.42, 0.01, 133.95], [-2.74, 0, -90.75], [-40.09, 0.01, -26.36], [-98.46, 0.03, -129.03], [77.93, 0, -48.29], [112.04, -0.01, -82.33],
  [-18.53, 0.16, 127.13], [14.2, 1, 19.37], [-109.9, 0, 45.56], [83.78, 0, 76.6], [-83.52, 0.01, -44.76], [95.87, 0.05, 4.85],
  [67.02, 0.03, 40.12], [37.59, 0.01, -22.98],
]
export const BARREL = { radius: 0.42, height: 1.2, health: 45, blast: 6, damage: 95, fuse: 160 }

const solids: Octree[] = []
/** The collision shape of a barrel. It never changes, so everybody shares it. */
export function barrelSolid(index: number) {
  return (solids[index] ??= buildSolid(
    new THREE.CylinderGeometry(BARREL.radius, BARREL.radius, BARREL.height, 12).translate(0, BARREL.height / 2, 0),
    new THREE.Matrix4().setPosition(...BARRELS[index]),
  ))
}
export const barrelCenter = (index: number) => new THREE.Vector3(...BARRELS[index]).setY(BARRELS[index][1] + BARREL.height / 2)

/** How much an explosion hurts at this distance. */
export const blastDamage = (distance: number) => BARREL.damage * Math.min(1, 1.25 * (1 - distance / BARREL.blast))
