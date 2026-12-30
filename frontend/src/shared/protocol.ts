import type { DailyProgress } from './challenges.ts'
import type { LootItem } from './loot.ts'
import type { SkinId } from './skins.ts'
import type { ModeId } from './modes.ts'
import type { Input } from './player.ts'
import type { WallPlace } from './wallShape.ts'
import { MELEE } from './weapons.ts'
import type { Zone } from './zone.ts'

/*
 * Events are JSON. The two messages sent many times a second are binary:
 *   client -> server: a few ticks of input
 *   server -> client: a snapshot of every living player
 */

export type ClientMessage =
  /** Sign in with the token of your account, or get a new account without one. */
  | { t: 'hello'; token: string | null; name: string; skin: SkinId }
  | { t: 'profile'; name: string; skin: SkinId }
  /** Leave the queue or match. */
  | { t: 'leave' }
  /** Join a lobby, or open a new one if there is no code. */
  | { t: 'lobby'; code: string | null }
  | { t: 'leaderboard' }
  | { t: 'ready'; ready: boolean }
  | { t: 'switchSide' }
  /** Only the host can do these. `open` is for a ranked match, otherwise it is a custom game. */
  | { t: 'moveMember'; id: number }
  | { t: 'setup'; mode: ModeId; open: boolean }
  | { t: 'start' }
  /** `name` as in Sam#1234. */
  | { t: 'addFriend'; name: string }
  | { t: 'acceptFriend' | 'removeFriend' | 'inviteFriend'; id: string }
  /** Points out a place, or an enemy, to your team. */
  | { t: 'mark'; x: number; y: number; z: number; enemy: boolean }
  /** One of SAYINGS. */
  | { t: 'say'; saying: number }
  | { t: 'ping'; sent: number }
  /** The answer to a pong, with its `now`: this is how the server measures your ping. */
  | { t: 'echo'; now: number }

export type PlayerInfo = { id: number; name: string; team: number; bot: boolean; skin: SkinId }
export type Standing = PlayerInfo & { kills: number; damage: number; place: number }

/** How someone is doing. Ping and jitter are in ms, and null for bots or if not known yet; loss is in percent. */
export type NetStats = { id: number; ping: number | null; jitter: number | null; loss: number | null; kills: number; alive: boolean }

export type Profile = {
  id: string
  name: string
  /** Tells apart people with the same name. */
  tag: string
  skin: SkinId
  level: number
  /** Progress to the next level, from 0 to 1. */
  progress: number
  matches: number
  wins: number
  kills: number
  /** See ranks.ts. */
  rating: number
  daily: DailyProgress
}
export type Friend = { id: string; name: string; tag: string; skin: SkinId; level: number; rating: number; status: 'offline' | 'online' | 'playing' }

export type LobbyMember = { id: number; account: string | null; name: string; level: number; rating: number; skin: SkinId; side: number; ready: boolean; playing: boolean }
export type LobbyInfo = {
  code: string
  mode: ModeId
  /** Ranked: strangers may take the empty places. Otherwise a custom game among the members, with bots. */
  open: boolean
  /** Looking for other players. */
  searching: boolean
  you: number
  /** The first one is the host. */
  members: LobbyMember[]
}

export type ServerMessage =
  /** `token` is only sent once, for a new account. */
  | { t: 'account'; token?: string; me: Profile }
  | { t: 'friends'; friends: Friend[]; requests: Friend[] }
  | { t: 'invite'; from: string; code: string }
  | { t: 'notice'; message: string }
  /** How your rating changed with the match that has just ended. */
  | { t: 'rated'; before: number; after: number }
  /** Experience from the match that has just ended, and the challenges it finished. */
  | { t: 'earned'; xp: number; challenges: string[] }
  | { t: 'leaderboard'; leaders: Leader[]; you: Leader | null }
  | ({ t: 'lobby' } & LobbyInfo)
  | { t: 'pong'; sent: number; now: number }
  | { t: 'error'; message: string }
  | { t: 'queued'; mode: ModeId; players: number; needed: number; startsIn: number }
  | { t: 'match'; you: number; mode: ModeId; players: PlayerInfo[] }
  | { t: 'round'; round: number; scores: number[]; startsAt: number; yaw: number; zone: Zone }
  | { t: 'zone'; zone: Zone }
  /** New items on the ground. */
  | { t: 'loot'; items: LootItem[] }
  | { t: 'taken'; id: number; by: number }
  | { t: 'shot'; id: number; seq: number; weapon: number; x: number; y: number; z: number; yaw: number; pitch: number; ads: number }
  | ({ t: 'wall'; id: number; owner: number } & WallPlace)
  | { t: 'wallHealth'; id: number; health: number }
  /** A barrel has exploded. */
  | { t: 'barrel'; id: number }
  /** A crate is on its way down, and lands at `landsAt`. */
  | { t: 'supply'; x: number; y: number; z: number; landsAt: number }
  | { t: 'mark'; by: number; x: number; y: number; z: number; enemy: boolean }
  | { t: 'say'; by: number; saying: number }
  /** Someone has used the power of their agent. */
  | { t: 'power'; by: number }
  /** Enemies your team can see through walls for a while, in ms. */
  | { t: 'reveal'; ids: number[]; time: number }
  | { t: 'hit'; target: number; damage: number; head: boolean; kill: boolean }
  | { t: 'hurt'; from: number | null; damage: number; x: number; z: number }
  | { t: 'kill'; killer: number | null; victim: number; weapon: number | null; head: boolean; alive: number }
  | { t: 'left'; id: number }
  /** About everybody in the match, once a second. */
  | { t: 'net'; players: NetStats[] }
  | { t: 'roundEnd'; winner: number; scores: number[] }
  | { t: 'matchEnd'; winner: number; standings: Standing[] }

const INPUT = 1
const SNAPSHOT = 2
const INPUT_SIZE = 15
const PLAYER_SIZE = 14
const UNKNOWN_HEALTH = 255
export const MAX_INPUTS_PER_PACKET = 20

export function encodeInputs(viewTime: number, inputs: Input[]) {
  const view = new DataView(new ArrayBuffer(10 + inputs.length * INPUT_SIZE))
  view.setUint8(0, INPUT)
  view.setFloat64(1, viewTime)
  view.setUint8(9, inputs.length)
  inputs.forEach((input, i) => {
    const at = 10 + i * INPUT_SIZE
    view.setUint32(at, input.seq)
    view.setUint16(at + 4, input.buttons)
    view.setUint8(at + 6, input.weapon)
    view.setFloat32(at + 7, input.yaw)
    view.setFloat32(at + 11, input.pitch)
  })
  return view.buffer
}

/** Returns null for anything malformed: this parses data from untrusted clients. */
export function decodeInputs(view: DataView): { viewTime: number; inputs: Input[] } | null {
  if (view.byteLength < 10 || view.getUint8(0) !== INPUT) return null
  const count = view.getUint8(9)
  if (count > MAX_INPUTS_PER_PACKET || view.byteLength !== 10 + count * INPUT_SIZE) return null
  const viewTime = view.getFloat64(1)
  if (!Number.isFinite(viewTime)) return null
  const inputs: Input[] = []
  for (let i = 0; i < count; i++) {
    const at = 10 + i * INPUT_SIZE
    const input = {
      seq: view.getUint32(at),
      buttons: view.getUint16(at + 4),
      weapon: view.getUint8(at + 6),
      yaw: view.getFloat32(at + 7),
      pitch: view.getFloat32(at + 11),
    }
    if (input.weapon > MELEE) return null
    if (!(Math.abs(input.yaw) <= 7) || !(Math.abs(input.pitch) <= 1.6)) return null
    inputs.push(input)
  }
  return { viewTime, inputs }
}

export type PlayerState = {
  id: number
  x: number
  y: number
  z: number
  /** Eye height above the feet; lower while crouching. */
  height: number
  yaw: number
  pitch: number
  weapon: number
  /** Only sent for yourself and teammates. */
  health: number | null
  /** Holding the trigger of a continuous weapon. */
  beaming: boolean
  reloading: boolean
  /** Falling from the sky, perhaps already with an open parachute. */
  dropping: boolean
  parachute: boolean
  zipping: boolean
  cloaked: boolean
}

/** Someone's place among everyone who has finished a match. */
export type Leader = { place: number; id: string; name: string; tag: string; skin: SkinId; rating: number; wins: number; kills: number }

export type Snapshot = {
  time: number
  /** Last input the server has applied, and the exact state of your body after it. */
  ack: number
  body: number[]
  health: number
  walls: number
  armour: number
  /** One bit for every gun you have. */
  guns: number
  players: PlayerState[]
}

const BODY_VALUES = 10
/** Goes with the number of a player. */
const CLOAKED = 128
const BODY_AT = 18
const FLAG = { weapon: 7, reloading: 8, dropping: 16, parachute: 32, zipping: 64, beaming: 128 }

export function encodeSnapshot({ time, ack, body, health, walls, armour, guns, players }: Snapshot) {
  const header = BODY_AT + BODY_VALUES * 8
  const view = new DataView(new ArrayBuffer(header + players.length * PLAYER_SIZE))
  view.setUint8(0, SNAPSHOT)
  view.setFloat64(1, time)
  view.setUint32(9, ack)
  view.setUint8(13, Math.ceil(health))
  view.setUint8(14, walls)
  view.setUint8(15, players.length)
  view.setUint8(16, Math.ceil(armour))
  view.setUint8(17, guns)
  for (let i = 0; i < BODY_VALUES; i++) view.setFloat64(BODY_AT + i * 8, body[i])
  players.forEach((p, i) => {
    const at = header + i * PLAYER_SIZE
    view.setUint8(at, p.id | (p.cloaked ? CLOAKED : 0))
    view.setUint8(at + 1, p.weapon | (p.reloading ? FLAG.reloading : 0) | (p.dropping ? FLAG.dropping : 0) | (p.parachute ? FLAG.parachute : 0) | (p.zipping ? FLAG.zipping : 0) | (p.beaming ? FLAG.beaming : 0))
    view.setUint8(at + 2, p.health === null ? UNKNOWN_HEALTH : Math.ceil(p.health))
    view.setUint8(at + 3, Math.round(p.height * 100))
    view.setInt16(at + 4, Math.round(p.x * 100))
    view.setInt16(at + 6, Math.round(p.y * 100))
    view.setInt16(at + 8, Math.round(p.z * 100))
    view.setInt16(at + 10, Math.round(p.yaw * 10000))
    view.setInt16(at + 12, Math.round(p.pitch * 10000))
  })
  return view.buffer
}

export function decodeSnapshot(buffer: ArrayBuffer): Snapshot {
  const view = new DataView(buffer)
  const header = BODY_AT + BODY_VALUES * 8
  return {
    time: view.getFloat64(1),
    ack: view.getUint32(9),
    health: view.getUint8(13),
    walls: view.getUint8(14),
    armour: view.getUint8(16),
    guns: view.getUint8(17),
    body: Array.from({ length: BODY_VALUES }, (_, i) => view.getFloat64(BODY_AT + i * 8)),
    players: Array.from({ length: view.getUint8(15) }, (_, i) => {
      const at = header + i * PLAYER_SIZE
      const health = view.getUint8(at + 2)
      const flags = view.getUint8(at + 1)
      return {
        id: view.getUint8(at) & ~CLOAKED,
        cloaked: (view.getUint8(at) & CLOAKED) !== 0,
        weapon: flags & FLAG.weapon,
        reloading: (flags & FLAG.reloading) !== 0,
        dropping: (flags & FLAG.dropping) !== 0,
        parachute: (flags & FLAG.parachute) !== 0,
        zipping: (flags & FLAG.zipping) !== 0,
        beaming: (flags & FLAG.beaming) !== 0,
        health: health === UNKNOWN_HEALTH ? null : health,
        height: view.getUint8(at + 3) / 100,
        x: view.getInt16(at + 4) / 100,
        y: view.getInt16(at + 6) / 100,
        z: view.getInt16(at + 8) / 100,
        yaw: view.getInt16(at + 10) / 10000,
        pitch: view.getInt16(at + 12) / 10000,
      }
    }),
  }
}
