import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { audio } from './audio'
import { createCanopy } from './character'
import { online } from './online'
import { paint, paintedMaterial } from './paint'
import { settings } from './settings'
import { shared } from './shaders'
import { game, type Supply } from './store'
import type { WeaponFx } from './weaponFx'

const FALL_SPEED = 8.5 // units per second
const BEAM = 70
const COLOR = '#ff9d2e'
const SPARKS = new THREE.Color(COLOR)

function createCrate(low: boolean) {
  const parts = [paint(new THREE.BoxGeometry(1.3, 1.1, 1.3), '#46566e')]
  for (const side of [-0.42, 0.42]) {
    parts.push(paint(new THREE.BoxGeometry(0.16, 1.16, 1.36).translate(side, 0, 0), COLOR), paint(new THREE.BoxGeometry(1.36, 1.16, 0.16).translate(0, 0, side), COLOR))
  }
  const crate = new THREE.Mesh(mergeGeometries(parts), paintedMaterial(low))
  crate.castShadow = !low
  return crate
}

const createBeam = () => {
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, BEAM, 20, 1, true).translate(0, BEAM / 2, 0),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: shared.uTime },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
        gl_FragColor = vec4(1.0, 0.62, 0.2, (1.0 - vUv.y) * (0.42 + 0.14 * sin(vUv.y * 60.0 - uTime * 6.0)));
      }`,
    }),
  )
  beam.renderOrder = 1
  return beam
}

/** Crates that come down by parachute in a battleground, under a light you can see from anywhere. */
export function SupplyDrops({ fx }: { fx: WeaponFx }) {
  const { group, models } = useMemo(() => ({ group: new THREE.Group(), models: new Map<Supply, { root: THREE.Group; crate: THREE.Group }>() }), [])

  useEffect(() => online.listen((message) => {
    if (message.t === 'supply') audio.supply()
  }), [])

  useFrame(({ clock }) => {
    const { supplies } = game.get()
    for (const [supply, { root }] of models) {
      if (supplies.includes(supply)) continue
      group.remove(root)
      models.delete(supply)
    }
    for (const supply of supplies) {
      let model = models.get(supply)
      if (!model) {
        const crate = new THREE.Group()
        const canopy = createCanopy(COLOR)
        canopy.scale.setScalar(1.25)
        crate.add(createCrate(settings.get().graphics === 'low'), canopy)
        model = { root: new THREE.Group().add(crate, createBeam()), crate }
        model.root.position.set(supply.x, supply.y, supply.z)
        group.add(model.root)
        models.set(supply, model)
      }
      const left = (supply.landsAt - online.now()) / 1000
      const { crate } = model
      if (left <= 0 && crate.visible) {
        const center = new THREE.Vector3(supply.x, supply.y + 0.7, supply.z)
        fx.shatter(center, SPARKS)
        audio.crateOpens(center)
        crate.visible = false
      }
      crate.position.y = 0.55 + Math.max(0, left) * FALL_SPEED
      crate.rotation.set(Math.sin(clock.elapsedTime * 1.4) * 0.07, clock.elapsedTime * 0.3, 0)
    }
  })

  return <primitive object={group} />
}
