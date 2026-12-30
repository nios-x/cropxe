import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { LiteLoader } from './lite'
import { countDownload } from './loading'
import agentsLite from './models/agents-lite.glb?url'
import agentsNear from './models/agents-near.glb?url'
import agents from './models/agents.glb?url'
import astroGuns from './models/astro_guns.glb?url'
import map from './models/map.glb?url'
import sciFiGun from './models/sci_fi_gun.glb?url'
import spaceGun from './models/space_gun.glb?url'
import { settings } from './settings'

/*
 * The models as tools/pack.mjs has packed them. index.html asks for them as well, so that they are
 * already on their way while the code of the game is still loading.
 */

const GUNS: Record<string, string> = { '/astro_guns.glb': astroGuns, '/space_gun.glb': spaceGun, '/sci_fi_gun.glb': sciFiGun }

export type Models = { map: GLTF; agents: GLTF; agentsLite: GLTF; guns: Record<string, GLTF> }

let latest: { low: boolean; models: Promise<Models> } | null = null

/** Everything the lobby and a match need, all at the same time. Low graphics has smaller pictures. */
export function loadModels(low: boolean) {
  if (latest?.low !== low) latest = { low, models: load(low) }
  return latest.models
}
void loadModels(settings.get().graphics === 'low').catch(() => {}) // whoever uses it sees the error

async function load(low: boolean): Promise<Models> {
  const gunNames = Object.keys(GUNS)
  const [world, people, simplePeople, ...guns] = await Promise.all([
    fetchModel(map, low).then(asFloats),
    fetchModel(agents),
    fetchModel(agentsLite),
    ...gunNames.map((name) => fetchModel(GUNS[name], low).then(asFloats)),
  ])
  return { map: world, agents: people, agentsLite: simplePeople, guns: Object.fromEntries(gunNames.map((name, i) => [name, guns[i]])) }
}

/** The agents in full detail. They come later, as nothing has to wait for them. */
export const loadDetailedAgents = () => fetchModel(agentsNear)

async function fetchModel(url: string, low = false) {
  const loader = low ? new LiteLoader() : new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  try {
    return await loader.loadAsync(url, countDownload(url))
  } catch {
    // Connections drop now and then, so one failure is no reason to give up
    await new Promise((resolve) => setTimeout(resolve, 1500))
    return loader.loadAsync(url, countDownload(url))
  }
}

/** Packed numbers become ordinary ones, so that geometry can be merged and moved about. */
function asFloats(gltf: GLTF) {
  const seen = new Set<THREE.BufferGeometry>()
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || seen.has(object.geometry)) return
    const geometry = object.geometry as THREE.BufferGeometry
    seen.add(geometry)
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      if (attribute.array instanceof Float32Array && !('isInterleavedBufferAttribute' in attribute)) continue
      const { count, itemSize } = attribute
      const values = new Float32Array(count * itemSize)
      for (let i = 0; i < count; i++) for (let c = 0; c < itemSize; c++) values[i * itemSize + c] = attribute.getComponent(i, c)
      geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize))
    }
  })
  return gltf
}
