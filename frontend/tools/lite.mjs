// Makes public/agents-lite.glb from public/agents.glb: the same agents with a tenth of the
// triangles, for a distance and for slow devices. Run it after tools/agents.mjs.
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js'
import { toGlb } from './sculpt.mjs'

const SHARE = 0.085
const at = (name) => new URL(`../public/${name}`, import.meta.url)
const file = readFileSync(at('agents.glb'))
const length = file.readUInt32LE(12)
const { nodes, meshes, accessors, bufferViews } = JSON.parse(file.toString('utf8', 20, 20 + length))
const data = file.subarray(28 + length)
const TYPES = { 5120: ['readInt8', 1, 127], 5121: ['readUInt8', 1, 255], 5123: ['readUInt16LE', 2, 1], 5125: ['readUInt32LE', 4, 1], 5126: ['readFloatLE', 4, 1] }

function read(id) {
  const { bufferView, componentType, count, type, normalized, byteOffset = 0 } = accessors[id]
  const { byteOffset: start, byteStride } = bufferViews[bufferView]
  const [method, size, most] = TYPES[componentType]
  const parts = type === 'VEC3' ? 3 : 1
  return Array.from({ length: count * parts }, (_, i) =>
    data[method](start + byteOffset + Math.floor(i / parts) * (byteStride ?? size * parts) + (i % parts) * size) / (normalized ? most : 1))
}

await MeshoptSimplifier.ready
const out = {}
let total = 0
for (const { name, mesh } of nodes) {
  if (/-view/.test(name)) continue // your own arms are always close by
  const { attributes, indices } = meshes[mesh].primitives[0]
  const [position, normal, color, surface] = ['POSITION', 'NORMAL', 'COLOR_0', '_SURFACE'].map((key) => read(attributes[key]))
  const index = Uint32Array.from(read(indices))
  const goal = Math.max(40, Math.round((index.length / 3) * SHARE)) * 3
  // The colours count too, so that stripes and faces stay recognisable
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(index, Float32Array.from(position), 3, Float32Array.from(color), 3, [0.35, 0.35, 0.35], null, goal, 0.2)
  const made = { position: [], normal: [], color: [], surface: [], index: [] }
  const used = new Map()
  for (const v of kept) {
    if (!used.has(v)) {
      used.set(v, used.size)
      for (const [key, from] of Object.entries({ position, normal, color, surface })) made[key].push(...from.slice(v * 3, v * 3 + 3))
    }
    made.index.push(used.get(v))
  }
  total += made.index.length / 3
  out[name] = made
}
writeFileSync(at('agents-lite.glb'), toGlb(out))
console.log(Math.round(total / 8), 'triangles per agent')
