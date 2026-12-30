import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { PlayerBody } from '../../frontend/src/shared/playerPhysics.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { ZIPLINES, footings } from '../../frontend/src/shared/ziplines.ts'
import { map } from './helpers.ts'

const STILL = new THREE.Vector3()
const world = new CollisionWorld(map)
const yawTo = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(from.x - to.x, from.z - to.z)

for (const [i, zip] of ZIPLINES.entries()) {
  for (const back of [false, true]) {
    test(`zipline ${i + 1} can be ridden ${back ? 'back' : 'to its end'}`, () => {
      const [start, end] = back ? footings(zip).toReversed() : footings(zip)
      const inwards = end.at.clone().sub(start.at).setY(0).normalize()
      const eye = start.at.clone().addScaledVector(inwards, 1).setY(start.at.y - start.height + 2.05)
      const body = new PlayerBody(world, eye)
      for (let t = 0; t < 0.5; t += TICK) body.update(TICK, STILL, false)
      assert.ok(body.grounded)
      body.update(TICK, STILL, false, false, 1, true, yawTo(start.at, end.at))
      assert.ok(body.zipping)
      let time = 0
      for (; body.zipping && time < 10; time += TICK) body.update(TICK, STILL, false)
      const at = body.getEye(new THREE.Vector3())
      assert.ok(Math.hypot(at.x - end.at.x, at.z - end.at.z) < 2.5, `got off at ${at.toArray()} after ${time} s`)
      for (let t = 0; t < 1.5; t += TICK) body.update(TICK, STILL, false)
      body.getEye(at)
      assert.ok(body.grounded)
      assert.ok(Math.abs(at.y - 2 - (end.at.y - end.height)) < 0.4, `stands at ${at.y - 2}, not ${end.at.y - end.height}`)
    })
  }
}

test('you can let go of a zipline, and replaying a ride gives the same result', () => {
  const [{ a, b }] = ZIPLINES
  const eye = a.clone().lerp(b, 0.5)
  const body = new PlayerBody(world, eye)
  body.update(TICK, STILL, false, false, 1, true, yawTo(a, b))
  for (let i = 0; i < 30; i++) body.update(TICK, STILL, false)
  const copy = new PlayerBody(world, new THREE.Vector3())
  copy.setState(body.getState())
  for (const other of [body, copy]) for (let i = 0; i < 30; i++) other.update(TICK, STILL, i === 10)
  assert.deepEqual(copy.getState(), body.getState())
  assert.equal(body.zipping, false)
})

test('the button does nothing when there is no zipline around', () => {
  const body = new PlayerBody(world, new THREE.Vector3(0, 2.1, 8))
  body.update(TICK, STILL, false, false, 1, true, 0)
  assert.equal(body.zipping, false)
})
