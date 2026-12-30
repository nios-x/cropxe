import { useSyncExternalStore } from 'react'
import { ALL_GUNS } from './shared/loot'
import type { ModeId } from './shared/modes'
import type { Friend, Leader, LobbyInfo, NetStats, PlayerInfo, Profile, Standing } from './shared/protocol'
import type { PowerId } from './shared/powers'
import type { SkinId } from './shared/skins'
import type { Zone } from './shared/zone'

export type Screen = 'home' | 'practice' | 'match' | 'results'
export type Supply = { x: number; y: number; z: number; landsAt: number }
export type Mark = { key: number; by: number; x: number; y: number; z: number; enemy: boolean }
export type FeedEntry = { key: number; killer: number | null; victim: number; weapon: number | null; head: boolean }

type State = {
  screen: Screen
  /** The map has loaded and been drawn once. */
  ready: boolean
  /** Pictures of the agents, taken once they have loaded. */
  faces: Record<SkinId, string> | null
  /** The mouse is captured, so the player is in control. */
  playing: boolean
  /** Connected to the game server. */
  online: boolean
  /** Round trip to the server, in milliseconds. */
  ping: number
  me: Profile | null
  /** Your rating before and after the last match, if it was a ranked one. */
  rated: { before: number; after: number } | null
  lobby: LobbyInfo | null
  leaderboard: { leaders: Leader[]; you: Leader | null } | null
  friends: Friend[]
  requests: Friend[]
  invites: { from: string; code: string }[]
  notices: { key: number; message: string }[]
  /** Progress of the search for a match. */
  queue: { mode: ModeId; players: number; needed: number; startsIn: number } | null
  weapon: number
  /** One bit for every gun you have. */
  guns: number
  armour: number
  /** What you have just picked up. */
  found: { key: number; kind: number }[]
  /** Shots left in the gun you hold. */
  ammo: number
  reloading: boolean
  /** Falling from the sky at the start of a battleground. */
  drop: 'fall' | 'parachute' | null
  /** A zipline is within reach, or you are on it. */
  zip: 'near' | 'riding' | null

  /** What your agent can do, seconds until you can do it again, and whether it works right now. */
  power: PowerId
  powerRest: number
  powerOn: boolean
  /** Enemies you can see through walls. */
  revealed: number[]

  mode: ModeId | null
  you: number
  players: PlayerInfo[]
  gone: number[]
  /** Everybody's connection and kills, from the server. */
  net: NetStats[]
  /** The list of players is open. */
  board: boolean
  health: number
  /** Health of living teammates by player id. */
  team: Record<number, number>
  walls: number
  kills: number
  alive: number
  dead: boolean
  spectating: number | null
  round: number
  scores: number[]
  /** Server time at which the round begins. */
  startsAt: number
  zone: Zone | null
  /** Crates on their way down, or just landed. */
  supplies: Supply[]
  /** What your team has pointed out. */
  marks: Mark[]
  chat: { key: number; by: number; text: string }[]
  /** The list of things to say is open. */
  talking: boolean
  dancing: boolean
  /** Praise for what you have just done. */
  callout: { key: number; text: string } | null
  /** Experience from the last match, and the challenges it finished. */
  earned: { xp: number; challenges: string[] } | null
  /** You are outside the zone and losing health. */
  outside: boolean
  roundWinner: number | null
  feed: FeedEntry[]
  hit: { key: number; head: boolean; kill: boolean } | null
  /** Direction of the last hits you took, relative to where you look. */
  hurts: { key: number; angle: number }[]
  results: { winner: number; standings: Standing[]; you: number; team: number; mode: ModeId } | null
}

let state: State = {
  leaderboard: null,
  zip: null,
  screen: 'home',
  ready: false,
  faces: null,
  playing: false,
  online: false,
  ping: 0,
  me: null,
  rated: null,
  lobby: null,
  friends: [],
  requests: [],
  invites: [],
  notices: [],
  queue: null,
  weapon: 0,
  guns: ALL_GUNS,
  armour: 0,
  found: [],
  ammo: 0,
  reloading: false,
  drop: null,
  power: 'dash',
  powerRest: 0,
  powerOn: false,
  revealed: [],
  mode: null,
  you: 0,
  players: [],
  gone: [],
  net: [],
  board: false,
  health: 100,
  team: {},
  walls: 0,
  kills: 0,
  alive: 0,
  dead: false,
  spectating: null,
  round: 0,
  scores: [],
  startsAt: 0,
  zone: null,
  outside: false,
  supplies: [],
  marks: [],
  chat: [],
  talking: false,
  dancing: false,
  callout: null,
  earned: null,
  roundWinner: null,
  feed: [],
  hit: null,
  hurts: [],
  results: null,
}
const listeners = new Set<() => void>()

/** What the interface shows. Per-frame data such as positions lives outside of it. */
export const game = {
  get: () => state,
  set(change: Partial<State>) {
    const keys = Object.keys(change) as (keyof State)[]
    if (keys.every((key) => state[key] === change[key])) return
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
}

export const useGame = <T>(select: (state: State) => T) =>
  useSyncExternalStore(game.subscribe, () => select(state))

export const isInGame = (screen: Screen) => screen === 'practice' || screen === 'match'
