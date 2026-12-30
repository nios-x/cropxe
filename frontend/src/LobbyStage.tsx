import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { AGENTS_NEAR_URL, agents, readAgents } from './agents'
import { AT_EASE, Character } from './character'
import type { GunModel } from './gunModel'
import { online } from './online'
import { takeFaces } from './pictures'
import { settings } from './settings'
import { shared } from './shaders'
import type { CollisionWorld } from './shared/collisionWorld'
import { SKINS, type SkinId } from './shared/skins'
import { WEAPONS } from './shared/weapons'
import { stage } from './stage'
import { game, useGame } from './store'

const glowVertex = /* glsl */ `
  varying vec3 vAt;
  void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } as const

/** The floor lit up under everybody: a grid of hexagons with waves of light, and a turning ring. */
const createFloorGlow = () =>
  new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      ...additive,
      uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color() }, uIn: { value: 0 } },
      vertexShader: glowVertex,
      fragmentShader: /* glsl */ `
        uniform float uTime, uIn;
        uniform vec3 uColor;
        varying vec3 vAt;
        float hexagon(vec2 p) {
          p = abs(p);
          return max(dot(p, vec2(0.5, 0.8660254)), p.x);
        }
        void main() {
          vec2 p = vAt.xz;
          float r = length(p);
          vec2 size = vec2(1.0, 1.7320508), q = p * 5.0;
          vec2 a = mod(q, size) - size * 0.5, b = mod(q - size * 0.5, size) - size * 0.5;
          float edge = smoothstep(0.4, 0.49, hexagon(dot(a, a) < dot(b, b) ? a : b));
          float wave = pow(max(0.0, sin(r * 5.0 - uTime * 2.2)), 6.0);
          float angle = atan(p.y, p.x);
          float ring = smoothstep(0.03, 0.0, abs(r - 0.72)) * step(0.35, fract(angle * 0.955 + uTime * 0.12));
          ring += smoothstep(0.012, 0.0, abs(r - 0.82)) * 0.8;
          float fade = smoothstep(1.7, 0.4, r) * uIn;
          gl_FragColor = vec4(uColor * (edge * (0.4 + wave * 2.2) + ring * 2.6 + 0.22 * smoothstep(1.0, 0.0, r)) * fade, 1.0);
        }
      `,
    }),
  )

/** Light that rises around someone and fades out before it reaches the face. */
const createCurtain = (floor: THREE.ShaderMaterial) =>
  new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.72, 1.3, 40, 1, true).translate(0, 0.65, 0),
    new THREE.ShaderMaterial({
      ...additive,
      uniforms: floor.uniforms,
      vertexShader: glowVertex,
      fragmentShader: /* glsl */ `
        uniform float uTime, uIn;
        uniform vec3 uColor;
        varying vec3 vAt;
        void main() {
          float up = vAt.y / 1.3;
          float angle = atan(vAt.z, vAt.x);
          float rays = 0.5 + 0.5 * sin(angle * 14.0 + sin(angle * 5.0 + uTime * 0.6) * 2.0);
          float scan = pow(max(0.0, sin(up * 9.0 - uTime * 1.6)), 16.0);
          gl_FragColor = vec4(uColor * (rays * 0.34 + scan * 0.4) * pow(max(0.0, 1.0 - up), 1.8) * uIn, 1.0);
        }
      `,
    }),
  )

/** The colour of an agent, strong enough to be seen as light. */
function glowOf(skin: SkinId) {
  const { h } = new THREE.Color(SKINS[skin].color).getHSL({ h: 0, s: 0, l: 0 })
  return new THREE.Color().setHSL(h, 0.95, 0.55)
}

const BEHIND = 2.4 // metres
/** Dims the island behind everybody, with light in the colour of your agent. */
function createBackdrop() {
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 40),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color() } },
      vertexShader: glowVertex,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec3 vAt;
        void main() {
          vec2 p = vAt.xy - vec2(0.0, 1.25);
          float r = length(p), angle = atan(p.y, p.x);
          float ring = smoothstep(0.02, 0.0, abs(r - 1.32)) * step(0.3, fract(angle * 0.4775 + uTime * 0.03));
          ring += smoothstep(0.045, 0.0, abs(r - 1.46)) * step(0.93, fract(angle * 7.639 - uTime * 0.05)) * 0.7;
          float light = exp(-r * r * 0.55);
          float rays = 0.75 + 0.25 * sin(angle * 9.0 + uTime * 0.25) * sin(angle * 5.0 - uTime * 0.17);
          vec3 color = mix(vec3(0.004, 0.012, 0.035), uColor, clamp(light * rays * 0.6 + ring, 0.0, 1.0));
          gl_FragColor = vec4(color, 0.62 + ring * 0.38);
        }
      `,
    }),
  )
  backdrop.renderOrder = -1
  return backdrop
}

const MOTES = 90
/** Sparks drifting up through the air. */
function createMotes() {
  const seeds = new Float32Array(MOTES * 3).map(() => Math.random())
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const motes = new THREE.Points(geometry, new THREE.ShaderMaterial({
    ...additive,
    uniforms: { uTime: shared.uTime, uColor: { value: new THREE.Color() }, uSize: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSize;
      varying float vLight;
      void main() {
        float life = fract(position.y + uTime * (0.03 + position.x * 0.05));
        vec3 at = vec3((position.x - 0.5) * 9.0 + sin(uTime * 0.5 + position.z * 40.0) * 0.2, life * 3.2, (position.z - 0.6) * 4.0);
        vLight = sin(life * 3.14159) * (0.5 + 0.5 * sin(uTime * 3.0 + position.x * 90.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        gl_PointSize = uSize * (0.012 + position.z * 0.022) / gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vLight;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.4) * pow(max(0.0, 1.0 - r), 2.0) * vLight * 2.2, 1.0);
      }
    `,
  }))
  motes.frustumCulled = false
  return motes
}

const ARRIVE = 1.5 // how far someone turns round as they arrive

/** Everyone in your lobby, standing next to each other. */
export function LobbyStage({ guns, world }: { guns: GunModel[]; world: CollisionWorld }) {
  const gl = useThree((state) => state.gl)
  const ready = useGame((state) => state.ready)
  const line = useMemo(() => ({
    group: new THREE.Group(),
    people: new Map<number, { body: Character; turn: number; x: number; glow: ReturnType<typeof createFloorGlow> | null }>(),
    motes: settings.get().graphics === 'low' ? null : createMotes(),
    backdrop: settings.get().graphics === 'low' ? null : createBackdrop(),
    floorAt: (x: number, z: number) => world.rayIntersect(new THREE.Ray(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0)))?.position.y ?? stage.floor,
  }), [world])

  // The detailed agents are a large file, so they follow once everything else is there
  useEffect(() => {
    if (!ready || agents.near || settings.get().graphics === 'low') return
    let gone = false
    new GLTFLoader().loadAsync(AGENTS_NEAR_URL).then(
      ({ scene }) => {
        agents.near ??= readAgents(scene)
        // The graphics may have been changed in the meantime, and this renderer with them
        if (!gone) takeFaces(gl, guns)
      },
      () => {}, // the simpler ones will do
    )
    return () => void (gone = true)
  }, [ready, gl, guns])

  // oxlint-disable-next-line react/immutability
  useFrame(({ size, viewport, camera }, delta) => {
    const { screen, lobby } = game.get()
    line.group.visible = screen === 'home'
    if (screen !== 'home') return
    const members = lobby
      ? [...lobby.members].sort((a, b) => Number(b.id === lobby.you) - Number(a.id === lobby.you))
      : [{ id: -1, skin: online.look.skin }]
    if (line.motes) {
      const { uColor, uSize } = line.motes.material.uniforms
      if (!line.motes.parent) line.group.add(line.motes)
      line.motes.position.set(stage.x, stage.floor, stage.z)
      uColor.value.copy(glowOf(members[0].skin))
      uSize.value = size.height * viewport.dpr * camera.projectionMatrix.elements[5]
    }
    if (line.backdrop) {
      if (!line.backdrop.parent) line.group.add(line.backdrop)
      // Behind you as seen from the camera, or behind the middle of the party
      const x = stage.x + (members.length === 1 ? stage.spots[0]?.offset ?? 0 : 0)
      const away = camera.position.z - stage.z
      line.backdrop.position.set(camera.position.x + ((x - camera.position.x) * (away + BEHIND)) / away, stage.floor, stage.z - BEHIND)
      line.backdrop.material.uniforms.uColor.value.copy(glowOf(members[0].skin))
    }
    for (const [id, { body, glow }] of line.people) {
      if (members.some((member) => member.id === id && member.skin === body.skin)) continue
      line.group.remove(body.root)
      if (glow) line.group.remove(glow)
      line.people.delete(id)
    }
    members.forEach(({ id, skin }, i) => {
      const offset = stage.spots[i]?.offset ?? 0
      let person = line.people.get(id)
      if (!person) {
        const glow = line.motes && createFloorGlow()
        if (glow) {
          glow.material.uniforms.uColor.value.copy(glowOf(skin))
          line.group.add(glow.add(createCurtain(glow.material)))
        }
        person = { body: new Character('', skin, null, guns), turn: ARRIVE, x: offset, glow }
        line.people.set(id, person)
        line.group.add(person.body.root)
      }
      person.turn *= Math.exp(-6 * delta)
      person.x += (offset - person.x) * (1 - Math.exp(-8 * delta))
      const yaw = Math.PI - offset * 0.12 + 0.35 + person.turn
      const step = Math.abs(offset) * 0.22 // those at the sides stand further back
      // Everyone looks at you, whichever way they stand
      person.body.gaze = { pitch: 0.02, yaw: (Math.PI - offset * 0.12 - yaw) * 0.85 }
      const x = stage.x + person.x
      const z = stage.z - step
      const floor = line.floorAt(x, z)
      if (person.glow) {
        const { uIn } = (person.glow.material as THREE.ShaderMaterial).uniforms
        uIn.value += (1 - uIn.value) * (1 - Math.exp(-3 * delta))
        person.glow.position.set(x, floor + 0.03, z)
      }
      person.body.update(
        { ...AT_EASE, id, x, y: floor + 2, z, yaw, pitch: -0.55, weapon: Math.abs(id * 5) % WEAPONS.length },
        floor, delta, 0,
      )
    })
  })

  return <primitive object={line.group} />
}
