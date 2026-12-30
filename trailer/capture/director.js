// Runs inside the game, once it has loaded. Plays matches with the game's own server code, in the
// page and on the film's clock, points the camera, and hands over finished frames.
import { THREE } from '/src/shared/three.ts'
import { audio } from '/src/audio.ts'
import { agents, createAgentMaterial } from '/src/agents.ts'
import { controls } from '/src/controls.ts'
import { online } from '/src/online.ts'
import { game } from '/src/store.ts'
import { LocalPlayer } from '/src/localPlayer.ts'
import { GlooWalls } from '/src/glooWalls.ts'
import { WeaponFx } from '/src/weaponFx.ts'
import { Character } from '/src/character.ts'
import { shared } from '/src/shaders.ts'
import { stage } from '/src/stage.ts'
import { decodeInputs, decodeSnapshot } from '/src/shared/protocol.ts'
import { MODES } from '/src/shared/modes.ts'
import { BUTTON } from '/src/shared/player.ts'
import { MELEE } from '/src/shared/weapons.ts'
import { SKIN_IDS } from '/src/shared/skins.ts'

const { Room } = await import(window.GAME + '/backend/src/room.ts')
const { Nav } = await import(window.GAME + '/backend/src/nav.ts')

const TICK_MS = 1000 / 60
export { THREE, BUTTON, MELEE, MODES, SKIN_IDS, audio, controls, game, online, shared, stage, agents }
export const V = (x, y, z) => new THREE.Vector3(x, y, z)
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (t) => ((t = clamp(t)), t * t * (3 - 2 * t))
export const ease = { in: (t) => clamp(t) ** 3, out: (t) => 1 - (1 - clamp(t)) ** 3, io: smooth, outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * clamp(t))) }
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
/** From one place to another: the angles to look with. */
export const aimAt = (from, to) => ({ yaw: Math.atan2(from.x - to.x, from.z - to.z), pitch: Math.atan2(to.y - from.y, Math.hypot(to.x - from.x, to.z - from.z)) })
/** Smooth, seedless wobble between -1 and 1. */
export const wobble = (t, seed = 0) => (Math.sin(t * 1.7 + seed * 12.9) + Math.sin(t * 2.9 + seed * 4.1) * 0.6 + Math.sin(t * 5.3 + seed * 7.7) * 0.3) / 1.9

/** Goes through [time, ...values] rows on a smooth curve. */
export function path(rows) {
  return (t) => {
    let i = rows.findIndex((row) => row[0] > t)
    if (i === 0) return rows[0].slice(1)
    if (i < 0) return rows.at(-1).slice(1)
    const [p1, p2] = [rows[i - 1], rows[i]]
    const [p0, p3] = [rows[i - 2] ?? p1, rows[i + 1] ?? p2]
    const h = p2[0] - p1[0]
    const u = (t - p1[0]) / h
    return p1.slice(1).map((_, k) => {
      const j = k + 1
      const slope = (a, b) => (b[0] === a[0] ? 0 : ((b[j] - a[j]) / (b[0] - a[0])) * h)
      const [m1, m2] = [slope(p0, p2), slope(p1, p3)]
      return (2 * u ** 3 - 3 * u ** 2 + 1) * p1[j] + (u ** 3 - 2 * u ** 2 + u) * m1 + (3 * u ** 2 - 2 * u ** 3) * p2[j] + (u ** 3 - u ** 2) * m2
    })
  }
}

// ---- The parts of the game that aren't exported, picked up as they are used
export const parts = { local: null, fx: null, walls: null, camera: null, scene: null, gl: null, nav: null, world: null }
const catchOne = (type, method, name) => {
  const original = type.prototype[method]
  type.prototype[method] = function (...args) {
    parts[name] = this
    return original.apply(this, args)
  }
}
catchOne(WeaponFx, 'update', 'fx')
catchOne(GlooWalls, 'update', 'walls')
catchOne(LocalPlayer, 'startRound', 'local')
catchOne(LocalPlayer, 'startPractice', 'local')

/** `view` gives { position, target or quaternion, fov, roll, aperture } to film from there; null is through the player's own eyes. */
export const film = { view: null, shot: null, lens: [0, 0], gaze: {}, neutral: false, jitter: [0, 0], room: null, time: 0, eyes: null, hits: [], started: 0 }

/** Where somebody is on the screen right now, at eye height. */
export const seen = (id) => online.playersAt(online.viewTime).find((player) => player.id === id) ?? film.room.players[id].eye

function placeCamera() {
  const { camera } = parts
  if (!film.view) return
  // Worked out at the last moment, so that a camera that follows somebody never lags behind them
  const shot = (film.shot = { ...film.shot, ...film.view() })
  camera.position.copy(shot.position)
  if (shot.aperture && shot.target) {
    // Every sample looks past the same point from another part of the lens: real depth of field
    const away = shot.target.clone().sub(shot.position).normalize()
    const side = away.clone().cross(V(0, 1, 0)).normalize()
    const [r, a] = [Math.sqrt(film.lens[0]) * shot.aperture, film.lens[1] * Math.PI * 2]
    camera.position.addScaledVector(side, r * Math.cos(a)).addScaledVector(side.cross(away), r * Math.sin(a))
  }
  if (shot.target) {
    camera.up.set(0, 1, 0)
    camera.lookAt(shot.target)
  } else if (shot.quaternion) camera.quaternion.copy(shot.quaternion)
  if (shot.roll) camera.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), shot.roll))
  camera.updateMatrixWorld(true)
}

let plain = null

export async function prepare() {
  const { update: pose } = Character.prototype
  Character.prototype.update = function (player, ...rest) {
    this.gaze = film.gaze[player.id] ?? null
    // Without the outline of a team, as in the lobby
    if (film.neutral && !this.plain) {
      this.plain = plain ??= createAgentMaterial({ simple: false })
      for (const part of Object.values(this.parts)) part.material = plain
    }
    return pose.call(this, player, ...rest)
  }
  const fiberUrl = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /react-three_fiber|fiber\.js/.test(name)).at(-1)
  const fiber = await import(/* @vite-ignore */ fiberUrl)
  const { camera, scene, gl } = fiber._roots.get(document.querySelector('canvas')).store.getState()
  Object.assign(parts, { camera, scene, gl })

  let fov = camera.fov
  Object.defineProperty(camera, 'fov', { get: () => film.shot?.fov ?? fov, set: (value) => (fov = value) })
  const project = camera.updateProjectionMatrix
  camera.updateProjectionMatrix = function () {
    // A different part of a pixel for every sample, which smooths edges
    const { width, height } = gl.domElement
    this.view = { enabled: true, fullWidth: width, fullHeight: height, offsetX: film.jitter[0], offsetY: film.jitter[1], width, height }
    project.call(this)
  }
  const listen = audio.listen.bind(audio)
  audio.listen = (position, forward) => {
    placeCamera()
    listen(camera.position, film.shot ? camera.getWorldDirection(V()) : forward)
    audio.voices = 0 // nothing ends before the sound is rendered
  }
  controls.capture = async () => {}
  parts.world = parts.fx.world
  if (!parts.nav) parts.nav = new Nav(parts.world)
}

export const floorAt = (x, z, from = 60) => parts.world.rayIntersect(new THREE.Ray(V(x, from, z), V(0, -1, 0)))?.position.y ?? 0

/**
 * Starts a match with these people: { at: [x, z] or [x, y, z] for the feet, yaw, skin, name, weapon, brain, drop, team }.
 * The first one is you. Without `me`, you are only there to receive what happens, and nobody sees you.
 */
export function match({ mode = '4v4', cast, me: playing = false, zone = null, loot = false, neutral = false, scores }) {
  const base = MODES[mode]
  const saved = { ...base }
  const seats = playing ? cast : [{ at: [0, -20, 0] }, ...cast]
  if (base.teams > 2) base.teams = Math.max(3, seats.length)
  else base.teamSize = Math.ceil(seats.length / 2)
  const peer = {
    name: 'You', skin: seats[0].skin ?? 'slate', level: 1, rating: 0, account: null, ping: 18, jitter: 1,
    send: (message) => online.receive(structuredClone(message)),
    sendBinary: (data) => online.receiveSnapshot(decodeSnapshot(data)),
  }
  game.set({ screen: 'home', lobby: null })
  const world = parts.world
  const room = new Room(mode, [peer], world.map, parts.nav, clock.now)
  film.room = room
  // What you do goes to the server, as it would over the wire
  window.onInputs = (data) => {
    const packet = decodeInputs(ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data))
    if (packet) room.receive(peer, packet.viewTime, packet.inputs)
  }
  film.gaze = {}
  film.neutral = neutral
  film.time = 0
  film.shot = film.view ? film.shot : null
  me.look = null
  me.keys()
  controls.mouse = 0
  room.phaseEnds = room.now
  seats.forEach((actor, id) => {
    const player = room.players[id]
    if (actor.skin) player.skin = actor.skin
    if (actor.name) player.name = actor.name
    if (actor.weapon !== undefined) player.guns = loot ? 1 << actor.weapon : player.guns
  })
  // As the server says it, but with this cast
  const players = room.players.map(({ id, name, team, skin }) => ({ id, name: playing ? name : '', team, skin, bot: id > 0 }))
  online.receive({ t: 'match', you: 0, mode, players })
  if (zone) room.zone = { fromX: 0, fromZ: 0, fromRadius: 300, toX: 0, toZ: 0, toRadius: 300, damage: 0, phase: 0, ...zone, start: clock.now + (zone.start ?? 60) * 1000, end: clock.now + (zone.end ?? 90) * 1000 }
  else room.updateZone = () => {}
  const yaw = seats[0].yaw ?? 0
  online.receive({ t: 'round', round: 1, scores: scores ?? room.scores, startsAt: clock.now - 1, yaw, zone: room.zone })
  if (!loot) room.loot.clear()
  room.players.forEach((player, id) => {
    const actor = seats[id]
    if (!actor) {
      player.alive = false
      player.gone = id > 0
      return
    }
    const [x, y, z] = actor.at.length === 3 ? actor.at : [actor.at[0], floorAt(...actor.at), actor.at[1]]
    const { guns } = player
    player.respawn(V(x, y + 2.02, z), actor.yaw ?? 0, { ...room.mode, drop: actor.drop })
    if (loot) player.guns = actor.weapon === undefined ? 0 : guns
    if (actor.health) player.health = actor.health
    if (actor.walls !== undefined) player.walls = actor.walls
    if (actor.weapon !== undefined) player.control.weapon = actor.weapon
    player.control.drawn = 1
    player.input.weapon = actor.weapon ?? 0
    if (id > 0 || !playing) player.bot = brain(actor)
  })
  if (!playing) room.players[0].alive = false
  room.checkRoundOver = () => {}
  Object.assign(base, saved)
  game.set({ dead: !playing, weapon: seats[0].weapon ?? (loot ? MELEE : 0), playing: true, zone: zone ? room.zone : null, alive: room.players.filter(({ alive }) => alive).length })
  film.started = clock.now
  if (playing) {
    // The gun is out already
    room.sendSnapshots()
    parts.local.control.weapon = game.get().weapon
    parts.local.control.drawn = 1
  }
  return room
}

/** Turns `actor.brain(player, time)`, which gives { buttons, yaw, pitch, weapon }, into a bot. */
function brain(actor) {
  let seq = 0
  let last = { yaw: actor.yaw ?? 0, pitch: 0, weapon: actor.weapon ?? 0, buttons: 0 }
  return {
    target: null,
    alert() {},
    think(room, player) {
      const wish = actor.brain?.(player, film.time, room) ?? {}
      last = { ...last, buttons: 0, ...wish }
      return { seq: ++seq, ...last }
    },
  }
}

/** Buttons that take somebody towards a place while looking anywhere. */
export function walkTo(player, x, z, yaw, stop = 0.5) {
  const [dx, dz] = [x - player.eye.x, z - player.eye.z]
  if (Math.hypot(dx, dz) < stop) return 0
  const relative = Math.round(wrap(Math.atan2(-dx, -dz) - yaw) / (Math.PI / 4))
  let buttons = 0
  if (Math.abs(relative) <= 1) buttons |= BUTTON.forward
  if (Math.abs(relative) >= 3) buttons |= BUTTON.back
  if (relative >= 1 && relative <= 3) buttons |= BUTTON.left
  if (relative <= -1 && relative >= -3) buttons |= BUTTON.right
  return buttons
}

/** Your own hands: which keys are down, and where to look. */
export const me = {
  keys(...codes) {
    controls.keys.clear()
    for (const code of codes) controls.keys.add(code)
  },
  fire(on) { controls.mouse = on ? controls.mouse | BUTTON.fire : controls.mouse & ~BUTTON.fire },
  aim(on) { controls.mouse = on ? controls.mouse | BUTTON.aim : controls.mouse & ~BUTTON.aim },
  tap(button) { controls.tapped |= button },
  weapon(index) { game.set({ weapon: index }) },
  look: null, // { yaw, pitch }
  /** Turns towards a direction the way a hand does: quick, then settling. */
  turn(yaw, pitch, dt, speed = 14) {
    const now = me.angles
    const k = 1 - Math.exp(-speed * dt)
    me.look = { yaw: now.yaw + wrap(yaw - now.yaw) * k, pitch: now.pitch + (pitch - now.pitch) * k }
  },
  get angles() {
    const { y, x } = new THREE.Euler().setFromQuaternion(parts.camera.quaternion, 'YXZ')
    return { yaw: y, pitch: x }
  },
  get eye() { return parts.local.seen },
  /** Keeps the sights on somebody. */
  track(id, dt, speed = 14, lift = -0.45, bullet = Infinity) {
    const at = seen(id)
    // Aims ahead of whoever is running, by as long as the shot is on its way
    const [a, b] = film.room.players[id].history.slice(-2)
    const ahead = a && b ? (Math.hypot(at.x - me.eye.x, at.z - me.eye.z) / bullet + 1 / speed) / ((b.time - a.time) / 1000) : 0
    const { yaw, pitch } = aimAt(me.eye, { x: at.x + (ahead && (b.x - a.x) * ahead), y: at.y + lift, z: at.z + (ahead && (b.z - a.z) * ahead) })
    me.turn(yaw, pitch, dt, speed)
    return Math.hypot(wrap(yaw - me.angles.yaw), pitch - me.angles.pitch)
  },
}

/** One step of the film: the server first, then the game draws. */
export function advance(ms) {
  if (film.room) {
    const until = clock.now + ms
    while (film.room.now + TICK_MS <= until) {
      film.time = (film.room.now + TICK_MS - film.started) / 1000
      film.room.tick(film.room.now + TICK_MS)
    }
  }
  clock.step(ms, () => {
    if (me.look && !film.view) {
      const now = me.angles
      controls.turn = { yaw: wrap(me.look.yaw - now.yaw), pitch: me.look.pitch - now.pitch }
      me.look = null
    }
    parts.camera?.updateProjectionMatrix()
  })
}

// ---- Frames: several moments of each one are added up as light, which gives real motion blur
const HALTON = (i, base) => { let [f, r] = [1, 0]; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base) } return r }

export class Grabber {
  constructor(width, height) {
    this.width = width
    this.height = height
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const gl = (this.gl = canvas.getContext('webgl2', { powerPreference: 'high-performance', preserveDrawingBuffer: true }))
    gl.getExtension('EXT_color_buffer_float')
    gl.getExtension('EXT_float_blend')
    const compile = (fragment) => {
      const program = gl.createProgram()
      for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nout vec2 uv;void main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*2.0;uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}'], [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;in vec2 uv;out vec4 o;uniform sampler2D t;uniform float k;${fragment}`]]) {
        const shader = gl.createShader(type)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      return { program, k: gl.getUniformLocation(program, 'k') }
    }
    this.add = compile('void main(){o=vec4(texture(t,uv).rgb*k,1);}')
    this.out = compile(`float n(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec3 c=texture(t,uv).rgb;c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1.0/2.4))-.055,step(.0031308,c));o=vec4(c+(n(gl_FragCoord.xy)-.5)/255.0,1);}`)
    const texture = (filter) => {
      const t = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, t)
      for (const [key, value] of [['MIN_FILTER', filter], ['MAG_FILTER', filter], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${key}`], value)
      return t
    }
    this.input = texture(gl.LINEAR)
    this.sum = texture(gl.NEAREST)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, null)
    this.target = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sum, 0)
    this.pixels = new Uint8Array(width * height * 4)
  }
  clear() {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }
  sample(canvas, weight) {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.input)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target)
    gl.viewport(0, 0, this.width, this.height)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.useProgram(this.add.program)
    gl.uniform1f(this.add.k, weight)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  read() {
    const { gl, width, height, pixels } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.disable(gl.BLEND)
    gl.bindTexture(gl.TEXTURE_2D, this.sum)
    gl.useProgram(this.out.program)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return pixels
  }
}

export const FPS = 60
let grabber = null

/** Draws the next frame of a shot. Samples are spread over the first part of it, as with a camera's shutter. */
export async function frame(shot, n, { samples = 4, shutter = 0.5, grab = true } = {}) {
  const canvas = parts.gl.domElement
  grabber ??= new Grabber(canvas.width, canvas.height)
  const t = n / FPS
  const rate = (at) => (typeof shot.speed === 'function' ? shot.speed(at) : (shot.speed ?? 1))
  sound.at = 0.05 + t
  const whole = 1000 / FPS
  if (grab) grabber.clear()
  let before = 0
  for (let i = 0; i < samples; i++) {
    const at = (i / samples) * shutter
    // From the last sample of the frame before to the first of this one is a longer step
    const gap = i === 0 ? (n === 0 ? 0 : 1 - ((samples - 1) / samples) * shutter) : at - before
    before = at
    film.jitter = samples > 1 ? [HALTON(i + 1, 2) - 0.5, HALTON(i + 1, 3) - 0.5] : [0, 0]
    film.lens = [(HALTON(i + 1, 2) + n * 0.618034) % 1, (HALTON(i + 1, 3) + n * 0.754878) % 1]
    const moment = t + at / FPS
    shot.frame?.(moment, (gap / FPS), film.time)
    advance(Math.max(1e-3, gap * whole * rate(moment)))
    if (grab) grabber.sample(canvas, 1 / samples)
  }
  await clock.settle()
  await clock.settle()
  clock.pose()
  return grab ? grabber.read() : null
}

/** The sound of everything filmed, as 16-bit stereo. */
export async function recordSound(seconds) {
  const { context } = sound
  if (!context) return null
  const buffer = await context.startRendering()
  const count = Math.min(buffer.length, Math.ceil(seconds * 48000))
  const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)]
  const out = new Float32Array(count * 2)
  const skip = Math.round(0.05 * 48000)
  for (let i = 0; i < count - skip; i++) {
    out[i * 2] = left[i + skip]
    out[i * 2 + 1] = right[i + skip]
  }
  return out
}
