import * as THREE from 'three'
import type { CollisionWorld } from './shared/collisionWorld'
import { PRACTICE_SPAWN, TICK } from './shared/constants'
import { stepMovement, type Input } from './shared/player'
import type { PowerId } from './shared/powers'
import { PlayerBody } from './shared/playerPhysics'
import { WeaponControl, isStab } from './shared/weaponControl'
import { MELEE } from './shared/weapons'

/** One trigger pull (or one tick of the Arc Lance), ready to be drawn. With a knife, `ads` is 1 for a stab. */
export type Shot = { shooter: number; input: Input; ads: number; eye: THREE.Vector3 }

const SNAP_DISTANCE = 3

/**
 * You. Moves the moment you press a key, without waiting for the server. When the server
 * disagrees about where you are, it starts from the server's answer and replays the inputs
 * the server hasn't seen yet.
 */
export class LocalPlayer {
  readonly body: PlayerBody
  control = new WeaponControl()
  /** The power was used since the last frame. */
  powered = false
  /** Shots fired since the last frame. */
  shots: Shot[] = []
  id = 0
  /** Where your eyes are, also when the camera is somewhere else. */
  readonly seen = new THREE.Vector3()
  /** Waiting for the server to say where the round starts. */
  waiting = false
  private seq = 0
  private pending: { input: Input; state: number[] }[] = []
  private eye = new THREE.Vector3()
  private lastEye = new THREE.Vector3()
  /** What is left of a correction; fades out so the view doesn't jump. */
  private error = new THREE.Vector3()

  constructor(world: CollisionWorld) {
    this.body = new PlayerBody(world, new THREE.Vector3(...PRACTICE_SPAWN))
    this.jumpTo(this.body.getEye(new THREE.Vector3()))
  }

  startPractice(power: PowerId) {
    this.body.power = power
    this.body.teleport(new THREE.Vector3(...PRACTICE_SPAWN))
    this.jumpTo(this.body.getEye(new THREE.Vector3()))
    this.reset()
    this.id = 0
    this.waiting = false
  }

  startRound(id: number, power: PowerId) {
    this.body.power = power
    this.reset()
    this.id = id
    this.waiting = true
  }

  tick(buttons: number, weapon: number, yaw: number, pitch: number): Input {
    // Rounded the way they are when sent, so both sides calculate with the same numbers
    const input = { seq: ++this.seq, buttons, weapon, yaw: Math.fround(yaw), pitch: Math.fround(pitch) }
    this.lastEye.copy(this.eye)
    stepMovement(this.body, input)
    if (this.body.activated) this.powered = true
    this.body.getEye(this.eye)
    if (this.control.step(buttons, weapon)) {
      const ads = weapon === MELEE ? Number(isStab(buttons)) : this.control.ads
      this.shots.push({ shooter: this.id, input, ads, eye: this.eye.clone() })
    }
    this.pending.push({ input, state: this.body.getState() })
    if (this.pending.length > 240) this.pending.shift()
    return input
  }

  reconcile(ack: number, state: number[]) {
    const known = this.pending.find(({ input }) => input.seq === ack)
    this.pending = this.pending.filter(({ input }) => input.seq >= ack)
    if (!this.waiting && known?.state.every((value, i) => Math.abs(value - state[i]) < 1e-4)) return

    this.body.setState(state)
    if (known) known.state = state
    for (const entry of this.pending) {
      if (entry.input.seq === ack) continue
      stepMovement(this.body, entry.input)
      entry.state = this.body.getState()
    }
    const eye = this.body.getEye(new THREE.Vector3())
    const shift = eye.clone().sub(this.eye)
    if (this.waiting || shift.length() > SNAP_DISTANCE) this.jumpTo(eye)
    else {
      this.eye.copy(eye)
      this.lastEye.add(shift)
      this.error.sub(shift)
    }
    this.waiting = false
  }

  /** Eye position between the last two ticks; `ahead` is the time since the last one. */
  view(target: THREE.Vector3, ahead: number, delta: number) {
    this.error.multiplyScalar(Math.exp(-12 * delta))
    return target.lerpVectors(this.lastEye, this.eye, Math.min(1, ahead / TICK)).add(this.error)
  }

  private jumpTo(eye: THREE.Vector3) {
    this.eye.copy(eye)
    this.lastEye.copy(eye)
    this.error.set(0, 0, 0)
  }

  private reset() {
    this.control = new WeaponControl()
    this.pending = []
    this.shots = []
    this.powered = false
  }
}
