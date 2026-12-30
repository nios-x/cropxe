import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { BUTTON } from '../../frontend/src/shared/player.ts'
import { PlayerBody } from '../../frontend/src/shared/playerPhysics.ts'
import { POWERS, POWER_OF, REPAIR, SHIELD, type PowerId } from '../../frontend/src/shared/powers.ts'
import { SKIN_IDS, type SkinId } from '../../frontend/src/shared/skins.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { SHOCK } from '../../frontend/src/shared/weapons.ts'
import { FakePeer, Match, world } from './helpers.ts'

const STILL = new THREE.Vector3()
const AHEAD = new THREE.Vector3(0, 0, -1)

function bodyWith(power: PowerId) {
  const body = new PlayerBody(world, new THREE.Vector3(0, 2.1, 8))
  body.power = power
  for (let i = 0; i < 30; i++) body.update(TICK, STILL, false)
  return body
}
const use = (body: PlayerBody, way = STILL) => body.update(TICK, way, false, false, 1, false, 0, true)

/** Two enemies three metres apart in plain sight; the first one plays `skin`. */
function duel(skin: SkinId) {
  const peers = [Object.assign(new FakePeer(), { skin }), new FakePeer()] as FakePeer[]
  const match = new Match('1v1', peers)
  match.run(4.1)
  const [a, b] = match.room.players
  for (let i = 0; i < 16; i++) {
    const way = new THREE.Vector3(Math.cos(i), 0, Math.sin(i))
    if ((world.rayIntersect(new THREE.Ray(a.eye.clone(), way))?.distance ?? 99) < 5) continue
    b.body.teleport(a.eye.clone().addScaledVector(way, 3))
    break
  }
  match.run(TICK)
  let seq = 1
  const press = (buttons: number) => {
    match.room.receive(peers[0], match.now, [{ seq: seq++, buttons, weapon: 0, yaw: 0, pitch: 0 }])
    match.run(TICK)
  }
  return { match, peers, a, b, press }
}

test('every agent has a power of their own', () => {
  assert.equal(new Set(SKIN_IDS.map((skin) => POWER_OF[skin])).size, Object.keys(POWERS).length)
})

test('dash, sprint and leap move you, and need a rest', () => {
  const travel = (power: PowerId, seconds: number, used: boolean) => {
    const body = bodyWith(power)
    const start = body.getEye(new THREE.Vector3())
    if (used) use(body, AHEAD)
    let up = 0
    for (let t = 0; t < seconds; t += TICK) {
      body.update(TICK, power === 'leap' ? STILL : AHEAD, false)
      up = Math.max(up, body.getEye(new THREE.Vector3()).y - start.y)
    }
    const end = body.getEye(new THREE.Vector3())
    return { along: Math.hypot(end.x - start.x, end.z - start.z), up }
  }
  assert.ok(travel('dash', 0.3, true).along > travel('dash', 0.3, false).along + 3)
  assert.ok(travel('sprint', 0.5, true).along > travel('sprint', 0.5, false).along * 1.3)
  const { up } = travel('leap', 1.5, true)
  assert.ok(up > 3 && up < 7, `${up}`)

  const body = bodyWith('dash')
  use(body)
  assert.ok(body.activated && body.resting > 7)
  use(body)
  assert.ok(!body.activated, 'not twice in a row')
  for (let t = 0; t < POWERS.dash.rest; t += TICK) body.update(TICK, STILL, false)
  use(body)
  assert.ok(body.activated)
})

test('a copy of a body with a power goes on exactly like the original', () => {
  const body = bodyWith('sprint')
  use(body, AHEAD)
  const copy = bodyWith('sprint')
  copy.setState(body.getState())
  for (let i = 0; i < 20; i++) for (const each of [body, copy]) each.update(TICK, AHEAD, false)
  assert.deepEqual(copy.getState(), body.getState())
})

test('shield and repair', () => {
  const shield = duel('slate')
  shield.press(BUTTON.power)
  assert.equal(shield.a.armour, SHIELD)
  assert.equal(shield.peers[1].all('power').length, 1)
  assert.equal(shield.peers[0].all('power').length, 0, 'you already saw it yourself')
  shield.press(0)
  shield.press(BUTTON.power)
  assert.equal(shield.a.armour, SHIELD)

  const repair = duel('volt')
  repair.a.health = 20
  repair.press(BUTTON.power)
  assert.equal(Math.round(repair.a.health), 20 + REPAIR)
})

test('a shockwave hurts enemies nearby, and can kill', () => {
  const { peers, a, b, press } = duel('wren')
  b.health = 25
  press(BUTTON.power)
  assert.ok(!b.alive && a.alive && a.health === 100)
  assert.equal(peers[1].all('kill')[0].weapon, SHOCK)
})

test('a cloak is seen by others in the snapshot, and ends when you fire', () => {
  const { match, peers, a, press } = duel('nyra')
  const seen = () => peers[1].snapshot!.players.find(({ id }) => id === a.id)!.cloaked
  press(BUTTON.power)
  match.run(0.2)
  assert.ok(seen())
  press(BUTTON.fire)
  match.run(0.2)
  assert.ok(!seen())
})

test('only your team is told where the enemies are', () => {
  const { peers, b, press } = duel('dune')
  press(BUTTON.power)
  assert.deepEqual(peers[0].all('reveal')[0].ids, [b.id])
  assert.equal(peers[1].all('reveal').length, 0)
})

test('nobody can use a power before the round starts', () => {
  const peer = Object.assign(new FakePeer(), { skin: 'slate' as const }) as unknown as FakePeer
  const match = new Match('1v1', [peer, new FakePeer()])
  match.run(1)
  match.room.receive(peer, match.now, [{ seq: 1, buttons: BUTTON.power, weapon: 0, yaw: 0, pitch: 0 }])
  match.run(TICK * 2)
  assert.equal(match.room.players[0].armour, 0)
  assert.equal(match.room.players[0].body.resting, 0)
})
