import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { GunModel } from './gunModel'
import { flatten } from './lite'
import { online } from './online'
import { settings } from './settings'
import { shared } from './shaders'
import { ARMOUR, MEDKIT, type LootItem } from './shared/loot'
import { WEAPONS } from './shared/weapons'

const MOST = 400
const GLOW_HEIGHT = 5
const FLOAT = 1.15 // height of an item above the floor, clear of the grass

export const lootName = (kind: number) =>
  WEAPONS[kind]?.name ?? (kind === ARMOUR ? 'Armour' : kind === MEDKIT ? 'Medkit' : 'Gloo walls')
export const lootColor = (kind: number) =>
  WEAPONS[kind] ? '#ffd23d' : kind === ARMOUR ? '#5b9dff' : kind === MEDKIT ? '#4ade80' : '#8fe3ff'

/** What lies on the ground right now. */
export const groundLoot = new Map<number, LootItem>()

const glowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: { uTime: shared.uTime },
  vertexShader: /* glsl */ `
    varying vec3 vColor;
    varying float vUp, vFar;
    void main() {
      vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vColor = instanceColor;
      vUp = uv.y;
      vFar = distance(world.xyz, cameraPosition);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vColor;
    varying float vUp, vFar;
    void main() {
      float rising = 0.85 + 0.15 * sin(vUp * 14.0 - uTime * 5.0);
      float ring = smoothstep(0.02, 0.0, vUp) * 0.5;
      // Clearer from afar, where the item itself is too small to see
      float strength = mix(0.35, 0.85, smoothstep(4.0, 30.0, vFar));
      float alpha = (pow(max(1.0 - vUp, 0.0), 1.4) * strength * rising + ring) * smoothstep(190.0, 110.0, vFar);
      gl_FragColor = vec4(vColor * 1.25, alpha);
    }
  `,
})

const paint = (color: string, glow = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, emissive: color, emissiveIntensity: glow })

function block(parent: THREE.Object3D, material: THREE.Material, size: [number, number, number], at: [number, number, number]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...at)
  parent.add(mesh)
  return mesh
}

function createMedkit() {
  const kit = new THREE.Group()
  const [shell, dark, sign] = [paint('#f1efe8'), paint('#39434f'), paint('#22c55e', 0.7)]
  block(kit, shell, [0.52, 0.34, 0.2], [0, 0, 0])
  block(kit, dark, [0.54, 0.03, 0.21], [0, 0.07, 0])
  block(kit, dark, [0.2, 0.035, 0.05], [0, 0.23, 0])
  for (const x of [-0.085, 0.085]) block(kit, dark, [0.03, 0.07, 0.05], [x, 0.195, 0])
  for (const z of [-0.102, 0.102]) {
    block(kit, sign, [0.17, 0.055, 0.012], [0, -0.045, z])
    block(kit, sign, [0.055, 0.17, 0.012], [0, -0.045, z])
  }
  return kit
}

function createArmour() {
  const vest = new THREE.Group()
  const outline = new THREE.Shape()
  // Half of a vest from the neck down; the other half is its mirror image
  const half = [[0.08, 0.2], [0.13, 0.29], [0.21, 0.27], [0.19, 0.12], [0.25, 0.03], [0.24, -0.27], [0, -0.3]]
  outline.moveTo(0, 0.13)
  for (const [x, y] of half) outline.lineTo(x, y)
  for (const [x, y] of half.toReversed().slice(1)) outline.lineTo(-x, y)
  const [cloth, plate, light] = [paint('#27354d'), paint('#5d7394'), paint('#5b9dff', 1.2)]
  const shape = new THREE.ExtrudeGeometry(outline, { depth: 0.1, bevelSize: 0.02, bevelThickness: 0.025, bevelSegments: 2 }).translate(0, 0, -0.05)
  vest.add(new THREE.Mesh(shape, cloth))
  for (const z of [-0.085, 0.085]) {
    block(vest, plate, [0.32, 0.2, 0.04], [0, 0, z])
    block(vest, plate, [0.36, 0.1, 0.04], [0, -0.18, z])
    block(vest, light, [0.14, 0.02, 0.045], [0, 0.06, z])
  }
  return vest
}

function createWallPack() {
  const pack = new THREE.Group()
  const [frame, ice] = [paint('#2b3644'), paint('#7fdcff', 0.55)]
  ice.roughness = 0.12
  block(pack, frame, [0.5, 0.07, 0.24], [0, -0.17, 0])
  for (const [x, height, lean] of [[-0.14, 0.34, 0.12], [0.02, 0.44, -0.04], [0.17, 0.3, -0.16]]) {
    block(pack, ice, [0.13, height, 0.13], [x, height / 2 - 0.15, 0]).rotation.z = lean
  }
  return pack
}

/** Guns and supplies to find in a battleground. You take them by walking over them. */
export function GroundLoot({ guns }: { guns: GunModel[] }) {
  const { group, glow, models, shapes } = useMemo(() => {
    const glow = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.34, 0.34, GLOW_HEIGHT, 20, 1, true).translate(0, GLOW_HEIGHT / 2 + 0.04, 0), glowMaterial, MOST)
    glow.setColorAt(0, new THREE.Color())
    glow.frustumCulled = false
    glow.count = 0
    glow.renderOrder = 1
    const shapes = [
      ...guns.map(({ object }) => {
        const gun = object.clone()
        gun.visible = true
        gun.scale.setScalar(1.45)
        gun.rotation.x = 0.28
        return new THREE.Group().add(gun)
      }),
      ...[createArmour(), createMedkit(), createWallPack()].map((model) => (settings.get().graphics === 'low' ? new THREE.Group().add(flatten(model)) : model)),
    ]
    const group = new THREE.Group().add(glow)
    return { group, glow, shapes, models: new Map<number, THREE.Object3D>() }
  }, [guns])

  useEffect(() => {
    const color = new THREE.Color()
    const place = new THREE.Matrix4()
    const relight = () => {
      glow.count = Math.min(MOST, groundLoot.size)
      let i = 0
      for (const { kind, x, y, z } of groundLoot.values()) {
        if (i >= MOST) break
        glow.setMatrixAt(i, place.makeTranslation(x, y, z))
        glow.setColorAt(i++, color.set(lootColor(kind)))
      }
      glow.instanceMatrix.needsUpdate = true
      glow.instanceColor!.needsUpdate = true
    }
    const remove = (id: number) => {
      const model = models.get(id)
      if (model) group.remove(model)
      models.delete(id)
      groundLoot.delete(id)
    }
    return online.listen((message) => {
      if (message.t === 'match' || message.t === 'round' || message.t === 'matchEnd') for (const id of [...groundLoot.keys()]) remove(id)
      else if (message.t === 'taken') remove(message.id)
      else if (message.t === 'loot') {
        for (const item of message.items) {
          const model = shapes[item.kind].clone()
          model.position.set(item.x, item.y + FLOAT, item.z)
          groundLoot.set(item.id, item)
          models.set(item.id, model)
        }
      } else return
      relight()
    })
  }, [glow, group, models, shapes])

  useFrame(({ camera, clock }) => {
    if (models.size === 0) return
    const reach = settings.get().graphics === 'low' ? 32 : 60
    const time = clock.elapsedTime
    for (const [id, model] of models) {
      // Only what is close by is in the scene at all
      const near = model.position.distanceTo(camera.position) < reach
      if (near !== (model.parent === group)) {
        if (near) group.add(model)
        else group.remove(model)
      }
      if (!near) continue
      model.rotation.y = time * 1.1 + id
      model.position.y = groundLoot.get(id)!.y + FLOAT + Math.sin(time * 2 + id) * 0.05
    }
  })

  return <primitive object={group} />
}
