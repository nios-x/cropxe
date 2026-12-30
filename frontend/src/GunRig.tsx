import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { agents, createAgentMaterial } from './agents'
import { audio } from './audio'
import { online } from './online'
import { settings } from './settings'
import { STAGE_FOV } from './stage'
import { controls } from './controls'
import type { GlooWalls } from './glooWalls'
import type { GunModel } from './gunModel'
import { HAND_SIZE } from './hands'
import { createStreak, spinKnife } from './knifeModel'
import type { LocalPlayer } from './localPlayer'
import { shared } from './shaders'
import { HELD, MELEE } from './shared/weapons'
import { drawArc, drawShot } from './shots'
import { game, isInGame } from './store'
import { crosshair } from './view'
import type { WeaponFx } from './weaponFx'

const INSPECT_TIME = 2.6 // seconds
const DRAW_TIME = 0.42
const BASE_FOV = 75
/** Where the left hand holds each kind of gun, relative to how it was modelled. */
const GRIPS: Record<string, [number, number, number]> = {
  '/astro_guns.glb': [0.025, 0.015, -0.1],
  '/space_gun.glb': [0.05, -0.05, 0.19],
  '/sci_fi_gun.glb': [0.03, 0.01, -0.03],
}

type Props = { fx: WeaponFx; walls: GlooWalls; local: LocalPlayer; guns: GunModel[] }

/** The gun in your own hands, aiming, and the effects of everybody's shots. */
export function GunRig({ fx, walls, local, guns }: Props) {
  const rig = useRef<THREE.Group>(null)
  const hand = useRef<THREE.Group>(null)
  const light = useRef<THREE.PointLight>(null)
  const arms = useMemo(() => {
    const material = createAgentMaterial({ inHand: true, simple: settings.get().graphics === 'low' })
    const [left, right] = [0, 1].map(() => new THREE.Mesh(new THREE.BufferGeometry(), material))
    left.frustumCulled = right.frustumCulled = false
    left.scale.setScalar(HAND_SIZE)
    right.scale.setScalar(HAND_SIZE)
    return { left, right }
  }, [])
  const streak = useMemo(createStreak, [])
  const state = useRef({
    drawn: -1, // which gun is in hand
    dip: 0,
    recoil: 0,
    stride: 0,
    last: new THREE.Vector3(),
    muzzle: new THREE.Vector3(),
    aim: new THREE.Vector3(),
    /** Seconds since the knife was last swung, which way, and whether it was a stab. */
    swing: Infinity,
    side: 1,
    stab: false,
    /** The slash with one key, which has more of a flourish. */
    showy: false,
    /** Seconds since the weapon was drawn, and since you began to look at it from all sides. */
    out: Infinity,
    inspect: Infinity,
    /** A spring that is pushed down when you land, and a lean to the side you walk to. */
    sag: 0,
    sagSpeed: 0,
    airborne: 0,
    lean: 0,
    roll: 0,
  })

  // Runs after the player has moved the camera, because <GunRig> comes after <Player>.
  // Per-frame animation state lives in the guns themselves, outside React.
  // oxlint-disable-next-line react/immutability
  useFrame(({ camera, size }, frameDelta) => {
    if (!rig.current || !hand.current || !light.current) return
    const delta = Math.min(frameDelta, 0.1)
    const s = state.current
    const { screen, dead, ready, weapon: index, players, you } = game.get()
    const eye = camera.position
    const present = isInGame(screen) && !dead && eye.distanceTo(local.seen) < 0.3
    const active = present
    const weapon = HELD[index]
    const knife = index === MELEE
    const gun = guns[index]

    shared.uTime.value += delta
    shared.uPlayer.value.copy(eye)
    shared.uKick.value *= Math.exp(-9 * delta)

    // Until everything has been drawn once, all guns stay "visible" (but undrawn, as uReveal is
    // 0), so that their shaders compile during loading instead of when you first switch.
    if (!ready || s.drawn !== index) {
      guns.forEach((other, i) => {
        other.object.visible = !ready || i === index
        other.uniforms.uReveal.value = 0
      })
      if (active && ready) audio.draw(knife)
      s.out = 0
      s.inspect = Infinity
      s.drawn = ready ? index : -1
    }
    const ads = active ? local.control.ads : 0
    const { uReveal, uHeat } = gun.uniforms
    uReveal.value = active && local.control.weapon === index ? local.control.drawn : 0
    uHeat.value *= Math.exp(-5 * delta)
    s.recoil *= Math.exp(-11 * delta)

    // Aiming: zoom in, slow the mouse down to match, and look through the lens if there is one.
    const lens = weapon.scoped ? THREE.MathUtils.smoothstep(ads, 0.6, 0.95) : 0
    shared.uScope.value = lens
    shared.uScopeColor.value.copy(gun.color)
    rig.current.visible = active || !ready
    hand.current.visible = lens < 0.3
    const magnification = 1 + (weapon.zoom - 1) * ads
    const halfView = Math.tan(THREE.MathUtils.degToRad((screen === 'home' ? STAGE_FOV : BASE_FOV) / 2)) / magnification
    const fov = THREE.MathUtils.radToDeg(Math.atan(halfView)) * 2
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - fov) > 1e-3) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    controls.sensitivity = settings.get().sensitivity / magnification

    // The gun trails slightly behind the camera, bobs with each step and kicks when fired.
    const moved = (eye.x - s.last.x) * Math.cos(camera.rotation.y) - (eye.z - s.last.z) * Math.sin(camera.rotation.y)
    s.lean += (THREE.MathUtils.clamp(moved / delta / 7, -1, 1) - s.lean) * (1 - Math.exp(-7 * delta))
    const { grounded } = local.body
    if (grounded && s.airborne > 0.2) s.sagSpeed -= Math.min(1.5, 0.5 + s.airborne)
    s.airborne = grounded ? 0 : s.airborne + delta
    const step = Math.min(delta, 0.03)
    s.sagSpeed += (-190 * s.sag - 17 * s.sagSpeed) * step
    s.sag += s.sagSpeed * step
    s.stride += Math.min(Math.hypot(eye.x - s.last.x, eye.z - s.last.z), 1)
    s.last.copy(eye)
    rig.current.position.copy(eye)
    rig.current.quaternion.slerp(camera.quaternion, 1 - Math.exp(-28 * delta))
    const hip = 1 - ads
    const [x, y, z] = weapon.offset
    hand.current.position.set(
      (x + Math.sin(s.stride * 1.6) * 0.012) * hip,
      (y + 0.045 * hip) * (1 - ads * 0.25) - Math.abs(Math.cos(s.stride * 1.6)) * 0.014 * hip - (1 - uReveal.value) * 0.08,
      z + s.recoil * 0.09,
    )
    s.roll *= Math.exp(-9 * delta)
    const time = shared.uTime.value
    hand.current.position.y += (s.sag + Math.sin(time * 1.7) * 0.0022) * hip + Math.min(s.airborne, 0.5) * 0.05 * hip
    hand.current.rotation.set(
      s.recoil * 0.12 + s.sag * 1.4 * hip + Math.sin(time * 1.7 + 0.6) * 0.004 * hip,
      0.04 * hip + Math.sin(s.stride * 1.6) * 0.014 * hip,
      s.roll * (0.3 + 0.7 * hip) - s.lean * 0.07 * hip + Math.sin(s.stride * 1.6) * 0.018 * hip,
    )

    // Reloading: the gun tips over while the left hand fetches a new magazine
    const { reloading } = local.control
    const loaded = 1 - reloading / weapon.reload
    s.dip += ((reloading > 0 && loaded < 0.88 ? 1 : 0) - s.dip) * (1 - Math.exp(-11 * delta))
    hand.current.position.y -= s.dip * 0.035
    hand.current.rotation.x += s.dip * 0.22
    hand.current.rotation.z += s.dip * 0.5
    const fetch = reloading > 0 ? Math.sin(Math.PI * THREE.MathUtils.clamp((loaded - 0.1) / 0.5, 0, 1)) : 0
    if (reloading > 0) {
      // The magazine clicks in, and then the bolt is pulled back
      const click = bump(loaded, 0.58, 0.7)
      const pull = bump(loaded, 0.8, 0.97)
      hand.current.position.y += click * 0.028
      hand.current.position.z += pull * 0.045
      hand.current.rotation.x += click * 0.12 + pull * 0.1
      hand.current.rotation.z -= pull * 0.22
    }
    const { left, right } = arms
    left.visible = !knife || !ready
    s.swing += delta
    const swung = Math.min(1, s.swing / (s.showy ? 0.62 : s.stab ? 0.5 : 0.34))
    if (knife && swung < 1) (s.showy ? sweepKnife : swingKnife)(hand.current, swung, s.stab, s.side)
    s.out += delta
    s.inspect += delta
    if (controls.inspecting) s.inspect = 0
    controls.inspecting = false
    if (ads > 0.05 || reloading > 0 || s.swing < 0.4 || s.recoil > 0.2) s.inspect = Infinity
    const looked = Math.min(1, s.inspect / INSPECT_TIME)
    inspect(hand.current, looked, knife)
    if (!knife && s.out < DRAW_TIME) {
      // Swings up from below
      const low = (1 - s.out / DRAW_TIME) ** 2.4
      hand.current.position.y -= low * 0.26
      hand.current.position.x += low * 0.07
      hand.current.rotation.x -= low * 0.95
      hand.current.rotation.z += low * 0.6
    }
    if (knife) {
      // Twirls around the finger when you take it out, and twice when you show it off
      const twirl = 1 - Math.min(1, s.out / (controls.slashing ? 0.25 : 0.5))
      const show = THREE.MathUtils.smootherstep(looked, 0.08, 0.36) + THREE.MathUtils.smootherstep(looked, 0.72, 0.95)
      spinKnife(gun.object, (looked < 1 ? show : 1 - twirl ** 2.2 + (s.showy ? THREE.MathUtils.smootherstep(swung, 0.4, 0.92) * 2 : 0)) * Math.PI * 2)
    }
    streak.mesh.visible = !ready || (knife && !s.stab && swung < 1)
    // Flat in front of you, or steep across the whole view
    if (s.showy) streak.mesh.rotation.set(-1.18, 0, 0.62, 'ZYX')
    else streak.mesh.rotation.set(-1.05, s.side * 0.35, 0, 'XYZ')
    streak.mesh.scale.setScalar(s.showy ? 1.25 : 1)
    streak.uniforms.uTime.value = s.showy ? Math.min(1, swung * 1.7) : swung
    streak.uniforms.uSide.value = s.side
    const [gripX, gripY, gripZ] = GRIPS[weapon.url] ?? [0, 0, 0]
    left.position.set(gripX - 0.08 * fetch, gripY - 0.34 * fetch, gripZ + 0.12 * fetch)
    left.rotation.x = -0.5 * fetch
    const agent = (agents.near ?? agents.far)![(screen === 'match' && players[you]?.skin) || online.look.skin]
    left.geometry = agent.viewLeft!
    right.geometry = agent.viewRight!
    rig.current.updateMatrixWorld(true)
    s.muzzle.copy(gun.muzzle).applyMatrix4(hand.current.matrixWorld)

    const shots = local.shots.splice(0)
    const arc = shots.findLast(({ input }) => HELD[input.weapon].fire.kind === 'arc')
    if (arc) drawArc(fx, arc, s.muzzle, null, delta)
    for (const shot of shots) if (HELD[shot.input.weapon].fire.kind !== 'arc') drawShot(fx, shot, s.muzzle, null)
    if (shots.length > 0 && knife) {
      s.swing = 0
      s.stab = shots[0].ads > 0
      s.showy = controls.slashing && !s.stab
      s.side = s.showy ? 1 : -s.side
      if (s.showy) shared.uKick.value = Math.max(shared.uKick.value, 0.3)
      controls.slashed()
    } else if (shots.length > 0) {
      const { recoil } = weapon
      if (lens < 0.3) fx.flash(s.muzzle, 0.14 + recoil * 0.14, gun.color)
      uHeat.value = arc ? 0.5 : 1
      s.recoil = Math.min(1.5, Math.max(s.recoil, recoil))
      s.roll = (Math.random() - 0.5) * Math.min(1, recoil) * 0.16
      shared.uKick.value = Math.max(shared.uKick.value, Math.min(1, recoil))
    }

    camera.getWorldDirection(s.aim)
    const { fire } = weapon
    const stray = fire.kind === 'bolt' ? fire.spread * (1 - ads * 0.6) : 0
    crosshair.spread = (stray * size.height) / 2 / halfView
    crosshair.kick = s.recoil
    crosshair.hidden = lens > 0.3 || !present
    crosshair.lens = settings.get().graphics === 'low' ? lens : 0
    crosshair.onEnemy = active && fx.onTarget(game.get().you, eye, s.aim, 'range' in fire ? fire.range : 200)
    light.current.position.copy(s.muzzle).addScaledVector(s.aim, 0.6)
    light.current.color.copy(gun.color)
    light.current.intensity = active ? uHeat.value * 3 : 0

    walls.update(delta)
    fx.update(delta)
  })

  return (
    <>
      <group ref={rig}>
        <group ref={hand}>
          <primitive object={arms.left} />
          <primitive object={arms.right} />
          {guns.map((gun, i) => (
            <primitive key={HELD[i].name} object={gun.object} />
          ))}
        </group>
        <primitive object={streak.mesh} position={[0, -0.12, -0.42]} />
      </group>
      <pointLight ref={light} intensity={0} distance={14} />
      <primitive object={walls.group} />
      <primitive object={fx.group} />
    </>
  )
}

/** Rises from 0 to 1 and falls back again while `t` goes from `from` to `to`. */
const bump = (t: number, from: number, to: number) => Math.sin(Math.PI * THREE.MathUtils.clamp((t - from) / (to - from), 0, 1))

/** Holds what is in hand up to your eyes and turns it over. `t` runs from 0 to 1. */
function inspect({ position, rotation }: THREE.Object3D, t: number, knife: boolean) {
  if (t >= 1) return
  const { smootherstep } = THREE.MathUtils
  const up = smootherstep(t, 0, 0.16) * (1 - smootherstep(t, 0.86, 1))
  const over = smootherstep(t, 0.44, 0.62) * up
  position.x -= up * (knife ? 0.13 : 0.09)
  position.y += up * (knife ? 0.1 : 0.03)
  position.z -= up * (knife ? 0.1 : 0)
  rotation.y += up * (knife ? 0.75 : 0.85) - over * (knife ? 1.3 : 1.2)
  rotation.z += over * (knife ? 0.35 : -0.5)
  rotation.x += up * 0.15
}

/** One big cut from the upper right to the lower left; the knife spins around the finger on its way back. */
function sweepKnife({ position, rotation }: THREE.Object3D, t: number) {
  const { smootherstep } = THREE.MathUtils
  const cut = smootherstep(t, 0.04, 0.4)
  const on = smootherstep(t, 0, 0.1) * (1 - smootherstep(t, 0.48, 1))
  position.x += (0.05 - 0.33 * cut) * on
  position.y += (0.18 - 0.17 * cut) * on
  position.z -= (0.06 + 0.16 * Math.sin(Math.PI * cut)) * on
  rotation.x -= (0.1 + 0.35 * cut) * on
  rotation.y += (0.15 + 0.55 * cut) * on
  rotation.z += (1.25 * cut - 0.5) * on
}

/** `t` runs from 0 to 1. A slash goes across the view, a stab pulls back and then shoots forward. */
function swingKnife({ position, rotation }: THREE.Object3D, t: number, stab: boolean, side: number) {
  const out = Math.sin(Math.PI * t)
  if (stab) {
    const push = t < 0.25 ? -1.2 * t : Math.sin((Math.PI * (t - 0.25)) / 0.75)
    position.x -= push * 0.16
    position.y += push * 0.05
    position.z -= push * 0.34
    rotation.x -= push * 0.55
    return
  }
  // The arm always comes from the right: only the wrist turns the blade past the middle
  const across = side * (1 - 2 * (1 - (1 - t) ** 3))
  position.x += (across * 0.24 - 0.08) * out
  position.y += 0.09 * out
  position.z -= 0.16 * out
  rotation.y += (0.42 - across * 0.28) * out
  rotation.z += (side * 0.75 + 0.2) * out
  rotation.x -= 0.25 * out
}
