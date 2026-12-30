import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { GunModel } from './gunModel'
import { keepInFront } from './shaders'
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

/** A combat knife with a glowing edge, made in code. `envMap` is left out for slow devices. */
export function buildKnife(envMap: THREE.Texture | null, inHand: boolean, handSize = 1): GunModel {
  const blade = merge([
    plate([[-0.02, 0], [-0.021, 0.13], [-0.012, 0.15], [-0.014, 0.19], [0.012, 0.262], [0.027, 0.2], [0.026, 0.05], [0.014, 0.036], [0.014, 0]], 0.006, 0.0025),
    new THREE.BoxGeometry(0.03, 0.016, 0.086).translate(0, 0.062, 0),
    new THREE.CylinderGeometry(0.021, 0.017, 0.02, 10).translate(0, -0.074, 0),
  ])
  const grip = merge([
    new THREE.CylinderGeometry(0.0185, 0.02, 0.13, 10).scale(0.85, 1, 1.15).translate(0, -0.005, 0),
    ...[-0.045, -0.022, 0.001, 0.024].map((y) => new THREE.TorusGeometry(0.0195, 0.003, 5, 12).rotateX(Math.PI / 2).scale(0.9, 1, 1.18).translate(0, y, 0)),
  ])
  const glow = merge([
    plate([[0.026, 0.055], [0.0275, 0.2], [0.0125, 0.262], [0.021, 0.2], [0.0205, 0.055]], 0.0065, 0.0035),
    plate([[-0.009, 0.02], [-0.0095, 0.12], [-0.005, 0.128], [-0.0045, 0.02]], 0.008, 0.002),
    new THREE.TorusGeometry(0.02, 0.0028, 5, 14).rotateX(Math.PI / 2).translate(0, -0.063, 0),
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
    look({ color: envMap ? '#6f7b8f' : '#7d8aa0', metalness: 0.9, roughness: 0.36 }),
    look({ color: '#1b202b', metalness: 0.1, roughness: 0.75 }),
    look({ color: '#0c2a38', emissive: color, emissiveIntensity: envMap ? 1.6 : 1, roughness: 0.5 }),
  ]

  const place = new THREE.Matrix4()
    .makeTranslation(...(FIST.map((value) => value * handSize) as [number, number, number]))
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
    muzzle: new THREE.Vector3(0, BLADE_AT + 0.25, 0).applyMatrix4(place),
    color,
    uniforms: { uReveal: { value: 0 }, uHeat: { value: 0 }, uGlow: { value: color }, uSpan: { value: new THREE.Vector2(-0.2, 0.2) } },
  }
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
