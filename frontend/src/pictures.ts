import * as THREE from 'three'
import { AT_EASE, Character } from './character'
import type { GunModel } from './gunModel'
import { SKIN_IDS, type SkinId } from './shared/skins'
import { game } from './store'

/** Half the width of the area on the minimap. */
export const MAP_REACH = 200
const MAP_SIZE = 640

/** Made once the game has loaded: the island from above. */
export const pictures = {
  map: null as HTMLCanvasElement | null,
}

export function takePictures(gl: THREE.WebGLRenderer, scene: THREE.Scene, guns: GunModel[]) {
  const above = new THREE.OrthographicCamera(-MAP_REACH, MAP_REACH, MAP_REACH, -MAP_REACH, 1, 200)
  above.position.set(0, 59, 0)
  above.up.set(0, 0, -1)
  above.lookAt(0, 0, 0)

  // Two players hidden underground: this compiles their shaders before the first match
  const extras = [true, false, null].map((friend) => new Character('', 'kite', friend, guns).root)
  for (const extra of extras) {
    extra.position.y = -30
    scene.add(extra)
  }
  pictures.map = photograph(gl, scene, above, MAP_SIZE, MAP_SIZE)
  scene.remove(...extras)

  takeFaces(gl, guns)
}

/** Again once the detailed models have loaded. */
export function takeFaces(gl: THREE.WebGLRenderer, guns: GunModel[]) {
  const faces = SKIN_IDS.map((skin) => [skin, photographFace(gl, skin, guns)])
  game.set({ faces: Object.fromEntries(faces) as Record<SkinId, string> })
}

function photographFace(gl: THREE.WebGLRenderer, skin: SkinId, guns: GunModel[]) {
  const person = new Character('', skin, null, guns)
  person.gaze = { pitch: 0, yaw: 0.12 }
  person.update({ ...AT_EASE, x: 0, y: 2, z: 0, yaw: 0, pitch: -0.5 }, 0, 0, 1)
  const studio = new THREE.Scene()
  const sun = new THREE.DirectionalLight('#fff0dc', 3.2)
  sun.position.set(-2.5, 2.4, -4)
  const edge = new THREE.DirectionalLight('#a8d8ff', 2.4)
  edge.position.set(3, 2, 3)
  studio.add(person.root, sun, edge, new THREE.HemisphereLight('#bfe0ff', '#a89a84', 2.4))
  const camera = new THREE.PerspectiveCamera(8.4, 1, 0.1, 20)
  camera.position.set(-1.3, 2.05, -4)
  camera.lookAt(0, 2.0, 0)
  return photograph(gl, studio, camera, 224, 224).toDataURL()
}

function photograph(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
  const target = new THREE.WebGLRenderTarget(width, height, { samples: 4 })
  const before = gl.getRenderTarget()
  gl.setRenderTarget(target)
  gl.clear()
  gl.render(scene, camera)
  const pixels = new Uint8Array(width * height * 4)
  gl.readRenderTargetPixels(target, 0, 0, width, height, pixels)
  gl.setRenderTarget(before)
  target.dispose()

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((height - 1 - y) * width + x) * 4
      const to = (y * width + x) * 4
      // Render targets hold linear light; screens expect gamma
      for (let c = 0; c < 3; c++) image.data[to + c] = 255 * (pixels[from + c] / 255) ** (1 / 2.2)
      image.data[to + 3] = pixels[from + 3]
    }
  }
  context.putImageData(image, 0, 0)
  return canvas
}
