import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { online } from './online'
import { NOISE, shared } from './shaders'
import { settings } from './settings'
import { zoneAt } from './shared/zone'
import { game } from './store'

const HEIGHT = 70
const geometry = new THREE.CylinderGeometry(1, 1, HEIGHT, 128, 1, true).translate(0, HEIGHT / 2 - 6, 0)
const material = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: { uTime: shared.uTime, uPlayer: shared.uPlayer },
  vertexShader: /* glsl */ `
    varying vec3 vWorld;
    void main() {
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform vec3 uPlayer;
    varying vec3 vWorld;
    ${NOISE}
    // Distance to the edge of a honeycomb cell
    float honeycomb(vec2 p) {
      vec2 size = vec2(1.0, 1.7320508);
      vec4 cell = floor(vec4(p, p - vec2(0.5, 0.8660254)) / size.xyxy) + 0.5;
      vec4 local = vec4(p - cell.xy * size, p - (cell.zw + 0.5) * size);
      vec2 q = abs(dot(local.xy, local.xy) < dot(local.zw, local.zw) ? local.xy : local.zw);
      return 0.5 - max(dot(q, vec2(0.5, 0.8660254)), q.x);
    }
    void main() {
      float along = atan(vWorld.z, vWorld.x) * 40.0;
      vec2 p = vec2(along, vWorld.y);
      float away = distance(vWorld, uPlayer);
      float near = exp(-away * 0.06);
      float flow = fbm(vec2(p.x * 0.12 + uTime * 0.1, p.y * 0.08 - uTime * 0.35));
      float cells = 1.0 - smoothstep(0.0, 0.07, honeycomb(p * 0.32));
      float base = exp(-max(vWorld.y + 1.0, 0.0) * 0.7);
      float fade = 1.0 - smoothstep(20.0, 62.0, vWorld.y);

      vec3 color = mix(vec3(0.42, 0.06, 0.95), vec3(1.0, 0.18, 0.75), flow);
      color += vec3(1.0, 0.55, 1.0) * (cells * (0.2 + near * 0.35) + base * 0.35);
      float alpha = (0.08 + flow * 0.24 + cells * (0.12 + near * 0.35) + base * 0.2) * fade;
      alpha *= mix(0.35, 1.0, smoothstep(1.0, 9.0, away)); // stay see-through when walking past it
      gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.85));
    }
  `,
})

/** Without the honeycomb, for slow devices. */
const plainMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: 'varying float vHeight; void main() { vHeight = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying float vHeight; void main() { gl_FragColor = vec4(0.8, 0.2, 0.95, 0.34 * (1.0 - vHeight / 64.0)); }',
})

/** The edge of the safe area. */
export function ZoneWall() {
  const wall = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const { zone } = game.get()
    if (!wall.current) return
    wall.current.visible = zone !== null
    if (!zone) return
    const { x, z, radius } = zoneAt(zone, online.now())
    wall.current.position.set(x, 0, z)
    wall.current.scale.set(Math.max(radius, 0.01), 1, Math.max(radius, 0.01))
  })
  return <mesh ref={wall} geometry={geometry} material={settings.get().graphics === 'low' ? plainMaterial : material} frustumCulled={false} renderOrder={1} visible={false} />
}
