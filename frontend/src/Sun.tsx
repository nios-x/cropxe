import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SUN_DIRECTION } from './environment'
import { isRich, settings } from './settings'
import { shared } from './shaders'

const SHADOW_RANGE = 75
const REDRAW_DISTANCE = 12

/** Sunlight. The scenery never moves, so its shadows are only redrawn after walking a while. */
export function Sun() {
  const light = useRef<THREE.DirectionalLight>(null)
  const { graphics } = settings.get()
  const drawnAt = useRef(new THREE.Vector3(Infinity, 0, 0))

  useFrame(({ camera }) => {
    if (!light.current) return
    shared.sun = light.current
    const moved = camera.position.distanceTo(drawnAt.current) >= REDRAW_DISTANCE
    if (!moved && !shared.shadowsDirty) return
    shared.shadowsDirty = false
    drawnAt.current.copy(camera.position)
    const { position, target, shadow } = light.current
    target.position.copy(camera.position)
    target.updateMatrixWorld()
    position.copy(camera.position).addScaledVector(SUN_DIRECTION, 150)
    shadow.needsUpdate = true
  })

  return (
    <directionalLight
      ref={light}
      color="#fff0d8"
      intensity={graphics === 'extreme' ? 4.4 : graphics === 'high' ? 3.5 : 3}
      castShadow={graphics !== 'low'}
      shadow-autoUpdate={false}
      shadow-mapSize={isRich(graphics) ? [4096, 4096] : [1024, 1024]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.06}
    >
      <orthographicCamera
        attach="shadow-camera"
        args={[-SHADOW_RANGE, SHADOW_RANGE, SHADOW_RANGE, -SHADOW_RANGE, 1, 320]}
      />
    </directionalLight>
  )
}
