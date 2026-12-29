import * as THREE from 'three'
import { settings } from './settings'
import { applyGunShader, keepInFront, type GunUniforms } from './shaders'
import type { Weapon } from './shared/weapons'

export type GunModel = {
  object: THREE.Group
  /** Tip of the barrel, in the space of `object`. */
  muzzle: THREE.Vector3
  color: THREE.Color
  uniforms: GunUniforms
}

/**
 * Pulls one gun out of a loaded file, points it along -Z, centres it and scales it to size.
 * `inHand` is for the player's own gun, which is drawn over everything else.
 */
export function buildGun(scene: THREE.Object3D, weapon: Weapon, envMap: THREE.Texture, inHand = true): GunModel {
  const source = weapon.node ? scene.getObjectByName(weapon.node) : scene
  if (!source) throw new Error(`${weapon.url} has no object named ${weapon.node}`)
  source.updateWorldMatrix(true, true)

  const turn = new THREE.Matrix4().makeRotationY(weapon.yaw)
  const parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = []
  const bounds = new THREE.Box3()
  source.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const geometry = (child.geometry as THREE.BufferGeometry).clone()
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(turn, child.matrixWorld))
    geometry.computeBoundingBox()
    bounds.union(geometry.boundingBox!)
    parts.push({ geometry, material: child.material })
  })

  const center = bounds.getCenter(new THREE.Vector3())
  const depth = bounds.max.z - bounds.min.z
  const scale = weapon.length / depth
  const fit = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z))

  const color = new THREE.Color(weapon.color)
  const uniforms: GunUniforms = {
    uReveal: { value: 0 },
    uHeat: { value: 0 },
    uGlow: { value: color },
    uSpan: { value: new THREE.Vector2(-weapon.length / 2, weapon.length / 2) },
  }

  const object = new THREE.Group()
  const materials = new Map<THREE.Material, THREE.Material>()
  const front = new THREE.Box3() // everything in the first 3% of the barrel
  const vertex = new THREE.Vector3()
  for (const { geometry, material } of parts) {
    geometry.applyMatrix4(fit)
    const { position } = geometry.attributes
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i)
      if (vertex.z < weapon.length * -0.47) front.expandByPoint(vertex)
    }
    if (!materials.has(material)) {
      const copy = material.clone() as THREE.MeshStandardMaterial
      copy.envMap = envMap
      copy.envMapIntensity = 0.6
      copy.emissiveIntensity = Math.min(copy.emissiveIntensity, 3)
      if (inHand && settings.get().graphics === 'low') keepInFront(copy)
      else if (inHand) applyGunShader(copy, uniforms)
      materials.set(material, copy)
    }
    const mesh = new THREE.Mesh(geometry, materials.get(material))
    mesh.frustumCulled = !inHand
    object.add(mesh)
  }

  const muzzle = front.getCenter(new THREE.Vector3()).setZ(-weapon.length / 2)
  return { object, muzzle, color, uniforms }
}
