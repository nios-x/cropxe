import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILDINGS, STOREY, buildingAt } from '../../frontend/src/shared/buildings.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { stepMovement } from '../../frontend/src/shared/player.ts'
import { PlayerBody } from '../../frontend/src/shared/playerPhysics.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { FakePeer, Match, nav, world } from './helpers.ts'

/** Walks along points the way a bot does. Returns the height of the feet at the end. */
function walk(body: PlayerBody, points: { x: number; z: number }[]) {
  const eye = body.getEye(new THREE.Vector3())
  let seq = 0
  for (const { x, z } of points) {
    for (let i = 0; i < 90 && Math.hypot(x - eye.x, z - eye.z) > 0.5; i++) {
      const yaw = Math.atan2(-(x - eye.x), -(z - eye.z))
      stepMovement(body, { seq: seq++, buttons: 1, weapon: 0, yaw, pitch: 0 })
      body.getEye(eye)
    }
  }
  return eye.y - body.eyeHeight
}

for (const building of BUILDINGS) {
  const { x, z, ground, storeys } = building
  test(`the ${storeys}-storey building at ${x}, ${z} can be climbed from outside to the roof`, () => {
    const outside = nav.cellsWithin(x, z, 16)
    assert.ok(outside.length > 20, 'there is open ground around it')
    for (const start of [outside[0], outside.at(-1)!]) {
      for (let floor = 0; floor <= storeys; floor++) {
        const height = ground + floor * STOREY
        const to = nav.nearest(x, z, height)
        const body = new PlayerBody(world, nav.spawnPoint(start))
        const reached = walk(body, nav.path(start, to))
        assert.ok(Math.abs(reached - height) < 0.3, `floor ${floor}: ended at height ${reached.toFixed(2)}`)
      }
    }
  })
}

test('walls stop players and shots, windows let shots through', () => {
  const { x, z, ground } = BUILDINGS.find(({ turns }) => turns === 0)!
  const shot = (dx: number, height: number) => {
    const from = new THREE.Vector3(x + dx, ground + height, z + 7.4)
    return world.rayIntersect(new THREE.Ray(from, new THREE.Vector3(0, 0, -1)))?.distance ?? Infinity
  }
  assert.ok(shot(-2, 1.8) < 2.1, 'wall')
  assert.ok(shot(4, 1.8) > 5, 'window')
  const body = new PlayerBody(world, new THREE.Vector3(x + 2, ground + 2.1, z + 6.4))
  for (let i = 0; i < 2 / TICK; i++) stepMovement(body, { seq: i, buttons: 1, weapon: 0, yaw: 0, pitch: 0 })
  assert.ok(body.getEye(new THREE.Vector3()).z > z + 5.5)
})

test('nobody starts a round inside a building', () => {
  for (let i = 0; i < 40; i++) {
    const { room } = new Match(i % 2 ? '4v4' : 'battleground', [new FakePeer()])
    for (const { eye } of room.players) assert.equal(buildingAt(eye.x, eye.z), undefined)
  }
})

test('bots go upstairs after someone', () => {
  const { x, z, ground, storeys } = BUILDINGS[0]
  const match = new Match('1v1', [new FakePeer()])
  match.run(4.1)
  const [person, bot] = match.room.players
  match.room.zone = { ...match.room.zone, fromX: x, fromZ: z, toX: x, toZ: z, fromRadius: 60, toRadius: 60, start: 1e9, end: 2e9 }
  const roof = nav.spawnPoint(nav.nearest(x, z, ground + storeys * STOREY))
  person.body.teleport(roof)
  person.eye.copy(roof)
  bot.body.teleport(nav.spawnPoint(nav.cellsWithin(x, z, 16)[0]))
  bot.body.getEye(bot.eye)
  let highest = 0
  for (let i = 0; i < 40 && person.alive; i++) {
    bot.bot!.alert(person)
    match.run(1)
    highest = Math.max(highest, bot.eye.y)
  }
  assert.ok(!person.alive || highest > ground + STOREY + 1.5, `only got to ${highest}`)
})
