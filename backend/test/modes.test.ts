import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { MODES, type ModeId } from '../../frontend/src/shared/modes.ts'
import { FakePeer, Match } from './helpers.ts'

for (const mode of Object.keys(MODES) as ModeId[]) {
  test(`${mode}: bots play a whole match`, () => {
    const peer = new FakePeer()
    const match = new Match(mode, [peer])
    const { players } = match.room
    assert.equal(players.length, MODES[mode].teams * MODES[mode].teamSize)
    const start = performance.now()
    match.run(1200)
    const perTick = (performance.now() - start) / ((match.now - 1000) / 1000 / TICK)
    assert.ok(match.room.closed, 'the match ends by itself')
    const [end] = peer.all('matchEnd')
    assert.equal(end.standings.length, players.length)
    const last = peer.all('roundEnd').at(-1)!
    assert.equal(last.scores[last.winner], MODES[mode].roundsToWin)
    const shots = peer.all('kill').filter(({ killer }) => killer !== null).length
    console.log(`${mode}: ${peer.all('round').length} rounds, ${Math.round((match.now - 1000) / 1000)} s of play, ${shots}/${peer.all('kill').length} kills by weapon, ${peer.all('wall').length} walls, ${perTick.toFixed(2)} ms per tick`)
    assert.ok(perTick < 8, `a tick took ${perTick} ms`)
  })
}
