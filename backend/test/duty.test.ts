import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { WebSocket } from 'ws'
import type { ServerMessage } from '../../frontend/src/shared/protocol.ts'
import { Backup } from '../src/backup.ts'
import { startServer } from '../src/server.ts'
import { tally } from './helpers.ts'

const EVERY = 150
const MAIN = 18_091
const SECOND = 18_092
const urlOf = (port: number) => `http://localhost:${port}`

/** Answers the way Supabase Storage does. */
const storage = { files: new Map<string, Buffer>(), bucket: false, broken: null as RegExp | null, server: null as Server | null, url: '' }
before(async () => {
  storage.server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const reply = (status: number, body: unknown) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    const path = request.url!.split('?')[0]
    if (storage.broken?.test(path)) return reply(500, {})
    if (request.headers.apikey !== 'secret') return reply(400, { statusCode: '403' })
    if (path === '/storage/v1/bucket') {
      storage.bucket = true
      return reply(200, {})
    }
    const name = path.split('/').at(-1)!
    if (request.method === 'POST') {
      if (!storage.bucket) return reply(400, { statusCode: '404', error: 'Bucket not found' })
      storage.files.set(name, Buffer.concat(chunks))
      return reply(200, {})
    }
    const file = storage.files.get(name)
    if (!file) return reply(400, { statusCode: '404', error: 'not_found' })
    response.writeHead(200).end(file)
  })
  await new Promise<void>((resolve) => storage.server!.listen(0, resolve))
  storage.url = urlOf((storage.server!.address() as { port: number }).port)
})
after(() => storage.server!.close())

type GameServer = Awaited<ReturnType<typeof startServer>>
const running = new Set<GameServer>()
const folder = mkdtempSync(join(tmpdir(), 'cropxe-'))
let files = 0
const { log, error } = console
beforeEach(() => {
  storage.files.clear()
  storage.bucket = false
  storage.broken = null
  console.log = console.error = () => {}
})
afterEach(async () => {
  for (const server of running) crash(server)
  Object.assign(console, { log, error })
  await sleep(300) // the ports have to be free again
})
after(() => rmSync(folder, { recursive: true, force: true }))

/** Every start has forgotten all files, as on a host without a disk. */
async function start(port: number, store = true) {
  const server = await startServer({
    port,
    data: join(folder, `${files++}.db`),
    duty: { store: store ? new Backup(storage.url, 'secret') : null, here: urlOf(port), main: port === SECOND ? urlOf(MAIN) : null, every: EVERY },
  })
  running.add(server)
  return server
}
/** Stops without saving anything. */
function crash(server: GameServer) {
  running.delete(server)
  server.close()
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(condition: () => unknown, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (await condition()) return
  assert.fail('timed out')
}
const onDuty = async (port: number) => ((await (await fetch(`${urlOf(port)}/health`)).json()) as { onDuty: boolean }).onDuty

/** Signs in on a server. Null if it doesn't let you in. */
async function visit(port: number, token: string | null = null) {
  const socket = new WebSocket(`ws://localhost:${port}/ws`)
  const messages: ServerMessage[] = []
  socket.on('message', (data) => messages.push(JSON.parse(data.toString())))
  const open = await new Promise((resolve) => {
    socket.once('open', () => resolve(true))
    socket.once('error', () => resolve(false))
  })
  if (!open) return null
  socket.send(JSON.stringify({ t: 'hello', token, name: 'Ann', skin: 'nyra' }))
  const account = () => messages.find((message) => message.t === 'account')
  await until(account)
  return { socket, id: account()!.me.id, kills: account()!.me.kills, token: account()!.token }
}

test('the second server takes over with all accounts, and gives them back', async () => {
  const main = await start(MAIN)
  const second = await start(SECOND)
  assert.equal(await visit(SECOND), null)
  const ann = (await visit(MAIN))!
  main.accounts.record(ann.id, tally({ kills: 7 }))
  await sleep(EVERY * 3) // saved by now
  assert.equal(await visit(SECOND, ann.token), null)
  crash(main)

  const there = (await visit(SECOND, ann.token))!
  assert.deepEqual([there.id, there.kills, there.token], [ann.id, 7, undefined])
  second.accounts.record(ann.id, tally({ kills: 2 }))

  // The main server is back, but people are playing on the second one, so that is where everybody goes
  await start(MAIN)
  assert.equal(await visit(MAIN, ann.token), null)
  const friend = (await visit(SECOND))!
  assert.ok(friend.token)
  for (const { socket } of [there, friend]) socket.close()
  await until(async () => !(await onDuty(SECOND)))

  const back = (await visit(MAIN, ann.token))!
  assert.deepEqual([back.id, back.kills], [ann.id, 9])
  assert.equal((await visit(MAIN, friend.token))!.id, friend.id)
  assert.equal(await visit(SECOND, ann.token), null)
})

test('a server that was only out of reach steps back once another one has taken over', async () => {
  const main = await start(MAIN)
  const ann = (await visit(MAIN))!
  await sleep(EVERY * 3)
  const owner = JSON.stringify({ id: 'other', url: urlOf(SECOND) })
  storage.files.set('owner.json', Buffer.from(owner))
  const before = storage.files.get('accounts.db.gz')
  main.accounts.record(ann.id, tally({ kills: 1 }))
  await new Promise((resolve) => ann.socket.once('close', resolve))
  assert.equal(storage.files.get('accounts.db.gz'), before)
  assert.equal(await onDuty(MAIN), false)
  // Nobody answers at the address of the other one, so this one can go on, with the accounts of the other one
  const again = (await visit(MAIN, ann.token))!
  assert.deepEqual([again.id, again.kills], [ann.id, 0])
})

test('a new version takes over from the old one with everything it saved last', async () => {
  const old = await start(MAIN)
  const ann = (await visit(MAIN))!
  old.accounts.record(ann.id, tally({ kills: 3 }))
  await old.retire()
  crash(old)
  await sleep(300)
  await start(MAIN)
  assert.equal((await visit(MAIN, ann.token))!.kills, 3)
})

test('accounts that could not be fetched are neither replaced nor forgotten', async () => {
  const first = await start(MAIN)
  const ann = (await visit(MAIN))!
  await first.retire()
  crash(first)
  await sleep(300)
  const saved = storage.files.get('accounts.db.gz')

  // Fetching fails after the server has already written down that the accounts are its own
  storage.broken = /authenticated.*accounts/
  const server = await start(MAIN)
  const guest = (await visit(MAIN, ann.token))!
  assert.notEqual(guest.id, ann.id)
  assert.equal(guest.token, undefined) // so that the browser keeps the real one
  await sleep(EVERY * 3)
  assert.equal(storage.files.get('accounts.db.gz'), saved)

  storage.broken = null
  guest.socket.close()
  await until(async () => !(await onDuty(MAIN)))
  assert.equal((await visit(MAIN, ann.token))!.id, ann.id)
  await server.retire()
  crash(server)
})

test('without a place for the accounts, the second server still lets people play', async () => {
  const main = await start(MAIN, false)
  await start(SECOND, false)
  const ann = (await visit(MAIN))!
  assert.ok(ann.token)
  crash(main)
  const guest = (await visit(SECOND, ann.token))!
  assert.equal(guest.token, undefined)
})
