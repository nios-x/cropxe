import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js'
import { SUN_DIRECTION } from './environment'

/*
 * What low graphics uses instead of the real thing. Colours and light are painted onto the
 * vertices once, so that drawing needs no textures, no lights and a single material.
 */

const TEXTURE_SIZE = 512

/** Shrinks pictures as they load, so they never fill up the memory of a phone. */
class SmallImages extends THREE.Loader<ImageBitmap> {
  readonly isImageBitmapLoader = true

  load(url: string, onLoad: (image: ImageBitmap) => void, _onProgress?: unknown, onError?: (error: unknown) => void) {
    const options = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const
    fetch(url)
      .then((response) => response.blob())
      .then((blob) => createImageBitmap(blob, options))
      .then(async (image) => {
        const scale = TEXTURE_SIZE / Math.max(image.width, image.height)
        if (scale >= 1) return image
        const small = await createImageBitmap(image, { ...options, resizeWidth: Math.max(1, Math.round(image.width * scale)), resizeHeight: Math.max(1, Math.round(image.height * scale)) })
        image.close()
        return small
      })
      .then(onLoad, onError)
  }
}

/** Loads models with small textures. */
export class LiteLoader extends GLTFLoader {
  constructor(manager?: THREE.LoadingManager) {
    super(manager)
    const images = new SmallImages()
    // Takes the place of the loader's own plugin for these files
    this.register((parser) => ({
      name: 'EXT_texture_webp',
      loadTexture(index: number) {
        const { extensions, source } = parser.json.textures[index]
        return parser.loadTextureImage(index, extensions?.EXT_texture_webp?.source ?? source, images as unknown as THREE.TextureLoader)
      },
    }))
  }
}

type Picture = { data: Uint8ClampedArray; width: number; height: number; average: THREE.Color }
const pictures = new WeakMap<THREE.Texture, Picture>()

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r)

function readPicture(texture: THREE.Texture): Picture {
  const known = pictures.get(texture)
  if (known) return known
  const image = texture.image as ImageBitmap
  const { width, height } = image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, width, height)
  const average = new THREE.Color(0, 0, 0)
  const step = Math.max(1, Math.floor((width * height) / 4096))
  let count = 0
  for (let i = 0; i < width * height; i += step, count++) {
    average.r += LINEAR[data[i * 4]]
    average.g += LINEAR[data[i * 4 + 1]]
    average.b += LINEAR[data[i * 4 + 2]]
  }
  average.multiplyScalar(1 / count)
  const picture = { data, width, height, average }
  pictures.set(texture, picture)
  return picture
}

/** The colour of a material at every vertex, in linear light. */
function vertexColors(geometry: THREE.BufferGeometry, source: THREE.Material) {
  const { map, color, emissive, emissiveIntensity, vertexColors: painted } = source as THREE.MeshStandardMaterial
  const { position, uv, color: own } = geometry.attributes
  const out = new Float32Array(position.count * 3)
  const picture = map?.image && uv ? readPicture(map) : null
  let tiled = false
  if (picture) {
    let [low, high] = [Infinity, -Infinity]
    for (let i = 0; i < uv.count; i++) {
      low = Math.min(low, uv.getX(i), uv.getY(i))
      high = Math.max(high, uv.getX(i), uv.getY(i))
    }
    tiled = high - low > 1.6 // a repeating pattern: single points of it would only be noise
  }
  const glow = emissive ? emissive.clone().multiplyScalar(Math.min(emissiveIntensity, 1) * 0.6) : null
  for (let i = 0; i < position.count; i++) {
    let [r, g, b] = [1, 1, 1]
    if (picture && tiled) ({ r, g, b } = picture.average)
    else if (picture) {
      const u = uv.getX(i)
      const v = uv.getY(i)
      const x = Math.min(picture.width - 1, Math.floor((u - Math.floor(u)) * picture.width))
      const y = Math.min(picture.height - 1, Math.floor((v - Math.floor(v)) * picture.height))
      const at = (y * picture.width + x) * 4
      r = LINEAR[picture.data[at]]
      g = LINEAR[picture.data[at + 1]]
      b = LINEAR[picture.data[at + 2]]
    }
    if (painted && own) {
      r *= own.getX(i)
      g *= own.getY(i)
      b *= own.getZ(i)
    }
    out[i * 3] = r * (color?.r ?? 1) + (glow?.r ?? 0)
    out[i * 3 + 1] = g * (color?.g ?? 1) + (glow?.g ?? 0)
    out[i * 3 + 2] = b * (color?.b ?? 1) + (glow?.b ?? 0)
  }
  return out
}

const SUNLIGHT = new THREE.Color('#fff0d8').multiplyScalar(0.72)
const FROM_SKY = new THREE.Color('#cfe6ff').multiplyScalar(0.5)
const FROM_GROUND = new THREE.Color('#a8977a').multiplyScalar(0.36)

/** From how far away things of a size are drawn. */
const SIZES = [
  { upTo: 2.4, reach: 38, cell: 24 },
  { upTo: 6.5, reach: 78, cell: 32 },
  { upTo: Infinity, reach: 175, cell: 48 },
]
export const LITE_FOG: [near: number, far: number] = [60, 170]

type Chunk = { reach: number; opacity: number; side: THREE.Side; vertices: number; indices: number; parts: { position: Float32Array; color: Uint16Array; index: ArrayLike<number> }[] }

/** Collects scenery and turns it into a few meshes that are very cheap to draw. */
export class LiteScenery {
  private chunks = new Map<string, Chunk>()

  /** `geometry` must already be where it belongs in the world. */
  add(geometry: THREE.BufferGeometry, material: THREE.Material) {
    if (!geometry.attributes.normal) geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    const size = min.distanceTo(max)
    const { reach, cell } = SIZES.find(({ upTo }) => size <= upTo)!
    const { opacity, side } = material
    const key = `${reach}|${opacity}|${side}|${Math.floor((min.x + max.x) / 2 / cell)},${Math.floor((min.z + max.z) / 2 / cell)}`
    const chunk = this.chunks.get(key) ?? { reach, opacity, side, vertices: 0, indices: 0, parts: [] }
    this.chunks.set(key, chunk)

    const { position, normal } = geometry.attributes
    const base = vertexColors(geometry, material)
    const points = new Float32Array(position.count * 3)
    const color = new Uint16Array(position.count * 4)
    const standing = size < 14 && max.y - min.y > 0.8
    for (let i = 0; i < position.count; i++) {
      points[i * 3] = position.getX(i)
      points[i * 3 + 1] = position.getY(i)
      points[i * 3 + 2] = position.getZ(i)
      const up = normal.getY(i)
      const sun = Math.max(0, normal.getX(i) * SUN_DIRECTION.x + up * SUN_DIRECTION.y + normal.getZ(i) * SUN_DIRECTION.z)
      const sky = up * 0.5 + 0.5
      // Things are a little darker where they touch the ground
      const contact = standing ? 0.72 + 0.28 * Math.min(1, (position.getY(i) - min.y) / 1.1) : 1
      for (const [c, channel] of (['r', 'g', 'b'] as const).entries()) {
        const light = FROM_GROUND[channel] + (FROM_SKY[channel] - FROM_GROUND[channel]) * sky + SUNLIGHT[channel] * sun
        color[i * 4 + c] = Math.min(65535, base[i * 3 + c] * light * contact * 65535)
      }
      color[i * 4 + 3] = 65535
    }
    const index = geometry.index ? geometry.index.array : Uint32Array.from({ length: position.count }, (_, i) => i)
    chunk.parts.push({ position: points, color, index })
    chunk.vertices += position.count
    chunk.indices += index.length
  }

  build() {
    const materials = new Map<string, THREE.Material>()
    const meshes: { mesh: THREE.Mesh; box: THREE.Box3; reach: number }[] = []
    const group = new THREE.Group()
    for (const { reach, opacity, side, vertices, indices, parts } of this.chunks.values()) {
      const position = new Float32Array(vertices * 3)
      const color = new Uint16Array(vertices * 4)
      const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices)
      let [vertex, corner] = [0, 0]
      for (const part of parts) {
        position.set(part.position, vertex * 3)
        color.set(part.color, vertex * 4)
        for (let i = 0; i < part.index.length; i++) index[corner++] = part.index[i] + vertex
        vertex += part.position.length / 3
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
      geometry.setAttribute('color', new THREE.BufferAttribute(color, 4, true))
      geometry.setIndex(new THREE.BufferAttribute(index, 1))
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      const look = `${opacity}|${side}`
      if (!materials.has(look)) materials.set(look, new THREE.MeshBasicMaterial({ vertexColors: true, side, opacity, transparent: opacity < 1 }))
      const mesh = new THREE.Mesh(geometry, materials.get(look))
      mesh.matrixAutoUpdate = false
      group.add(mesh)
      meshes.push({ mesh, box: geometry.boundingBox!, reach })
    }
    this.chunks.clear()

    const seenFrom = new THREE.Vector3(Infinity, 0, 0)
    let seenZoom = 0
    /** Hides what is too far away to matter. A scope sees further. */
    group.userData.cull = (camera: THREE.PerspectiveCamera) => {
      const zoom = Math.max(1, Math.tan((75 * Math.PI) / 360) / Math.tan((camera.fov * Math.PI) / 360))
      if (seenFrom.distanceToSquared(camera.position) < 4 && Math.abs(zoom - seenZoom) < 0.1) return
      seenFrom.copy(camera.position)
      seenZoom = zoom
      for (const { mesh, box, reach } of meshes) mesh.visible = box.distanceToPoint(camera.position) < Math.min(SIZES[2].reach, reach * zoom)
    }
    return group
  }
}

/** Resolves once `simplify` can be used. */
export const simplifierReady = MeshoptSimplifier.ready

/** Leaves about this many triangles of a mesh, the ones that matter most for its shape. */
export function simplify(geometry: THREE.BufferGeometry, triangles: number) {
  const { position } = geometry.attributes
  if (!geometry.index) geometry.setIndex([...Array(position.count).keys()])
  if (geometry.index!.count / 3 <= triangles) return geometry
  const points = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3)
  const [index] = MeshoptSimplifier.simplify(Uint32Array.from(geometry.index!.array), points, 3, triangles * 3, 0.08)
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  return geometry
}

const paintedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true })

/** Turns a model of many parts and materials into one mesh with painted vertices. */
export function flatten(model: THREE.Object3D, triangles = Infinity) {
  model.updateMatrixWorld(true)
  const toModel = model.matrixWorld.clone().invert()
  const [points, colors, corners]: number[][] = [[], [], []]
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    const geometry = (part.geometry as THREE.BufferGeometry).clone().applyMatrix4(toModel.clone().multiply(part.matrixWorld))
    const start = points.length / 3
    const { position } = geometry.attributes
    for (let i = 0; i < position.count; i++) points.push(position.getX(i), position.getY(i), position.getZ(i))
    for (const value of vertexColors(geometry, part.material)) colors.push(value)
    const count = geometry.index?.count ?? position.count
    for (let i = 0; i < count; i++) corners.push(start + (geometry.index?.getX(i) ?? i))
  })
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  merged.setIndex(corners)
  let geometry = merged
  if (corners.length / 3 > triangles) {
    // Corners that touch have to be the same one before a mesh can be simplified
    const colorAt = new Map<string, number>()
    const key = (x: number, y: number, z: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`
    for (let i = 0; i < points.length / 3; i++) colorAt.set(key(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]), i)
    geometry = simplify(mergeVertices(merged, 1e-4), triangles)
    const { position } = geometry.attributes
    const picked: number[] = []
    for (let i = 0; i < position.count; i++) {
      const from = colorAt.get(key(position.getX(i), position.getY(i), position.getZ(i))) ?? 0
      picked.push(colors[from * 3], colors[from * 3 + 1], colors[from * 3 + 2])
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(picked, 3))
  } else geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  // Hard edges need corners of their own
  const flat = geometry.toNonIndexed()
  flat.computeVertexNormals()
  return new THREE.Mesh(flat, paintedMaterial)
}
