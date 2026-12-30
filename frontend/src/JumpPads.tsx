import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { paint, paintedMaterial } from './paint'
import { settings } from './settings'
import { shared } from './shaders'
import { JUMP_PADS, PAD_RADIUS } from './shared/pads'

const COLUMN = 3.2

const onEveryPad = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
  const mesh = new THREE.InstancedMesh(geometry, material, JUMP_PADS.length)
  JUMP_PADS.forEach((at, i) => mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(...at)))
  mesh.computeBoundingSphere()
  return mesh
}

/** A plate with rings of light that run outwards, and a glow that rises from it. */
export function JumpPads() {
  const group = useMemo(() => {
    const low = settings.get().graphics === 'low'
    const plate = mergeGeometries([
      paint(new THREE.CylinderGeometry(PAD_RADIUS + 0.12, PAD_RADIUS + 0.25, 0.1, 32).translate(0, 0.05, 0), '#26344a'),
      paint(new THREE.TorusGeometry(PAD_RADIUS + 0.08, 0.07, 8, 40).rotateX(Math.PI / 2).translate(0, 0.1, 0), '#ffb52e'),
    ])
    const base = onEveryPad(plate, paintedMaterial(low))
    base.receiveShadow = !low
    const light = { transparent: true, depthWrite: false, uniforms: { uTime: shared.uTime } }
    const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }'
    const top = onEveryPad(new THREE.CircleGeometry(PAD_RADIUS, 32).rotateX(-Math.PI / 2).translate(0, 0.115, 0), new THREE.ShaderMaterial({
      ...light, vertexShader,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float ring = smoothstep(0.55, 1.0, sin(r * 15.0 - uTime * 7.0) * 0.5 + 0.5);
          vec3 color = mix(vec3(0.03, 0.12, 0.2), vec3(0.35, 1.7, 1.9), ring * (1.0 - r * 0.5));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }))
    const glow = onEveryPad(new THREE.CylinderGeometry(PAD_RADIUS * 0.92, PAD_RADIUS, COLUMN, 28, 1, true).translate(0, COLUMN / 2 + 0.12, 0), new THREE.ShaderMaterial({
      ...light, vertexShader, side: THREE.DoubleSide,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float streak = pow(sin(vUv.x * 100.53 + sin(vUv.x * 31.4) * 3.0) * 0.5 + 0.5, 3.0);
          float wave = 0.6 + 0.4 * sin(vUv.y * 11.0 - uTime * 9.0);
          gl_FragColor = vec4(0.45, 0.95, 1.0, pow(max(1.0 - vUv.y, 0.0), 2.0) * (0.12 + 0.3 * streak) * wave);
        }
      `,
    }))
    glow.renderOrder = 1
    return new THREE.Group().add(base, top, glow)
  }, [])
  return <primitive object={group} />
}
