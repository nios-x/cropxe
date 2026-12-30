import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { audio } from './audio'
import { controls } from './controls'
import type { GlooWalls } from './glooWalls'
import type { LocalPlayer } from './localPlayer'
import { online } from './online'
import type { CollisionWorld } from './shared/collisionWorld'
import { TICK } from './shared/constants'
import { BUTTON, allowedButtons, hitPlayer, type Input } from './shared/player'
import { POWER_OF } from './shared/powers'
import { traceShot } from './shared/trace'
import { WEAPONS } from './shared/weapons'
import { ziplineNear } from './shared/ziplines'
import { zoneAt } from './shared/zone'
import { game, isInGame } from './store'
import { placeCamera } from './stage'
import { crosshair, setView, shake } from './view'

const STEP_LENGTH = 2.3
const PRACTICE_WALL_COOLDOWN = 0.5
const HURT_TIME = 900
const MAX_PITCH = 1.55 // just short of straight up

type Props = { local: LocalPlayer; walls: GlooWalls; world: CollisionWorld }

/** Turns input into movement in fixed ticks, talks to the server, and moves the camera. */
export function Player({ local, walls, world }: Props) {
  const canvas = useThree((state) => state.gl.domElement)
  const camera = useThree((state) => state.camera)
  const state = useRef({
    screen: game.get().screen,
    late: 0,
    stride: 0,
    airTime: 0,
    wallCooldown: 0,
    zoneTick: 0,
    secondsLeft: 0,
    look: new THREE.Euler(0, 0, 0, 'YXZ'),
    last: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    /** How far behind you the camera is. */
    chase: 0,
    reloading: false,
    zipping: false,
  })

  useEffect(() => controls.attach(canvas), [canvas])

  useEffect(() => {
    let nextKey = 1
    controls.onMark = () => {
      const { screen, players, you, dead } = game.get()
      if (screen !== 'match' || dead) return
      const aim = camera.getWorldDirection(new THREE.Vector3())
      const { point, distance, normal } = traceShot(world, camera.position, aim)
      const enemy = crosshair.onEnemy && online.playersAt(online.viewTime).find((player) => {
        const hit = players[player.id]?.team !== players[you]?.team && hitPlayer(camera.position, aim, player)
        return hit && hit.distance < distance
      })
      if (enemy) online.mark(enemy, true)
      else if (normal) online.mark(point, false)
    }
    controls.onSpectate = () => game.set({ spectating: nextToWatch(game.get().spectating) })
    return online.listen((message) => {
      if (message.t === 'round') {
        const { you, players } = game.get()
        local.startRound(you, POWER_OF[players[you].skin])
        camera.rotation.set(0, message.yaw, 0, 'YXZ')
      } else if (message.t === 'snapshot' && !game.get().dead) {
        local.reconcile(message.snapshot.ack, message.snapshot.body)
      } else if (message.t === 'hurt') {
        const { look, last } = state.current
        look.setFromQuaternion(camera.quaternion)
        const angle = look.y - Math.atan2(last.x - message.x, last.z - message.z)
        const hurt = { key: nextKey++, angle }
        game.set({ hurts: [...game.get().hurts.slice(-3), hurt] })
        setTimeout(() => game.set({ hurts: game.get().hurts.filter((other) => other !== hurt) }), HURT_TIME)
      }
    })
  }, [camera, local, world])

  useFrame(({ camera, clock }, frameDelta) => {
    const s = state.current
    const delta = Math.min(frameDelta, 0.25)
    const { screen, dead, startsAt, weapon } = game.get()

    const turn = controls.takeTurn()
    if (screen !== s.screen) {
      s.screen = screen
      if (screen === 'practice') {
        local.startPractice(POWER_OF[online.look.skin])
        camera.rotation.set(0, 0, 0, 'YXZ')
      }
      if (!isInGame(screen)) walls.clear()
    }

    if (!isInGame(screen) || dead || local.waiting) audio.wind(0)
    if (screen === 'home') placeCamera(camera, clock.elapsedTime)
    else if (!isInGame(screen)) flyOver(camera, clock.elapsedTime)
    else if (dead) watch(camera, world, delta)
    else if (!local.waiting) {
      s.look.setFromQuaternion(camera.quaternion)
      s.look.y = Math.atan2(Math.sin(s.look.y + turn.yaw), Math.cos(s.look.y + turn.yaw))
      s.look.x = THREE.MathUtils.clamp(s.look.x + turn.pitch, -MAX_PITCH, MAX_PITCH)
      s.look.z = 0
      camera.quaternion.setFromEuler(s.look)
      const inputs: Input[] = []
      const frozen = screen === 'match' && online.now() < startsAt
      for (s.late += delta; s.late >= TICK; s.late -= TICK) {
        const taken = controls.take()
        const buttons = allowedButtons(taken, frozen, local.body.dropping)
        const { parachute, launched } = local.body
        if (taken !== 0 && game.get().dancing) game.set({ dancing: false })
        const wasGrounded = local.body.grounded
        inputs.push(local.tick(buttons, weapon, s.look.y, s.look.x))

        if (!parachute && local.body.parachute) audio.parachute()
        if (!launched && local.body.launched) audio.launch()
        if (wasGrounded && !local.body.grounded && buttons & BUTTON.jump) audio.jump()
        if (!wasGrounded && local.body.grounded && s.airTime > 0.35) audio.land()
        s.airTime = local.body.grounded ? 0 : s.airTime + TICK

        s.wallCooldown -= TICK
        if (screen === 'practice' && buttons & BUTTON.wall && s.wallCooldown <= 0) {
          const eye = local.body.getEye(new THREE.Vector3())
          if (walls.place(eye, s.look.y)) s.wallCooldown = PRACTICE_WALL_COOLDOWN
        }
      }
      if (screen === 'match' && inputs.length > 0) online.sendInputs(inputs)
      local.view(local.seen, s.late, delta)
      const { dropping, parachute, zipping } = local.body
      if (zipping !== s.zipping) audio.zip(zipping)
      s.zipping = zipping
      audio.wind(dropping ? (parachute ? 0.35 : 1) : zipping ? 0.5 : 0)

      // While falling or dancing you see yourself from behind
      const { dancing } = game.get()
      s.chase += ((dropping ? 1 : dancing ? 0.45 : 0) - s.chase) * (1 - Math.exp(-(dropping ? 9 : 14) * delta))
      if (s.chase < 0.02) s.chase = 0
      camera.position.copy(local.seen)
      if (s.chase > 0) {
        const back = new THREE.Vector3(0.12, 0.1, 1).applyQuaternion(camera.quaternion).normalize()
        const room = world.rayIntersect(new THREE.Ray(local.seen, back))?.distance ?? Infinity
        camera.position.addScaledVector(back, Math.max(0, Math.min(7.5, room - 0.4)) * s.chase)
      }

      shake.power *= Math.exp(-5 * delta)
      if (shake.power > 0.01) camera.position.add(new THREE.Vector3().randomDirection().multiplyScalar(shake.power * 0.16))

      const { control } = local
      const reloading = control.reloading > 0
      if (reloading && !s.reloading) audio.reload(WEAPONS[control.weapon].reload)
      s.reloading = reloading
      game.set({ ammo: control.ammo[control.weapon] ?? 0, reloading, powerRest: Math.ceil(local.body.resting), powerOn: local.body.powered, power: local.body.power, drop: dropping ? (parachute ? 'parachute' : 'fall') : null, zip: zipping ? 'riding' : !dropping && !frozen && ziplineNear(local.seen) ? 'near' : null })

      if (local.body.grounded) s.stride += Math.min(1, Math.hypot(local.seen.x - s.last.x, local.seen.z - s.last.z))
      if (s.stride > STEP_LENGTH) {
        s.stride = 0
        audio.footstep(undefined, local.body.eyeHeight < 1.7)
      }
    }
    s.last.copy(isInGame(screen) && !dead ? local.seen : camera.position)

    if (screen === 'match') {
      const now = online.now()
      const secondsLeft = Math.max(0, Math.ceil((startsAt - now) / 1000))
      if (secondsLeft < s.secondsLeft && secondsLeft < 4) audio.countdown(secondsLeft === 0)
      s.secondsLeft = secondsLeft

      const { zone } = game.get()
      const circle = zone && zoneAt(zone, now)
      const outside = !dead && circle !== null && Math.hypot(s.last.x - circle.x, s.last.z - circle.z) > circle.radius
      game.set({ outside })
      s.zoneTick -= delta
      if (outside && s.zoneTick <= 0) {
        s.zoneTick = 0.5
        audio.zoneTick()
      }
    }
    setView(camera)
    audio.listen(camera.position, camera.getWorldDirection(s.forward))
  })

  return null
}

/** Behind the menu: a slow flight around the island. */
function flyOver(camera: THREE.Camera, time: number) {
  const angle = time * 0.035
  camera.position.set(Math.cos(angle) * 125, 42, Math.sin(angle) * 125)
  camera.up.set(0, 1, 0)
  camera.lookAt(0, 4, 0)
}

/** Living players to watch, teammates first. */
function nextToWatch(current: number | null) {
  const { players, you } = game.get()
  const team = players[you]?.team
  const alive = online.playersAt(online.viewTime).map(({ id }) => id).filter((id) => id !== you)
  const friends = alive.filter((id) => players[id]?.team === team)
  const choices = friends.length > 0 ? friends : alive
  if (choices.length === 0) return null
  return choices[(choices.indexOf(current ?? -1) + 1) % choices.length]
}

/** Follows another player from behind. */
function watch(camera: THREE.Camera, world: CollisionWorld, delta: number) {
  const players = online.playersAt(online.viewTime)
  const { spectating } = game.get()
  let target = players.find(({ id }) => id === spectating)
  if (!target) {
    const next = nextToWatch(spectating)
    game.set({ spectating: next })
    target = players.find(({ id }) => id === next)
  }
  if (!target) return
  const eye = new THREE.Vector3(target.x, target.y + 0.5, target.z)
  const back = new THREE.Vector3(Math.sin(target.yaw), 0.25, Math.cos(target.yaw)).normalize()
  const room = world.rayIntersect(new THREE.Ray(eye, back))?.distance ?? Infinity
  const goal = eye.clone().addScaledVector(back, Math.max(0.5, Math.min(4, room - 0.3)))
  const far = camera.position.distanceTo(goal) > 25
  camera.position.lerp(goal, far ? 1 : 1 - Math.exp(-8 * delta))
  camera.lookAt(eye)
}
