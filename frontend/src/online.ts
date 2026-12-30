import { audio } from './audio'
import { groundLoot } from './groundLoot'
import { INTERPOLATION_DELAY } from './shared/constants'
import { ALL_GUNS, hasGun } from './shared/loot'
import { MODES, isModeId, type Mode, type ModeId } from './shared/modes'
import type { Input } from './shared/player'
import { LEADS, isSkinId, type SkinId } from './shared/skins'
import { decodeSnapshot, encodeInputs, type ClientMessage, type LobbyInfo, type PlayerState, type ServerMessage, type Snapshot } from './shared/protocol'
import { MELEE, WEAPONS } from './shared/weapons'
import { game } from './store'

const PING_EVERY = 1000
const FEED_TIME = 6000
const NOTICE_TIME = 6000
const FOUND_TIME = 2500
const RETRY_AFTER = 3000
const TOKEN_KEY = 'cropxey-token'
const NAME_KEY = 'cropxey-name'
const SKIN_KEY = 'cropxey-skin'
const SETUP_KEY = 'cropxey-setup'
const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`

/** From an invitation link. */
let invitedTo = new URLSearchParams(location.search).get('lobby')

type SceneMessage = ServerMessage | { t: 'snapshot'; snapshot: Snapshot }

/** Messages that matter even when you are not in a match. */
const OUTSIDE = new Set<ServerMessage['t']>(['pong', 'error', 'notice', 'account', 'rated', 'leaderboard', 'friends', 'invite', 'queued', 'lobby', 'match'])

/** The connection to the game server, and what it says about the other players. */
class Online {
  private socket: WebSocket | null = null
  private listeners = new Set<(message: SceneMessage) => void>()
  private history: { time: number; players: Map<number, PlayerState> }[] = []
  private clocks: { trip: number; offset: number }[] = []
  private pinger = 0
  private nextKey = 1

  /** Server time, in milliseconds. */
  now() {
    return performance.now() + (this.clocks[0]?.offset ?? 0)
  }

  /** The moment at which other players are drawn. */
  get viewTime() {
    return this.now() - INTERPOLATION_DELAY
  }

  listen(listener: (message: SceneMessage) => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Connects, and keeps trying whenever the connection is lost. */
  start() {
    if (this.socket) return
    const socket = new WebSocket(SERVER_URL)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    this.clocks = []
    socket.onopen = () => {
      clearInterval(this.pinger)
      this.pinger = window.setInterval(() => this.sendPing(), PING_EVERY)
      for (let i = 0; i < 4; i++) setTimeout(() => this.sendPing(), i * 120)
      this.send({ t: 'hello', token: localStorage.getItem(TOKEN_KEY), ...this.look })
      this.send({ t: 'lobby', code: null })
      if (invitedTo) this.send({ t: 'lobby', code: invitedTo })
      // Only the first time: after that, the lobby is where you left it
      invitedTo = null
      history.replaceState(null, '', location.pathname)
      game.set({ online: true })
    }
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') this.receive(JSON.parse(data))
      else this.receiveSnapshot(decodeSnapshot(data))
    }
    socket.onclose = () => {
      this.socket = null
      clearInterval(this.pinger)
      setTimeout(() => this.start(), RETRY_AFTER)
      if (game.get().screen === 'match') {
        this.endMatch()
        game.set({ screen: 'home' })
        this.notify('The connection to the game server was lost.')
      }
      game.set({ online: false, lobby: null, queue: null, friends: [], requests: [], invites: [] })
    }
  }

  /** Your name and agent, which also stay in this browser. */
  get look(): { name: string; skin: SkinId } {
    const skin = localStorage.getItem(SKIN_KEY)
    if (!isSkinId(skin)) localStorage.setItem(SKIN_KEY, LEADS[0])
    return { name: localStorage.getItem(NAME_KEY) ?? '', skin: isSkinId(skin) ? skin : (localStorage.getItem(SKIN_KEY) as SkinId) }
  }

  setLook(change: { name?: string; skin?: SkinId }) {
    if (change.name !== undefined) localStorage.setItem(NAME_KEY, change.name)
    if (change.skin) localStorage.setItem(SKIN_KEY, change.skin)
    this.send({ t: 'profile', ...this.look })
  }

  /** Goes to the lobby with this code, or without one to a new lobby of your own. */
  joinLobby(code: string | null) {
    game.set({ invites: [] })
    this.send({ t: 'lobby', code })
  }

  setup(mode: ModeId, open: boolean) {
    localStorage.setItem(SETUP_KEY, JSON.stringify({ mode, open }))
    this.send({ t: 'setup', mode, open })
  }

  setReady(ready: boolean) {
    this.send({ t: 'ready', ready })
  }

  /** As the host: puts someone else on the other team. */
  moveMember(id: number) {
    this.send({ t: 'moveMember', id })
  }

  /** Asks for the latest leaderboard. */
  loadLeaderboard() {
    this.send({ t: 'leaderboard' })
  }

  switchSide() {
    this.send({ t: 'switchSide' })
  }

  play() {
    this.send({ t: 'start' })
  }

  stopSearching() {
    this.send({ t: 'leave' })
  }

  addFriend(name: string) {
    this.send({ t: 'addFriend', name })
  }

  friend(action: 'acceptFriend' | 'removeFriend' | 'inviteFriend', id: string) {
    this.send({ t: action, id })
  }

  /** Leaves the match, back to the lobby. */
  leave() {
    this.send({ t: 'leave' })
    this.endMatch()
    game.set({ screen: 'home' })
  }

  notify(message: string) {
    const notice = { key: this.nextKey++, message }
    game.set({ notices: [...game.get().notices.slice(-2), notice] })
    setTimeout(() => game.set({ notices: game.get().notices.filter((other) => other !== notice) }), NOTICE_TIME)
  }

  sendInputs(inputs: Input[]) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(encodeInputs(this.viewTime, inputs))
  }

  /** Everyone else who is alive, as they were at `time`. */
  playersAt(time: number): PlayerState[] {
    const { history } = this
    const after = history.findIndex((snapshot) => snapshot.time > time)
    if (after <= 0) return [...((after === 0 ? history[0] : history.at(-1))?.players.values() ?? [])]
    const a = history[after - 1]
    const b = history[after]
    const t = (time - a.time) / (b.time - a.time)
    const players: PlayerState[] = []
    for (const next of b.players.values()) {
      const last = a.players.get(next.id)
      if (!last) {
        players.push(next)
        continue
      }
      const mix = (from: number, to: number) => from + (to - from) * t
      const turn = Math.atan2(Math.sin(next.yaw - last.yaw), Math.cos(next.yaw - last.yaw))
      players.push({
        ...next,
        x: mix(last.x, next.x),
        y: mix(last.y, next.y),
        z: mix(last.z, next.z),
        height: mix(last.height, next.height),
        yaw: last.yaw + turn * t,
        pitch: mix(last.pitch, next.pitch),
      })
    }
    return players
  }

  private send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  private sendPing() {
    this.send({ t: 'ping', sent: performance.now() })
  }

  private endMatch() {
    this.history = []
    if (document.pointerLockElement) document.exitPointerLock()
    if (game.get().weapon === MELEE) game.set({ weapon: 0 })
    game.set({ guns: ALL_GUNS, armour: 0, found: [], queue: null, mode: null, drop: null, playing: false, zone: null, outside: false, players: [], net: [], board: false, dead: false, spectating: null, roundWinner: null, feed: [], hurts: [], hit: null })
  }

  private receiveSnapshot(snapshot: Snapshot) {
    if (game.get().screen !== 'match') return
    this.history.push({ time: snapshot.time, players: new Map(snapshot.players.map((player) => [player.id, player])) })
    while (this.history.length > 2 && this.history[1].time < this.viewTime - 200) this.history.shift()

    const { team, weapon, guns } = game.get()
    // Your first gun goes straight into your hands
    const first = [...WEAPONS.keys()].findIndex((gun) => hasGun(snapshot.guns, gun))
    if (weapon === MELEE && guns === 0 && first >= 0) game.set({ weapon: first })
    const health: Record<number, number> = {}
    for (const player of snapshot.players) if (player.health !== null) health[player.id] = player.health
    const same = Object.keys(health).length === Object.keys(team).length && Object.entries(health).every(([id, value]) => team[Number(id)] === value)
    game.set({ health: snapshot.health, walls: snapshot.walls, armour: snapshot.armour, guns: snapshot.guns, team: same ? team : health })
    this.emit({ t: 'snapshot', snapshot })
  }

  private receive(message: ServerMessage) {
    const state = game.get()
    // Anything still on its way after you have left a match is out of date
    if (!OUTSIDE.has(message.t) && state.screen !== 'match') return
    const team = state.players[state.you]?.team

    switch (message.t) {
      case 'pong': {
        this.send({ t: 'echo', now: message.now })
        const trip = performance.now() - message.sent
        game.set({ ping: Math.round(trip) })
        const offset = message.now + trip / 2 - performance.now()
        // The quickest reply gives the best estimate of the server's clock
        this.clocks = [...this.clocks, { trip, offset }].sort((a, b) => a.trip - b.trip).slice(0, 12)
        break
      }
      case 'error':
      case 'notice':
        this.notify(message.message)
        break
      case 'account':
        if (message.token) localStorage.setItem(TOKEN_KEY, message.token)
        game.set({ me: message.me })
        break
      case 'rated':
        game.set({ rated: { before: message.before, after: message.after } })
        break
      case 'leaderboard':
        game.set({ leaderboard: { leaders: message.leaders, you: message.you } })
        break
      case 'friends':
        game.set({ friends: message.friends, requests: message.requests })
        break
      case 'invite':
        game.set({ invites: [...state.invites.filter(({ code }) => code !== message.code).slice(-2), message] })
        audio.matchFound()
        break
      case 'queued':
        if (state.lobby?.searching) game.set({ queue: message })
        break
      case 'lobby': {
        const fresh = state.lobby?.code !== message.code
        game.set({ lobby: message, ...(!message.searching && { queue: null }) })
        const mine = message.members.find(({ id }) => id === message.you)
        // The server took you out of the match
        if (state.screen === 'match' && !mine?.playing) {
          this.endMatch()
          game.set({ screen: 'home' })
        }
        if (fresh && message.members.length === 1) this.restoreSetup(message)
        break
      }
      case 'match':
        this.history = []
        game.set({ screen: 'match', rated: null, mode: message.mode, you: message.you, players: message.players, gone: [], net: [], board: false, queue: null, kills: 0, feed: [] })
        audio.matchFound()
        break
      case 'round': {
        this.history = []
        const { loot }: Mode = MODES[state.mode!]
        game.set({
          guns: loot ? 0 : ALL_GUNS,
          weapon: loot ? MELEE : state.weapon === MELEE ? 0 : state.weapon,
          armour: 0,
          found: [],
          round: message.round,
          scores: message.scores,
          startsAt: message.startsAt,
          zone: message.zone,
          alive: state.players.length - state.gone.length,
          dead: false,
          spectating: null,
          roundWinner: null,
          health: 100,
          hurts: [],
        })
        break
      }
      case 'taken': {
        const item = groundLoot.get(message.id)
        if (message.by !== state.you || !item) break
        const found = { key: this.nextKey++, kind: item.kind }
        game.set({ found: [...state.found.slice(-3), found] })
        setTimeout(() => game.set({ found: game.get().found.filter((other) => other !== found) }), FOUND_TIME)
        audio.pickup(item.kind < WEAPONS.length)
        break
      }
      case 'zone':
        game.set({ zone: message.zone })
        audio.zoneWarning()
        break
      case 'hit':
        this.flash('hit', { key: this.nextKey++, head: message.head, kill: message.kill })
        if (message.kill) audio.kill()
        else audio.hitMarker(message.head)
        break
      case 'hurt':
        audio.hurt()
        break
      case 'kill': {
        const entry = { ...message, key: this.nextKey++ }
        game.set({ alive: message.alive, feed: [...state.feed.slice(-4), entry] })
        setTimeout(() => game.set({ feed: game.get().feed.filter(({ key }) => key !== entry.key) }), FEED_TIME)
        if (message.killer === state.you) game.set({ kills: state.kills + 1 })
        if (message.victim === state.you) game.set({ dead: true, health: 0, spectating: message.killer })
        break
      }
      case 'left':
        game.set({ gone: [...state.gone, message.id] })
        break
      case 'net':
        game.set({ net: message.players })
        break
      case 'roundEnd':
        game.set({ scores: message.scores, roundWinner: message.winner })
        audio.roundEnd(message.winner === team)
        break
      case 'matchEnd': {
        const { winner, standings } = message
        const { you, mode } = state
        this.emit(message)
        this.endMatch()
        game.set({ screen: 'results', results: { winner, standings, you, team, mode: mode! } })
        return
      }
    }
    this.emit(message)
  }

  /** A new lobby starts with what you played last time. */
  private restoreSetup({ mode, open }: LobbyInfo) {
    try {
      const saved = JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}')
      if (isModeId(saved.mode) && (saved.mode !== mode || saved.open !== open)) this.setup(saved.mode, saved.open !== false)
    } catch {
      // Then the lobby stays as it is
    }
  }

  private flash(name: 'hit', value: { key: number; head: boolean; kill: boolean }) {
    game.set({ [name]: value })
    setTimeout(() => game.get()[name]?.key === value.key && game.set({ [name]: null }), 250)
  }

  private emit(message: SceneMessage) {
    for (const listener of this.listeners) listener(message)
  }
}

export const online = new Online()
