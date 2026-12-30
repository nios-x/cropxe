import { Capsule, THREE } from '../../frontend/src/shared/three.ts'
import type { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { BARRELS } from '../../frontend/src/shared/barrels.ts'
import { JUMP_PADS } from '../../frontend/src/shared/pads.ts'
import { STOREY, buildingAt } from '../../frontend/src/shared/buildings.ts'
import { SEA_LEVEL } from '../../frontend/src/shared/constants.ts'

const CELL = 2
const HALF = 200
const SIDE = (HALF * 2) / CELL
const COLUMNS = SIDE * SIDE
const LAYERS = 4 // up to three storeys and a roof
const SKY = 60
const HIGHEST = 4 // leaves out rooftops
const MAX_CLIMB = 0.9
const MAX_STAIRS = 1.5
const MAX_STEP = 0.45 // over 0.4 to 0.6 units; rules out getting on the stairs from the side
const MAX_SEARCH = 3000
const DIRECTIONS = [
  [1, 0], [0, 1], [1, 1], [-1, 1],
  [-1, 0], [0, -1], [-1, -1], [1, -1],
]

const isNear = (places: [number, number, number][], x: number, z: number, distance: number) =>
  places.some(([px, , pz]) => Math.hypot(px - x, pz - z) < distance)

/**
 * A grid of the places players can walk. Used to pick spawn points and to steer bots. Buildings
 * have a layer of cells for every floor.
 */
export class Nav {
  private height = new Float32Array(COLUMNS * LAYERS).fill(NaN)
  /** One bit per direction you can walk in. */
  private links = new Uint8Array(COLUMNS * LAYERS)
  /** The largest connected area; anywhere else might be a place you can't get out of. */
  private open: number[] = []
  /** The part of it that is out in the open, on the ground. */
  private outdoors: number[] = []
  private indoors: number[] = []
  private dry: number[] = []
  /** The survey of the map, to start faster next time. */
  readonly saved: Buffer

  /** Surveying the map takes seconds, so pass the `saved` of an earlier one if the map is still the same. */
  constructor(world: CollisionWorld, saved?: Buffer) {
    if (saved) this.load(saved)
    else this.survey(world)
    this.saved = saved ?? Buffer.concat([new Uint8Array(this.height.buffer), this.links])
    this.keepLargestArea()
    this.outdoors = this.open.filter((cell) => {
      const { x, z } = this.center(cell)
      return !buildingAt(x, z)
    })
    const outside = new Set(this.outdoors)
    this.indoors = this.open.filter((cell) => !outside.has(cell))
    this.dry = this.outdoors.filter((cell) => this.height[cell] > SEA_LEVEL + 0.3)
  }

  private load(saved: Buffer) {
    const bytes = new Uint8Array(saved) // a copy, as floats have to be aligned
    this.height.set(new Float32Array(bytes.buffer, 0, this.height.length))
    this.links.set(bytes.subarray(this.height.byteLength))
  }

  /** Finds out where you can stand, and between which places you can walk. */
  private survey(world: CollisionWorld) {
    const down = new THREE.Vector3(0, -1, 0)
    const ray = new THREE.Ray(new THREE.Vector3(), down)
    const capsule = new Capsule()
    const fits = (x: number, y: number, z: number) => {
      capsule.radius = 0.4
      capsule.start.set(x, y + 0.65, z)
      capsule.end.set(x, y + 1.7, z)
      const hit = world.capsuleIntersect(capsule)
      return !hit || hit.depth < 0.1
    }

    const floorBelow = (x: number, y: number, z: number) => {
      ray.origin.set(x, y, z)
      return world.rayIntersect(ray)?.position.y ?? -Infinity
    }
    for (let column = 0; column < COLUMNS; column++) {
      const { x, z } = this.center(column)
      const building = buildingAt(x, z)
      // Nobody begins on a jump pad or in a barrel, and bots walk around them
      if (isNear(JUMP_PADS, x, z, 2.1) || isNear(BARRELS, x, z, 1)) continue
      if (!building) {
        const ground = floorBelow(x, SKY, z)
        if (ground <= HIGHEST && ground >= SEA_LEVEL - 0.4 && fits(x, ground, z)) this.height[column] = ground
        continue
      }
      for (let layer = 0; layer <= building.storeys; layer++) {
        const base = building.ground + layer * STOREY
        const floor = floorBelow(x, base + STOREY - 0.4, z)
        // Much lower means there is a hole here, and the floor belongs to the layer below
        if (floor > base - 1 && fits(x, floor, z)) this.height[layer * COLUMNS + column] = floor
      }
    }

    for (let cell = 0; cell < COLUMNS * LAYERS; cell++) {
      const from = this.height[cell]
      if (Number.isNaN(from)) continue
      const { x, z } = this.center(cell)
      for (let d = 0; d < 4; d++) {
        const next = this.neighbour(cell, d)
        if (next < 0) continue
        const to = this.height[next]
        const [dx, dz] = DIRECTIONS[d]
        const clear = [0.2, 0.4, 0.6, 0.8].every((t) =>
          fits(x + dx * CELL * t, from + (to - from) * t, z + dz * CELL * t),
        )
        if (!clear) continue
        if (buildingAt(x, z)) {
          const floors = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) =>
            floorBelow(x + dx * CELL * t, from + (to - from) * t + 1, z + dz * CELL * t),
          )
          if (floors.some((floor, i) => i > 0 && Math.abs(floor - floors[i - 1]) > MAX_STEP)) continue
        }
        this.links[cell] |= 1 << d
        this.links[next] |= 1 << (d + 4)
      }
    }
  }

  get size() {
    return this.open.length
  }

  /** Eye position of someone standing in a cell. */
  spawnPoint(cell: number) {
    const { x, z } = this.center(cell)
    return new THREE.Vector3(x, this.height[cell] + 2.1, z)
  }

  /** Height of the floor in a cell. */
  floor(cell: number) {
    return this.height[cell]
  }

  /** Somewhere to put an item: on dry land, or in a building. */
  lootCell(indoors: boolean) {
    const cells = indoors ? this.indoors : this.dry
    return cells[Math.floor(Math.random() * cells.length)]
  }

  randomCell(random = Math.random) {
    return this.outdoors[Math.floor(random() * this.outdoors.length)]
  }

  /** Walkable cells outdoors within `radius` of a point. */
  cellsWithin(x: number, z: number, radius: number) {
    return this.outdoors.filter((cell) => {
      const at = this.center(cell)
      return Math.hypot(at.x - x, at.z - z) <= radius
    })
  }

  center(cell: number) {
    const column = cell % COLUMNS
    return {
      x: ((column % SIDE) + 0.5) * CELL - HALF,
      z: (Math.floor(column / SIDE) + 0.5) * CELL - HALF,
    }
  }

  /** The walkable cell nearest to someone's feet, or -1 if there is none close by. */
  nearest(x: number, z: number, y = 0) {
    const column = Math.floor((x + HALF) / CELL)
    const row = Math.floor((z + HALF) / CELL)
    for (let ring = 0; ring <= 6; ring++) {
      let best = -1
      let bestDistance = Infinity
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue
          const c = column + dx
          const r = row + dz
          if (c < 0 || r < 0 || c >= SIDE || r >= SIDE) continue
          for (let cell = r * SIDE + c; cell < COLUMNS * LAYERS; cell += COLUMNS) {
            if (this.links[cell] === 0) continue
            const at = this.center(cell)
            const distance = Math.hypot(at.x - x, at.z - z) + Math.abs(this.height[cell] - y) * 3
            if (distance < bestDistance) [best, bestDistance] = [cell, distance]
          }
        }
      }
      if (best >= 0 && bestDistance < ring * CELL + 4) return best
    }
    return -1
  }

  /** Points to walk through. A long route comes back as far as the search got. */
  path(from: number, to: number) {
    const goal = this.center(to)
    const estimate = (cell: number) => {
      const at = this.center(cell)
      return Math.hypot(at.x - goal.x, at.z - goal.z) + Math.abs(this.height[cell] - this.height[to])
    }
    const cost = new Map([[from, 0]])
    const previous = new Map<number, number>()
    const done = new Set<number>()
    const heap = new Heap()
    heap.push(from, estimate(from))
    let closest = from
    let closestDistance = estimate(from)

    while (heap.size > 0 && done.size < MAX_SEARCH) {
      const cell = heap.pop()
      if (done.has(cell)) continue
      done.add(cell)
      const left = estimate(cell)
      if (left < closestDistance) [closest, closestDistance] = [cell, left]
      if (cell === to) break
      for (let d = 0; d < 8; d++) {
        if (!(this.links[cell] & (1 << d))) continue
        const next = this.neighbour(cell, d)
        if (next < 0) continue
        const total = cost.get(cell)! + (DIRECTIONS[d][0] && DIRECTIONS[d][1] ? Math.SQRT2 : 1) * CELL
        if (total >= (cost.get(next) ?? Infinity)) continue
        cost.set(next, total)
        previous.set(next, cell)
        heap.push(next, total + estimate(next))
      }
    }

    const points: { x: number; z: number }[] = []
    for (let cell: number | undefined = closest; cell !== undefined; cell = previous.get(cell)) {
      points.push(this.center(cell))
    }
    return points.reverse()
  }

  /** The cell one step away that is about as high, on whichever layer. */
  private neighbour(cell: number, direction: number) {
    const start = cell % COLUMNS
    const column = (start % SIDE) + DIRECTIONS[direction][0]
    const row = Math.floor(start / SIDE) + DIRECTIONS[direction][1]
    if (column < 0 || row < 0 || column >= SIDE || row >= SIDE) return -1
    const { x, z } = this.center(cell)
    const climb = buildingAt(x, z) ? MAX_STAIRS : MAX_CLIMB
    for (let next = row * SIDE + column; next < COLUMNS * LAYERS; next += COLUMNS) {
      if (Math.abs(this.height[next] - this.height[cell]) <= climb) return next
    }
    return -1
  }

  private keepLargestArea() {
    const seen = new Uint8Array(COLUMNS * LAYERS)
    for (let start = 0; start < COLUMNS * LAYERS; start++) {
      if (seen[start] || this.links[start] === 0) continue
      const area = [start]
      seen[start] = 1
      for (const cell of area) {
        for (let d = 0; d < 8; d++) {
          if (!(this.links[cell] & (1 << d))) continue
          const next = this.neighbour(cell, d)
          if (next < 0 || seen[next]) continue
          seen[next] = 1
          area.push(next)
        }
      }
      if (area.length > this.open.length) this.open = area
    }
    const keep = new Set(this.open)
    for (let cell = 0; cell < COLUMNS * LAYERS; cell++) if (!keep.has(cell)) this.links[cell] = 0
  }
}

/** Smallest priority first. */
class Heap {
  private items: { cell: number; priority: number }[] = []

  get size() {
    return this.items.length
  }

  push(cell: number, priority: number) {
    const { items } = this
    let i = items.length
    items.push({ cell, priority })
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent].priority <= items[i].priority) break
      ;[items[parent], items[i]] = [items[i], items[parent]]
      i = parent
    }
  }

  pop() {
    const { items } = this
    const { cell } = items[0]
    const last = items.pop()!
    if (items.length > 0) {
      items[0] = last
      let i = 0
      for (;;) {
        const left = i * 2 + 1
        if (left >= items.length) break
        const child = left + 1 < items.length && items[left + 1].priority < items[left].priority ? left + 1 : left
        if (items[i].priority <= items[child].priority) break
        ;[items[child], items[i]] = [items[i], items[child]]
        i = child
      }
    }
    return cell
  }
}
