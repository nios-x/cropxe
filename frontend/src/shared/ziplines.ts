import * as THREE from 'three'

/** A cable from `a` to `b`. You can ride it both ways, and get on and off anywhere. */
type Zipline = { a: THREE.Vector3; b: THREE.Vector3; length: number }
const zipline = (a: THREE.Vector3Tuple, b: THREE.Vector3Tuple): Zipline => {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)]
  return { a: from, b: to, length: from.distanceTo(to) }
}

/** From rooftops to open ground, with nothing in the way. */
export const ZIPLINES: Zipline[] = [
  zipline([-37.4, 15, 41.1], [23.95, 7, 76.5]),
  zipline([45.8, 11.4, 54.6], [26.29, 3.01, -18.27]),
  zipline([50.9, 11.4, 62.9], [103.57, 2.98, 115.57]),
  zipline([117, 11.4, -95.7], [117, 5.02, -19]),
  zipline([109.8, 11.4, 100.6], [92.88, 5, 37.39]),
  zipline([-108.4, 11.4, -96.3], [-43.72, 3.07, -59]),
  zipline([-66.7, 15, 137], [9, 7, 137]),
]
/** Height of the ground, or of the roof, below both ends. */
export const footings = ({ a, b }: Zipline) => [{ at: a, height: 4.2 }, { at: b, height: 3 }]

export const ZIP_SPEED = 19
/** How far below the cable your eyes are. */
export const HANG = 0.75
const REACH = 2.7
/** You get off this far from the end. */
export const STOP = 1.3

const closest = new THREE.Vector3()
const line = new THREE.Line3()

/** The zipline within reach, and how far along it you are, in units from `a`. */
export function ziplineNear(eye: THREE.Vector3) {
  let best: { index: number; along: number } | null = null
  let nearest = REACH
  for (const [index, { a, b, length }] of ZIPLINES.entries()) {
    line.set(a, b)
    const t = line.closestPointToPointParameter(eye, true)
    const distance = line.at(t, closest).distanceTo(eye)
    if (distance < nearest) {
      nearest = distance
      best = { index, along: t * length }
    }
  }
  return best
}

/** The poles at both ends are solid. */
export const ziplineColliders = () =>
  ZIPLINES.flatMap((zip) => footings(zip).map(({ at, height }) => {
    const { x, z } = poleAt(zip, at)
    return new THREE.BoxGeometry(0.3, height + 0.4, 0.3).translate(x, at.y + 0.2 - height / 2, z)
  }))

/** A pole stands a little behind the end of the cable. */
export function poleAt({ a, b }: Zipline, end: THREE.Vector3) {
  const away = end.clone().sub(end === a ? b : a).setY(0).normalize()
  return end.clone().addScaledVector(away, 0.35)
}
