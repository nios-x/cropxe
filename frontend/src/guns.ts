import { use, useMemo } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildGun, buildLiteGun } from './gunModel'
import { LiteLoader, simplifierReady } from './lite'
import { settings } from './settings'
import { WEAPONS } from './shared/weapons'

const URLS = WEAPONS.map((weapon) => weapon.url)

/** All guns twice: for your own hands, and for everybody else's. */
export function useGuns() {
  const gl = useThree((state) => state.gl)
  const low = settings.get().graphics === 'low'
  const files = useLoader(low ? LiteLoader : GLTFLoader, URLS)
  use(simplifierReady)
  return useMemo(() => {
    if (low) {
      const build = (inHand: boolean) => WEAPONS.map((weapon, i) => buildLiteGun(files[i].scene, weapon, inHand))
      return { own: build(true), others: build(false) }
    }
    const generator = new THREE.PMREMGenerator(gl)
    const envMap = generator.fromScene(new RoomEnvironment(), 0.04).texture
    generator.dispose()
    const build = (inHand: boolean) => WEAPONS.map((weapon, i) => buildGun(files[i].scene, weapon, envMap, inHand))
    return { own: build(true), others: build(false) }
  }, [files, gl, low])
}
