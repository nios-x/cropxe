import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import * as THREE from 'three'
import { AtmospherePass } from './atmosphere'
import { ExtremePass } from './extreme'
import { isRich, settings } from './settings'
import { gradeShader, shared } from './shaders'

/** Bloom on anything brighter than white, then the vignette and shot-kick pass. High adds soft shadows, sunbeams and richer colours; see extreme.ts for the most. */
export function Effects() {
  const { gl, scene, camera, size, viewport } = useThree()

  const composer = useMemo(() => {
    const { graphics } = settings.get()
    const high = isRich(graphics)
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: high ? new THREE.DepthTexture(1, 1) : null })
    const composer = new EffectComposer(gl, target)
    const grade = new ShaderPass(gradeShader)
    const { uKick, uAspect, uScope, uScopeColor } = shared
    Object.assign(grade.uniforms, { uKick, uAspect, uScope, uScopeColor })
    composer.addPass(new RenderPass(scene, camera))
    if (high) composer.addPass(graphics === 'extreme' ? new ExtremePass(camera) : new AtmospherePass(camera))
    grade.uniforms.uRich.value = Number(high)
    if (high) composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), graphics === 'extreme' ? 0.55 : 0.45, 0.5, 1))
    composer.addPass(grade)
    composer.addPass(new OutputPass())
    return composer
  }, [gl, scene, camera])

  useEffect(() => {
    composer.setPixelRatio(viewport.dpr)
    composer.setSize(size.width, size.height)
    shared.uAspect.value = size.width / size.height
    const grade = composer.passes.find((pass) => pass instanceof ShaderPass)
    grade?.uniforms.uPixel.value.set(1 / (size.width * viewport.dpr), 1 / (size.height * viewport.dpr))
  }, [composer, size, viewport.dpr])

  // A priority above 0 hands rendering over from React Three Fiber to this callback.
  useFrame((_, delta) => {
    composer.render(delta)
  }, 1)

  return null
}
