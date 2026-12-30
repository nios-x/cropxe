import * as THREE from 'three'
import { audio } from './audio'
import type { Shot } from './localPlayer'
import { aimDirection, shotRandom, spreadDirection } from './shared/player'
import { HELD } from './shared/weapons'
import type { WeaponFx } from './weaponFx'

const COLORS = HELD.map(({ color }) => new THREE.Color(color))

/**
 * Draws a shot and plays its sound. The spread is worked out the same way as on the server, so
 * what you see is what it judges. `heardAt` is null for your own gun.
 */
export function drawShot(fx: WeaponFx, { shooter, input, ads, eye }: Shot, muzzle: THREE.Vector3, heardAt: THREE.Vector3 | null) {
  const { fire, damage } = HELD[input.weapon]
  const color = COLORS[input.weapon]
  const aim = aimDirection(input.yaw, input.pitch)
  if (fire.kind === 'melee') {
    const stab = ads > 0
    fx.slash(shooter, eye, aim, fire.range, color, stab ? fire.stab.damage : damage)
    return audio.swing(stab, heardAt ?? undefined)
  }
  if (fire.kind === 'bolt') {
    const random = shotRandom(shooter, input.seq)
    for (let i = 0; i < fire.pellets; i++) {
      const direction = spreadDirection(aim, fire.spread * (1 - ads * 0.6), random)
      // One energy wave per shotgun blast, not one per pellet
      fx.bolt(shooter, eye, direction, muzzle, fire.speed, color, damage, fire.pellets > 1 && i === 0)
    }
  } else if (fire.kind === 'rail') {
    fx.rail(shooter, eye, aim, muzzle, color, damage)
  } else if (fire.kind === 'orb') {
    fx.orb(shooter, eye, aim, muzzle, fire.speed, fire.bounces, color, damage)
  }
  audio.shot(input.weapon, heardAt ?? undefined)
}

/** Draws the Arc Lance's lightning for one frame. */
export function drawArc(fx: WeaponFx, { shooter, input, eye }: Shot, muzzle: THREE.Vector3, heardAt: THREE.Vector3 | null, delta: number) {
  const { fire, damage } = HELD[input.weapon]
  if (fire.kind !== 'arc') return
  const aim = aimDirection(input.yaw, input.pitch)
  fx.lightning(shooter, eye, aim, muzzle, fire.range, COLORS[input.weapon], damage, delta)
  audio.arc(shooter, heardAt ?? undefined)
}
