import * as THREE from 'three'
import { agents, createAgentMaterial, type Agent } from './agents'
import type { GunModel } from './gunModel'
import { settings } from './settings'
import { shared } from './shaders'
import { MELEE } from './shared/weapons'
import { DANCE_TIME } from './shared/sayings'
import type { PlayerState } from './shared/protocol'
import { HANG } from './shared/ziplines'
import { SKINS, type SkinId } from './shared/skins'

const STAND = 2
const CROUCH = 1.15
const HIP = 1.03
const SPINE = STAND - HIP // hip to eye
const SHOULDERS = 0.64 // above the hip
const THIGH = 0.5
const SHIN = 0.56 // knee to sole
const HEAD_SIZE = 1.07
const STRIDE = 2.2 // radians per unit walked
const STEP = { reach: 0.46, lift: 0.24 }
const NEAR = 14 // closer than this, the detailed model is worth it
/** Further away than this, the one with few triangles will do. */
const FAR = { extreme: 85, high: 55, medium: 38, low: 9 }

export const TEAM_COLORS = { friend: new THREE.Color('#38b6ff'), enemy: new THREE.Color('#ff4a3d') }

const SHADOW = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2)
const shadowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec2 vUv; void main() { gl_FragColor = vec4(0.0, 0.0, 0.02, 0.5 * smoothstep(0.5, 0.1, length(vUv - 0.5))); }',
})

const createGhost = (strength: number) => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: { uTime: shared.uTime },
  vertexShader: 'varying vec3 vNormal, vView; varying float vUp; void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); vNormal = normalMatrix * normal; vView = -at.xyz; vUp = position.y; gl_Position = projectionMatrix * at; }',
  fragmentShader: `uniform float uTime; varying vec3 vNormal, vView; varying float vUp; void main() {
    float rim = pow(max(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 0.0), 2.0);
    gl_FragColor = vec4(0.55, 0.5, 1.0, rim * (0.6 + 0.4 * sin(vUp * 24.0 + uTime * 8.0)) * ${strength.toFixed(2)});
  }`,
})
const ghost = createGhost(0.16)
const friendlyGhost = createGhost(0.8)

const materials = new Map<string, THREE.Material>()
function bodyMaterial(friend: boolean | null) {
  const simple = settings.get().graphics === 'low'
  const key = `${friend} ${simple}`
  if (!materials.has(key)) materials.set(key, createAgentMaterial({ team: friend === null ? undefined : friend ? TEAM_COLORS.friend : TEAM_COLORS.enemy, simple }))
  return materials.get(key)!
}

/** What you hang from on a zipline: a wheel on the cable, and a strap down to your shoulders. */
function createStrap() {
  const top = STAND + HANG
  const strap = new THREE.Group()
  const cloth = new THREE.MeshLambertMaterial({ color: '#2a3446' })
  for (const side of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, top - 1.5, 5), cloth)
    band.position.set(side * 0.09, (top + 1.5) / 2, 0.06)
    band.rotation.z = side * 0.14
    strap.add(band)
  }
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 14).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ffd23d', emissive: '#ffb020', emissiveIntensity: 0.5 }))
  wheel.position.y = top + 0.04
  return strap.add(wheel)
}

export const AT_EASE = { id: 0, height: STAND, weapon: 0, health: null, beaming: false, reloading: false, dropping: false, parachute: false, zipping: false, cloaked: false }

type Leg = { thigh: THREE.Mesh; shin: THREE.Mesh; side: number }

/** The body of another player, posed from what the server says about them. */
export class Character {
  readonly root = new THREE.Group()
  readonly friend: boolean
  readonly skin: SkinId
  /** Tip of the gun, in the world. */
  readonly muzzle = new THREE.Vector3()
  /** Counts steps, for the sound of them. */
  steps = 0
  speed = 0
  /** Turns the head to somewhere else than where the gun points: up and to the left. */
  gaze: { pitch: number; yaw: number } | null = null
  private parts: Partial<Record<keyof Agent, THREE.Mesh>> = {}
  private detail: 'lite' | 'far' | 'near' = 'far'
  private arms = new THREE.Group()
  private legs: Leg[]
  private shadow = new THREE.Mesh(SHADOW, shadowMaterial)
  private canopy: THREE.Object3D | null = null
  private strap: THREE.Object3D | null = null
  private guns: GunModel[]
  /** One copy of each gun, made when it is first needed. */
  private copies: THREE.Object3D[] = []
  private held: THREE.Object3D | null = null
  private floorFrom = new THREE.Vector3(Infinity, 0, 0)
  private floorAt = 0
  private last = new THREE.Vector3()
  private velocity = new THREE.Vector3()
  private phase = 0
  private time = Math.random() * 10
  /** Both from 0 to 1: how far the gun is lowered to reload, and the body tipped over in free fall. */
  private dip = 0
  private dive = 0
  private fresh = true
  /** Seconds since the last swing of a knife. */
  private swinging = Infinity
  private stab = false
  private side = 1
  private material: THREE.Material
  private cloaked = false
  private label: THREE.Object3D | null = null
  /** Seconds of dancing left. */
  private dancing = 0

  /** `friend` is null where there are no teams, such as in the lobby. */
  constructor(name: string, skin: SkinId, friend: boolean | null, guns: GunModel[]) {
    this.friend = friend === true
    this.skin = skin
    this.guns = guns
    const material = (this.material = bodyMaterial(friend))
    const add = (part: keyof Agent, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(agents.far![skin][part], material)
      mesh.receiveShadow = true
      this.parts[part] = mesh
      parent.add(mesh)
      return mesh
    }
    add('head', this.root).scale.setScalar(HEAD_SIZE)
    add('torso', this.root)
    if (agents.far![skin].flow) add('flow', this.root)
    add('arms', this.arms)
    this.legs = [
      { thigh: add('thighLeft', this.root), shin: add('shinLeft', this.root), side: -1 },
      { thigh: add('thighRight', this.root), shin: add('shinRight', this.root), side: 1 },
    ]
    this.root.add(this.arms, this.shadow)
    this.root.rotation.order = 'YXZ'
    if (friend && name) this.root.add((this.label = createLabel(name)))
  }

  /** Height of the ground below someone, only measured again once they have moved. */
  floorBelow(eye: THREE.Vector3, measure: (eye: THREE.Vector3) => number) {
    if (this.floorFrom.distanceToSquared(eye) > 0.16) {
      this.floorFrom.copy(eye)
      this.floorAt = measure(eye)
    }
    return this.floorAt
  }

  /** Call when `update` is left out for a while. */
  rest() {
    this.fresh = true
  }

  /** Swings the knife. */
  swing(stab: boolean) {
    this.swinging = 0
    this.stab = stab
    this.side *= -1
  }

  dance() {
    this.dancing = DANCE_TIME / 1000
  }

  private hold(weapon: number) {
    const next = this.guns[weapon] ? (this.copies[weapon] ??= this.copyGun(weapon)) : null
    if (next === this.held) return
    if (this.held) this.arms.remove(this.held)
    if (next) this.arms.add(next)
    this.held = next
  }

  private copyGun(weapon: number) {
    const gun = this.guns[weapon].object.clone()
    gun.visible = true
    gun.position.set(0.12, -0.08, -0.5)
    return gun
  }

  /** `floor` is the height of the ground below, `distance` how far away the viewer is. */
  update({ x, y, z, height, yaw, pitch, weapon, reloading, dropping, parachute, zipping, cloaked }: PlayerState, floor: number, delta: number, distance = Infinity) {
    const { root, arms, last, velocity } = this
    const { head, torso, flow } = this.parts
    this.show(distance)
    this.fade(cloaked)
    const eye = new THREE.Vector3(x, y, z)
    const feet = y - height
    if (!this.fresh && delta > 0) {
      const now = eye.clone().sub(last).divideScalar(delta)
      now.y = 0
      velocity.lerp(now, 1 - Math.exp(-12 * delta))
    }
    const ease = this.fresh ? 1 : 1 - Math.exp(-7 * delta)
    this.fresh = false
    this.time += delta
    last.copy(eye)
    this.speed = velocity.length()
    this.dip += (Number(reloading) - this.dip) * ease
    this.dive += (Number(dropping && !parachute) - this.dive) * ease

    // In free fall the whole body tips over, around its middle
    const middle = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(-this.dive * 1.15, 0, 0))
    root.rotation.set(-this.dive * 1.15, yaw, 0)
    root.position.set(x, feet + 1, z).sub(middle.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw))

    const grounded = feet - floor < 0.35
    const before = Math.floor(this.phase / Math.PI)
    if (grounded) this.phase += this.speed * delta * STRIDE
    if (Math.floor(this.phase / Math.PI) !== before) this.steps++

    // Crouching: squat, and lean forward with the hips moved back so the head stays in place
    const crouch = THREE.MathUtils.clamp((STAND - height) / (STAND - CROUCH), 0, 1)
    const run = Math.min(1, this.speed / 6)
    const breath = Math.sin(this.time * 1.7)
    const lean = 0.05 + run * 0.12 + crouch * 0.5
    const bob = grounded ? Math.abs(Math.sin(this.phase)) * run * 0.05 : 0
    const hip = new THREE.Vector3(0, HIP - crouch * 0.62 - bob + breath * 0.004, Math.sin(lean) * SPINE)
    const up = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), -lean)
    const shoulders = up.clone().multiplyScalar(SHOULDERS).add(hip)
    torso!.position.copy(hip)
    torso!.rotation.x = -lean
    head!.position.set(0, height - bob, 0)
    head!.rotation.set((this.gaze?.pitch ?? pitch * 0.8) + this.dive * 0.7, this.gaze?.yaw ?? 0, 0, 'YXZ')
    arms.position.copy(shoulders)
    arms.rotation.set(pitch + breath * 0.008 - this.dip * 0.45, 0, this.dip * 0.25)
    if (weapon === MELEE) {
      this.swinging += delta
      const t = Math.min(1, this.swinging / (this.stab ? 0.5 : 0.36))
      const out = Math.sin(Math.PI * t)
      arms.rotation.x -= 0.18 * (1 - out)
      if (this.stab) arms.position.addScaledVector(new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch)), out * 0.32)
      else arms.rotation.y += this.side * out * Math.cos(Math.PI * t * 0.9) * 1.5
    }
    // Two steps to every beat, arms in the air, and a turn in the middle
    if (this.speed > 1.5 || !grounded || crouch > 0.3) this.dancing = 0
    this.dancing = Math.max(0, this.dancing - delta)
    const party = Math.min(1, this.dancing * 3)
    const beat = this.time * 8
    if (party > 0) {
      const turn = THREE.MathUtils.smoothstep(this.dancing, 0.9, 1.7) * Math.PI * 2
      root.rotation.y += (Math.sin(beat / 2) * 0.45 + turn) * party
      root.position.y += Math.abs(Math.sin(beat)) * 0.1 * party
      torso!.rotation.z = head!.rotation.z = Math.sin(beat / 2) * 0.13 * party
      arms.rotation.x += (0.95 + Math.sin(beat) * 0.3) * party
      arms.rotation.z += Math.sin(beat / 2) * 0.5 * party
    } else torso!.rotation.z = head!.rotation.z = 0
    this.hold(weapon)
    if (flow) {
      // Cloaks hang down, and stream out behind when running or falling
      flow.position.copy(shoulders).addScaledVector(up, 0.06).add(new THREE.Vector3(0, 0, 0.11))
      const flutter = Math.sin(this.time * 9) * 0.06 * Math.max(run, Number(dropping))
      flow.rotation.x = -0.06 - run * 0.7 - (dropping ? 0.9 : 0) - flutter
      flow.rotation.z = Math.sin(this.phase) * run * 0.08
    }

    // Each foot follows a loop along the direction of travel, and the knee bends to reach it
    const forward = (velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw)) / Math.max(this.speed, 0.01)
    const sideways = (velocity.x * Math.cos(yaw) - velocity.z * Math.sin(yaw)) / Math.max(this.speed, 0.01)
    const gait = Math.min(1, this.speed / 5) * (1 - crouch * 0.45)
    for (const leg of this.legs) {
      const { side } = leg
      const foot = new THREE.Vector3(side * 0.19, 0, side * 0.09 + crouch * side * 0.16 + 0.02)
      if (dropping) foot.set(side * 0.17, 0.22 + this.dive * 0.25, 0.32 + this.dive * 0.3 + side * 0.07)
      else if (!grounded) foot.set(side * 0.16, 0.2 + side * 0.08, 0.1 - side * 0.22)
      else if (gait > 0.02) {
        const turn = this.phase + (side > 0 ? Math.PI : 0)
        const reach = -Math.cos(turn) * STEP.reach * gait
        foot.lerp(new THREE.Vector3(side * 0.11, 0, 0.04), gait)
        foot.x += reach * sideways
        foot.z += reach * forward
        foot.y = Math.max(0, Math.sin(turn)) * STEP.lift * gait
      }
      if (party > 0) {
        foot.x += side * 0.1 * party
        foot.y += Math.max(0, Math.sin(beat / 2 + (side > 0 ? Math.PI : 0))) * 0.26 * party
      }
      this.placeLeg(leg, new THREE.Vector3(side * 0.095, hip.y, hip.z), foot)
    }

    if (zipping && !this.strap) root.add((this.strap = createStrap()))
    if (this.strap) this.strap.visible = zipping
    if (parachute && !this.canopy) {
      this.canopy = createCanopy(SKINS[this.skin].color)
      this.canopy.scale.setScalar(0.05)
      root.add(this.canopy)
    }
    if (this.canopy) {
      const size = this.canopy.scale.x + (Number(parachute) - this.canopy.scale.x) * (1 - Math.exp(-(parachute ? 6 : 14) * delta))
      this.canopy.scale.setScalar(size)
      this.canopy.visible = size > 0.04
      this.canopy.rotation.set(Math.sin(this.time * 1.3) * 0.05, 0, Math.cos(this.time * 1.1) * 0.05)
    }

    this.shadow.visible = feet - floor < 6 && !cloaked
    if (this.held) this.held.visible = !cloaked
    this.shadow.position.y = floor - feet + 0.04
    root.updateMatrixWorld(true)
    if (this.held) this.muzzle.copy(this.guns[weapon].muzzle).applyMatrix4(this.held.matrixWorld)
  }

  get center() {
    return this.root.position.clone().setY(this.root.position.y + 1)
  }

  /** Two bones between hip and foot, with the knee pointing forwards and a little outwards. */
  private placeLeg({ thigh, shin, side }: Leg, hip: THREE.Vector3, foot: THREE.Vector3) {
    const line = foot.clone().sub(hip)
    const length = THREE.MathUtils.clamp(line.length(), 0.25, THIGH + SHIN - 0.004)
    line.normalize()
    const along = (THIGH ** 2 - SHIN ** 2 + length ** 2) / (2 * length)
    const outwards = Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2))
    const knee = new THREE.Vector3(side * 0.3, 0, -1).projectOnPlane(line).normalize().multiplyScalar(outwards).addScaledVector(line, along).add(hip)
    const end = hip.clone().addScaledVector(line, length)
    const aim = (bone: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
      const y = from.clone().sub(to).normalize()
      const x = y.clone().cross(new THREE.Vector3(side * -0.28, 0, 1)).normalize()
      bone.position.copy(from)
      bone.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)))
    }
    aim(thigh, hip, knee)
    aim(shin, knee, end)
  }

  /** Only a shimmer in the air is left of someone with a cloak. */
  private fade(cloaked: boolean) {
    if (cloaked === this.cloaked) return
    this.cloaked = cloaked
    for (const mesh of Object.values(this.parts)) {
      mesh.material = cloaked ? (this.friend ? friendlyGhost : ghost) : this.material
      mesh.castShadow = false
    }
    if (this.label) this.label.visible = !cloaked || this.friend
  }

  private show(distance: number) {
    const { graphics } = settings.get()
    const near = distance < (this.detail === 'near' ? NEAR + 2 : NEAR) && agents.near !== null && graphics !== 'low'
    const lite = distance > FAR[graphics] + (this.detail === 'lite' ? -2 : 0) && distance < Infinity && agents.lite !== null
    const detail = near ? 'near' : lite ? 'lite' : 'far'
    if (detail === this.detail) return
    this.detail = detail
    const shapes = agents[detail]![this.skin]
    for (const [part, mesh] of Object.entries(this.parts)) mesh.geometry = shapes[part as keyof Agent] ?? mesh.geometry
  }
}

const canopyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
const lineMaterial = new THREE.LineBasicMaterial({ color: '#e8e4da' })
const GORES = 12

/** A round parachute in two colours, with its lines, above a player's shoulders. */
export function createCanopy(color: string) {
  const dome = new THREE.SphereGeometry(2.5, GORES * 3, 8, 0, Math.PI * 2, 0, Math.PI * 0.4).toNonIndexed()
  const { position, uv } = dome.attributes
  const colors = new Float32Array(position.count * 3)
  const stripes = [new THREE.Color(color), new THREE.Color('#f7f3ea')]
  for (let i = 0; i < position.count; i++) {
    const triangle = i - (i % 3)
    const gore = Math.floor(((uv.getX(triangle) + uv.getX(triangle + 1) + uv.getX(triangle + 2)) / 3) * GORES)
    stripes[gore % 2].toArray(colors, i * 3)
    // The cloth is pulled in where the lines are sewn on
    const across = uv.getX(i) * GORES
    const pull = 1 - (1 - Math.abs((across % 1) - 0.5) * 2 - 0.5) ** 2 * 0.02
    position.setXYZ(i, position.getX(i) * pull, position.getY(i) - 2.5 * Math.cos(Math.PI * 0.4), position.getZ(i) * pull)
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  dome.computeVertexNormals()
  const points: THREE.Vector3[] = []
  const rim = 2.5 * Math.sin(Math.PI * 0.4)
  for (let i = 0; i < GORES; i++) {
    const angle = (i / GORES) * Math.PI * 2
    points.push(new THREE.Vector3(Math.cos(angle) * rim, 0, Math.sin(angle) * rim), new THREE.Vector3(Math.sign(Math.cos(angle) + 0.01) * 0.2, -2.9, 0))
  }
  const canopy = new THREE.Group()
  canopy.add(new THREE.Mesh(dome, canopyMaterial), new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), lineMaterial))
  for (const part of canopy.children) part.position.y = 2.9
  canopy.position.y = 1.72
  return canopy
}

/** A teammate's name, visible through walls. */
function createLabel(name: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const context = canvas.getContext('2d')!
  context.font = "bold 36px 'Dune Rise', sans-serif"
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineWidth = 7
  context.strokeStyle = 'rgba(4, 16, 32, 0.85)'
  // As everywhere else, see index.css
  const text = name.toLowerCase()
  context.strokeText(text, 128, 32, 244)
  context.fillStyle = '#8fd8ff'
  context.fillText(text, 128, 32, 244)
  const material = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, sizeAttenuation: false })
  const label = new THREE.Sprite(material)
  label.scale.set(0.15, 0.0375, 1)
  label.position.y = 2.6
  label.renderOrder = 2
  return label
}
