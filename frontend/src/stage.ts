import type * as THREE from 'three'
import { game } from './store'

/** Field of view in the lobby: long, like a portrait lens. */
export const STAGE_FOV = 32
const VIEW = 2 * Math.tan((STAGE_FOV / 2) * (Math.PI / 180)) // height of the view at a distance of 1
const TALL = 2.3 // room for one agent, from the feet to above the head
const APART = 1.3
const MOST_SPOTS = 5

/** On top of a tank, with the oil field and the sea behind. */
export const stage = {
  x: 100,
  z: 40,
  floor: 5,
  /** What the interface covers at each edge of the screen, in pixels. */
  covered: { top: 90, right: 0, bottom: 170, left: 0 },
  /** Where to stand, yours first: metres from the middle, and the place above the head on the screen. */
  spots: [] as { offset: number; x: number; y: number; width: number }[],
}

const eased = { ...stage.covered }

/** Frames everybody in the lobby between the panels, with room for friends who are not there yet. */
export function placeCamera(camera: THREE.Camera, time: number) {
  // Glides over when a panel opens or closes
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) eased[edge] += (stage.covered[edge] - eased[edge]) * 0.14
  const { top, right, bottom, left } = eased
  const width = window.innerWidth
  const height = window.innerHeight
  const room = Math.max(120, width - left - right)
  const members = game.get().lobby?.members.length ?? 1
  let scale = Math.max(60, height - top - bottom) / TALL // pixels per metre
  const count = Math.max(members, Math.min(MOST_SPOTS, Math.floor(room / scale / APART)), 1)
  scale = Math.min(scale, room / count / APART)

  const middle = left + room / 2
  const ground = height - bottom
  camera.position.set(
    stage.x - (middle - width / 2) / scale + Math.sin(time * 0.3) * 0.02,
    stage.floor + (ground - height / 2) / scale,
    stage.z + height / scale / VIEW,
  )
  camera.rotation.set(0, 0, 0)
  stage.spots = Array.from({ length: count }, (_, i) => {
    // 0, 1, -1, 2, -2 …, or half a step to the side when there is no middle
    const offset = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) + (count % 2 ? 0 : -0.5)) * APART
    return { offset, x: middle + offset * scale, y: ground - (TALL - 0.12) * scale, width: APART * scale }
  })
}
