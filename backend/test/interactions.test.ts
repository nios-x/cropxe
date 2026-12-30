import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BARREL, BARRELS, barrelCenter, blastDamage } from '../../frontend/src/shared/barrels.ts'
import { CHALLENGE_XP, STREAK_XP, challenge, challengesOn, dayOf } from '../../frontend/src/shared/challenges.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { ARMOUR, MEDKIT } from '../../frontend/src/shared/loot.ts'
import { JUMP_PADS } from '../../frontend/src/shared/pads.ts'
import { DANCE } from '../../frontend/src/shared/sayings.ts'
import { PlayerBody } from '../../frontend/src/shared/playerPhysics.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import { EXPLOSION, WEAPONS } from '../../frontend/src/shared/weapons.ts'
import { zoneAt } from '../../frontend/src/shared/zone.ts'
import { Accounts } from '../src/accounts.ts'
import { Backup } from '../src/backup.ts'
import { FakePeer, Match, tally, world } from './helpers.ts'

const STILL = new THREE.Vector3()

for (const [i, [x, y, z]] of JUMP_PADS.entries()) {
  test(`jump pad ${i + 1} throws you up, and you come down safely`, () => {
    const body = new PlayerBody(world, new THREE.Vector3(x, y + 2.3, z))
    const eye = new THREE.Vector3()
    let highest = 0
    let launches = 0
    for (let t = 0, up = false; t < 5; t += TICK) {
      body.update(TICK, STILL, false)
      highest = Math.max(highest, body.getEye(eye).y - 2 - y)
      if (body.launched && !up) launches++
      up = body.launched
    }
    assert.ok(highest > 11.5 && highest < 13.5, `${highest}`)
    assert.ok(launches >= 2, 'goes again if you stay on it')
    // Walking off it in the air ends the ride
    for (let t = 0; t < 6; t += TICK) body.update(TICK, new THREE.Vector3(Math.sin(i), 0, Math.cos(i)), false)
    body.getEye(eye)
    assert.ok(eye.y > 0 && Math.hypot(eye.x - x, eye.z - z) > 2)
  })
}

/** Two people next to a barrel, one of whom has a clear shot at it. */
function besideBarrel(id: number) {
  const peers = [new FakePeer(), new FakePeer()]
  const match = new Match('1v1', peers)
  match.run(4.1)
  const [a, b] = match.room.players
  const center = barrelCenter(id)
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2
    const way = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
    const ray = new THREE.Ray(center.clone(), way)
    if ((world.rayIntersect(ray)?.distance ?? 99) < 8) continue
    b.eye.copy(center).addScaledVector(way, 2).setY(BARRELS[id][1] + 2)
    a.eye.copy(center).addScaledVector(way, 7).setY(BARRELS[id][1] + 2)
    a.body.teleport(a.eye)
    b.body.teleport(b.eye)
    match.room.zone = { ...match.room.zone, fromX: a.eye.x, fromZ: a.eye.z, toX: a.eye.x, toZ: a.eye.z, toRadius: 100, fromRadius: 100 }
    return { match, peers, a, b, center }
  }
  return null
}

test('a barrel explodes when shot, and takes whoever stands next to it along', () => {
  const place = [...BARRELS.keys()].map(besideBarrel).find((found) => found !== null)!
  const { match, peers, a, b, center } = place
  // Someone next to the shooter's line, not in it
  const aside = new THREE.Vector3(0, 1, 0).cross(center.clone().sub(a.eye)).normalize()
  b.body.teleport(b.eye.addScaledVector(aside, 1.2))
  b.health = 60
  for (let seq = 1; seq < 200 && b.alive; seq++) {
    const to = center.clone().sub(a.eye)
    match.room.receive(peers[0], match.now, [{ seq, buttons: 64, weapon: 0, yaw: Math.atan2(-to.x, -to.z), pitch: Math.atan2(to.y, Math.hypot(to.x, to.z)) }])
    match.run(TICK)
  }
  assert.equal(peers[1].all('barrel').length, 1)
  assert.equal(peers[1].all('kill')[0]?.weapon, EXPLOSION)
  assert.deepEqual([a.barrels, a.kills, a.alive], [1, 1, true])
  assert.ok(blastDamage(0) === BARREL.damage && blastDamage(BARREL.blast) === 0)
})

test('crates come down inside the next zone, with guns and supplies', () => {
  const peer = new FakePeer()
  const match = new Match('battleground', [peer])
  const { room } = match
  for (const player of room.players) player.armour = 1e9
  room.players[0].health = 1e9
  match.run(4 + 26)
  const [supply] = peer.all('supply')
  assert.ok(supply)
  assert.ok(Math.hypot(supply.x - room.zone.toX, supply.z - room.zone.toZ) <= room.zone.toRadius)
  assert.ok(zoneAt(room.zone, match.now).radius > 0)
  const before = peer.all('loot').length
  match.run(9)
  const items = peer.all('loot').slice(before).flatMap(({ items }) => items).filter(({ x, z }) => Math.hypot(x - supply.x, z - supply.z) < 2)
  assert.equal(items.filter(({ kind }) => kind < WEAPONS.length).length, 2)
  assert.ok(items.some(({ kind }) => kind === ARMOUR) && items.some(({ kind }) => kind === MEDKIT))
})

test('only your team sees what you point out, everybody hears what you say, and neither can be spammed', () => {
  const [a, b, c] = [new FakePeer(), new FakePeer(), new FakePeer()]
  const match = new Match('2v2', [a, b, c]) // a and c are together
  match.run(1)
  for (let i = 0; i < 5; i++) {
    match.room.mark(a, 1, 2, 3, true)
    match.room.say(a, 0)
  }
  match.room.mark(b, NaN, 0, 0, false)
  match.room.say(b, 99)
  match.room.say(b, 0.5)
  assert.deepEqual([a, b, c].map((peer) => peer.all('mark').length), [1, 0, 1])
  assert.deepEqual([a, b, c].map((peer) => peer.all('say').length), [1, 1, 1])
  match.run(2)
  match.room.say(b, DANCE)
  assert.equal(a.all('say').at(-1)?.saying, DANCE)
})

test('daily challenges add up over matches, pay once, and start again the next day', () => {
  const accounts = new Accounts(':memory:')
  const { id } = accounts.signIn(null, 'Ann', 'kite').profile
  const now = Date.now()
  const today = challengesOn(dayOf(now))
  assert.equal(new Set(today).size, 3)
  const all = tally(Object.fromEntries(today.map((name) => [name, challenge(name).goal])))
  const first = accounts.record(id, all, now)
  assert.equal(first.challenges.length, 3)
  assert.deepEqual(accounts.record(id, tally({}), now), { xp: 50, challenges: [] })
  assert.equal(accounts.record(id, tally({}), now + 86_400_000).xp, 50 + 2 * STREAK_XP)
  // A day left out
  assert.equal(accounts.record(id, tally({}), now + 3 * 86_400_000).xp, 50 + STREAK_XP)
  assert.ok(first.xp >= 3 * CHALLENGE_XP + STREAK_XP)
  accounts.close()
})

test('accounts come back after the host has forgotten its files', async () => {
  // Answers the way Supabase Storage does
  let bucket = false
  let stored: Buffer | null = null
  let broken = false
  const storage = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const reply = (status: number, body: unknown) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    if (broken) return reply(500, {})
    if (request.headers.apikey !== 'secret') return reply(400, { statusCode: '403' })
    if (request.url === '/storage/v1/bucket') {
      bucket = true
      return reply(200, {})
    }
    if (request.method === 'POST') {
      if (!bucket) return reply(400, { statusCode: '404', error: 'Bucket not found' })
      stored = Buffer.concat(chunks)
      return reply(200, {})
    }
    if (!stored) return reply(400, { statusCode: '404', error: 'not_found' })
    response.writeHead(200).end(stored)
  })
  await new Promise<void>((resolve) => storage.listen(0, resolve))
  const { port } = storage.address() as { port: number }
  const folder = mkdtempSync(join(tmpdir(), 'cropxe-'))
  const file = join(folder, 'deep', 'accounts.db')
  const start = async () => {
    const backup = new Backup(`http://localhost:${port}`, 'secret', file)
    await backup.restore()
    const accounts = new Accounts(file)
    const save = backup.watch(accounts)
    return { accounts, stop: () => save().then(() => accounts.close()) }
  }
  const forget = () => rmSync(join(folder, 'deep'), { recursive: true, force: true })

  const first = await start()
  const { token, profile } = first.accounts.signIn(null, 'Ann', 'kite')
  first.accounts.record(profile.id, tally({ kills: 7 }))
  await first.stop()
  assert.ok(stored)
  forget()

  const second = await start()
  assert.deepEqual([second.accounts.signIn(token!, 'Ann', 'kite').profile.id, second.accounts.profile(profile.id).kills], [profile.id, 7])
  await second.stop()
  forget()

  // If the copy can't be read, it must not be replaced by an empty one
  const kept = stored
  const { error } = console
  console.error = () => {}
  broken = true
  const third = await start()
  broken = false
  third.accounts.signIn(null, 'Ben', 'kite')
  await third.stop()
  console.error = error
  assert.equal(stored, kept)
  assert.ok(existsSync(file))
  rmSync(folder, { recursive: true, force: true })
  storage.close()
})
