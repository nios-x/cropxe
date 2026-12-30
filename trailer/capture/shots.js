// What is filmed. Times are in seconds from the start of a shot; B is one beat of the music.
import * as D from './director.js'
const { V, THREE, BUTTON, MELEE, film, match, me, mix, smooth, clamp, ease, path, wobble, aimAt, seen, floorAt, walkTo, game, parts, SKIN_IDS, wrap } = D

export const B = 60 / 140
const TAIL = 0.35 // more than is needed, for the transitions
const { fire, aim, forward, back, left, right, jump, wall, use, crouch } = BUTTON
const rad = (degrees) => (degrees * Math.PI) / 180
const SUN = V(0.55, 0.62, 0.42).normalize()

/** A camera that follows a path of [time, x, y, z, target x, y, z, fov]. */
const fly = (rows, extra = {}) => {
  const at = path(rows)
  return (t) => {
    const [x, y, z, tx, ty, tz, fov] = at(t)
    film.view = () => ({ position: V(x, y, z), target: V(tx, ty, tz), fov, roll: 0, aperture: 0, ...extra })
  }
}
/** Presses a button again and again, which guns that aren't automatic need. */
const tapping = (time, every = 0.12) => (time % every < every / 2 ? fire : 0)
const at = (player, id) => aimAt(player.eye, { x: film.room.players[id].eye.x, y: film.room.players[id].eye.y - 0.5, z: film.room.players[id].eye.z })
/** Runs from place to place, one after the other. */
const route = (points, look) => {
  let next = 0
  return (player) => {
    while (next < points.length - 1 && Math.hypot(points[next][0] - player.eye.x, points[next][1] - player.eye.z) < 1) next++
    const yaw = look ?? aimAt(player.eye, { x: points[next][0], y: 0, z: points[next][1] }).yaw
    return { yaw, buttons: walkTo(player, ...points[next], yaw) }
  }
}
/** Your own legs: runs along places while the eyes are elsewhere. */
const legs = (points) => {
  let next = 0
  const KEY = [[forward, 'KeyW'], [back, 'KeyS'], [left, 'KeyA'], [right, 'KeyD']]
  return () => {
    while (next < points.length - 1 && Math.hypot(points[next][0] - me.eye.x, points[next][1] - me.eye.z) < 0.9) next++
    const buttons = walkTo({ eye: me.eye }, ...points[next], me.angles.yaw)
    me.keys(...KEY.filter(([bit]) => buttons & bit).map(([, key]) => key))
  }
}
const strafe = (every, phase = 0) => (time) => (Math.floor((time + phase) / every) % 2 ? left : right)

/** Letters that stand in the world. */
export function sign(text, { size, position, yaw = 0, color = '#ffffff', glow = 1.5, font = 'Dune Rise' }) {
  const canvas = document.createElement('canvas')
  canvas.width = 4096
  canvas.height = 1024
  const x = canvas.getContext('2d')
  x.font = `880px '${font}'`
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  const wide = x.measureText(text).width
  x.font = `${Math.min(880, (880 * 3900) / wide)}px '${font}'`
  x.fillStyle = x.strokeStyle = '#ffffff'
  x.lineWidth = 12
  x.strokeText(text, 2048, 512)
  x.fillText(text, 2048, 512)
  const map = new THREE.CanvasTexture(canvas)
  map.anisotropy = 16
  map.generateMipmaps = true
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, alphaTest: 0.02, fog: false })
  material.color.set(color).multiplyScalar(glow)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size / 4), material)
  mesh.position.set(...position)
  mesh.rotation.y = yaw
  mesh.renderOrder = 3
  parts.scene.add(mesh)
  return mesh
}

const divers = (count, make) => Array.from({ length: count }, (_, i) => ({ skin: SKIN_IDS[i % 8], weapon: MELEE, drop: true, ...make(i) }))

export const shots = {
  // ---- One island
  ocean: {
    seconds: 8 * B + TAIL, samples: 6,
    setup() {
      match({ cast: [] })
      this.camera = fly([[0, -470, 2.4, -262, -120, 16, -20, 62], [1.9, -285, 2.6, -128, -120, 15, -18, 62], [3, -196, 9, -66, -80, 10, -8, 66], [3.9, -160, 25, -38, 0, 0, 10, 70]])
    },
    frame(t) { this.camera(t) },
  },

  // ---- Twenty drop in
  skydive: {
    seconds: 8 * B + TAIL, samples: 6, preroll: 0.9, speed: 0.62,
    setup() {
      film.view = () => ({ position: V(0, 200, 0), target: V(0, 100, 0), fov: 60 })
      // A cone of people: the further down, the wider
      match({ mode: 'battleground', neutral: true, cast: divers(19, (i) => {
        const down = i === 0 ? 0 : 1.5 + i * 1.05
        const [r, a] = i === 0 ? [0, 0] : [1.6 + down * 0.42 + (i % 3) * 1.3, i * 2.39996]
        return { at: [-22 + Math.cos(a) * r, 240 - down, 22 + Math.sin(a) * r], yaw: rad(-20 + ((i * 53) % 90) - 45), brain: () => ({ buttons: i % 4 === 1 ? forward : 0 }) }
      }) })
      this.from = path([[0, 2.4, -1.3, 1.9, 0, 0.3, 0, 60], [1.2, 2.9, 0.7, 1.6, 0.2, -0.8, 0, 64], [2.3, 2.2, 5.0, 2.0, -0.4, -5, -1, 72], [3.8, 0.4, 7.5, 3.0, -0.8, -12, -2, 78]])
    },
    frame(t) {
      const [x, y, z, tx, ty, tz, fov] = this.from(t)
      film.view = () => { const hero = seen(1); return { position: V(hero.x + x, hero.y - 1 + y, hero.z + z), target: V(hero.x + tx, hero.y - 1 + ty, hero.z + tz), fov, roll: wobble(t * 0.8) * 0.03 } }
    },
  },
  chutes: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 0.5,
    setup() {
      const [cx, cy, cz] = (this.at = [-26, 34, -22])
      film.view = () => ({ position: V(cx, cy, cz), target: V(0, 40, 0), fov: 60 })
      const side = V(SUN.z, 0, -SUN.x).normalize()
      const ahead = V(SUN.x, 0, SUN.z).normalize()
      const spot = [[9, -1.6, 6, 0], [16, 5.5, 11, 1], [15, -8.5, 13, 2], [25, 2, 17, 3], [30, -14, 17, 1.5], [33, 14, 20, 2.5], [42, -5, 26, 0.5], [46, 9, 28, 3.4], [24, 13, 10, 0.2], [52, -22, 24, 2.2], [55, 25, 30, 1.2]]
      match({ mode: 'battleground', neutral: true, cast: divers(spot.length, (i) => {
        const [far, across, up, beat] = spot[i]
        const open = beat * B + 0.42
        const place = V(cx, cy, cz).addScaledVector(ahead, far).addScaledVector(side, across)
        return { at: [place.x, cy + up + 26 * open - 4, place.z], yaw: Math.atan2(ahead.x, ahead.z) + 0.5 - across * 0.04, brain: (_, time) => ({ buttons: time > open ? jump : 0 }) }
      }) })
    },
    frame(t) {
      const [cx, cy, cz] = this.at
      film.view = () => ({ position: V(cx, cy - t * 1.5, cz), target: V(cx + SUN.x * 20, cy + 9.5 - t * 4.5, cz + SUN.z * 20), fov: 64 - t * 3, roll: 0.02 })
    },
  },

  // ---- One walks out
  pickup: {
    seconds: 4 * B + TAIL, samples: 5, hud: true, preroll: 0.6,
    // The long hint is too much to read in a film
    css: '[role=status] p.mt-2{display:none!important}',
    setup() {
      film.view = null
      const [x, z, yaw] = [80, -40, rad(-120)]
      const ahead = (f, s = 0) => [x - Math.sin(yaw) * f + Math.cos(yaw) * s, z - Math.cos(yaw) * f - Math.sin(yaw) * s]
      const room = match({ mode: 'battleground', loot: true, me: true, zone: { start: 24, end: 60 }, cast: [{ at: ahead(-4.6), yaw, skin: 'slate' }] })
      room.players[0].guns = 0
      const [gx, gz] = ahead(3.6)
      const [ax, az] = ahead(9, 2.4)
      room.addLoot([{ kind: 0, x: gx, y: floorAt(gx, gz), z: gz }, { kind: 6, x: ax, y: floorAt(ax, az), z: az }])
      this.gun = V(gx, floorAt(gx, gz) + 0.6, gz)
      this.yaw = yaw
      this.legs = legs([ahead(3.8), ahead(14)])
    },
    begin() { game.set({ alive: 20 }) },
    frame(t, dt) {
      if (t > 0) this.legs()
      game.set({ alive: 20 })
      const got = game.get().guns > 0
      const { yaw, pitch } = got ? { yaw: this.yaw + 0.1, pitch: 0.02 } : aimAt(me.eye, this.gun)
      me.turn(yaw, Math.max(pitch, -0.5), dt, got ? 9 : 6)
    },
  },
  stare: {
    seconds: 4 * B + TAIL, samples: 20, shutter: 0.5,
    setup() {
      film.view = () => ({ position: V(60, 4, -40), target: V(54, 2, -48), fov: 30 })
      const yaw = (this.yaw = rad(-127 - 38))
      match({ neutral: true, cast: [{ at: [54, -48], skin: 'slate', weapon: 0, yaw, brain: (_, time) => ({ yaw, pitch: mix(-0.62, -0.02, smooth((time - 1.1) / 0.7)) }) }] })
    },
    frame(t) {
      const near = mix(2.7, 1.8, ease.out(t / (4 * B)))
      film.gaze = { 1: { pitch: mix(-0.4, 0.02, smooth((t - 0.1) / 0.45)), yaw: 0.5 } }
      const turn = rad(44) + t * 0.05
      film.view = () => { const hero = seen(1); return { position: V(hero.x + Math.sin(turn) * near, hero.y - 0.3, hero.z + Math.cos(turn) * near), target: V(hero.x, hero.y - 0.12, hero.z), fov: 34, aperture: 0.05 } }
    },
  },

  // ---- The name
  title: {
    seconds: 5 * B + TAIL, samples: 6,
    setup() {
      film.view = () => ({ position: V(0, 40, -150), target: V(0, 20, 0), fov: 60 })
      match({ cast: [] })
      this.sign = sign('CRoPXe', { size: 300, position: [0, 38, 20], yaw: Math.PI, color: '#ffae00', glow: 1.25 })
      this.camera = fly([[0, 6, 7, -40, 0, 40, 20, 92], [0.3, 4, 15, -84, 0, 34, 20, 78], [1.2, 0, 21, -108, 0, 31, 20, 70], [2.6, -8, 26, -124, 0, 30, 20, 66]])
      this.next = 0
    },
    frame(t) {
      this.camera(t)
      if (t >= this.next * B && this.next < 5) {
        const spots = [[0, -30], [-42, 17], [40, -20], [12, 30], [-30, -60]]
        const [x, z] = spots[this.next]
        parts.fx.pulse({ point: V(x, floorAt(x, z), z), normal: V(0, 1, 0) }, new THREE.Color(['#ffd23d', '#ff4a3d', '#38b6ff', '#1fe3e0', '#ff7a1a'][this.next]))
        this.next++
      }
    },
    end() { parts.scene.remove(this.sign) },
  },

  // ---- Six guns
  repeater: {
    seconds: 8 * B + TAIL, samples: 5, hud: true, preroll: 0.6,
    setup() {
      film.view = null
      const [x, z, yaw] = [146, -86, rad(90)]
      const p = (f, s = 0) => [x - f, z - s]
      const foe = (every, phase, from = 0) => (player, time) => ({ ...at(player, 0), yaw: at(player, 0).yaw + 0.05, buttons: strafe(every, phase)(time) | (time > from && time % 1.1 < 0.16 ? fire : 0) })
      match({ me: true, scores: [2, 2], zone: { start: 21, end: 50 }, cast: [
        { at: p(0), yaw, skin: 'slate', weapon: 0, health: 88 },
        { at: p(12, 2.5), yaw: -yaw, skin: 'lynx', weapon: 0, health: 44, brain: foe(0.34, 0, 0.7) },
        { at: p(2, -30), yaw, skin: 'kite', weapon: 3 },
        { at: p(15, -3.5), yaw: -yaw, skin: 'nyra', weapon: 0, health: 52, brain: foe(0.4, 0.1, 1.5) },
        { at: p(6, -30), yaw, skin: 'volt', weapon: 3 },
        { at: p(18, 2), yaw: -yaw, skin: 'dune', weapon: 0, health: 46, brain: foe(0.36, 0.2, 2.4) },
      ] })
      this.legs = legs([p(3, 1.6), p(5, 3), p(9, 0), p(12, -1)])
      this.foes = [1, 3, 5]
    },
    frame(t, dt) {
      if (t > 0) this.legs()
      const target = this.foes.find((id) => film.room.players[id].alive)
      if (target === undefined) return me.fire(false)
      const off = me.track(target, dt, 20, -0.45, 110)
      me.fire(t > 0.3 && off < 0.12)
    },
  },
  rail: {
    css: 'p[role=status]{display:none!important}',
    seconds: 8 * B + TAIL, samples: 5, hud: true, preroll: 0.6,
    speed: (t) => (t < 4 * B + 0.02 ? 1 : t < 4 * B + 0.9 ? 0.16 : mix(0.16, 1, smooth((t - 4 * B - 0.9) / 0.35))),
    setup() {
      film.view = null
      const yaw = Math.atan2(43.2 - 24, 54 - 10)
      match({ me: true, scores: [2, 2], zone: { start: 19, end: 50 }, cast: [
        { at: [43.2, floorAt(43.2, 54), 54], yaw: yaw - 0.25, skin: 'slate', weapon: 1 },
        { at: [35, 13], skin: 'dune', weapon: 0, health: 100, brain: route([[28, 11], [19, 9], [10, 8]]) },
        { at: [80, 70], skin: 'kite', weapon: 3 },
      ] })
    },
    frame(t, dt) {
      me.aim(t > 2 * B - 0.25 && t < 6.2 * B)
      if (film.room.players[1].alive) me.track(1, dt, t < 2 * B ? 7 : 22, 0.02)
      me.fire(t >= 4 * B - 0.03 && t < 4 * B + 0.1)
    },
  },
  scatter: {
    seconds: 4 * B + TAIL, samples: 5, hud: true, preroll: 0.6,
    setup() {
      film.view = null
      const [x, z, yaw] = [-14, 118, rad(90)]
      const p = (f, s = 0) => [x - f, z - s]
      const rush = (player) => ({ ...at(player, 0), buttons: walkTo(player, x - 2, z, at(player, 0).yaw, 2.5) })
      match({ me: true, scores: [2, 2], zone: { start: 16, end: 50 }, cast: [
        { at: p(-3), yaw, skin: 'slate', weapon: 2, health: 71 },
        { at: p(6.8, 1.2), yaw: -yaw, skin: 'wren', weapon: 2, health: 42, brain: rush },
        { at: [60, 60], skin: 'kite', weapon: 3 },
        { at: p(12, -2.6), yaw: -yaw, skin: 'lynx', weapon: 2, health: 60, brain: rush },
      ] })
      this.legs = legs([p(2.5, 0.4), p(5, -0.5)])
      this.last = 0
    },
    frame(t, dt) {
      if (t > 0) this.legs()
      const target = film.room.players[1].alive ? 1 : 3
      me.track(target, dt, 20, -0.35, 95)
      const beat = Math.floor((t + B + 0.02) / (2 * B)) // on the second beat and the fourth
      const go = t > 0.05 && beat !== this.last && t < 4 * B
      me.fire(go || (t + B) % (2 * B) < 0.08)
      if (go) this.last = beat
    },
  },
  bubble: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 0.5,
    setup() {
      film.view = () => ({ position: V(60, 2, -40), target: V(50, 2, -50), fov: 60 })
      const [x, z] = [52, -37]
      const dodge = (every, phase) => (player, time) => ({ ...at(player, 2), buttons: strafe(every, phase)(time) })
      match({ cast: [
        { at: [x - 1.4, z - 10.5], skin: 'koda', weapon: 0, health: 38, yaw: Math.PI, brain: dodge(0.35, 0) },
        { at: [x, z], skin: 'wren', weapon: 4, yaw: 0, brain: (player, time) => { const aim = at(player, film.room.players[1].alive ? 1 : 3); return { yaw: aim.yaw, pitch: aim.pitch + 0.06, buttons: (time > 0.35 ? fire : 0) } } },
        { at: [x + 2.2, z - 11.5], skin: 'lynx', weapon: 2, health: 38, yaw: Math.PI, brain: dodge(0.4, 0.2) },
      ] })
    },
    frame(t) {
      film.view = () => { const hero = seen(2); return { position: V(hero.x + 1.4, hero.y - 0.8, hero.z + mix(2.3, 1.9, t / 2)), target: V(hero.x + 0.7, hero.y - 0.45, hero.z - 5), fov: mix(66, 58, t / 2) } }
    },
  },
  arc: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 0.7,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = [60, 90]
      match({ cast: [
        { at: [x + 11, z + 1.4], skin: 'dune', weapon: 0, health: 62, yaw: rad(90), brain: (player) => ({ ...at(player, 2), buttons: left }) },
        { at: [x, z], skin: 'nyra', weapon: 5, yaw: rad(-90), brain: (player, time) => ({ ...at(player, film.room.players[1].alive ? 1 : 3), buttons: (time > 0.62 ? fire : 0) }) },
        { at: [x + 12, z - 3.4], skin: 'lynx', weapon: 0, health: 26, yaw: rad(90), brain: (player, time) => ({ ...at(player, 2), buttons: strafe(0.6)(time) }) },
      ] })
      this.from = path([[0, -1.6, 0.2, 2.6, 5, -0.5, 0.4, 66], [2.2, -1.3, -0.35, 3.0, 5.4, -0.55, -0.6, 58]])
    },
    frame(t) {
      const [x, y, z, tx, ty, tz, fov] = this.from(t)
      film.view = () => { const hero = seen(2); return { position: V(hero.x + x, hero.y + y, hero.z + z), target: V(hero.x + tx, hero.y + ty, hero.z + tz), fov } }
    },
  },
  tide: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 0.7,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      match({ cast: [
        { at: [41.5, -59], skin: 'volt', weapon: 3, yaw: rad(180), brain: (player, time) => ({ yaw: rad(180) + 0.32, pitch: 0.0, buttons: walkTo(player, 44, -26, rad(180) + 0.32) | (time > 0.4 ? fire : 0) | (time > 1.35 && time < 1.42 ? jump : 0) }) },
      ] })
    },
    frame(t) {
      film.view = () => { const hero = seen(1); return { position: V(hero.x + mix(3.4, 2.6, t / 2), hero.y - 0.75 + t * 0.12, hero.z + mix(4.3, 3.1, t / 2)), target: V(hero.x - 0.4, hero.y - 0.55, hero.z + 0.5), fov: 60, roll: -0.03 } }
    },
  },
  gloo: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 0.8,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = [4, 58]
      const shoot = (player, time) => ({ yaw: at(player, 1).yaw + Math.sin(time * 23) * 0.035, pitch: at(player, 1).pitch + Math.sin(time * 31) * 0.02, buttons: (time > 0.55 ? fire : 0) | strafe(0.8)(time) })
      match({ cast: [
        { at: [x, z], skin: 'koda', weapon: 3, yaw: rad(20), walls: 3, brain: (player, time) => ({ yaw: rad(20), pitch: 0.02, buttons: (time > 0.8 && time < 0.86 ? wall : 0) | (time > 1.0 ? crouch : 0) }) },
        { at: [x - 5, z - 14], skin: 'lynx', weapon: 0, yaw: rad(200), brain: shoot },
        { at: [x + 60, z], skin: 'kite', weapon: 0 },
        { at: [x - 9, z - 12], skin: 'dune', weapon: 0, yaw: rad(200), brain: (player, time) => ({ ...shoot(player, time), buttons: time > 1.5 ? fire : left }) },
      ] })
      this.camera = fly([[0, x + 3.6, 1.75, z + 2.2, x - 2.6, 2.1, z - 6, 62], [2.2, x + 2.4, 2.0, z + 3.4, x - 2.2, 1.9, z - 6, 58]])
    },
    frame(t) { this.camera(t) },
  },

  // ---- Eight agents, a beat each
  agents: {
    seconds: 8 * B + 0.2, samples: 20, preroll: 0.5,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      // x, z, and the direction the camera looks in: away from the sun, so that it is on their faces
      const place = [[52, -37, 55], [138, -88, 30], [74, 68, 75], [-42, -64, 40], [158, 48, 70], [-146, 68, 25], [42, -160, 60], [-14, 116, 45]]
      this.place = place.map(([x, z, deg]) => ({ x, z, yaw: rad(deg) }))
      match({ mode: 'battleground', neutral: true, cast: this.place.map(({ x, z, yaw }, i) => ({ at: [x, z], skin: SKIN_IDS[i], weapon: [0, 4, 5, 3, 2, 1, 3, 0][i], yaw: yaw + Math.PI + (i % 2 ? 0.5 : -0.5), brain: () => ({ pitch: -0.5 }) })) })
      this.place.forEach((_, i) => (film.gaze[i + 1] = { pitch: 0.03, yaw: i % 2 ? -0.42 : 0.42 }))
    },
    frame(t) {
      const i = clamp(Math.floor(t / B + 1e-6), 0, 7)
      const u = t / B - i
      const { yaw } = this.place[i]
      const way = i % 2 ? 1 : -1
      film.view = () => {
        const { x, y, z } = seen(i + 1)
        const turn = yaw + way * mix(0.16, 0.02, ease.out(u))
        const far = mix(2.75, 2.45, ease.out(u))
        const side = V(Math.cos(turn), 0, -Math.sin(turn)).multiplyScalar(way * 0.62)
        return { position: V(x + Math.sin(turn) * far, y - 0.42, z + Math.cos(turn) * far).add(side), target: V(x, y - 0.3, z).add(side), fov: 44, aperture: 0.05, roll: 0 }
      }
    },
  },

  // ---- Four ways to play, two beats each
  duel: {
    seconds: 2 * B + TAIL, samples: 8, preroll: 0.6,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = (this.at = [138, -88])
      match({ cast: [{ at: [x, z + 4.6], skin: 'lynx', weapon: 2, yaw: 0, brain: (_, t) => ({ pitch: 0, buttons: t > 0.3 + B ? forward : 0 }) }, { at: [x, z - 4.6], skin: 'slate', weapon: 0, yaw: Math.PI, brain: (_, t) => ({ pitch: 0, buttons: t > 0.3 + B ? forward : 0 }) }] })
    },
    frame(t) { const [x, z] = this.at; film.view = () => ({ position: V(x - 8 + t * 0.8, floorAt(x, z) + 0.8, z - 0.9 + t * 0.9), target: V(x, floorAt(x, z) + 1.35, z), fov: 50 }) },
  },
  pairs: {
    seconds: 2 * B + TAIL, samples: 8, preroll: 0.8,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      match({ neutral: true, cast: [{ at: [-147, 54], skin: 'slate', weapon: 0, brain: route([[-147, 96]]) }, { at: [-144.6, 53], skin: 'kite', weapon: 3, brain: route([[-144.6, 96]]) }].flatMap((actor, i) => (i ? [{ at: [150, 0], skin: 'dune' }, actor] : [actor])) })
    },
    frame(t) { film.view = () => { const [a, b] = [seen(1), seen(3)]; return { position: V((a.x + b.x) / 2 + 0.8, a.y - 1.1, a.z + 3.9), target: V((a.x + b.x) / 2, a.y - 0.45, a.z), fov: 56 } } },
  },
  squad: {
    seconds: 2 * B + TAIL, samples: 8, preroll: 0.8,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = (this.at = [52, -30])
      const line = ['nyra', 'slate', 'wren', 'volt', 'dune', 'kite', 'koda', 'lynx']
      match({ neutral: true, cast: line.map((skin, i) => ({ at: i % 2 ? [x + ((i >> 1) - 1.5) * 1.9, z - (i === 3 || i === 5 ? 0 : 1.1)] : [150, i * 3], skin, weapon: [0, 0, 1, 4, 2, 3, 4, 2][i], yaw: Math.PI, brain: () => ({ pitch: -0.25, buttons: i % 2 ? forward : 0 }) })) })
    },
    frame(t) { film.view = () => { const [a, b] = [seen(4), seen(6)]; return { position: V((a.x + b.x) / 2 + 0.6, a.y - 1.2, a.z + 5.0 - t * 0.5), target: V((a.x + b.x) / 2, a.y - 0.4, a.z), fov: 58 } } },
  },
  twenty: {
    seconds: 2 * B + TAIL, samples: 6, preroll: 1.4,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      match({ mode: 'battleground', neutral: true, cast: divers(19, (i) => {
        const [r, a] = [4 + i * 2.7, i * 2.39996]
        return { at: [Math.cos(a) * r, 62 + ((i * 13) % 25), -10 + Math.sin(a) * r], yaw: i, brain: () => ({ buttons: jump | forward }) }
      }) })
    },
    frame(t) { film.view = () => ({ position: V(-62 + t * 5, 64, -58 + t * 4), target: V(6, 42, 4), fov: 62 }) },
  },

  // ---- Faster
  zip: {
    seconds: 8 * B + TAIL, samples: 6, preroll: 0.75,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const shootAt = (id) => (player, time) => ({ ...at(player, id), buttons: strafe(0.7, id)(time) | (time % 0.8 < 0.45 ? fire : 0) })
      match({ cast: [
        { at: [45.3, floorAt(45.3, 52.8), 52.8], skin: 'kite', weapon: 3, yaw: rad(15), brain: (player, time) => ({ yaw: rad(15), pitch: -0.15, buttons: time > 0.2 && time < 0.3 ? use : 0 }) },
        { at: [38, 4], skin: 'dune', weapon: 0, brain: shootAt(3) },
        { at: [24, 14], skin: 'slate', weapon: 0, brain: shootAt(2), health: 9999 },
        { at: [44, 14], skin: 'lynx', weapon: 5, brain: shootAt(3) },
        { at: [20, 24], skin: 'nyra', weapon: 4, brain: shootAt(4), health: 9999 },
      ] })
      this.from = path([[0, 1.5, 1.0, 4.4, 0, -0.2, -3, 74], [1.3, 3.4, 0.4, 1.0, 0, -0.5, -0.8, 68], [2.4, 2.2, -0.9, -4.2, 0, -0.3, 0, 66], [3.9, -1.6, -1.3, -5.2, 0, -0.3, 0, 66]])
    },
    frame(t) {
      const [x, y, z, tx, ty, tz, fov] = this.from(t)
      film.view = () => { const hero = seen(1); return { position: V(hero.x + x, hero.y + y, hero.z + z), target: V(hero.x + tx, hero.y + ty, hero.z + tz), fov, roll: wobble(t) * 0.05 } }
    },
  },
  knife: {
    seconds: 4 * B + TAIL, samples: 5, hud: true, preroll: 0.6,
    setup() {
      film.view = null
      const [x, z] = [22, 10]
      match({ me: true, scores: [2, 2], zone: { start: 9, end: 40 }, cast: [
        { at: [x + 2.6, z + 0.5], yaw: rad(90), skin: 'slate', weapon: 0, health: 34 },
        { at: [x - 4.6, z - 0.4], yaw: rad(84), skin: 'lynx', weapon: 1, health: 80, brain: () => ({ yaw: rad(84), pitch: 0 }) },
      ] })
      this.legs = legs([[x - 3.25, z - 0.3]])
      this.done = false
    },
    frame(t, dt) {
      if (t > 0 && t < 3.4 * B) this.legs()
      else me.keys()
      if (film.room.players[1].alive) me.track(1, dt, 12, -0.3)
      if (t > 1.2 * B && !this.done) { this.done = true; D.controls.quickSlash() }
    },
  },
  zone: {
    seconds: 4 * B + TAIL, samples: 6, preroll: 1.2,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = [-52, -65]
      match({ mode: 'battleground', neutral: true, zone: { fromX: 10, fromZ: -62, fromRadius: 72, toX: 10, toZ: -62, toRadius: 12, start: 0, end: 8.4 }, cast: [
        { at: [x, z], skin: 'dune', weapon: 0, brain: route([[-20, z + 1]]) },
        { at: [x - 3.2, z + 2.6], skin: 'kite', weapon: 3, brain: route([[-20, z + 3]]) },
        { at: [x - 5, z - 2.2], skin: 'nyra', weapon: 2, brain: route([[-20, z - 2]]) },
      ] })
    },
    frame(t) { film.view = () => { const hero = seen(1); return { position: V(hero.x + 4.0 + t * 0.3, hero.y - 1.05, hero.z + 0.9), target: V(hero.x - 2, hero.y + 0.4 + t * 0.2, hero.z + 0.1), fov: 70, roll: wobble(t * 2) * 0.02 } } },
  },

  // ---- The last two
  final: {
    seconds: 8 * B + TAIL, samples: 10, preroll: 0.55,
    speed: (t) => (t < 1.0 * B ? 1 : t < 1.35 * B ? mix(1, 0.1, smooth((t / B - 1) / 0.35)) : t < 6.6 * B ? 0.1 : mix(0.1, 1, smooth((t / B - 6.6) / 0.4))),
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const [x, z] = (this.at = [156, 48])
      match({ cast: [
        { at: [x + 8.4, z + 1.2], skin: 'lynx', weapon: 2, yaw: rad(90), health: 74, brain: (player, time) => ({ ...at(player, 2), yaw: at(player, 2).yaw + 0.1, buttons: forward | (time > 0.74 && time < 0.8 ? jump : 0) | (time > 0.98 ? tapping(time) : 0) }) },
        { at: [x - 8.4, z], skin: 'slate', weapon: 0, yaw: rad(-90), health: 9999, brain: (player, time) => ({ ...at(player, 1), buttons: forward | (time > 0.78 && time < 0.85 ? jump : 0) | (time > 0.62 ? fire : 0) }) },
      ] })
    },
    frame(t) {
      const turn = mix(rad(60), rad(-128), smooth((t / B - 0.6) / 6.6))
      film.view = () => {
        const [a, b] = [seen(2), film.room.players[1].alive ? seen(1) : this.b]
        this.b = { x: b.x, y: b.y, z: b.z }
        const middle = V((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.55, (a.z + b.z) / 2)
        const far = mix(9.5, 5.4, smooth(t / (3 * B)))
        return { position: V(middle.x + Math.sin(turn) * far, middle.y - 0.5 + smooth(t / 4) * 0.5, middle.z + Math.cos(turn) * far), target: middle, fov: 56, roll: Math.sin(turn) * 0.05 }
      }
    },
  },

  // ---- Everybody, under the name
  end: {
    seconds: 16 * B + 0.4, samples: 4, preroll: 0.8,
    setup() {
      film.view = () => ({ position: V(20, 2, 10), target: V(10, 2, 10), fov: 60 })
      const order = ['koda', 'nyra', 'volt', 'slate', 'wren', 'lynx', 'dune', 'kite']
      const [x, z] = (this.at = [101.4, 40])
      match({ mode: 'battleground', neutral: true, cast: order.map((skin, i) => {
        const across = (i - 3.5) * 1.12
        return { at: [x + across, z + Math.abs(i - 3.5) * -0.35], skin, weapon: [1, 5, 3, 0, 4, 2, 0, 3][i], yaw: Math.PI - across * 0.05 + (i < 4 ? -0.3 : 0.3), brain: () => ({ pitch: -0.45 }) }
      }) })
      order.forEach((_, i) => (film.gaze[i + 1] = { pitch: 0.04, yaw: i < 4 ? 0.28 : -0.28 }))
    },
    frame(t) { const [x, z] = this.at; film.view = () => { const { y } = seen(4); return { position: V(x + mix(-0.5, 0.5, t / 7), y - 1.15, z + mix(11.5, 9.8, ease.out(t / 7))), target: V(x, y + 1.35, z), fov: 50 } } },
  },
}
