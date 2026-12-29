import * as THREE from 'three'
import { SKIN_IDS, type SkinId } from './shared/skins'

/** Made by tools/agents.mjs: a light version for a distance, and a detailed one for up close. */
export const AGENTS_URL = '/agents.glb'
/** The same with very few triangles, made by tools/lite.mjs. */
export const AGENTS_LITE_URL = '/agents-lite.glb'
export const AGENTS_NEAR_URL = '/agents-near.glb'

type PartName =
  | 'head' | 'torso' | 'arms' | 'flow'
  | 'thighLeft' | 'thighRight' | 'shinLeft' | 'shinRight'
  /** The arms as you see your own: relative to the middle of the gun. */
  | 'viewLeft' | 'viewRight'
export type Agent = Partial<Record<PartName, THREE.BufferGeometry>>

export const agents = {
  lite: null as Record<SkinId, Agent> | null,
  far: null as Record<SkinId, Agent> | null,
  near: null as Record<SkinId, Agent> | null,
}

export function readAgents(scene: THREE.Object3D) {
  const found = Object.fromEntries(SKIN_IDS.map((id) => [id, {}])) as Record<SkinId, Agent>
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    const [id, part] = object.name.split('-') as [SkinId, PartName]
    if (found[id]) found[id][part] = object.geometry
  })
  return found
}

type Options = {
  /** Outlines the body in the colour of its team. */
  team?: THREE.Color
  /** Squeezes the depth, so that your own hands never poke into walls. */
  inHand?: boolean
  /** Without reflections, for slow devices. */
  simple: boolean
}

/** Colour, roughness, metal and glow all come from the vertices. */
export function createAgentMaterial({ team, inHand, simple }: Options) {
  const material = simple
    ? new THREE.MeshLambertMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({ vertexColors: true })
  material.defines = { ...material.defines, ...(team && { TEAM: 1 }), ...(inHand && { IN_HAND: 1 }) }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTeam = { value: team ?? new THREE.Color() }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 _surface;\nvarying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = _surface;\nvColor.rgb = pow(vColor.rgb, vec3(2.2));')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        #ifdef IN_HAND
          gl_Position.z = (gl_Position.z + gl_Position.w) * 0.02 - gl_Position.w;
        #endif
      `,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;\nuniform vec3 uTeam;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        totalEmissiveRadiance += vColor.rgb * vSurface.z * 1.5;
        #ifdef TEAM
          float rim = pow(max(1.0 - abs(dot(normalize(vViewPosition), normal)), 0.0), 2.5);
          totalEmissiveRadiance += uTeam * rim * 0.7;
        #endif
      `,
      )
  }
  return material
}
