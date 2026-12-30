import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { shared } from './shaders'
import { settings } from './settings'
import { ZIPLINES, footings, poleAt } from './shared/ziplines'

const STEEL = new THREE.Color('#38465c')
const YELLOW = new THREE.Color('#ffc233')

function paint(geometry: THREE.BufferGeometry, { r, g, b }: THREE.Color) {
  const flat = geometry.toNonIndexed()
  flat.deleteAttribute('uv')
  const colors = new Float32Array(flat.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i)
  return flat.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

/** Poles at both ends, and lights running along the cable. */
export function Ziplines() {
  const { poles, cables } = useMemo(() => {
    const low = settings.get().graphics === 'low'
    const metal = ZIPLINES.flatMap((zip) => footings(zip).flatMap(({ at, height }) => {
      const { x, z } = poleAt(zip, at)
      const ground = at.y - height
      const post = (radius: number, tall: number, y: number, color: THREE.Color) => paint(new THREE.CylinderGeometry(radius, radius, tall, 10).translate(x, ground + y, z), color)
      return [
        post(0.12, height + 0.4, height / 2 + 0.2, STEEL),
        post(0.42, 0.16, 0.08, STEEL),
        post(0.16, 0.22, 1.1, YELLOW),
        post(0.16, 0.22, 1.6, YELLOW),
        post(0.2, 0.34, height, YELLOW),
      ]
    }))
    const wires = ZIPLINES.map(({ a, b, length }) => {
      const wire = new THREE.CylinderGeometry(0.035, 0.035, length, 5, 1, true).rotateX(Math.PI / 2)
      const { position } = wire.attributes
      wire.setAttribute('along', new THREE.BufferAttribute(Float32Array.from({ length: position.count }, (_, i) => position.getZ(i)), 1))
      const turn = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0)).setPosition(a.clone().lerp(b, 0.5))
      return wire.applyMatrix4(turn)
    })
    const cable = new THREE.ShaderMaterial({
      uniforms: { uTime: shared.uTime },
      vertexShader: 'attribute float along; varying float vAlong; void main() { vAlong = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vAlong;
        void main() {
          float light = pow(max(0.0, sin(vAlong * 0.7 - uTime * 5.0)), 10.0);
          gl_FragColor = vec4(mix(vec3(0.05, 0.09, 0.15), vec3(0.5, 2.0, 2.4), light), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
    const poles = new THREE.Mesh(mergeGeometries(metal), low ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.5 }))
    poles.castShadow = poles.receiveShadow = !low
    return { poles, cables: new THREE.Mesh(mergeGeometries(wires), cable) }
  }, [])
  return (
    <>
      <primitive object={poles} />
      <primitive object={cables} />
    </>
  )
}
