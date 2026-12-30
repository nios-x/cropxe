import * as THREE from 'three'

const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const rotation = new THREE.Quaternion()
const point = new THREE.Vector3()
let eye: THREE.Camera | null = null

/** Lets the interface know where the camera is and which way it points. */
export function setView(camera: THREE.Camera) {
  eye = camera
  rotation.copy(camera.quaternion)
}

/** Where a place in the world is on the screen, in pixels, or null if it is behind you. */
export function toScreen(x: number, y: number, z: number) {
  if (!eye) return null
  point.set(x, y, z).project(eye)
  if (point.z > 1 || point.z < -1) return null
  return { x: ((point.x + 1) / 2) * innerWidth, y: ((1 - point.y) / 2) * innerHeight }
}

/** What the crosshair shows; updated every frame. */
export const crosshair = {
  /** How far shots stray, in pixels on the screen. */
  spread: 0,
  /** 0 to about 1.5, jumps up with each shot. */
  kick: 0,
  onEnemy: false,
  /** Replaced by the lens of a scope. */
  hidden: false,
  /** 0 to 1: looking through a scope that the interface has to draw. */
  lens: 0,
}

/** How hard the ground shakes; fades by itself. */
export const shake = { power: 0 }

export const viewYaw = () => euler.setFromQuaternion(rotation).y
