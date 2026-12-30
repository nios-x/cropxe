import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { BUTTON } from '../../frontend/src/shared/player.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { traceShot } from '../../frontend/src/shared/trace.ts'
import { MELEE } from '../../frontend/src/shared/weapons.ts'
import { zoneAt } from '../../frontend/src/shared/zone.ts'
import type { Player } from '../src/player.ts'
import { FakePeer, Match, nav } from './helpers.ts'

/** A 1v1 between two people, standing `distance` apart on open ground with a clear line of sight. */
function duel(distance: number) {
  const peers = [new FakePeer(), new FakePeer()]
  const match = new Match('1v1', peers)
  match.run(4.1)
  const [a, b] = match.room.players
  for (;;) {
    const at = nav.spawnPoint(nav.randomCell())
    const from = at.clone().setZ(at.z + distance)
    const cell = nav.nearest(from.x, from.z)
    if (cell < 0) continue
    const other = nav.spawnPoint(cell)
    if (Math.abs(other.distanceTo(at) - distance) > 1.5 || Math.abs(other.y - at.y) > 0.4) continue
    if (![at, other].every((from) => isClear(match, from, from === at ? other : at))) continue
    a.body.teleport(at)
    b.body.teleport(other)
    a.eye.copy(at)
    b.eye.copy(other)
    match.room.zone = { ...match.room.zone, fromX: at.x, fromZ: at.z, toX: at.x, toZ: at.z, toRadius: 100, fromRadius: 100 }
    return { match, peers, a, b }
  }
}

/** Nothing in the way of a shot at the head or the chest. */
const isClear = (match: Match, from: THREE.Vector3, to: THREE.Vector3) =>
  [0, 0.7, 1.1].every((drop) => {
    const line = to.clone().setY(to.y - drop).sub(from)
    return traceShot(match.room.world, from, line.clone().normalize(), line.length()).normal === null
  })

const seqs = new WeakMap<Player, number>()
function press(match: Match, player: Player, buttons: number, weapon: number, seconds: number, target?: Player, viewLag = 0) {
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    const seq = (seqs.get(player) ?? 0) + 1
    seqs.set(player, seq)
    let { yaw, pitch } = player.input
    if (target) {
      const to = target.eye.clone().sub(player.eye)
      to.y -= 0.9
      yaw = Math.atan2(-to.x, -to.z)
      pitch = Math.atan2(to.y, Math.hypot(to.x, to.z))
    }
    match.room.receive(player.peer!, match.now - viewLag, [{ seq, buttons, weapon, yaw, pitch }])
    match.run(TICK)
  }
}

test('every gun can hurt someone', () => {
  for (const weapon of [0, 1, 2, 3, 4, 5]) {
    const { match, peers, a, b } = duel(8)
    press(match, a, 0, weapon, 0.6, b)
    press(match, a, BUTTON.fire, weapon, 0.8, b)
    press(match, a, 0, weapon, 0.5, b)
    assert.ok(b.health < 100, `weapon ${weapon} did no damage`)
    assert.ok(peers[0].all('hit').length > 0 && peers[1].all('hurt').length > 0)
  }
})

test('gloo walls stop shots, then break', () => {
  const { match, peers, a, b } = duel(9)
  press(match, b, BUTTON.wall, 0, TICK, a)
  assert.equal(peers[0].all('wall').length, 1)
  press(match, a, 0, 1, 0.6, b)
  press(match, a, BUTTON.fire, 1, TICK, b)
  assert.equal(b.health, 100)
  assert.equal(peers[0].all('wallHealth').at(-1)!.health, 30)
  press(match, a, 0, 1, 1, b)
  press(match, a, BUTTON.fire, 1, TICK, b)
  assert.equal(peers[0].all('wallHealth').at(-1)!.health, 0)
  press(match, a, 0, 1, 1, b)
  press(match, a, BUTTON.fire, 1, TICK, b)
  assert.equal(b.health, 30)
})

test('shots are judged by what the shooter saw', () => {
  const { match, a, b } = duel(20)
  press(match, a, 0, 1, 0.6, b)
  const seen = { eye: b.eye.clone(), body: b.body } as Player
  match.run(0.2)
  b.body.teleport(b.eye.clone().add(new THREE.Vector3(3, 0, 0)))
  press(match, b, 0, 0, 0.1)
  press(match, a, BUTTON.fire, 1, TICK, seen, 200)
  assert.equal(b.health, 30)
})

test('sending inputs faster than real time does not help', () => {
  const { match, a } = duel(20)
  const start = a.eye.clone()
  let seq = 1000
  for (let i = 0; i < 120; i++) {
    const inputs = Array.from({ length: 10 }, () => ({ seq: seq++, buttons: BUTTON.forward, weapon: 0, yaw: 0, pitch: 0 }))
    match.room.receive(a.peer!, match.now, inputs)
    match.run(TICK)
  }
  const most = 6 * 2.4 // walking speed for 2 s, plus the small burst allowance
  assert.ok(a.eye.distanceTo(start) <= most, `moved ${a.eye.distanceTo(start)}`)
})

test('the zone hurts whoever is outside it', () => {
  const { match, peers, b } = duel(20)
  match.room.zone = { ...match.room.zone, fromX: b.eye.x + 50, toX: b.eye.x + 50, fromRadius: 10, toRadius: 10, damage: 50, start: 1e9, end: 2e9 }
  assert.equal(zoneAt(match.room.zone, match.now).radius, 10)
  match.run(3)
  assert.equal(b.alive, false)
  assert.equal(peers[0].all('kill')[0].killer, null)
})

test('leaving hands the win to the other team', () => {
  const { match, peers } = duel(20)
  match.room.leave(peers[1])
  assert.equal(peers[0].all('matchEnd')[0].winner, 0)
  assert.ok(match.room.closed)
})

test('a knife slashes, stabs harder, and hurts twice as much from behind', () => {
  const swing = (button: number, distance: number, turned: boolean) => {
    const { match, peers, a, b } = duel(distance)
    const away = Math.atan2(-(b.eye.x - a.eye.x), -(b.eye.z - a.eye.z)) // the way a looks
    b.input = { ...b.input, yaw: turned ? away : away + Math.PI }
    press(match, a, 0, MELEE, 0.5, b)
    press(match, a, button, MELEE, TICK * 2, b)
    return { left: b.health, alive: b.alive, hits: peers[0].all('hit').map(({ damage }) => damage), shots: peers[1].all('shot').length }
  }
  assert.deepEqual(swing(BUTTON.fire, 2, false), { left: 50, alive: true, hits: [50], shots: 1 })
  assert.deepEqual(swing(BUTTON.aim, 2, false), { left: 25, alive: true, hits: [75], shots: 1 })
  assert.deepEqual(swing(BUTTON.fire, 2, true), { left: 0, alive: false, hits: [100], shots: 1 })
  assert.deepEqual(swing(BUTTON.aim, 6, false), { left: 100, alive: true, hits: [], shots: 1 })
})

test('you run faster with a knife', () => {
  const run = (weapon: number) => {
    const { match, a } = duel(20)
    const speeds: number[] = []
    for (let i = 0; i < 30; i++) {
      const before = a.eye.clone()
      press(match, a, BUTTON.forward, weapon, TICK)
      speeds.push(Math.hypot(a.eye.x - before.x, a.eye.z - before.z) / TICK)
    }
    return Math.max(...speeds)
  }
  assert.ok(run(MELEE) > 6.8)
  assert.ok(run(0) < 6.3)
})
