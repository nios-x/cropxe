import { use, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildGun, buildLiteGun } from './gunModel'
import { HAND_SIZE } from './hands'
import { buildKnife } from './knifeModel'
import { simplifierReady } from './lite'
import type { Models } from './models'
import { settings } from './settings'
import { WEAPONS } from './shared/weapons'

/** All guns and the knife, twice: for your own hands, and for everybody else's. */
export function useGuns(files: Models['guns']) {
  const gl = useThree((state) => state.gl)
  const low = settings.get().graphics === 'low'
  use(simplifierReady)
  return useMemo(() => {
    if (low) {
      const build = (inHand: boolean) => [
        ...WEAPONS.map((weapon) => buildLiteGun(files[weapon.url].scene, weapon, inHand)),
        buildKnife(null, inHand, inHand ? HAND_SIZE : 1),
      ]
      return { own: build(true), others: build(false) }
    }
    const generator = new THREE.PMREMGenerator(gl)
    const envMap = generator.fromScene(new RoomEnvironment(), 0.04).texture
    generator.dispose()
    const build = (inHand: boolean) => [
      ...WEAPONS.map((weapon) => buildGun(files[weapon.url].scene, weapon, envMap, inHand)),
      buildKnife(envMap, inHand, inHand ? HAND_SIZE : 1),
    ]
    return { own: build(true), others: build(false) }
  }, [files, gl, low])
}
