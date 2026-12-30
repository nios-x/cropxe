import { audio } from './audio'
import { groundLoot } from './groundLoot'
import { INTERPOLATION_DELAY } from './shared/constants'
import { ALL_GUNS, hasGun } from './shared/loot'
import { MODES, isModeId, type Mode, type ModeId } from './shared/modes'
import type { Input } from './shared/player'
import { LEADS, isSkinId, type SkinId } from './shared/skins'
import { DANCE, DANCE_TIME, SAYINGS } from './shared/sayings'
import { decodeSnapshot, encodeInputs, type ClientMessage, type LobbyInfo, type PlayerState, type ServerMessage, type Snapshot } from './shared/protocol'
import { EXPLOSION, MELEE, WEAPONS } from './shared/weapons'
import { game } from './store'

const PING_EVERY = 1000
const FEED_TIME = 6000
const NOTICE_TIME = 6000
const FOUND_TIME = 2500
const MARK_TIME = 6000
const CHAT_TIME = 5000
/** How long a crate that has landed is still pointed out. */
const SUPPLY_TIME = 25_000
const CALLOUT_TIME = 1700
/** Kills this close together count as one streak. */
const STREAK_TIME = 5000
const STREAKS = ['', '', 'Double kill', 'Triple kill', 'Quad kill', 'Rampage']
const RETRY_AFTER = 1500
const TOKEN_KEY = 'cropxey-token'
const NAME_KEY = 'cropxey-name'
const SKIN_KEY = 'cropxey-skin'
const SETUP_KEY = 'cropxey-setup'
/** How long a server gets to answer. One that is down can take minutes to say so. */
const CONNECT_PATIENCE = 10_000
const { VITE_SERVER_URL, VITE_SECOND_SERVER_URL } = import.meta.env
/** The main game server, and the one that takes over while it is down (backend/src/duty.ts). */
const SERVERS: string[] = VITE_SERVER_URL
  ? [VITE_SERVER_URL, VITE_SECOND_SERVER_URL ?? 'wss://cropxe-1.onrender.com/ws']
  : [`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`]

/** From an invitation link. */
let invitedTo = new URLSearchParams(location.search).get('lobby')

type SceneMessage = ServerMessage | { t: 'snapshot'; snapshot: Snapshot }

/** Messages that matter even when you are not in a match. */
const OUTSIDE = new Set<ServerMessage['t']>(['pong', 'error', 'notice', 'account', 'rated', 'earned', 'leaderboard', 'friends', 'invite', 'queued', 'lobby', 'match'])

/** The connection to the game server, and what it says about the other players. */
class Online {
  private socket: WebSocket | null = null
  /** Which of the SERVERS to use. */
  private server = 0
  private listeners = new Set<(message: SceneMessage) => void>()
  private history: { time: number; players: Map<number, PlayerState> }[] = []
  private clocks: { trip: number; offset: number }[] = []
  private pinger = 0
  private nextKey = 1
  private streak = { kills: 0, until: 0 }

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

  /** Connects, and keeps trying whenever the connection is lost, with the other server if this one is down. */
  start() {
    if (this.socket) return
    const socket = new WebSocket(SERVERS[this.server])
    let answered = false
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    this.clocks = []
    socket.onopen = () => {
      answered = true
      clearTimeout(patience)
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
    const lost = () => {
      if (this.socket !== socket) return
      this.socket = null
      clearTimeout(patience)
      clearInterval(this.pinger)
      if (!answered) this.server = (this.server + 1) % SERVERS.length
      // Straight on to the next server, but not round and round without a pause
      setTimeout(() => this.start(), !answered && this.server > 0 ? 0 : RETRY_AFTER)
      if (game.get().screen === 'match') {
        this.endMatch()
        game.set({ screen: 'home' })
        this.notify('The connection to the game server was lost.')
      }
      game.set({ online: false, lobby: null, queue: null, friends: [], requests: [], invites: [] })
    }
    socket.onclose = lost
    const patience = setTimeout(() => {
      socket.close()
      lost()
    }, CONNECT_PATIENCE)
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

  mark({ x, y, z }: { x: number; y: number; z: number }, enemy: boolean) {
    this.send({ t: 'mark', x, y, z, enemy })
  }

  /** One of SAYINGS. */
  say(saying: number) {
    this.send({ t: 'say', saying })
    game.set({ talking: false })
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
    game.set({ guns: ALL_GUNS, armour: 0, found: [], queue: null, mode: null, drop: null, playing: false, zone: null, outside: false, players: [], net: [], board: false, dead: false, spectating: null, roundWinner: null, feed: [], hurts: [], hit: null, supplies: [], marks: [], chat: [], talking: false, dancing: false, callout: null, revealed: [] })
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
      case 'earned':
        game.set({ earned: { xp: message.xp, challenges: message.challenges } })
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
        game.set({ screen: 'match', rated: null, earned: null, mode: message.mode, you: message.you, players: message.players, gone: [], net: [], board: false, queue: null, kills: 0, feed: [] })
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
          supplies: [],
          marks: [],
          revealed: [],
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
        if (message.killer === state.you) {
          game.set({ kills: state.kills + 1 })
          this.praise(message.head, message.weapon === EXPLOSION)
        }
        if (message.victim === state.you) game.set({ dead: true, dancing: false, health: 0, spectating: message.killer })
        break
      }
      case 'supply': {
        const { x, y, z, landsAt } = message
        const supply = { x, y, z, landsAt }
        game.set({ supplies: [...state.supplies, supply] })
        setTimeout(() => game.set({ supplies: game.get().supplies.filter((other) => other !== supply) }), landsAt - this.now() + SUPPLY_TIME)
        break
      }
      case 'mark': {
        const { by, x, y, z, enemy } = message
        const mark = { key: this.nextKey++, by, x, y, z, enemy }
        // The latest one of everybody
        game.set({ marks: [...state.marks.filter((other) => other.by !== by), mark] })
        setTimeout(() => game.set({ marks: game.get().marks.filter((other) => other !== mark) }), MARK_TIME)
        audio.mark(enemy)
        break
      }
      case 'say': {
        const { by, saying } = message
        if (saying === DANCE) {
          if (by !== state.you || state.dead) break
          game.set({ dancing: true })
          setTimeout(() => game.set({ dancing: false }), DANCE_TIME)
          break
        }
        const line = { key: this.nextKey++, by, text: SAYINGS[saying] }
        game.set({ chat: [...state.chat.slice(-3), line] })
        setTimeout(() => game.set({ chat: game.get().chat.filter((other) => other !== line) }), CHAT_TIME)
        audio.click()
        break
      }
      case 'reveal': {
        const { ids, time } = message
        game.set({ revealed: ids })
        setTimeout(() => game.get().revealed === ids && game.set({ revealed: [] }), time)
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

  /** For several kills in a row, or a special one. */
  private praise(head: boolean, explosion: boolean) {
    const now = performance.now()
    this.streak = { kills: now < this.streak.until ? this.streak.kills + 1 : 1, until: now + STREAK_TIME }
    const { kills } = this.streak
    const text = STREAKS[Math.min(kills, STREAKS.length - 1)] || (explosion ? 'Blown up' : head ? 'Headshot' : '')
    if (!text) return
    const callout = { key: this.nextKey++, text }
    game.set({ callout })
    if (kills > 1) audio.streak(kills)
    setTimeout(() => game.get().callout === callout && game.set({ callout: null }), CALLOUT_TIME)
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
