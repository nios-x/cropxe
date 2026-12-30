import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { rankOf, rateMatch } from '../../frontend/src/shared/ranks.ts'
import { Accounts } from '../src/accounts.ts'
import { Player } from '../src/player.ts'
import { MODES } from '../../frontend/src/shared/modes.ts'
import { BUTTON } from '../../frontend/src/shared/player.ts'
import { WeaponControl } from '../../frontend/src/shared/weaponControl.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { WEAPONS } from '../../frontend/src/shared/weapons.ts'
import { FakePeer, Match, nav, world, tally } from './helpers.ts'

test('guns run empty, reload by themselves, and can be reloaded early', () => {
  WEAPONS.forEach(({ name, magazine, reload }, weapon) => {
    const control = new WeaponControl()
    for (let i = 0; i < 60; i++) control.step(0, weapon)
    let shots = 0
    let ticks = 0
    // Pull the trigger again and again, for guns that need it
    while (control.reloading === 0 && ticks < 60 * 30) if (control.step(ticks++ % 2 ? BUTTON.fire : 0, weapon)) shots++
    assert.equal(shots, magazine, name)
    let loading = 0
    for (; control.reloading > 0; loading++) assert.equal(control.step(BUTTON.fire, weapon), false)
    assert.ok(Math.abs(loading * TICK - reload) < 0.05, name)
    assert.equal(control.ammo[weapon], magazine)
    control.step(0, weapon)
    while (!control.step(BUTTON.fire, weapon));
    for (let i = 0; i < 90; i++) control.step(0, weapon)
    control.step(BUTTON.reload, weapon)
    assert.ok(control.reloading > 0, name)
    // Putting the gun away stops it
    control.step(0, (weapon + 1) % WEAPONS.length)
    assert.equal(control.reloading, 0)
    assert.ok(control.ammo[weapon] < magazine)
  })
})

test('a battleground begins with everyone falling from the sky and landing safely', () => {
  for (let round = 0; round < 3; round++) {
    const peer = new FakePeer()
    const match = new Match('battleground', [peer])
    const { players } = match.room
    const [me] = players
    assert.ok(players.every(({ body, eye }) => body.dropping && eye.y > 70))
    const start = me.eye.clone()
    let opened = 0
    let ammo = 0
    for (let i = 0; i < 25 / TICK && players.some(({ body }) => body.dropping); i++) {
      me.receive([{ seq: i + 1, buttons: BUTTON.forward | BUTTON.fire, weapon: 0, yaw: me.input.yaw, pitch: 0 }], 0)
      match.run(TICK)
      if (me.body.dropping) ammo = me.control.ammo[0]
      opened = Math.max(opened, players.filter(({ body }) => body.parachute).length)
    }
    assert.ok(players.every(({ body, alive, health }) => !body.dropping && alive && health > 90), 'all landed')
    assert.ok(opened > 15, `${opened} parachutes at once`)
    assert.equal(ammo, WEAPONS[0].magazine, 'no shooting on the way down')
    assert.ok(Math.hypot(me.eye.x - start.x, me.eye.z - start.z) > 40, 'you choose where to land')
    assert.ok(nav.nearest(me.eye.x, me.eye.z) >= 0)
    assert.equal(peer.snapshot!.players.length, 19)
  }
})

test('a parachute can be opened early', () => {
  const player = new Player(0, 0, 'A', 'kite', world, new FakePeer(), null)
  const eye = nav.spawnPoint(nav.randomCell())
  eye.y += 82
  player.respawn(eye, 0, MODES.battleground)
  player.body.update(TICK, eye.clone().set(0, 0, 0), false)
  assert.equal(player.body.parachute, false)
  player.body.update(TICK, eye.clone().set(0, 0, 0), true)
  assert.equal(player.body.parachute, true)
})

test('names, levels and friendships', () => {
  const accounts = new Accounts(':memory:')
  const ann = accounts.signIn(null, 'Ann', 'kite')
  const other = accounts.signIn(null, 'Ann', 'kite')
  const ben = accounts.signIn('made up', 'Ben', 'dune')
  assert.notEqual(ann.profile.tag, other.profile.tag)
  assert.ok(ben.token)
  assert.equal(accounts.signIn(ann.token!, 'Ann', 'wren').profile.id, ann.profile.id)
  assert.deepEqual([ann.profile.level, ann.profile.progress], [1, 0])
  accounts.record(ann.profile.id, tally({ wins: 1, kills: 5 }))
  const after = accounts.profile(ann.profile.id)
  assert.deepEqual([after.wins, after.kills, after.matches], [1, 5, 1])
  assert.ok(after.level >= 2)

  const full = `Ben#${ben.profile.tag}`
  assert.match(accounts.addFriend(ann.profile.id, 'Ben').message, /number/)
  assert.match(accounts.addFriend(ben.profile.id, full).message, /you/)
  assert.match(accounts.addFriend(ann.profile.id, full).message, /sent/)
  assert.equal(accounts.areFriends(ann.profile.id, ben.profile.id), false)
  assert.equal(accounts.requests(ben.profile.id)[0].name, 'Ann')
  // Asking back is the same as accepting
  assert.match(accounts.addFriend(ben.profile.id, `ann#${ann.profile.tag}`).message, /now friends/)
  assert.equal(accounts.areFriends(ann.profile.id, ben.profile.id), true)
  assert.equal(accounts.friends(ann.profile.id).length, 1)
  accounts.removeFriend(ann.profile.id, ben.profile.id)
  assert.equal(accounts.friends(ben.profile.id).length, 0)
  accounts.close()
})

test('ranks go up with wins and never fall below zero', () => {
  assert.equal(rankOf(0).name, 'Bronze 1')
  assert.equal(rankOf(299).name, 'Bronze 3')
  assert.equal(rankOf(300).name, 'Silver 1')
  assert.deepEqual([rankOf(1799).name, rankOf(1800).name, rankOf(1800).needed], ['Master 3', 'Legend', null])
  const lost = { solo: false, won: false, place: 2, kills: 0 }
  assert.equal(rateMatch(0, lost), 0)
  assert.equal(rateMatch(200, lost), 190)
  assert.equal(rateMatch(1000, lost), 980)
  assert.equal(rateMatch(1000, { ...lost, won: true, kills: 3 }), 1027)
  const places = [1, 2, 5, 9, 14, 20].map((place) => rateMatch(1000, { solo: true, won: place === 1, place, kills: 0 }))
  assert.deepEqual(places, places.toSorted((a, b) => b - a))
  assert.ok(places[0] > 1000 && places.at(-1)! < 1000)
})

test('the leaderboard puts the highest rank first and says where you are', () => {
  const accounts = new Accounts(':memory:')
  const ids = ['Ann', 'Ben', 'Cat', 'Dan'].map((name) => accounts.signIn(null, name, 'kite').profile.id)
  const won = { solo: false, won: true, place: 1, kills: 0 }
  assert.deepEqual(accounts.leaderboard(ids[0]), { leaders: [], you: null })
  for (const id of ids.slice(0, 3)) accounts.record(id, tally({ wins: Number(id === ids[2]), kills: 1 }))
  accounts.rate(ids[1], won)
  const { leaders, you } = accounts.leaderboard(ids[0], 2)
  // Cat has as many points as Ann, but has won a match
  assert.deepEqual(leaders.map(({ place, name, rating }) => [place, name, rating]), [[1, 'Ben', 24], [2, 'Cat', 0]])
  assert.deepEqual([you?.place, you?.name], [3, 'Ann'])
  assert.equal(accounts.leaderboard(ids[3]).you, null)
  accounts.close()
})

test('an account file from before there were ranks still opens', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cropxey-')), 'old.db')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE accounts (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, tag TEXT NOT NULL, skin TEXT NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0, matches INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO accounts (id, token_hash, name, tag, skin, kills) VALUES ('a', 'b', 'Ann', '0001', 'kite', 7)`)
  old.close()
  const accounts = new Accounts(file)
  assert.deepEqual([accounts.profile('a').rating, accounts.profile('a').kills], [0, 7])
  assert.deepEqual(accounts.rate('a', { solo: false, won: true, place: 1, kills: 0 }), { before: 0, after: 24 })
  accounts.close()
})

test('input that never arrives counts as loss, and bots have no connection', () => {
  const [good, bad] = [new FakePeer(), new FakePeer()]
  const match = new Match('2v2', [good, bad])
  let seq = 0
  for (let i = 0; i < 8 / TICK; i++) {
    const input = { seq: ++seq, buttons: 0, weapon: 0, yaw: 0, pitch: 0 }
    match.room.receive(good, match.now, [input])
    if (i % 4 !== 0) match.room.receive(bad, match.now, [input])
    match.run(TICK)
  }
  const { players } = good.all('net').at(-1)!
  assert.equal(players.length, 4)
  assert.equal(players[0].loss, 0)
  assert.ok(players[1].loss! > 20 && players[1].loss! < 28, `${players[1].loss} percent`)
  assert.deepEqual([players[2].loss, players[2].ping], [null, null])
})
