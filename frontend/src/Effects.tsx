import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import * as THREE from 'three'
import { settings } from './settings'
import { gradeShader, shared } from './shaders'

/** Bloom on anything brighter than white, then the vignette and shot-kick pass. */
export function Effects() {
  const { gl, scene, camera, size, viewport } = useThree()

  const composer = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    const composer = new EffectComposer(gl, target)
    const grade = new ShaderPass(gradeShader)
    const { uKick, uAspect, uScope, uScopeColor } = shared
    Object.assign(grade.uniforms, { uKick, uAspect, uScope, uScopeColor })
    composer.addPass(new RenderPass(scene, camera))
    if (settings.get().graphics === 'high') composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.5, 1))
    composer.addPass(grade)
    composer.addPass(new OutputPass())
    return composer
  }, [gl, scene, camera])

  useEffect(() => {
    composer.setPixelRatio(viewport.dpr)
    composer.setSize(size.width, size.height)
    shared.uAspect.value = size.width / size.height
  }, [composer, size, viewport.dpr])

  // A priority above 0 hands rendering over from React Three Fiber to this callback.
  useFrame((_, delta) => {
    composer.render(delta)
  }, 1)

  return null
}
