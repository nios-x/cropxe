import { createServer } from 'node:http'
import express from 'express'
import { WebSocketServer, type RawData, type WebSocket } from 'ws'
import { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { TICK } from '../../frontend/src/shared/constants.ts'
import { isModeId } from '../../frontend/src/shared/modes.ts'
import { isSkinId, type SkinId } from '../../frontend/src/shared/skins.ts'
import { decodeInputs, type Profile, type ServerMessage } from '../../frontend/src/shared/protocol.ts'
import { loadMap } from './map.ts'
import { Matchmaker } from './matchmaker.ts'
import { loadNav } from './navCache.ts'
import { Accounts } from './accounts.ts'
import { Duty, type DutyOptions } from './duty.ts'
import { Lobbies } from './lobby.ts'
import type { Peer } from './player.ts'
import { Social } from './social.ts'
import { website } from './website.ts'

const TICK_MS = TICK * 1000
const MAX_MESSAGES_PER_SECOND = 300
const MAX_CLIENTS = 400
const MAX_BUFFERED = 256 * 1024
const HEARTBEAT = 10_000
const ECHO_PATIENCE = 3000
const TRIPS_KEPT = 9

/** Server clock in milliseconds. Unlike Date.now() it never jumps. */
const clock = () => performance.now()

function median(values: number[]) {
  return values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0
}

class Client implements Peer {
  name = 'Player'
  skin: SkinId = 'kite'
  level = 1
  rating = 0
  account: string | null = null
  responsive = true
  ping: number | null = null
  jitter: number | null = null
  /** The latest round trips, newest last. */
  private trips: number[] = []
  /** The pong whose echo is awaited. */
  private asked = 0
  private socket: WebSocket
  private messages = 0
  private windowStart = 0

  constructor(socket: WebSocket) {
    this.socket = socket
  }

  use({ id, name, skin, level, rating }: Profile) {
    this.account = id
    this.name = name
    this.skin = skin
    this.level = level
    this.rating = rating
  }

  send(message: ServerMessage) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message))
  }

  sendBinary(data: ArrayBuffer) {
    // Skip snapshots for a connection that can't keep up; the next one replaces them anyway
    if (this.socket.readyState === this.socket.OPEN && this.socket.bufferedAmount < MAX_BUFFERED) this.socket.send(data)
  }

  pong(sent: number, now: number) {
    this.send({ t: 'pong', sent, now })
    if (this.asked === 0 || now - this.asked > ECHO_PATIENCE) this.asked = now
  }

  echo(asked: number, now: number) {
    if (asked !== this.asked) return
    this.asked = 0
    this.trips.push(now - asked)
    if (this.trips.length > TRIPS_KEPT) this.trips.shift()
    // Medians, so that one hiccup doesn't count
    this.ping = median(this.trips)
    this.jitter = median(this.trips.slice(1).map((trip, i) => Math.abs(trip - this.trips[i])))
  }

  isFlooding(now: number) {
    if (now - this.windowStart > 1000) {
      this.windowStart = now
      this.messages = 0
    }
    return ++this.messages > MAX_MESSAGES_PER_SECOND
  }
}

/** Starts the game server. `wait` is how long matchmaking looks for people before adding bots,
 * `data` the file to keep accounts in, `duty` how to share the work with a second server. */
export async function startServer({ port, wait, data = ':memory:', duty: options }: { port: number; wait?: number; data?: string; duty?: DutyOptions }) {
  const map = await loadMap()
  const nav = loadNav(new CollisionWorld(map))
  const matchmaker = new Matchmaker(map, nav, { wait })
  const lobbies = new Lobbies(matchmaker)
  const accounts = new Accounts(data)
  const social = new Social(accounts, matchmaker, lobbies)
  matchmaker.onChange = (peers) => {
    lobbies.refresh(peers)
    for (const { account } of peers) if (account) social.changed(account)
  }
  matchmaker.countPeople = () => clients.size
  matchmaker.onFinish = (room) => social.record(room)
  matchmaker.onAbandon = (room, player) => social.abandon(room, player)

  const clients = new Map<WebSocket, Client>()
  const duty = new Duty(accounts, () => clients.size, () => clients.forEach((_, socket) => socket.terminate()), options)

  const app = express()
  app.disable('x-powered-by')
  app.get('/health', (_request, response) => {
    response.json({ onDuty: duty.on, matches: matchmaker.rooms.size, waiting: matchmaker.waiting, players: sockets.clients.size })
  })
  app.use(website())

  const http = createServer(app)
  const sockets = new WebSocketServer({
    server: http,
    path: '/ws',
    maxPayload: 1024,
    // Whoever is turned away tries the other server
    verifyClient: (_info, answer) => void duty.admit().then((welcome) => answer(welcome, 503)),
  })

  sockets.on('connection', (socket) => {
    if (!duty.on) return socket.terminate()
    if (sockets.clients.size > MAX_CLIENTS) return socket.close(1013, 'Server is full')
    const client = new Client(socket)
    clients.set(socket, client)
    socket.on('pong', () => (client.responsive = true))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clients.delete(socket)
      lobbies.leave(client)
      matchmaker.leave(client)
      social.depart(client)
    })
    socket.on('message', (data, isBinary) => {
      const now = clock()
      if (client.isFlooding(now)) return socket.close(1008, 'Too many messages')
      if (isBinary) receiveInputs(client, data)
      else receiveEvent(client, data.toString(), now)
    })
  })

  function receiveInputs(client: Client, data: RawData) {
    const bytes = data as Buffer
    const packet = decodeInputs(new DataView(bytes.buffer, bytes.byteOffset, bytes.length))
    if (packet) matchmaker.roomOf(client)?.receive(client, packet.viewTime, packet.inputs)
  }

  function receiveEvent(client: Client, text: string, now: number) {
    let message: Record<string, unknown> | null
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    switch (message?.t) {
      case 'ping':
        if (typeof message.sent === 'number') client.pong(message.sent, now)
        break
      case 'echo':
        if (typeof message.now === 'number') client.echo(message.now, now)
        break
      case 'hello': {
        if (client.account) break
        const token = typeof message.token === 'string' ? message.token : null
        const { profile, token: fresh } = accounts.signIn(token, cleanName(message.name), isSkinId(message.skin) ? message.skin : client.skin)
        client.use(profile)
        // Without the real accounts, the browser has to hold on to the token it has
        client.send({ t: 'account', me: profile, token: duty.trusted ? fresh : undefined })
        social.arrive(client)
        break
      }
    }
    // Everything else needs an account
    if (!client.account) return
    switch (message?.t) {
      case 'profile': {
        const me = accounts.update(client.account, cleanName(message.name), isSkinId(message.skin) ? message.skin : client.skin)
        client.use(me)
        client.send({ t: 'account', me })
        lobbies.refresh([client])
        social.changed(client.account)
        break
      }
      case 'lobby':
        if (message.code === null) lobbies.create(client)
        else lobbies.join(client, cleanCode(message.code))
        break
      case 'leaderboard':
        client.send({ t: 'leaderboard', ...accounts.leaderboard(client.account) })
        break
      case 'mark': {
        const { x, y, z } = message
        if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') matchmaker.roomOf(client)?.mark(client, x, y, z, message.enemy === true)
        break
      }
      case 'say':
        if (Number.isInteger(message.saying)) matchmaker.roomOf(client)?.say(client, Number(message.saying))
        break
      case 'leave':
        matchmaker.leave(client)
        break
      case 'addFriend':
        if (typeof message.name === 'string') social.add(client, message.name.slice(0, 40))
        break
      case 'acceptFriend':
        if (typeof message.id === 'string') social.accept(client, message.id)
        break
      case 'removeFriend':
        if (typeof message.id === 'string') social.remove(client, message.id)
        break
      case 'inviteFriend':
        if (typeof message.id === 'string') social.invite(client, message.id)
        break
      case 'ready':
        lobbies.setReady(client, message.ready === true)
        break
      case 'switchSide':
        lobbies.switchSide(client)
        break
      case 'moveMember':
        if (typeof message.id === 'number') lobbies.switchSide(client, message.id)
        break
      case 'setup':
        if (isModeId(message.mode)) lobbies.setup(client, message.mode, message.open === true)
        break
      case 'start':
        lobbies.start(client, now)
        break
    }
  }

  // Timers are imprecise, so run however many ticks are due. After a long stall, skip ahead.
  let next = clock()
  const ticker = setInterval(() => {
    const now = clock()
    if (now - next > 250) next = now
    for (; next <= now; next += TICK_MS) matchmaker.tick(next)
  }, 4)

  const news = setInterval(() => social.flush(), 300)
  const heartbeat = setInterval(() => {
    for (const [socket, client] of clients) {
      if (!client.responsive) socket.terminate()
      client.responsive = false
      socket.ping()
    }
  }, HEARTBEAT)

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(port, resolve)
  })
  const address = http.address()
  return {
    port: typeof address === 'object' && address ? address.port : port,
    matchmaker,
    accounts,
    /** Saves the accounts for the last time. Call this before close(). */
    retire: () => duty.retire(),
    close() {
      duty.stop()
      clearInterval(ticker)
      clearInterval(heartbeat)
      clearInterval(news)
      for (const socket of sockets.clients) socket.terminate()
      sockets.close()
      http.close()
      // Wait for the connections to say goodbye
      setTimeout(() => accounts.close(), 200)
    },
  }
}

const cleanName = (name: unknown) =>
  (typeof name === 'string' ? name : '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Player'

const cleanCode = (code: unknown) =>
  (typeof code === 'string' ? code : '').replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase()
