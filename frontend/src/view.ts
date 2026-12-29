import * as THREE from 'three'

const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const rotation = new THREE.Quaternion()

/** Lets the interface know which way the camera points. */
export const setView = (quaternion: THREE.Quaternion) => void rotation.copy(quaternion)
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

export const viewYaw = () => euler.setFromQuaternion(rotation).y
