import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ARMOUR, MAX_ARMOUR, MEDKIT, WALL_PACK, hasGun } from '../../frontend/src/shared/loot.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { BUTTON } from '../../frontend/src/shared/player.ts'
import { UNARMED, WEAPONS } from '../../frontend/src/shared/weapons.ts'
import { scatterLoot } from '../src/loot.ts'
import { FakePeer, Match, nav } from './helpers.ts'

test('there is a gun near every place you can land', () => {
  const items = scatterLoot(nav)
  const guns = items.filter(({ kind }) => kind < WEAPONS.length)
  for (const kind of [...WEAPONS.keys(), ARMOUR, MEDKIT, WALL_PACK]) assert.ok(items.some((item) => item.kind === kind), `kind ${kind}`)
  const distances = Array.from({ length: 500 }, () => {
    const { x, z } = nav.center(nav.randomCell())
    return Math.min(...guns.map((gun) => Math.hypot(gun.x - x, gun.z - z)))
  }).sort((a, b) => a - b)
  console.log(`${items.length} items, ${guns.length} guns; the nearest gun is ${distances[250].toFixed(0)} away, ${distances[474].toFixed(0)} for the unluckiest 5%`)
  assert.ok(distances[250] < 30 && distances[474] < 60)
})

test('you land without a gun, take what you walk over, and leave it behind when you fall', () => {
  const peer = new FakePeer()
  const match = new Match('battleground', [peer])
  const { room } = match
  const [me, other] = room.players
  let seq = 0
  const play = (seconds: number, buttons: number, weapon: number) => {
    for (let i = 0; i < seconds / TICK; i++) {
      me.receive([{ seq: ++seq, buttons, weapon, yaw: 0, pitch: 0 }], 0)
      match.run(TICK)
    }
  }
  // Only the two of us, far apart, and nothing nearby
  for (let i = 0; i < 30 / TICK && room.players.some(({ body }) => body.dropping); i++) match.run(TICK)
  const items = [...room.loot.values()]
  room.loot.clear()
  assert.equal(peer.all('loot')[0].items.length > 100, true)
  me.guns = me.armour = me.walls = 0

  play(1, BUTTON.fire, 0)
  assert.equal(me.input.weapon, UNARMED, 'a gun you say you have but never found')
  assert.equal(me.control.ammo[0], WEAPONS[0].magazine)

  me.health = 40
  const at = { x: me.eye.x, y: me.eye.y - me.body.eyeHeight, z: me.eye.z }
  const lay = (id: number, kind: number) => room.loot.set(id, { id, kind, ...at })
  lay(9001, 0)
  lay(9002, ARMOUR)
  lay(9003, MEDKIT)
  lay(9004, WALL_PACK)
  room.loot.set(9005, { id: 9005, kind: 1, ...at, y: at.y + 3.4 }) // the floor above
  match.run(TICK)
  assert.ok(hasGun(me.guns, 0) && !hasGun(me.guns, 1))
  assert.equal(me.armour, MAX_ARMOUR)
  assert.equal(me.health, 90)
  assert.equal(me.walls, 2)
  assert.deepEqual([...room.loot.keys()], [9005])
  assert.deepEqual(peer.all('taken').filter(({ id }) => id > 9000).map(({ by }) => by), [0, 0, 0, 0])
  lay(9006, 0)
  play(1, BUTTON.fire, 0)
  assert.ok(room.loot.has(9006), 'a second one of the same gun stays where it is')
  assert.ok(me.control.ammo[0] < WEAPONS[0].magazine, 'the gun works')
  const seen = peer.snapshot!
  assert.deepEqual([seen.guns, seen.armour, seen.walls], [1, MAX_ARMOUR, 2])

  const before = room.loot.size
  other.guns = 0b101
  other.health = 0.001
  other.armour = 0
  room.zone = { ...room.zone, fromX: at.x, fromZ: at.z, toX: at.x, toZ: at.z, fromRadius: 5, toRadius: 5 }
  match.run(TICK * 2)
  assert.equal(other.alive, false)
  assert.ok(room.loot.size >= before + 3 - 1)
  assert.ok(items.length > 0)
})
