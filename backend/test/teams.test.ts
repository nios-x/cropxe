import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { BATTLEGROUNDS, MODES, placesIn, type ModeId } from '../../frontend/src/shared/modes.ts'
import { BUTTON } from '../../frontend/src/shared/player.ts'
import { placeAmongAll, rateMatch } from '../../frontend/src/shared/ranks.ts'
import { seat } from '../src/matchmaker.ts'
import type { Peer, Player } from '../src/player.ts'
import { FakePeer, Match } from './helpers.ts'

const party = (size: number): { peers: Peer[]; sides: number[] } => ({ peers: Array.from({ length: size }, () => new FakePeer()), sides: Array.from({ length: size }, () => 0) })
const teamIn = (mode: ModeId, seats: (Peer | null)[], peer: Peer): number => seats.indexOf(peer) % MODES[mode].teams

test('20 people land in every battleground', () => {
  for (const mode of BATTLEGROUNDS) assert.equal(placesIn(mode), 20, mode)
})

test('parties stay together in a battleground with teams', () => {
  for (let i = 0; i < 300; i++) {
    for (const mode of ['duo', 'squad'] as const) {
      const { teams, teamSize } = MODES[mode]
      const parties = Array.from({ length: 1 + (i % 9) }, () => party(1 + Math.floor(Math.random() * teamSize)))
      const seats: (Peer | null)[] | null = seat(mode, parties)
      if (!seats) {
        // Only if there really is no room: these can't share a team with anyone as large
        const alone = parties.filter(({ peers }) => peers.length > teamSize / 2).length
        const halves = parties.filter(({ peers }) => peers.length === teamSize / 2).length
        assert.ok(alone + Math.ceil(halves / 2) > teams || parties.flatMap(({ peers }) => peers).length > 20)
        continue
      }
      assert.equal(seats.length, 20)
      assert.equal(seats.filter(Boolean).length, parties.flatMap(({ peers }) => peers).length)
      for (const { peers } of parties) assert.ok(peers.every((peer) => teamIn(mode, seats, peer) === teamIn(mode, seats, peers[0])))
    }
  }
})

test('a lobby that is larger than a team is split up in order', () => {
  const big = party(5)
  const teamsOf = (mode: ModeId) => big.peers.map((peer) => teamIn(mode, seat(mode, [big])!, peer))
  assert.deepEqual(teamsOf('duo'), [0, 0, 1, 1, 2])
  assert.deepEqual(teamsOf('squad'), [0, 0, 0, 0, 1])
  assert.deepEqual(teamsOf('battleground'), [0, 1, 2, 3, 4])
  // Strangers fill up the last one
  const seats = seat('duo', [big, party(1)])!
  assert.equal(seats.filter(Boolean).length, 6)
  assert.equal(new Set(seats.flatMap((peer, i) => (peer ? i % 10 : []))).size, 3)
  assert.equal(seat('squad', [party(8), party(8), party(5)]), null)
})

const apart = (a: Player, b: Player) => Math.hypot(a.eye.x - b.eye.x, a.eye.z - b.eye.z)

test('a team jumps together, far from the others', () => {
  for (const mode of ['duo', 'squad'] as const) {
    const { players } = new Match(mode, [new FakePeer()]).room
    for (const a of players) {
      for (const b of players) {
        if (a.id >= b.id) continue
        assert.ok(apart(a, b) > 2.5, 'nobody is in the same place')
        if (a.team === b.team) assert.ok(apart(a, b) < 15, `${mode}: ${apart(a, b)} m between teammates`)
        else assert.ok(apart(a, b) > 20, `${mode}: ${apart(a, b)} m between enemies`)
      }
    }
  }
})

test('a team is placed by the last one standing, and wins together', () => {
  for (const mode of ['duo', 'squad'] as const) {
    const { teams, teamSize } = MODES[mode]
    const peer = new FakePeer()
    const match = new Match(mode, [peer])
    match.run(600)
    const [{ winner, standings }] = peer.all('matchEnd')
    for (let place = 1; place <= teams; place++) {
      const team = standings.slice((place - 1) * teamSize, place * teamSize)
      assert.ok(team.every((player) => player.place === place && player.team === team[0].team), `${mode}: place ${place}`)
    }
    assert.equal(standings[0].team, winner)
  }
})

test('you can go out first and still win', () => {
  const [me, friend] = [new FakePeer(), new FakePeer()]
  const match = new Match('duo', [me, ...Array.from({ length: 9 }, () => null), friend] as Peer[])
  const { players } = match.room
  assert.equal(players[0].team, players[10].team)
  match.run(4.5)
  const knockOut = (player: Player) => void (player.health = 0.001)
  // Everybody is outside the zone, so that finishes them off
  match.room.zone = { ...match.room.zone, fromX: 9000, fromZ: 0, fromRadius: 1, toX: 9000, toZ: 0, toRadius: 1, start: Infinity, end: Infinity }
  knockOut(players[0])
  match.run(TICK)
  assert.equal(players[0].alive, false)
  assert.equal(players[0].place, 10)
  for (const player of players) if (player !== players[10] && player.alive) knockOut(player)
  match.run(8)
  const [{ standings, winner }] = me.all('matchEnd')
  assert.equal(winner, players[0].team)
  assert.deepEqual(standings.slice(0, 2).map(({ id, place }) => [id, place]).sort(), [[0, 1], [10, 1]])
})

test('ranks are worth about the same in every battleground', () => {
  const average = BATTLEGROUNDS.map((mode) => {
    const { teams, teamSize } = MODES[mode]
    const changes = Array.from({ length: teams }, (_, i) => rateMatch(1000, { solo: true, won: i === 0, place: placeAmongAll(i + 1, teamSize), kills: 0 }) - 1000)
    assert.deepEqual(changes, changes.toSorted((a, b) => b - a), mode)
    assert.ok(changes[0] === 40 && changes.at(-1) === -14, mode)
    return changes.reduce((a, b) => a + b) / teams
  })
  assert.ok(Math.max(...average) - Math.min(...average) < 2, String(average))
})

test('bots in your squad come along', () => {
  let near = 0
  let seen = 0
  for (let i = 0; i < 8; i++) {
    const match = new Match('squad', [new FakePeer()])
    const { room } = match
    const [me, ...others] = room.players
    const mates = others.filter(({ team }) => team === me.team)
    room.zone = { ...room.zone, start: Infinity, end: Infinity } // nobody has to run from it
    // Land somewhere else than they do, and wait there
    for (let seq = 1; me.body.dropping; seq++) {
      me.receive([{ seq, buttons: BUTTON.forward, weapon: 0, yaw: me.input.yaw, pitch: 0 }], 0)
      match.run(TICK)
    }
    assert.ok(mates.every((mate) => apart(me, mate) > 40))
    for (let second = 0; second < 50; second++) {
      me.health = 100
      match.run(1)
      if (!me.alive) break
      for (const mate of mates) {
        if (second < 30 || !mate.alive) continue
        seen++
        if (apart(me, mate) < 35) near++
      }
    }
  }
  console.log(`squad: bots were close ${Math.round((near / seen) * 100)}% of the time (${seen} times)`)
  assert.ok(near / seen > 0.4, `${near} of ${seen}`) // about 0.8, and 0.1 if everyone went their own way
})
