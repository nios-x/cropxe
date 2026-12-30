/*
 * Packs the 3D models for the web: node tools/pack.mjs
 *
 * Reads the originals in public/ and writes src/models/. Geometry that is in a file more than once
 * is kept once, everything is compressed with meshopt, and pictures become WebP. The pictures need
 * a browser: set BROWSER if Edge is not where it is looked for.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MeshoptEncoder } from 'meshoptimizer'

const FILES = {
  'battle_guy.glb': 'map.glb',
  'astro_guns.glb': 'astro_guns.glb',
  'space_gun.glb': 'space_gun.glb',
  'sci_fi_gun.glb': 'sci_fi_gun.glb',
  'agents.glb': 'agents.glb',
  'agents-lite.glb': 'agents-lite.glb',
  'agents-near.glb': 'agents-near.glb',
}
const FROM = new URL('../public/', import.meta.url)
const TO = new URL('../src/models/', import.meta.url)
const BROWSER = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const BIG_PICTURE = 60_000

await MeshoptEncoder.ready
mkdirSync(TO, { recursive: true })
const browser = await openBrowser()
for (const [from, to] of Object.entries(FILES)) {
  const before = readFileSync(new URL(from, FROM))
  const after = await pack(before)
  writeFileSync(new URL(to, TO), after)
  console.log(`${to}: ${(before.length / 1e6).toFixed(2)} MB -> ${(after.length / 1e6).toFixed(2)} MB`)
}
browser.close()

async function pack(file) {
  const jsonLength = file.readUInt32LE(12)
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength))
  const bin = file.subarray(28 + jsonLength)
  const chunks = []
  let size = 0
  let unpacked = 0
  const out = { accessors: [], bufferViews: [] }

  const append = (data) => {
    const offset = size
    chunks.push(data, Buffer.alloc((4 - (data.length % 4)) % 4))
    size += Math.ceil(data.length / 4) * 4
    return { buffer: 0, byteOffset: offset, byteLength: data.length }
  }
  /** `data` is `count` elements, each `stride` bytes. */
  const appendPacked = (data, count, stride, mode, filter) => {
    const packed = MeshoptEncoder.encodeGltfBuffer(data, count, stride, mode)
    out.bufferViews.push({
      buffer: 1, byteOffset: unpacked, byteLength: count * stride,
      ...(mode === 'ATTRIBUTES' && { byteStride: stride }),
      extensions: { EXT_meshopt_compression: { ...append(packed), byteStride: stride, count, mode, ...(filter && { filter }) } },
    })
    unpacked += Math.ceil((count * stride) / 4) * 4
    return out.bufferViews.length - 1
  }

  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index]
    const view = gltf.bufferViews[bufferView]
    const items = COMPONENTS[type]
    const Type = ARRAYS[componentType]
    const bytes = items * Type.BYTES_PER_ELEMENT
    const stride = view.byteStride ?? bytes
    const data = new Uint8Array(count * bytes)
    const start = (view.byteOffset ?? 0) + byteOffset
    for (let i = 0; i < count; i++) data.set(bin.subarray(start + i * stride, start + i * stride + bytes), i * bytes)
    return { data, bytes, items, count, Type, array: new Type(data.buffer), accessor: gltf.accessors[index] }
  }

  // How large everything is drawn, to know how exact it has to be
  const scales = new Map()
  const visit = (index, scale) => {
    const node = gltf.nodes[index]
    const m = node.matrix
    const own = m ? Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])) : Math.max(...(node.scale ?? [1]).map(Math.abs))
    if (node.mesh !== undefined) scales.set(node.mesh, Math.max(scales.get(node.mesh) ?? 0, scale * own))
    for (const child of node.children ?? []) visit(child, scale * own)
  }
  for (const node of gltf.scenes[gltf.scene ?? 0].nodes) visit(node, 1)

  const writeAttribute = (name, { array, bytes, items, count, Type, accessor }, order, unique, scale) => {
    // In the new order, which leaves out unused vertices
    const sorted = new Type(unique * items)
    for (let i = 0; i < count; i++) {
      if (order[i] === 0xffffffff) continue
      for (let c = 0; c < items; c++) sorted[order[i] * items + c] = array[i * items + c]
    }
    const base = { componentType: accessor.componentType, count: unique, type: accessor.type, ...(accessor.normalized && { normalized: true }) }
    if (Type === Float32Array && name === 'NORMAL') {
      const four = new Float32Array(unique * 4)
      for (let i = 0; i < unique; i++) four.set(sorted.subarray(i * 3, i * 3 + 3), i * 4)
      const data = MeshoptEncoder.encodeFilterOct(four, unique, 8, 12)
      return { ...base, componentType: 5122, normalized: true, bufferView: appendPacked(data, unique, 8, 'ATTRIBUTES', 'OCTAHEDRAL') }
    }
    if (Type === Float32Array) {
      let bits = 14
      if (name === 'POSITION') {
        // Half a millimetre at worst
        const reach = sorted.reduce((max, value) => Math.max(max, Math.abs(value)), 0) * scale
        bits = Math.min(24, Math.max(12, Math.ceil(Math.log2(reach / 0.0005)) + 1))
      }
      const data = MeshoptEncoder.encodeFilterExp(sorted, unique, bytes, bits, 'SharedComponent')
      const limits = name === 'POSITION' && {
        min: [0, 1, 2].map((c) => sorted.reduce((min, value, i) => (i % 3 === c ? Math.min(min, value) : min), Infinity)),
        max: [0, 1, 2].map((c) => sorted.reduce((max, value, i) => (i % 3 === c ? Math.max(max, value) : max), -Infinity)),
      }
      return { ...base, ...limits, bufferView: appendPacked(data, unique, bytes, 'ATTRIBUTES', 'EXPONENTIAL') }
    }
    // Already small: keep it exactly
    const stride = Math.ceil(bytes / 4) * 4
    const data = new Uint8Array(unique * stride)
    const raw = new Uint8Array(sorted.buffer)
    for (let i = 0; i < unique; i++) data.set(raw.subarray(i * bytes, (i + 1) * bytes), i * stride)
    return { ...base, ...(accessor.min && { min: accessor.min, max: accessor.max }), bufferView: appendPacked(data, unique, stride, 'ATTRIBUTES') }
  }

  const known = new Map()
  gltf.meshes.forEach((mesh, meshIndex) => {
    for (const primitive of mesh.primitives) {
      if (primitive.mode !== undefined && primitive.mode !== 4) throw new Error('Only triangles are supported')
      const scale = scales.get(meshIndex) ?? 1
      const used = usedTexCoords(gltf.materials?.[primitive.material])
      const attributes = Object.entries(primitive.attributes)
        .filter(([name]) => !name.startsWith('TEXCOORD_') || name === 'TEXCOORD_0' || used.has(Number(name.slice(9))))
        .map(([name, index]) => [name, read(index)])
      const { count } = attributes[0][1]
      const indices = primitive.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(read(primitive.indices).array)

      const hash = createHash('md5').update(String(Math.ceil(Math.log2(scale))))
      for (const [name, { data }] of attributes) hash.update(name).update(data)
      const key = hash.update(new Uint8Array(indices.buffer)).digest('hex')
      if (!known.has(key)) {
        const [order, unique] = MeshoptEncoder.reorderMesh(indices, true, true)
        const written = Object.fromEntries(attributes.map(([name, attribute]) => {
          out.accessors.push(writeAttribute(name, attribute, order, unique, 2 ** Math.ceil(Math.log2(scale))))
          return [name, out.accessors.length - 1]
        }))
        const small = unique <= 65535
        const data = new Uint8Array((small ? Uint16Array.from(indices) : indices).buffer)
        out.accessors.push({
          bufferView: appendPacked(data, indices.length, small ? 2 : 4, 'TRIANGLES'),
          componentType: small ? 5123 : 5125, count: indices.length, type: 'SCALAR',
        })
        known.set(key, { attributes: written, indices: out.accessors.length - 1 })
      }
      Object.assign(primitive, known.get(key))
    }
  })

  let webp = false
  const images = []
  for (const { bufferView, mimeType, ...image } of gltf.images ?? []) {
    const { byteOffset = 0, byteLength } = gltf.bufferViews[bufferView]
    const original = bin.subarray(byteOffset, byteOffset + byteLength)
    const smaller = await browser.toWebp(original, mimeType)
    const better = smaller.length < original.length
    webp ||= better
    out.bufferViews.push(append(better ? smaller : original))
    images.push({ ...image, bufferView: out.bufferViews.length - 1, mimeType: better ? 'image/webp' : mimeType })
  }
  if (gltf.images) gltf.images = images
  for (const texture of gltf.textures ?? []) {
    if (images[texture.source].mimeType !== 'image/webp') continue
    texture.extensions = { EXT_texture_webp: { source: texture.source } }
    delete texture.source
  }

  const needed = ['EXT_meshopt_compression', 'KHR_mesh_quantization', ...(webp ? ['EXT_texture_webp'] : [])]
  gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed ?? []), ...needed])]
  gltf.extensionsRequired = [...new Set([...(gltf.extensionsRequired ?? []), ...needed])]
  Object.assign(gltf, out)
  // The second one only says how large everything is once it is unpacked
  gltf.buffers = [{ byteLength: size }, { byteLength: unpacked, extensions: { EXT_meshopt_compression: { fallback: true } } }]

  let json = Buffer.from(JSON.stringify(gltf))
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')])
  const header = Buffer.alloc(20)
  const binHeader = Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + json.length + size, 8)
  header.writeUInt32LE(json.length, 12)
  header.write('JSON', 16)
  binHeader.writeUInt32LE(size)
  binHeader.write('BIN\0', 4)
  return Buffer.concat([header, json, binHeader, ...chunks])
}

function usedTexCoords(material) {
  const used = new Set()
  JSON.stringify(material ?? {}, (key, value) => {
    if (key === 'texCoord') used.add(value)
    return value
  })
  return used
}

/** A browser without a window, for its WebP encoder. */
async function openBrowser() {
  const port = 9300 + Math.floor(Math.random() * 90)
  const child = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pack-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 80 && !target; i++) {
    await new Promise((resolve) => setTimeout(resolve, 150))
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((all) => all.find(({ url }) => url === 'about:blank'), () => null)
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => (socket.onopen = resolve))
  const waiting = new Map()
  let id = 0
  socket.onmessage = ({ data }) => {
    const { id, result } = JSON.parse(data)
    waiting.get(id)?.(result)
  }
  const send = (method, params) => new Promise((resolve) => {
    waiting.set(++id, resolve)
    socket.send(JSON.stringify({ id, method, params }))
  })
  return {
    async toWebp(picture, type) {
      // 1 means lossless
      const quality = picture.length > BIG_PICTURE ? 0.9 : 1
      const expression = `(async () => {
        const image = new Image()
        image.src = 'data:${type};base64,${picture.toString('base64')}'
        await image.decode()
        const canvas = new OffscreenCanvas(image.width, image.height)
        canvas.getContext('2d').drawImage(image, 0, 0)
        const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: ${quality} })).arrayBuffer())
        let text = ''
        for (const byte of bytes) text += String.fromCharCode(byte)
        return btoa(text)
      })()`
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description)
      return Buffer.from(result.value, 'base64')
    },
    close() {
      void send('Browser.close')
      child.unref()
    },
  }
}
