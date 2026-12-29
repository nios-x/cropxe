import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Building = {
  x: number
  z: number
  /** Height of the highest ground under it. */
  ground: number
  storeys: 2 | 3
  /** Quarter turns; without any, the front faces +Z. */
  turns: number
  walls: string
  trim: string
}

/**
 * Houses added to the island, on spots with nothing else on them. Keep x and z odd: that puts
 * doors and stairs in line with the grid bots walk on.
 */
export const BUILDINGS: Building[] = [
  { x: -41, z: 39, ground: 0, storeys: 3, turns: 1, walls: '#d9cdb4', trim: '#b5523b' },
  { x: 47, z: 59, ground: 0.05, storeys: 2, turns: 3, walls: '#a9c3c9', trim: '#33566b' },
  { x: 13, z: -119, ground: 0.02, storeys: 3, turns: 0, walls: '#d8a878', trim: '#7a4b32' },
  { x: -147, z: 43, ground: 0.04, storeys: 3, turns: 0, walls: '#c4d1c0', trim: '#40735a' },
  { x: 117, z: -99, ground: 0, storeys: 2, turns: 0, walls: '#e3bf8c', trim: '#a4502f' },
  { x: 141, z: -63, ground: 0, storeys: 3, turns: 3, walls: '#dcae83', trim: '#2f7f8c' },
  { x: 111, z: 105, ground: 0, storeys: 2, turns: 3, walls: '#c9b2a0', trim: '#5b4a7a' },
  { x: -113, z: -99, ground: 0.03, storeys: 2, turns: 2, walls: '#c8cdd2', trim: '#c08a2e' },
  { x: -97, z: 81, ground: 0.03, storeys: 2, turns: 2, walls: '#e0d2b8', trim: '#3f6f96' },
  { x: -71, z: 137, ground: 0.03, storeys: 3, turns: 2, walls: '#cfc3ad', trim: '#96403c' },
]

export const STOREY = 3.6
const WIDTH = 13
const DEPTH = 11
const WALL = 0.35
const SLAB = 0.3
const PARAPET = 1
const DOOR = 2.8
const BALCONY = 1.8
const PORCH = 2 // room in front of the doors, for the balcony and the ramps
const INSIDE_X = WIDTH / 2 - WALL
const INSIDE_Z = DEPTH / 2 - WALL
// The stairs run along the back wall, one flight above the other
const STAIRS = { start: -3, end: 2.4, width: 2.1, steps: 12 }
const STAIRS_EDGE = -INSIDE_Z + STAIRS.width
const HOLE = -1.6 // where the opening above a flight starts

const CONCRETE = '#8f9296'
const WOOD = '#9a6b42'
const FLOOR = '#a88763'
const METAL = '#4b5560'
const CEILING = '#fffaf0'

type Opening = { at: number; width: number; bottom: number; top: number }
type Part = { geometry: THREE.BufferGeometry; color: string; solid: boolean; visible: boolean }

const windowAt = (at: number, width = 1.9): Opening => ({ at, width, bottom: 1, top: 2.6 })
const doorAt = (at: number, width = 2.2): Opening => ({ at, width, bottom: 0, top: DOOR })

/** Every piece of a building, around the middle of its ground floor. */
function buildParts({ storeys, walls, trim }: Building) {
  const parts: Part[] = []
  const add = (geometry: THREE.BufferGeometry, color: string, { solid = true, visible = true } = {}) => {
    parts.push({ geometry: geometry.index ? geometry.toNonIndexed() : geometry, color, solid, visible })
  }
  /** A box given by its edges. */
  const box = (color: string, x1: number, x2: number, y1: number, y2: number, z1: number, z2: number, options?: { solid?: boolean; visible?: boolean }) =>
    add(new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1).translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2), color, options)
  /** A shape drawn in the XY plane, made `width` thick along Z. */
  const prism = (points: [number, number][], z: number, width: number, color: string, options?: { solid?: boolean; visible?: boolean }) =>
    add(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: false }).translate(0, 0, z), color, options)

  /** One storey of an outer wall, `outward` being the direction it faces (radians around Y). */
  const wall = (length: number, distance: number, outward: number, base: number, openings: Opening[]) => {
    const place = (geometry: THREE.BufferGeometry) => geometry.translate(0, base, distance).rotateY(outward)
    const piece = (from: number, to: number, bottom: number, top: number, thickness = WALL, color = walls, solid = true) => {
      if (to - from < 0.01 || top - bottom < 0.01) return
      const geometry = new THREE.BoxGeometry(to - from, top - bottom, thickness)
      add(place(geometry.translate((from + to) / 2, (bottom + top) / 2, 0)), color, { solid })
    }
    let edge = -length / 2
    for (const { at, width, bottom, top } of openings.toSorted((a, b) => a.at - b.at)) {
      const [left, right] = [at - width / 2, at + width / 2]
      piece(edge, left, 0, STOREY)
      piece(left, right, 0, bottom)
      piece(left, right, top, STOREY)
      // The frame covers the cut edges of the wall
      const deep = WALL + 0.14
      const lip = 0.03
      piece(left - 0.14, left + lip, bottom, top + 0.14, deep, trim, false)
      piece(right - lip, right + 0.14, bottom, top + 0.14, deep, trim, false)
      piece(left + lip, right - lip, top - lip, top + 0.14, deep, trim, false)
      if (bottom > 0) piece(left - 0.2, right + 0.2, bottom - 0.12, bottom + 0.02, WALL + 0.3, trim, false)
      edge = right
    }
    piece(edge, length / 2, 0, STOREY)
  }

  // Foundation, reaching into uneven ground, and ramps up to both doors
  box(CONCRETE, -WIDTH / 2, WIDTH / 2, -0.7, 0, -DEPTH / 2, DEPTH / 2)
  const ramp = (x: number, side: number) => {
    const points: [number, number][] = [[0, 0], [PORCH, -0.5], [PORCH, -0.7], [0, -0.7]]
    const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b))), { depth: 2.6, bevelEnabled: false })
    add(geometry.translate(0, 0, -1.3).rotateY(-side * Math.PI / 2).translate(x, 0, (side * DEPTH) / 2), CONCRETE)
  }
  ramp(0, 1)
  ramp(4, -1)

  for (let storey = 0; storey < storeys; storey++) {
    const base = storey * STOREY
    const front = DEPTH / 2 - WALL / 2
    const side = WIDTH / 2 - WALL / 2
    const upper = storey > 0
    wall(WIDTH, front, 0, base, [windowAt(-4), storey < 2 ? doorAt(0) : windowAt(0), windowAt(4)])
    // Seen from outside, left and right are swapped at the back
    wall(WIDTH, front, Math.PI, base, upper ? [windowAt(-4.4), windowAt(4.6, 1.5)] : [doorAt(-4), windowAt(4.6, 1.5)])
    wall(DEPTH - 2 * WALL, side, Math.PI / 2, base, upper ? [windowAt(-2.6), windowAt(1.6)] : [windowAt(-1.5)])
    wall(DEPTH - 2 * WALL, side, -Math.PI / 2, base, upper ? [windowAt(2.6), windowAt(-1.6)] : [windowAt(1.5)])

    // Stairs: steps to look at, a smooth slope to walk on
    const run = (STAIRS.end - STAIRS.start) / STAIRS.steps
    const rise = STOREY / STAIRS.steps
    for (let i = 0; i < STAIRS.steps; i++) {
      const x = STAIRS.start + i * run
      const top = base + (i + 0.5) * rise
      box(i % 2 ? WOOD : '#8a5f3a', x, x + run, upper ? Math.max(base, top - 0.5) : base, top, -INSIDE_Z, STAIRS_EDGE, { solid: false })
    }
    const slope: [number, number][] = upper
      ? [[STAIRS.start, base], [STAIRS.end, base + STOREY], [STAIRS.end, base + STOREY - 0.45], [STAIRS.start + 0.675, base]]
      : [[STAIRS.start, base], [STAIRS.end, base + STOREY], [STAIRS.end, base]]
    prism(slope, -INSIDE_Z, STAIRS.width, WOOD, { visible: false })

    // The floor above (or the roof), with a hole over the stairs and a railing around it
    const top = base + STOREY
    const isRoof = storey === storeys - 1
    const color = isRoof ? CONCRETE : FLOOR
    const slab = (x1: number, x2: number, z1: number, z2: number) => {
      box(color, x1, x2, top - SLAB, top, z1, z2)
      box(CEILING, x1, x2, top - SLAB - 0.03, top - SLAB, z1, z2, { solid: false })
    }
    slab(-INSIDE_X, INSIDE_X, STAIRS_EDGE, INSIDE_Z)
    slab(-INSIDE_X, HOLE, -INSIDE_Z, STAIRS_EDGE)
    slab(STAIRS.end, INSIDE_X, -INSIDE_Z, STAIRS_EDGE)
    box(METAL, isRoof ? HOLE : STAIRS.start, STAIRS.end, top, top + 0.95, STAIRS_EDGE, STAIRS_EDGE + 0.1)
    if (isRoof) box(METAL, HOLE - 0.1, HOLE, top, top + 0.95, -INSIDE_Z, STAIRS_EDGE + 0.1)

    // A band around the outside where the floors are
    const out = 0.09
    box(trim, -WIDTH / 2 - out, WIDTH / 2 + out, top - 0.28, top - 0.02, DEPTH / 2, DEPTH / 2 + out, { solid: false })
    box(trim, -WIDTH / 2 - out, WIDTH / 2 + out, top - 0.28, top - 0.02, -DEPTH / 2 - out, -DEPTH / 2, { solid: false })
    box(trim, WIDTH / 2, WIDTH / 2 + out, top - 0.28, top - 0.02, -DEPTH / 2, DEPTH / 2, { solid: false })
    box(trim, -WIDTH / 2 - out, -WIDTH / 2, top - 0.28, top - 0.02, -DEPTH / 2, DEPTH / 2, { solid: false })

    // Cover inside
    const flip = storey % 2 ? -1 : 1
    const crate = (x: number, z: number, size: number, y = base) => box(WOOD, x - size / 2, x + size / 2, y, y + size, z - size / 2, z + size / 2)
    crate(-5.1 * flip, 4.1, 1.3)
    crate(-5.2 * flip, 2.7, 0.9)
    box(METAL, 3.6 * flip - 0.35, 3.6 * flip + 0.35, base, base + 1.05, 0.1, 2.3)
  }

  // Balcony over the front door
  const balcony = { left: -2.6, right: 2.6, end: DEPTH / 2 + BALCONY }
  box(CONCRETE, balcony.left, balcony.right, STOREY - SLAB, STOREY, DEPTH / 2, balcony.end)
  box(trim, balcony.left, balcony.right, STOREY, STOREY + 0.95, balcony.end - 0.1, balcony.end)
  box(trim, balcony.left, balcony.left + 0.1, STOREY, STOREY + 0.95, DEPTH / 2, balcony.end)
  box(trim, balcony.right - 0.1, balcony.right, STOREY, STOREY + 0.95, DEPTH / 2, balcony.end)
  for (const x of [balcony.left + 0.12, balcony.right - 0.12]) box(METAL, x - 0.1, x + 0.1, -0.7, STOREY - SLAB, balcony.end - 0.25, balcony.end - 0.05)

  // Roof: a low wall to hide behind, a water tank and an air conditioner
  const roof = storeys * STOREY
  box(walls, -WIDTH / 2, WIDTH / 2, roof, roof + PARAPET, INSIDE_Z, DEPTH / 2)
  box(walls, -WIDTH / 2, WIDTH / 2, roof, roof + PARAPET, -DEPTH / 2, -INSIDE_Z)
  box(walls, INSIDE_X, WIDTH / 2, roof, roof + PARAPET, -INSIDE_Z, INSIDE_Z)
  box(walls, -WIDTH / 2, -INSIDE_X, roof, roof + PARAPET, -INSIDE_Z, INSIDE_Z)
  add(new THREE.CylinderGeometry(1, 1, 1.9, 12).translate(-4.7, roof + 0.95, 3.6), trim)
  add(new THREE.ConeGeometry(1.15, 0.6, 12).translate(-4.7, roof + 2.2, 3.6), METAL)
  box('#d6dade', 3.2, 4.8, roof, roof + 1.1, 2, 3.4)
  return parts
}

const placement = ({ x, z, ground, turns }: Building) =>
  new THREE.Matrix4().makeRotationY((turns * Math.PI) / 2).setPosition(x, ground + 0.05, z)

/** What players and shots collide with, in world coordinates. */
export const buildingColliders = () =>
  BUILDINGS.flatMap((building) =>
    buildParts(building)
      .filter(({ solid }) => solid)
      .map(({ geometry }) => geometry.applyMatrix4(placement(building))),
  )

/** What a building looks like: one coloured geometry each, in world coordinates. */
export const buildingShapes = () =>
  BUILDINGS.map((building) => {
    const painted = buildParts(building)
      .filter(({ visible }) => visible)
      .map(({ geometry, color }) => {
        const { r, g, b } = new THREE.Color(color)
        const colors = new Float32Array(geometry.attributes.position.count * 3)
        for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i)
        return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      })
    return mergeGeometries(painted).applyMatrix4(placement(building))
  })

/** The building at a spot, counting the porches in front of its doors. */
export const buildingAt = (x: number, z: number) =>
  BUILDINGS.find((building) => {
    const dx = Math.abs(x - building.x)
    const dz = Math.abs(z - building.z)
    const [across, along] = building.turns % 2 ? [dz, dx] : [dx, dz]
    return across <= WIDTH / 2 && along <= DEPTH / 2 + PORCH
  })
