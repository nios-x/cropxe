import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { audio } from './audio'
import { Character, TEAM_COLORS } from './character'
import type { GunModel } from './gunModel'
import type { LocalPlayer } from './localPlayer'
import { LITE_FOG } from './lite'
import { online } from './online'
import { settings } from './settings'
import { shake, viewYaw } from './view'
import { drawArc, drawShot } from './shots'
import type { CollisionWorld } from './shared/collisionWorld'
import { hitPlayer, type Stance } from './shared/player'
import { POWER_OF } from './shared/powers'
import { SKINS, type SkinId } from './shared/skins'
import { DANCE } from './shared/sayings'
import type { PlayerState } from './shared/protocol'
import { MELEE } from './shared/weapons'
import { game } from './store'
import type { WeaponFx } from './weaponFx'

const DOWN = new THREE.Vector3(0, -1, 0)
const HEARD = 24 // whoever is further away and out of sight needs no moving

type Props = { fx: WeaponFx; world: CollisionWorld; local: LocalPlayer; guns: GunModel[] }

/** Everybody else in the match, and their shots. */
export function Characters({ fx, world, local, guns }: Props) {
  const crowd = useMemo(() => ({
    group: new THREE.Group(),
    byId: new Map<number, Character>(),
    seen: [] as PlayerState[],
    view: new THREE.Frustum(),
    toView: new THREE.Matrix4(),
    around: new THREE.Sphere(),
  }), [])

  useEffect(() => {
    const isEnemy = (a: number, b: number) => {
      const { players } = game.get()
      return players[a]?.team !== players[b]?.team
    }
    fx.findPlayer = (shooter, from, direction, range, aiming) => {
      const { you, dead, screen } = game.get()
      if (screen !== 'match') return null
      const targets: (Stance & { id: number })[] = crowd.seen.filter(({ id, cloaked }) => isEnemy(shooter, id) && !(aiming && cloaked))
      if (shooter !== you && !dead && isEnemy(shooter, you)) {
        const eye = local.body.getEye(new THREE.Vector3())
        targets.push({ id: you, x: eye.x, y: eye.y, z: eye.z, height: local.body.eyeHeight })
      }
      let nearest: number | null = null
      for (const target of targets) {
        const hit = hitPlayer(from, direction, target)
        if (hit && hit.distance <= range && (nearest === null || hit.distance < nearest)) nearest = hit.distance
      }
      return nearest
    }

    return online.listen((message) => {
      if (message.t === 'match') {
        crowd.group.clear()
        crowd.byId.clear()
      } else if (message.t === 'shot') {
        const eye = new THREE.Vector3(message.x, message.y, message.z)
        const { id: shooter, seq, weapon, yaw, pitch, ads } = message
        const body = crowd.byId.get(shooter)
        const muzzle = body?.root.visible ? body.muzzle : eye
        drawShot(fx, { shooter, input: { seq, weapon, yaw, pitch, buttons: 0 }, ads, eye }, muzzle, eye)
        if (weapon === MELEE) body?.swing(ads > 0)
        else fx.flash(muzzle, 0.3, guns[weapon].color)
      } else if (message.t === 'power') {
        const body = crowd.byId.get(message.by)
        if (body?.root.parent) usePower(fx, body.center, body.skin, true)
      } else if (message.t === 'say') {
        if (message.saying === DANCE) crowd.byId.get(message.by)?.dance()
      } else if (message.t === 'kill') {
        const body = crowd.byId.get(message.victim)
        if (message.victim === game.get().you) audio.death()
        else if (body) {
          audio.death(body.center)
          fx.defeat(body.center, body.friend ? TEAM_COLORS.friend : TEAM_COLORS.enemy)
        }
      }
    })
  }, [crowd, fx, guns, local])

  useFrame(({ camera }, delta) => {
    const { screen, players, you, dead } = game.get()
    if (local.powered) {
      local.powered = false
      const skin = players[you]?.skin ?? online.look.skin
      usePower(fx, local.seen.clone().setY(local.seen.y - 1), skin, false)
    }
    crowd.seen = screen === 'match' ? online.playersAt(online.viewTime) : []
    for (const { root } of crowd.byId.values()) root.visible = false
    crowd.toView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    crowd.view.setFromProjectionMatrix(crowd.toView)
    const furthest = settings.get().graphics === 'low' ? LITE_FOG[1] + 5 : Infinity
    const floorBelow = (eye: THREE.Vector3) => world.rayIntersect(new THREE.Ray(eye, DOWN))?.position.y ?? -Infinity

    const visible = [...crowd.seen]
    if (screen === 'match' && !dead && camera.position.distanceTo(local.seen) > 1.2) visible.push(yourself(you, local))
    for (const player of visible) {
      let body = crowd.byId.get(player.id)
      if (!body) {
        const { name, team, skin } = players[player.id]
        body = new Character(player.id === you ? '' : name, skin, team === players[you].team, guns)
        crowd.byId.set(player.id, body)
        if (player.id === you && game.get().dancing) body.dance()
      }
      const eye = new THREE.Vector3(player.x, player.y, player.z)
      const distance = camera.position.distanceTo(eye)
      crowd.around.center.set(player.x, player.y + (player.parachute ? 1 : -1), player.z)
      crowd.around.radius = player.parachute ? 5 : 2.2
      if (distance > furthest || (distance > HEARD && !crowd.view.intersectsSphere(crowd.around))) {
        body.rest()
        continue
      }
      const { steps } = body
      body.root.visible = true
      body.update(player, body.floorBelow(eye, floorBelow), delta, distance)
      if (body.steps !== steps && body.speed > 1) audio.footstep(body.root.position, player.height < 1.7)
      if (player.beaming) {
        const input = { seq: 0, buttons: 0, weapon: player.weapon, yaw: player.yaw, pitch: player.pitch }
        drawArc(fx, { shooter: player.id, input, ads: 0, eye }, body.muzzle, eye, delta)
      }
    }
    // Whoever isn't drawn costs nothing
    for (const { root } of crowd.byId.values()) {
      if (root.visible && !root.parent) crowd.group.add(root)
      else if (!root.visible && root.parent) crowd.group.remove(root)
    }
  })

  return <primitive object={crowd.group} />
}

function usePower(fx: WeaponFx, at: THREE.Vector3, skin: SkinId, other: boolean) {
  const power = POWER_OF[skin]
  fx.power(at, new THREE.Color(SKINS[skin].color), power === 'shockwave' ? 11 : 3)
  if (power === 'shockwave' && !other) shake.power = 0.6
  audio.power(power, other ? at : undefined)
}

/** You, as others see you. Only drawn while the camera is behind you. */
function yourself(id: number, { seen, body, control }: LocalPlayer): PlayerState {
  const { x, y, z } = seen
  return {
    id, x, y, z, height: body.eyeHeight, yaw: viewYaw(), pitch: 0, health: null, weapon: control.weapon,
    beaming: false, reloading: false, dropping: body.dropping, parachute: body.parachute, zipping: body.zipping, cloaked: body.cloaked,
  }
}
