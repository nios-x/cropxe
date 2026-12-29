import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { buildingAt, buildingShapes } from './shared/buildings'
import { isCollisionHelper, mapToWorld } from './shared/playerPhysics'
import { applyEnvironmentShader, createCloudMaterial, createOcean, createSimpleSea, createSky } from './environment'

const CELL = 80 // merge scenery in square chunks, so off-screen parts can still be skipped
const GRASS = /^GrassMat(Dry|Teal)?$/
const LEAVES = /^TreeMaterial$/
const SANDY = /Sand|Dirt|Quarry|Cliff|digsite/i
const CLOUDS = /Cloud/i
// The old sky dome, and a ring that sits under the sea floor
const REPLACED = /Skybox|RI?ngMat/i
const GROUND_MESH = 'Topdown1Ground_collider_Default_Material_0'

/**
 * `simple` leaves out every custom shader, and the grass, for slow devices.
 *
 * Rebuilds the map as a few large meshes. The file has about 2,000 separate ones, and drawing
 * them one at a time was what limited the frame rate.
 */
export function buildScenery(map: THREE.Object3D, position: THREE.Vector3Tuple, simple: boolean) {
  const toWorld = mapToWorld(map, position)
  const chunks = new Map<string, { material: THREE.Material; parts: THREE.BufferGeometry[] }>()
  const center = new THREE.Vector3()

  map.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || isCollisionHelper(object.name)) return
    const material = object.material as THREE.Material
    if (material.opacity === 0) return // invisible gameplay placeholders
    if (REPLACED.test(material.name)) return
    if (simple && GRASS.test(material.name)) return

    const geometry = (object.geometry as THREE.BufferGeometry).clone()
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toWorld, object.matrixWorld))
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    geometry.boundingBox!.getCenter(center)

    if (GRASS.test(material.name) || LEAVES.test(material.name)) {
      if (growsIntoBuilding(geometry.boundingBox!)) return
      const { position: vertices } = geometry.attributes
      const sway = new Float32Array(vertices.count)
      for (let i = 0; i < sway.length; i++) {
        sway[i] = (vertices.getY(i) - min.y) / (max.y - min.y || 1)
      }
      geometry.setAttribute('sway', new THREE.BufferAttribute(sway, 1))
    }

    const layout = Object.keys(geometry.attributes).sort().join()
    const cell = `${Math.floor(center.x / CELL)},${Math.floor(center.z / CELL)}`
    const key = `${material.uuid}|${layout}|${geometry.index !== null}|${cell}`
    const chunk = chunks.get(key) ?? { material, parts: [] }
    chunk.parts.push(geometry)
    chunks.set(key, chunk)
  })

  const materials = new Map<THREE.Material, THREE.Material>()
  const group = new THREE.Group()
  for (const { material, parts } of chunks.values()) {
    if (!materials.has(material)) materials.set(material, simple ? createSimpleMaterial(material) : createMaterial(material))
    const mesh = new THREE.Mesh(mergeGeometries(parts), materials.get(material))
    mesh.matrixAutoUpdate = false
    // Shadows are only redrawn now and then, so moving grass can't cast them.
    mesh.castShadow = !GRASS.test(material.name) && !CLOUDS.test(material.name)
    mesh.receiveShadow = true
    mesh.frustumCulled = !CLOUDS.test(material.name)
    group.add(mesh)
  }

  const painted = simple
    ? new THREE.MeshLambertMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  if (!simple) applyEnvironmentShader(painted, {})
  for (const shape of buildingShapes()) {
    const mesh = new THREE.Mesh(shape, painted)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }

  if (simple) {
    group.add(createSimpleSea())
    return group
  }
  group.add(createSky())
  const ground = map.getObjectByName(GROUND_MESH)
  if (ground instanceof THREE.Mesh) group.add(createOcean(ground, toWorld))
  return group
}

/** Plants inside a building, or sticking out of its walls, are left out. */
function growsIntoBuilding({ min, max }: THREE.Box3) {
  for (let x = min.x; x < max.x + 1; x++) {
    for (let z = min.z; z < max.z + 1; z++) {
      if (buildingAt(Math.min(x, max.x), Math.min(z, max.z))) return true
    }
  }
  return false
}

function createSimpleMaterial(source: THREE.Material) {
  if (CLOUDS.test(source.name)) return new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })
  const { map, color, side, alphaTest, transparent, opacity, vertexColors } = source as THREE.MeshStandardMaterial
  return new THREE.MeshLambertMaterial({ map, color, side, alphaTest, transparent, opacity, vertexColors })
}

function createMaterial(source: THREE.Material) {
  if (CLOUDS.test(source.name)) return createCloudMaterial()

  const material = source.clone()
  const wind = GRASS.test(source.name)
    ? { strength: 0.22, bend: 0.75 }
    : LEAVES.test(source.name)
      ? { strength: 0.18, bend: 0 }
      : undefined
  applyEnvironmentShader(material, { wind, sandy: SANDY.test(source.name) })
  return material
}
