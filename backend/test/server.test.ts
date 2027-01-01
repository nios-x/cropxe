import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { WebSocket } from 'ws'
import type { ModeId } from '../../frontend/src/shared/modes.ts'
import { decodeSnapshot, encodeInputs, type ClientMessage, type ServerMessage } from '../../frontend/src/shared/protocol.ts'
import { startServer } from '../src/server.ts'

let server: Awaited<ReturnType<typeof startServer>>
before(async () => {
  server = await startServer({ port: 0, wait: 700 })
})
after(() => server.close())

class Tester {
  messages: ServerMessage[] = []
  snapshots: ReturnType<typeof decodeSnapshot>[] = []
  socket = new WebSocket(`ws://localhost:${server.port}/ws`)
  static async join(mode: ModeId, name = 'Tester') {
    const tester = await Tester.connect(name)
    tester.send({ t: 'setup', mode, open: true })
    tester.send({ t: 'start' })
    return tester
  }
  /** Signs in and opens a lobby. */
  static async connect(name = 'Tester', token: string | null = null) {
    const tester = new Tester()
    tester.socket.binaryType = 'arraybuffer'
    tester.socket.on('message', (data, binary) => {
      if (binary) tester.snapshots.push(decodeSnapshot(data as ArrayBuffer))
      else tester.messages.push(JSON.parse(data.toString()))
    })
    await new Promise((resolve) => tester.socket.once('open', resolve))
    tester.send({ t: 'hello', token, name, skin: 'nyra' })
    tester.send({ t: 'lobby', code: null })
    await until(() => tester.lobby)
    return tester
  }
  last<T extends ServerMessage['t']>(type: T) {
    return this.messages.findLast((m): m is Extract<ServerMessage, { t: T }> => m.t === type)
  }
  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message))
  }
  get lobby() {
    return this.messages.findLast((m) => m.t === 'lobby')
  }
  get you() {
    return this.lobby?.members.find(({ id }) => id === this.lobby?.you)
  }
  get match() {
    return this.messages.find((m) => m.t === 'match')
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(condition: () => unknown, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (condition()) return
  assert.fail('timed out')
}

test('two people who pick 1v1 meet each other', async () => {
  const [a, b] = await Promise.all([Tester.join('1v1', 'Ann'), Tester.join('1v1', 'Ben')])
  await until(() => a.match && b.match)
  assert.deepEqual(a.match!.players.map(({ name }) => name).sort(), ['Ann', 'Ben'])
  assert.equal(a.match!.players.some(({ bot }) => bot), false)
  assert.ok(a.match!.players.every(({ skin }) => skin === 'nyra'))
  await until(() => a.snapshots.length > 20)
  const last = a.snapshots.at(-1)!
  assert.equal(last.players.length, 1)
  a.socket.send(encodeInputs(last.time, [{ seq: 7, buttons: 1, weapon: 2, yaw: 1, pitch: 0 }]))
  await until(() => a.snapshots.at(-1)!.ack === 7 && b.snapshots.at(-1)!.players[0].weapon === 2)
  b.socket.close()
  await until(() => a.messages.some((m) => m.t === 'matchEnd'))
  a.socket.close()
})

/** Opens a lobby with one person per name; the first is the host. */
async function gather(...names: string[]) {
  const people: Tester[] = []
  for (const name of names) {
    const tester = await Tester.connect(name)
    if (people[0]) tester.send({ t: 'lobby', code: people[0].lobby!.code })
    await until(() => tester.lobby?.members.length === people.length + 1)
    people.push(tester)
  }
  return people
}
const closeAll = async (people: Tester[]) => {
  for (const { socket } of people) socket.close()
  await until(() => server.matchmaker.rooms.size === 0 && server.matchmaker.waiting === 0)
}
const teamOf = ({ match }: Tester) => match!.players[match!.you].team

test('friends gather in a lobby, play together with bots, and come back to it', async () => {
  const [ann, ben] = await gather('Ann', 'Ben')
  await until(() => ann.lobby!.members.length === 2)
  ben.send({ t: 'setup', mode: 'battleground', open: true }) // not the host
  ben.send({ t: 'start' })
  ann.send({ t: 'setup', mode: '2v2', open: false })
  await until(() => ben.lobby!.open === false)
  assert.equal(ben.lobby!.mode, '2v2')
  ann.send({ t: 'start' }) // Ben isn't ready yet
  await sleep(150)
  assert.equal(ann.match, undefined)
  ben.send({ t: 'ready', ready: true })
  await until(() => ann.lobby!.members[1].ready)
  ann.send({ t: 'start' })
  await until(() => ann.match && ben.match && ann.lobby!.members.every(({ playing }) => playing))
  assert.notEqual(teamOf(ann), teamOf(ben)) // a custom game is for playing against each other
  assert.equal(ann.match!.players.filter(({ bot }) => bot).length, 2)
  ben.send({ t: 'leave' })
  await until(() => ben.you?.playing === false)
  assert.equal(ben.you!.ready, false)
  assert.equal(ann.you!.playing, true)
  await closeAll([ann, ben])
})

test('friends can play against each other', async () => {
  const people = await gather('Ann', 'Ben', 'Cat')
  const [ann, ben, cat] = people
  ann.send({ t: 'setup', mode: '2v2', open: false })
  // A custom game splits the lobby in two by itself
  await until(() => ann.lobby!.open === false)
  assert.deepEqual(ann.lobby!.members.map(({ side }) => side), [0, 1, 0])
  ben.send({ t: 'moveMember', id: cat.lobby!.you }) // only the host can
  ann.send({ t: 'moveMember', id: cat.lobby!.you })
  await until(() => ann.lobby!.members[2].side === 1)
  for (const other of [ben, cat]) other.send({ t: 'ready', ready: true })
  await until(() => ann.lobby!.members.every(({ ready }, i) => i === 0 || ready))
  ann.send({ t: 'start' })
  await until(() => people.every(({ match }) => match))
  assert.deepEqual(ann.lobby!.members.map(({ side }) => side), people.map(teamOf))
  await closeAll(people)
})

test('a lobby that is open to others meets strangers without being split up', async () => {
  const stranger = await Tester.join('2v2', 'Stranger')
  const [ann, ben] = await gather('Ann', 'Ben')
  ben.send({ t: 'ready', ready: true })
  await until(() => ann.lobby!.members[1]?.ready)
  ann.send({ t: 'start' })
  await until(() => stranger.match && ann.match && ben.match)
  assert.equal(teamOf(ann), teamOf(ben))
  assert.notEqual(teamOf(ann), teamOf(stranger))
  await closeAll([stranger, ann, ben])
})

test('anyone can stop the search, and the next in line becomes host', async () => {
  const [ann, ben] = await gather('Ann', 'Ben')
  ben.send({ t: 'ready', ready: true })
  await until(() => ann.lobby!.members[1]?.ready)
  ann.send({ t: 'setup', mode: '4v4', open: true })
  ann.send({ t: 'start' })
  await until(() => ben.lobby!.searching)
  ben.send({ t: 'leave' })
  await until(() => !ann.lobby!.searching && !ben.lobby!.searching)
  assert.equal(server.matchmaker.waiting, 0)
  ann.send({ t: 'lobby', code: null })
  await until(() => ben.lobby!.members.length === 1)
  assert.equal(ben.you!.name, 'Ben')
  ben.send({ t: 'start' })
  await until(() => ben.match)
  await closeAll([ann, ben])
})

test('joining a lobby that does not exist, is full, or is too big for the mode', async () => {
  const lost = await Tester.connect()
  lost.send({ t: 'lobby', code: 'nope' })
  await until(() => lost.last('notice'))
  const people = await gather('1', '2', '3', '4', '5', '6', '7', '8')
  lost.messages = []
  lost.send({ t: 'lobby', code: people[0].lobby!.code.toLowerCase() })
  await until(() => lost.last('notice')?.message.includes('full'))
  for (const other of people.slice(1)) other.send({ t: 'ready', ready: true })
  people[0].send({ t: 'setup', mode: '1v1', open: false })
  await until(() => people[0].lobby!.mode === '1v1' && people[0].lobby!.members.filter(({ ready }) => ready).length === 7)
  people[0].send({ t: 'start' })
  await sleep(150)
  assert.equal(people[0].match, undefined)
  await closeAll([lost, ...people])
})

test('an account is kept, and friends find each other', async () => {
  const ann = await Tester.connect('Ann')
  const { token, me } = ann.messages.find((m) => m.t === 'account')!
  ann.socket.close()
  const [again, ben] = await Promise.all([Tester.connect('Annie', token), Tester.connect('Ben')])
  const annie = again.last('account')!
  assert.equal(annie.me.id, me.id)
  assert.equal(annie.token, undefined)
  const { me: other } = ben.last('account')!
  assert.notEqual(other.id, me.id)

  again.send({ t: 'inviteFriend', id: other.id }) // not friends yet
  again.send({ t: 'addFriend', name: `ben#${other.tag}` })
  await until(() => ben.last('friends')?.requests.length === 1)
  assert.equal(ben.last('invite'), undefined)
  ben.send({ t: 'acceptFriend', id: me.id })
  await until(() => again.last('friends')?.friends[0]?.status === 'online' && ben.last('friends')?.friends.length === 1)
  again.send({ t: 'inviteFriend', id: other.id })
  await until(() => ben.last('invite'))
  assert.equal(ben.last('invite')!.code, again.lobby!.code)
  ben.send({ t: 'start' })
  await until(() => again.last('friends')!.friends[0].status === 'playing')
  ben.socket.close()
  await until(() => again.last('friends')!.friends[0].status === 'offline')
  again.send({ t: 'removeFriend', id: other.id })
  await until(() => again.last('friends')!.friends.length === 0)
  await closeAll([again])
})

test('friends and strangers share a team in a battleground', async () => {
  const stranger = await Tester.join('squad', 'Stranger')
  const people = await gather('Ann', 'Ben')
  const [ann, ben] = people
  ann.send({ t: 'setup', mode: 'squad', open: true })
  ben.send({ t: 'ready', ready: true })
  await until(() => ann.lobby!.mode === 'squad' && ann.lobby!.members[1].ready)
  ann.send({ t: 'start' })
  await until(() => [stranger, ...people].every(({ match }) => match))
  assert.equal(new Set([stranger, ...people].map(teamOf)).size, 1)
  const { players } = ann.match!
  assert.equal(players.length, 20)
  assert.equal(players.filter(({ team }) => team === teamOf(ann)).length, 4)
  // You see how your teammates are doing, but not the others
  await until(() => ann.snapshots.length > 0)
  const { players: seen } = ann.snapshots.at(-1)!
  assert.deepEqual(seen.filter(({ health }) => health !== null).map(({ id }) => players[id].team), Array(3).fill(teamOf(ann)))
  await closeAll([stranger, ...people])
})

test('snapshots arrive about 30 times a second', async () => {
  const a = await Tester.join('battleground')
  await until(() => a.snapshots.length > 0)
  const before = a.snapshots.length
  await sleep(3000)
  const rate = (a.snapshots.length - before) / 3
  assert.ok(rate > 27 && rate < 33, `${rate} per second`)
  a.socket.close()
})

test('nonsense from a client is ignored', async () => {
  const a = await Tester.join('1v1')
  for (const junk of ['', 'null', '[]', '{"t":"hello"}', '{"t":"addFriend"}', '{"t":"acceptFriend","id":"x"}', '{"t":"setup","mode":"constructor"}', '{"t":5}', '{"t":"start"}', '{"t":"ready"}', '{"t":"setup","mode":"1v1"}', '{"t":"switchSide"}', '{"t":"lobby"}']) a.socket.send(junk)
  a.socket.send(Buffer.from([1, 2, 3]))
  a.socket.send(encodeInputs(NaN, []))
  a.socket.send(encodeInputs(0, [{ seq: 1, buttons: 1, weapon: 99, yaw: NaN, pitch: 9 }]))
  await until(() => a.match)
  assert.equal((await fetch(`http://localhost:${server.port}/health`)).status, 200)
  a.socket.close()
})

test('ranked matches count for your rank, custom games do not, and leaving is losing', async () => {
  const ann = await Tester.join('1v1', 'Ann')
  const ben = await Tester.join('1v1', 'Ben')
  await until(() => ann.match && ben.match)
  ben.send({ t: 'leave' }) // ends the match, as nobody else is on that side
  await until(() => ann.last('rated'))
  assert.deepEqual([ann.last('rated')!.before, ann.last('rated')!.after], [0, 24])
  await until(() => ann.last('account')!.me.rating === 24 && ann.you!.rating === 24)
  assert.equal(ben.last('account')!.me.rating, 0)

  ann.messages = ann.messages.filter(({ t }) => t !== 'rated' && t !== 'match')
  ann.send({ t: 'setup', mode: '1v1', open: false })
  await until(() => ann.lobby!.open === false)
  ann.send({ t: 'start' })
  await until(() => ann.match)
  ann.send({ t: 'leave' })
  await until(() => ann.you!.playing === false)
  await sleep(100)
  assert.equal(ann.last('account')!.me.rating, 24)
  assert.equal(ann.last('rated'), undefined)

  ann.messages = ann.messages.filter(({ t }) => t !== 'match')
  ben.messages = ben.messages.filter(({ t }) => t !== 'match')
  for (const tester of [ann, ben]) {
    tester.send({ t: 'setup', mode: '1v1', open: true })
    tester.send({ t: 'start' })
  }
  await until(() => ann.match && ben.match)
  ann.send({ t: 'leave' })
  await until(() => ann.last('notice'))
  assert.equal(ann.last('account')!.me.rating, 14)
  await closeAll([ann, ben])
})

test('everybody hears about the connection of all players, measured by the server', async () => {
  const [a, b] = await Promise.all([Tester.join('1v1', 'Ann'), Tester.join('1v1', 'Ben')])
  // Ann answers right away, Ben after 60 ms
  for (const [tester, delay] of [[a, 0], [b, 60]] as const) {
    tester.socket.on('message', (data, binary) => {
      const message: ServerMessage | null = binary ? null : JSON.parse(data.toString())
      if (message?.t === 'pong') setTimeout(() => tester.send({ t: 'echo', now: message.now }), delay)
    })
  }
  await until(() => a.match && b.match)
  for (let i = 0; i < 4; i++) {
    a.send({ t: 'ping', sent: 0 })
    b.send({ t: 'ping', sent: 0 })
    b.send({ t: 'echo', now: 1 }) // made up, so it doesn't count
    await sleep(120)
  }
  const pingOf = (name: string) => {
    const { id } = a.match!.players.find((player) => player.name === name)!
    return a.last('net')?.players.find((player) => player.id === id)?.ping ?? null
  }
  await until(() => pingOf('Ann') !== null && pingOf('Ben') !== null)
  assert.ok(pingOf('Ann')! < 40, `Ann: ${pingOf('Ann')}`)
  assert.ok(pingOf('Ben')! >= 55 && pingOf('Ben')! < 130, `Ben: ${pingOf('Ben')}`)
  await closeAll([a, b])
})
