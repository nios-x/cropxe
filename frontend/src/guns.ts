import { useMemo } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildGun } from './gunModel'
import { WEAPONS } from './shared/weapons'

const URLS = WEAPONS.map((weapon) => weapon.url)

/** All guns twice: for your own hands, and for everybody else's. */
export function useGuns() {
  const gl = useThree((state) => state.gl)
  const files = useLoader(GLTFLoader, URLS)
  return useMemo(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const envMap = generator.fromScene(new RoomEnvironment(), 0.04).texture
    generator.dispose()
    const build = (inHand: boolean) => WEAPONS.map((weapon, i) => buildGun(files[i].scene, weapon, envMap, inHand))
    return { own: build(true), others: build(false) }
  }, [files, gl])
}
