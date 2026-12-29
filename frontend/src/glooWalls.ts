import * as THREE from 'three'
import type { Octree } from 'three/examples/jsm/math/Octree.js'
import { audio } from './audio'
import { SKY } from './environment'
import { settings } from './settings'
import { NOISE, shared } from './shaders'
import type { CollisionWorld } from './shared/collisionWorld'
import { WALLS_PER_PLAYER, WALL_HEALTH } from './shared/constants'
import { buildWallSolid, findWallPlace, wallGeometry, type WallPlace } from './shared/wallShape'

const GROW_TIME = 0.35

type Wall = {
  id: number
  mesh: THREE.Mesh
  solid: Octree
  health: number
  age: number
  uniforms: { uDamage: { value: number }; uFlash: { value: number }; uSeed: { value: number } }
}

const createIceMaterial = (uniforms: Wall['uniforms']) =>
  new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { ...uniforms, uTime: shared.uTime },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vWorld;
      varying vec3 vNormalWorld;
      void main() {
        vUv = uv;
        vLocal = position;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uDamage, uFlash, uSeed;
      varying vec2 vUv;
      varying vec3 vLocal;
      varying vec3 vWorld;
      varying vec3 vNormalWorld;
      ${NOISE}
      ${SKY}
      // Distance to the border between two random cells: a web of cracks
      float cracks(vec2 p) {
        vec2 cell = floor(p), f = fract(p);
        float first = 8.0, second = 8.0;
        for (int y = -1; y <= 1; y++) {
          for (int x = -1; x <= 1; x++) {
            vec2 o = vec2(x, y);
            vec2 id = cell + o + uSeed;
            float d = length(o + vec2(hash(id), hash(id + 17.0)) - f);
            if (d < first) { second = first; first = d; }
            else if (d < second) second = d;
          }
        }
        return second - first;
      }
      void main() {
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 normal = normalize(vNormalWorld);
        vec2 face = vec2(vLocal.x + vLocal.z, vLocal.y);

        // Look a little way into the ice: two parallax layers of frozen swirls
        vec2 slip = vec2(dot(view, normalize(cross(vec3(0, 1, 0), normal) + 1e-4)), view.y);
        float inner = fbm(face * 2.2 - slip * 0.35 + uSeed);
        float deeper = fbm(face * 4.0 - slip * 0.9 + uSeed * 2.0);
        vec3 color = mix(vec3(0.0, 0.16, 0.5), vec3(0.12, 0.62, 0.95), smoothstep(0.25, 0.75, inner));
        color += vec3(0.75, 0.95, 1.0) * pow(deeper, 5.0) * 1.1;

        float sun = max(dot(normal, SUN), 0.0);
        color *= 0.6 + sun * 0.75;

        float fresnel = pow(max(1.0 - max(dot(normal, view), 0.0), 0.0), 3.0);
        vec3 mirrored = reflect(-view, normal);
        mirrored.y = abs(mirrored.y);
        color = mix(color, skyColor(mirrored), 0.06 + fresnel * 0.45);
        color += vec3(1.0, 0.95, 0.85) * pow(max(dot(mirrored, SUN), 0.0), 60.0) * 2.0;

        // Frost creeping up from the ground and along the top
        float frost = smoothstep(0.45, 0.0, vLocal.y) + smoothstep(2.1, 2.9, vLocal.y) * 0.6;
        color = mix(color, vec3(0.92, 0.98, 1.0), clamp(frost * (0.4 + fbm(face * 7.0)), 0.0, 0.85));

        // Bright, slightly uneven edges on every slab
        vec2 border = min(vUv, 1.0 - vUv) * vec2(1.0, 2.8);
        float edge = min(border.x, border.y) + (fbm(face * 5.0) - 0.5) * 0.03;
        color += vec3(0.45, 0.85, 1.0) * (1.0 - smoothstep(0.0, 0.06, edge)) * 0.8;

        // Cracks spread and glow as the wall takes damage
        float web = min(cracks(face * 1.7), cracks(face * 3.9) * 1.4);
        float line = 1.0 - smoothstep(0.0, 0.015 + uDamage * 0.05, web);
        float spread = smoothstep(1.0 - uDamage * 1.15, 1.15 - uDamage * 1.15, noise(face * 1.1 + uSeed));
        color += vec3(0.8, 0.97, 1.0) * line * spread * 1.6;
        color += vec3(0.5, 0.85, 1.0) * uFlash * 0.8;

        gl_FragColor = vec4(addHaze(color, vWorld), 0.92 + fresnel * 0.08);
      }
    `,
  })

/** Plain ice, for slow devices. */
const createPlainIce = (uniforms: Wall['uniforms']) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying float vLight, vHeight;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vHeight = position.y;
        vLight = 0.7 + 0.3 * max(dot(normalize(mat3(modelMatrix) * normal), vec3(0.6, 0.65, 0.45)), 0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDamage, uFlash;
      varying float vLight, vHeight;
      varying vec2 vUv;
      void main() {
        vec2 border = min(vUv, 1.0 - vUv);
        float edge = 1.0 - smoothstep(0.0, 0.07, min(border.x, border.y * 2.0));
        vec3 color = mix(vec3(0.2, 0.62, 0.92), vec3(0.75, 0.93, 1.0), edge * 0.7 + 0.25 * smoothstep(0.8, 0.0, vHeight));
        color = mix(color, vec3(0.93, 0.97, 1.0), uDamage * 0.6) * vLight + uFlash * 0.3;
        gl_FragColor = vec4(pow(color, vec3(0.85)), 1.0);
      }
    `,
  })

/** Ice walls players raise for cover. They are solid, and break when shot enough. */
export class GlooWalls {
  readonly group = new THREE.Group()
  /** Called with the middle of a wall when it shatters. */
  onShatter: (center: THREE.Vector3) => void = () => {}
  onRaise: (base: THREE.Vector3) => void = () => {}
  private world: CollisionWorld
  private walls: Wall[] = []
  private nextId = 1

  constructor(world: CollisionWorld) {
    this.world = world
  }

  /** Raises your own wall in practice mode. Returns whether there was room. */
  place(eye: THREE.Vector3, yaw: number) {
    const place = findWallPlace(this.world, eye, yaw)
    if (!place) return false
    if (this.walls.length >= WALLS_PER_PLAYER) this.shatter(this.walls[0])
    this.add(this.nextId++, place)
    return true
  }

  add(id: number, place: WallPlace) {
    const uniforms = {
      uDamage: { value: 0 },
      uFlash: { value: 1 },
      uSeed: { value: Math.random() * 50 },
    }
    const mesh = new THREE.Mesh(wallGeometry, (settings.get().graphics === 'low' ? createPlainIce : createIceMaterial)(uniforms))
    mesh.position.set(place.x, place.y, place.z)
    mesh.rotation.y = place.yaw
    mesh.scale.y = 0.01
    mesh.castShadow = true
    const solid = buildWallSolid(place)
    this.world.add(solid)
    this.group.add(mesh)
    this.walls.push({ id, mesh, solid, health: WALL_HEALTH, age: 0, uniforms })
    audio.wallRaise(mesh.position)
    this.onRaise(mesh.position)
  }

  damage(solid: Octree, amount: number) {
    const wall = this.walls.find((candidate) => candidate.solid === solid)
    if (wall) this.setHealth(wall.id, wall.health - amount)
  }

  setHealth(id: number, health: number) {
    const wall = this.walls.find((candidate) => candidate.id === id)
    if (!wall) return
    wall.health = health
    wall.uniforms.uDamage.value = 1 - Math.max(0, health) / WALL_HEALTH
    wall.uniforms.uFlash.value = Math.max(wall.uniforms.uFlash.value, 0.5)
    if (health <= 0) this.shatter(wall)
    else audio.wallCrack(wall.mesh.position)
  }

  clear() {
    for (const wall of this.walls) this.remove(wall)
  }

  update(delta: number) {
    for (const wall of this.walls) {
      wall.uniforms.uFlash.value *= Math.exp(-6 * delta)
      if (wall.age >= 1) continue
      wall.age = Math.min(1, wall.age + delta / GROW_TIME)
      // Shoots up, overshoots slightly, then settles
      const t = wall.age - 1
      wall.mesh.scale.y = Math.max(0.01, 1 + 2.7 * t * t * t + 1.7 * t * t)
      if (wall.age === 1) shared.shadowsDirty = true
    }
  }

  private shatter(wall: Wall) {
    this.remove(wall)
    audio.wallShatter(wall.mesh.position)
    this.onShatter(wall.mesh.position.clone().setY(wall.mesh.position.y + 1.2))
  }

  private remove(wall: Wall) {
    this.walls = this.walls.filter((other) => other !== wall)
    this.world.remove(wall.solid)
    this.group.remove(wall.mesh)
    ;(wall.mesh.material as THREE.Material).dispose()
    shared.shadowsDirty = true
  }
}
