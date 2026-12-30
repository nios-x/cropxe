// The trailer's shots for an upright picture, and a portrait of every agent.
import * as D from '../capture/director.js'
import { B, shots as wide } from '../capture/shots.js'
const { V, THREE, film, match, seen, parts, mix, ease, SKIN_IDS } = D
const rad = (degrees) => (degrees * Math.PI) / 180

/** The same shot with a wider lens, since an upright picture shows less at the sides; `move` may change the camera more. */
const tall = (name, wider = 1.2, move = null, extra = {}) => {
  const shot = wide[name]
  return {
    ...shot, ...extra,
    frame(t, dt, time) {
      shot.frame.call(this, t, dt, time)
      const { view } = film
      if (view) film.view = () => { const now = view(); return { ...now, fov: Math.min(100, now.fov * wider), ...move?.(now, t) } }
    },
  }
}

export const AGENTS = {
  slate: { text: 'ig_sxoo', color: '#cfe6f7', weapon: 0, place: [52, -37, 55] },
  wren: { text: 'kido', color: '#f2b134', weapon: 4, place: [138, -88, 30] },
  nyra: { text: 'atomic', color: '#b7a0ff', weapon: 5, place: [74, 68, 75] },
  kite: { text: 'aksh', color: '#ff7d66', weapon: 3, place: [-42, -64, 40] },
  lynx: { text: 'lynx', color: '#ff6f9f', weapon: 2, place: [158, 48, 112] },
  koda: { text: 'monkey', color: '#a8dd8b', weapon: 1, place: [-146, 68, 25] },
  volt: { text: 'abhi', color: '#3fd0e0', weapon: 3, place: [42, -160, 60] },
  dune: { text: 'xalxo', color: '#f0b768', weapon: 0, place: [-14, 116, 45] },
}

/** A word that stands in the world, exactly as wide as asked. */
function word(text, { wide, position, yaw, color, glow = 1.1 }) {
  const canvas = document.createElement('canvas'), x = canvas.getContext('2d'), bold = 34, font = `700px 'Dune Rise'`
  x.font = font
  const box = x.measureText(text), pad = 20 + bold / 2
  const [w, h] = [box.actualBoundingBoxLeft + box.actualBoundingBoxRight, box.actualBoundingBoxAscent + box.actualBoundingBoxDescent]
  canvas.width = w + pad * 2
  canvas.height = h + pad * 2
  x.font = font
  x.fillStyle = x.strokeStyle = '#fff'
  x.lineWidth = bold
  x.lineJoin = 'round'
  x.strokeText(text, pad + box.actualBoundingBoxLeft, pad + box.actualBoundingBoxAscent)
  x.fillText(text, pad + box.actualBoundingBoxLeft, pad + box.actualBoundingBoxAscent)
  const map = new THREE.CanvasTexture(canvas)
  map.anisotropy = 16
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.02, fog: false })
  material.color.set(color).multiplyScalar(glow)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, (wide * canvas.height) / canvas.width), material)
  mesh.position.copy(position)
  mesh.rotation.y = yaw
  mesh.renderOrder = 3
  parts.scene.add(mesh)
  return mesh
}

/** Somebody, from the knees up, in front of their own name. */
const portrait = (skin, i) => ({
  seconds: 1, samples: 48, preroll: 0.6,
  setup() {
    film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
    const { weapon, place: [x, z, deg] } = AGENTS[skin]
    this.yaw = rad(deg)
    this.way = i % 2 ? 1 : -1
    match({ neutral: true, cast: [{ at: [x, z], skin, weapon, yaw: this.yaw + Math.PI + this.way * 0.55, brain: () => ({ pitch: -0.22 }) }] })
    film.gaze[1] = { pitch: 0.03, yaw: this.way * -0.5 }
  },
  frame() {
    const { text } = AGENTS[skin], { yaw } = this
    const { x, y, z } = seen(1)
    const [far, behind, fov] = [2.75, 1.3, 48]
    const facing = V(Math.sin(yaw), 0, Math.cos(yaw))
    if (!this.word) {
      const across = 2 * (far + behind) * Math.tan(rad(fov / 2)) * (9 / 16)
      this.word = word(text, { wide: across * 0.88, position: V(x, y + 0.68, z).addScaledVector(facing, -behind), yaw, color: '#ffae00', glow: 1.35 })
    }
    film.view = () => ({ position: V(x, y - 0.5, z).addScaledVector(facing, far), target: V(x, y - 0.32, z), fov, aperture: 0.022 })
  },
  end() { parts.scene.remove(this.word) },
})

/** Everybody, in three rows, with room for the name above them. */
const crew = {
  seconds: 10 * B, samples: 5, preroll: 0.8,
  setup() {
    film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
    const [x, z] = (this.at = [101.4, 40])
    const rows = [['slate', -0.62, 0], ['nyra', 0.62, 0], ['lynx', -1.35, -1.3], ['volt', 0, -1.2], ['wren', 1.35, -1.3], ['koda', -2.05, -2.7], ['dune', -0.68, -2.6], ['kite', 0.72, -2.6]]
    match({ neutral: true, cast: rows.map(([skin, across, back]) => ({ at: [x + across, z + back], skin, weapon: AGENTS[skin].weapon, yaw: Math.PI - across * 0.06 + (across < 0 ? -0.35 : 0.35), brain: () => ({ pitch: -0.3 }) })) })
    rows.forEach(([, across], i) => (film.gaze[i + 1] = { pitch: 0.08, yaw: across < 0 ? 0.32 : -0.32 }))
  },
  frame(t) { const [x, z] = this.at; film.view = () => { const { y } = seen(1); return { position: V(x + mix(-0.35, 0.35, t / 4.3), y + 0.35, z + mix(6.6, 5.7, ease.out(t / 4.3))), target: V(x, y + 0.55, z), fov: 56 } } },
}

export const shots = {
  crew,
  skydive: tall('skydive', 1.25), chutes: tall('chutes', 1.25), stare: tall('stare', 1.15),
  repeater: tall('repeater', 1, null, { seconds: 4 * B + 0.35 }), rail: tall('rail'), scatter: tall('scatter'), knife: tall('knife'),
  tide: tall('tide', 1.2),
  bubble: tall('bubble', 1.05, () => { const { x, y, z } = seen(2); return { position: V(x + 0.75, y - 0.35, z + 3.0), target: V(x + 0.35, y - 0.75, z - 5) } }),
  arc: tall('arc', 1.1, () => { const { x, y, z } = seen(2); return { position: V(x - 3.0, y - 0.2, z + 1.1), target: V(x + 5, y - 0.9, z - 0.35) } }),
  gloo: tall('gloo', 1.2, ({ target }) => ({ target: target.clone().add(V(-1.6, 0, 0)) })),
  // In the middle, not to one side; the name goes above
  agents: { ...wide.agents, frame(t) {
    const i = Math.min(7, Math.floor(t / B + 1e-6)), u = t / B - i, { yaw } = this.place[i], way = i % 2 ? 1 : -1
    film.view = () => {
      const { x, y, z } = seen(i + 1), turn = yaw + way * mix(0.16, 0.02, ease.out(u)), far = mix(3.0, 2.6, ease.out(u))
      return { position: V(x + Math.sin(turn) * far, y - 0.42, z + Math.cos(turn) * far), target: V(x, y - 0.05, z), fov: 52, aperture: 0.04, roll: 0 }
    }
  } },
  duel: tall('duel', 1, () => { const { x, y, z } = seen(2); return { position: V(x + 0.95, y + 0.05, z - 2.3), target: V(x - 0.25, y - 0.55, z + 7), fov: 62 } }),
  pairs: tall('pairs', 1.05, ({ position }) => ({ position: position.clone().add(V(-0.7, 0, 2.2)) })),
  squad: tall('squad', 1.05, ({ position, target }) => ({ position: position.clone().add(V(-0.6, 0.25, 5.4)), target: target.clone().add(V(0, 0.2, 0)) })), twenty: tall('twenty', 1.25),
  zip: tall('zip', 1.2, null, { seconds: 5 * B + 0.35 }), zone: tall('zone', 1.2), final: tall('final', 1.3), title: tall('title', 1.35), end: tall('end', 1.35),
  ...Object.fromEntries(SKIN_IDS.map((skin, i) => [`portrait-${skin}`, portrait(skin, i)])),
}
