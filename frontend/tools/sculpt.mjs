/*
 * A small sculpting kit. Shapes are signed distance functions, f(x, y, z) -> distance to the
 * surface (negative inside), which can be blended, carved and used as a base for clothes.
 * `mesh` turns them into triangles.
 */
const { min, max, abs, sqrt, hypot, floor, sin } = Math
export const clamp = (x, a = 0, b = 1) => min(b, max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Shapes
export const ball = (cx, cy, cz, rx, ry = rx, rz = rx) => (x, y, z) => {
  const [px, py, pz] = [x - cx, y - cy, z - cz]
  const k0 = hypot(px / rx, py / ry, pz / rz)
  const k1 = hypot(px / rx ** 2, py / ry ** 2, pz / rz ** 2)
  return k1 < 1e-9 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1
}
export const limb = (a, b, ra, rb = ra) => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const l = dx * dx + dy * dy + dz * dz || 1e-9
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]]
    const t = clamp((px * dx + py * dy + pz * dz) / l)
    return hypot(px - dx * t, py - dy * t, pz - dz * t) - mix(ra, rb, t)
  }
}
export const box = (cx, cy, cz, hx, hy, hz, r = 0.01) => (x, y, z) => {
  const [qx, qy, qz] = [abs(x - cx) - hx + r, abs(y - cy) - hy + r, abs(z - cz) - hz + r]
  return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r
}
/** A path of tapering limbs. */
export const strand = (points, ra, rb, k = 0.004) => {
  const n = points.length - 1
  return blend(k, ...points.slice(1).map((p, i) => limb(points[i], p, mix(ra, rb, i / n), mix(ra, rb, (i + 1) / n))))
}
/** Inside where g(x, y, z) < 0. */
export const where = (g) => g

// Combining
export const smin = (a, b, k) => {
  const h = max(k - abs(a - b), 0) / k
  return min(a, b) - h * h * k * 0.25
}
export const blend = (k, ...fs) => (x, y, z) => {
  let d = fs[0](x, y, z)
  for (let i = 1; i < fs.length; i++) d = smin(d, fs[i](x, y, z), k)
  return d
}
export const join = (...fs) => (x, y, z) => {
  let d = Infinity
  for (const f of fs) d = min(d, f(x, y, z))
  return d
}
// These remember what they were cut with, so that `mesh` can keep the edge clean
export const only = (f, region, k = 0.006) => Object.assign((x, y, z) => -smin(-f(x, y, z), -region(x, y, z), k), { cut: [f, region] })
export const carve = (f, hole, k = 0.006) => Object.assign((x, y, z) => -smin(-f(x, y, z), hole(x, y, z), k), { cut: [f, hole] })
export const grow = (f, by) => (x, y, z) => f(x, y, z) - (typeof by === 'function' ? by(x, y, z) : by)
export const mirror = (f) => (x, y, z) => f(abs(x), y, z)
export const flip = (f) => (x, y, z) => f(-x, y, z)
export const move = (f, dx, dy, dz) => (x, y, z) => f(x - dx, y - dy, z - dz)
/** Turns a shape around a point: angles around X, then Y, then Z. */
export const turn = (f, [ax, ay, az], [cx, cy, cz] = [0, 0, 0]) => {
  const [sx, kx, sy, ky, sz, kz] = [sin(ax), Math.cos(ax), sin(ay), Math.cos(ay), sin(az), Math.cos(az)]
  return (x, y, z) => {
    let [px, py, pz] = [x - cx, y - cy, z - cz]
    ;[px, py] = [px * kz + py * sz, -px * sz + py * kz]
    ;[px, pz] = [px * ky - pz * sy, px * sy + pz * ky]
    ;[py, pz] = [py * kx + pz * sx, -py * sx + pz * kx]
    return f(px + cx, py + cy, pz + cz)
  }
}
/** A piece of something laid over `base`: plates, pockets, straps, masks, eyebrows. */
export const patch = (base, thickness, region, k = 0.008) => only(grow(base, thickness), region, k)

// Noise
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
export const noise = (x, y, z) => {
  const [ix, iy, iz] = [floor(x), floor(y), floor(z)]
  const f = (t) => t * t * (3 - 2 * t)
  const [u, v, w] = [f(x - ix), f(y - iy), f(z - iz)]
  const row = (j, k) => mix(hash(ix, iy + j, iz + k), hash(ix + 1, iy + j, iz + k), u)
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w) * 2 - 1
}
/** Creases in cloth, `size` apart. */
export const creases = (x, y, z, size) => {
  const wobble = noise(x / size / 2.2, y / size / 2.2, z / size / 2.2)
  return 1 - abs(noise(x / size / 1.7 + wobble, y / size + wobble * 0.8, z / size / 1.7)) * 2
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/**
 * Turns the layers of one body part into triangles. A layer is { f, cell, color, rough, metal,
 * glow }, where the last four may be functions of the position.
 */
export function mesh(layers, coarseness = 1) {
  const out = { position: [], normal: [], color: [], surface: [], index: [] }
  const all = join(...layers.map(({ f }) => f))
  for (const layer of layers) {
    const others = layers.filter((other) => other !== layer && !other.soft).map(({ f }) => f)
    const { cell = 0.012 } = layer
    // Small details need their triangles more than large surfaces do
    addLayer(out, { ...layer, cell: cell * (cell < 0.007 || layer.thin ? 1 + (coarseness - 1) * 0.5 : coarseness) }, others, all)
  }
  return out
}

function addLayer(out, layer, others, all) {
  const { f, cell, keep, bounds = [-0.6, -0.8, -0.95, 0.6, 1, 0.6] } = layer
  // Find the blocks the surface passes through
  const B = 6
  const size = cell * B
  const [x0, y0, z0] = bounds
  const count = [0, 1, 2].map((i) => Math.ceil((bounds[i + 3] - bounds[i]) / size))
  const reach = size * 0.87 + cell * 2
  const blocks = []
  for (let k = 0; k < count[2]; k++) for (let j = 0; j < count[1]; j++) for (let i = 0; i < count[0]; i++) {
    const d = f(x0 + (i + 0.5) * size, y0 + (j + 0.5) * size, z0 + (k + 0.5) * size)
    if (abs(d) < reach * 1.5) blocks.push([i, j, k])
  }
  const [nx, ny] = [count[0] * B + 2, count[1] * B + 2]
  const key = (i, j, k) => i + nx * (j + ny * k)
  const values = new Map()
  const value = (i, j, k) => {
    const id = key(i, j, k)
    let d = values.get(id)
    if (d === undefined) values.set(id, (d = f(x0 + i * cell, y0 + j * cell, z0 + k * cell)))
    return d
  }
  // Surface nets: one vertex in every cell the surface crosses
  const vertices = new Map()
  const points = []
  const cells = []
  for (const [bi, bj, bk] of blocks) for (let k = bk * B; k < bk * B + B; k++) for (let j = bj * B; j < bj * B + B; j++) for (let i = bi * B; i < bi * B + B; i++) {
    const corners = []
    let inside = 0
    for (let c = 0; c < 8; c++) {
      const d = value(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))
      corners.push(d)
      if (d < 0) inside++
    }
    if (inside === 0 || inside === 8) continue
    let [sx, sy, sz, n] = [0, 0, 0, 0]
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit
      if (a & bit || corners[a] < 0 === corners[b] < 0) continue
      const t = corners[a] / (corners[a] - corners[b])
      sx += (a & 1) + (bit === 1 ? t : 0)
      sy += ((a >> 1) & 1) + (bit === 2 ? t : 0)
      sz += (a >> 2) + (bit === 4 ? t : 0)
      n++
    }
    vertices.set(key(i, j, k), points.length)
    points.push([x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (k + sz / n) * cell])
    cells.push([i, j, k])
  }
  const gradient = ([x, y, z], e, f = layer.f) => {
    const g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]
    const l = hypot(...g) || 1
    return g.map((v) => v / l)
  }
  // Pull the vertices onto the exact surface
  for (const p of points) for (let step = 0; step < 2; step++) {
    const d = clamp(f(...p), -cell * 0.6, cell * 0.6)
    const n = gradient(p, cell * 0.2)
    for (let a = 0; a < 3; a++) p[a] -= n[a] * d * 0.8
  }
  // Line up the ones along a cut
  if (f.cut) for (const p of points) {
    if (f.cut.some((side) => abs(side(...p)) > cell * 0.62)) continue
    const start = [...p]
    for (let step = 0; step < 5; step++) for (const side of f.cut) {
      const n = gradient(p, cell * 0.15, side)
      const d = clamp(side(...p), -cell * 0.5, cell * 0.5)
      for (let a = 0; a < 3; a++) p[a] -= n[a] * d * 0.9
    }
    if (hypot(p[0] - start[0], p[1] - start[1], p[2] - start[2]) > cell * 1.3) start.forEach((v, a) => (p[a] = v))
  }
  const triangles = []
  cells.forEach(([i, j, k]) => {
    const here = value(i, j, k)
    const quad = (other, a, b, c) => {
      if (here < 0 === other < 0) return
      const q = [vertices.get(key(i, j, k)), vertices.get(a), vertices.get(b), vertices.get(c)]
      if (q.includes(undefined)) return
      triangles.push(...(here < 0 ? [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] : [[q[0], q[2], q[1]], [q[0], q[3], q[2]]]))
    }
    if (j && k) quad(value(i + 1, j, k), key(i, j - 1, k), key(i, j - 1, k - 1), key(i, j, k - 1))
    if (i && k) quad(value(i, j + 1, k), key(i, j, k - 1), key(i - 1, j, k - 1), key(i - 1, j, k))
    if (i && j) quad(value(i, j, k + 1), key(i - 1, j, k), key(i - 1, j - 1, k), key(i, j - 1, k))
  })
  // Leave out what is hidden inside other layers
  const hidden = points.map((p) => others.some((other) => other(...p) < -cell * 0.9))
  const used = new Map()
  const get = (option, p, fallback) => (typeof option === 'function' ? option(...p) : option) ?? fallback
  for (const triangle of triangles) {
    if (triangle.every((v) => hidden[v]) || (keep && !triangle.some((v) => keep(...points[v])))) continue
    for (const v of triangle) {
      if (!used.has(v)) {
        used.set(v, out.position.length / 3)
        const p = points[v]
        const n = gradient(p, layer.detail ?? 0.004)
        const at = (h, d = n) => [p[0] + d[0] * h, p[1] + d[1] * h, p[2] + d[2] * h]
        let shade = 0
        for (const h of [0.012, 0.03, 0.07]) shade += clamp(1 - all(...at(h)) / h) / 3
        // Edges catch the light, as if painted
        const side = abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]
        const up = [n[1] * side[2] - n[2] * side[1], n[2] * side[0] - n[0] * side[2], n[0] * side[1] - n[1] * side[0]]
        const e = 0.008
        const bend = (f(...at(e, side)) + f(...at(-e, side)) + f(...at(e, up)) + f(...at(-e, up))) / 4 / e
        const light = (1 - (layer.ao ?? 0.6) * shade) * (1 + clamp(bend * 0.9, -0.3, 0.32)) * (0.94 + 0.09 * n[1])
        const glow = get(layer.glow, p, 0)
        const color = rgb(get(layer.color, p)).map((c) => clamp(glow ? c : c * light))
        out.position.push(...p)
        out.normal.push(...n)
        out.color.push(...color)
        out.surface.push(get(layer.rough, p, 0.8), get(layer.metal, p, 0), glow)
      }
      out.index.push(used.get(v))
    }
  }
}

/** Packs { name: mesh } into a GLB file. */
export function toGlb(meshes) {
  const chunks = []
  let length = 0
  const json = {
    asset: { version: '2.0' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
  }
  const add = (array, target, componentType, type, count, more = {}, byteStride) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)])
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target, byteStride })
    chunks.push(padded)
    length += padded.length
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType, type, count, ...more })
    return json.accessors.length - 1
  }
  const bytes = (values, scale, Type) => {
    const array = new Type((values.length / 3) * 4)
    values.forEach((v, i) => (array[floor(i / 3) * 4 + (i % 3)] = Math.round(v * scale)))
    return array
  }
  for (const [name, { position, normal, color, surface, index }] of Object.entries(meshes)) {
    const count = position.length / 3
    const axis = (pick) => [0, 1, 2].map((a) => position.reduce((m, v, i) => (i % 3 === a ? pick(m, v) : m), pick === min ? Infinity : -Infinity))
    const attributes = {
      POSITION: add(new Float32Array(position), 34962, 5126, 'VEC3', count, { min: axis(min).map(Math.fround), max: axis(max).map(Math.fround) }),
      NORMAL: add(bytes(normal, 127, Int8Array), 34962, 5120, 'VEC3', count, { normalized: true }, 4),
      COLOR_0: add(bytes(color, 255, Uint8Array), 34962, 5121, 'VEC3', count, { normalized: true }, 4),
      _SURFACE: add(bytes(surface, 255, Uint8Array), 34962, 5121, 'VEC3', count, { normalized: true }, 4),
    }
    const wide = count > 65535
    const indices = add(new (wide ? Uint32Array : Uint16Array)(index), 34963, wide ? 5125 : 5123, 'SCALAR', index.length)
    json.meshes.push({ name, primitives: [{ attributes, indices }] })
    json.nodes.push({ name, mesh: json.meshes.length - 1 })
    json.scenes[0].nodes.push(json.nodes.length - 1)
  }
  json.buffers.push({ byteLength: length })
  let text = Buffer.from(JSON.stringify(json))
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')])
  const header = Buffer.alloc(20)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + text.length + length, 8)
  header.writeUInt32LE(text.length, 12)
  header.write('JSON', 16)
  const second = Buffer.alloc(8)
  second.writeUInt32LE(length, 0)
  second.write('BIN\0', 4)
  return Buffer.concat([header, text, second, ...chunks])
}
