import { readFileSync } from 'node:fs'
import { GLTFLoader, MeshoptDecoder, type Octree } from '../../frontend/src/shared/three.ts'
import { MAP_POSITION } from '../../frontend/src/shared/constants.ts'
import { buildCollisionWorld } from '../../frontend/src/shared/playerPhysics.ts'

const JSON_CHUNK = 0x4e4f534a

/** Loads the same map file the game draws, so players collide with exactly what they see. */
export async function loadMap(): Promise<Octree> {
  const file = readFileSync(new URL('../../frontend/src/models/map.glb', import.meta.url))
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(withoutTextures(file), '')
  return buildCollisionWorld(scene, MAP_POSITION)
}

/** Images can't be decoded outside a browser, and collisions don't need them. */
function withoutTextures(file: Buffer): ArrayBuffer {
  const length = file.readUInt32LE(12)
  if (file.readUInt32LE(16) !== JSON_CHUNK) throw new Error('The map is not a valid .glb file')
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + length))
  gltf.materials = gltf.materials?.map(({ name }: { name?: string }) => ({ name }))
  for (const key of ['textures', 'images', 'samplers', 'animations', 'extensionsRequired']) delete gltf[key]

  let json = Buffer.from(JSON.stringify(gltf))
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')])
  const rest = file.subarray(20 + length)
  const out = Buffer.alloc(20 + json.length + rest.length)
  file.copy(out, 0, 0, 8)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(json.length, 12)
  out.writeUInt32LE(JSON_CHUNK, 16)
  json.copy(out, 20)
  rest.copy(out, 20 + json.length)
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer
}
