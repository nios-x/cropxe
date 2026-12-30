import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { GunModel } from './gunModel'
import { keepInFront } from './shaders'
import { HAND_SIZE } from './hands'
import { KNIFE } from './shared/weapons'

const LEAN = 0.85 // how far the blade points forward, in radians
/** The middle of the right fist, see `viewRight` in tools/agents.mjs. */
const FIST: [number, number, number] = [0.03, -0.105, 0.185]
const BLADE_AT = 0.068

/** A flat piece in the plane of the blade: x is towards the edge, y along the blade. */
function plate(points: [number, number][], thickness: number, bevel: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 })
    .translate(0, BLADE_AT, -thickness / 2)
    .rotateY(Math.PI / 2)
}

const merge = (parts: THREE.BufferGeometry[]) =>
  mergeGeometries(parts.map((part) => {
    const flat = part.index ? part.toNonIndexed() : part
    flat.deleteAttribute('uv')
    return flat
  }))

/** A curved blade split in two, with energy between the halves. `envMap` is left out for slow devices. */
export function buildKnife(envMap: THREE.Texture | null, inHand: boolean, handSize = 1): GunModel {
  const blade = merge([
    // The cutting half, which runs into the point
    plate([[0.012, 0.022], [0.009, 0.07], [0.012, 0.14], [0.023, 0.208], [0.052, 0.292], [0.05, 0.215], [0.041, 0.14], [0.038, 0.07], [0.042, 0.03], [0.03, 0.012]], 0.004, 0.003),
    new THREE.TorusGeometry(0.021, 0.0055, 6, 16).rotateY(Math.PI / 2).translate(0, -0.094, 0),
  ])
  const grip = merge([
    // The back half, with teeth
    plate([[-0.02, 0], [-0.031, 0.03], [-0.026, 0.066], [-0.034, 0.078], [-0.026, 0.1], [-0.031, 0.114], [-0.02, 0.138], [-0.022, 0.152], [0.012, 0.226], [0.002, 0.14], [-0.001, 0.07], [0.002, 0]], 0.007, 0.0025),
    // Guard, swept towards the blade on the side of the edge
    plate([[-0.032, -0.012], [-0.036, 0.004], [0.026, 0.006], [0.05, 0.026], [0.044, -0.004], [0.024, -0.014]], 0.02, 0.003),
    new THREE.CylinderGeometry(0.0185, 0.02, 0.13, 10).scale(0.85, 1, 1.15).translate(0, -0.005, 0),
    ...[-0.045, -0.022, 0.001, 0.024].map((y) => new THREE.TorusGeometry(0.0195, 0.003, 5, 12).rotateX(Math.PI / 2).scale(0.9, 1, 1.18).translate(0, y, 0)),
  ])
  const glow = merge([
    plate([[0.002, 0.012], [-0.001, 0.07], [0.002, 0.14], [0.013, 0.22], [0.044, 0.276], [0.023, 0.208], [0.012, 0.14], [0.009, 0.07], [0.012, 0.012]], 0.003, 0.001),
    plate([[0.041, 0.07], [0.044, 0.14], [0.053, 0.215], [0.0535, 0.29], [0.05, 0.215], [0.041, 0.14], [0.038, 0.07]], 0.0015, 0.001),
  ])

  const color = new THREE.Color(KNIFE.color)
  const look = (options: THREE.MeshStandardMaterialParameters & { color: THREE.ColorRepresentation }) => {
    const material = envMap
      ? new THREE.MeshStandardMaterial({ envMap, envMapIntensity: 0.9, ...options })
      : new THREE.MeshLambertMaterial({ color: options.color, emissive: options.emissive, emissiveIntensity: options.emissiveIntensity })
    if (inHand) keepInFront(material)
    return material
  }
  const materials = [
    look({ color: envMap ? '#8f9db3' : '#8d9ab0', metalness: 0.75, roughness: 0.42 }),
    look({ color: '#1d2433', metalness: 0.45, roughness: 0.5 }),
    look({ color: '#0c2a38', emissive: color, emissiveIntensity: envMap ? 2.2 : 1, roughness: 0.5 }),
  ]

  const fist = new THREE.Vector3(...FIST).multiplyScalar(handSize)
  const place = new THREE.Matrix4()
    .makeTranslation(fist)
    .multiply(new THREE.Matrix4().makeRotationX(-LEAN))
    .multiply(new THREE.Matrix4().makeScale(1.25, 1.25, 1.25))
  const object = new THREE.Group()
  for (const [i, geometry] of [blade, grip, glow].entries()) {
    const mesh = new THREE.Mesh(geometry.applyMatrix4(place), materials[i])
    mesh.frustumCulled = !inHand
    object.add(mesh)
  }
  return {
    object,
    muzzle: new THREE.Vector3(0.045, BLADE_AT + 0.27, 0).applyMatrix4(place),
    color,
    uniforms: { uReveal: { value: 0 }, uHeat: { value: 0 }, uGlow: { value: color }, uSpan: { value: new THREE.Vector2(-0.2, 0.2) } },
  }
}

/** Turns the knife around in the fist, by an angle in radians. */
export function spinKnife(object: THREE.Object3D, angle: number) {
  object.rotation.x = angle
  object.position.set(...FIST).multiplyScalar(HAND_SIZE)
  object.position.sub(object.position.clone().applyEuler(object.rotation))
}

/** The streak a slash leaves in the air, in front of your eyes. */
export function createStreak() {
  const uniforms = { uTime: { value: 1 }, uSide: { value: 1 }, uColor: { value: new THREE.Color(KNIFE.color) } }
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uSide;
      uniform vec3 uColor;
      varying vec2 vAt;
      void main() {
        float along = 0.5 - uSide * atan(vAt.x, vAt.y) / 2.2; // 0 where the slash begins, 1 where it ends
        float front = uTime * 1.7;
        float trail = smoothstep(front - 0.75, front, along) * step(along, front);
        float across = clamp((length(vAt) - 0.4) / 0.12, 0.0, 1.0);
        float ends = smoothstep(0.0, 0.25, along) * smoothstep(1.0, 0.75, along);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), across * across), trail * ends * across * (1.0 - uTime) * 0.8);
      }
    `,
  })
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.52, 40, 1, Math.PI / 2 - 1.1, 2.2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return { mesh, uniforms }
}
