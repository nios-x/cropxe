import type { Octree } from '../../frontend/src/shared/three.ts'
import { MODES, placesIn, type ModeId } from '../../frontend/src/shared/modes.ts'
import type { Nav } from './nav.ts'
import type { Peer } from './player.ts'
import { Room } from './room.ts'
import type { Player } from './player.ts'

/** Milliseconds the first player waits before bots take the empty places. */
const DEFAULT_WAIT = 12_000
/** The same, if there is nobody else around who could join. */
const WAIT_ALONE = 4000
const STATUS_EVERY = 1000

/** People who queue together. `sides` says who is with whom, where a mode has two teams. */
type Party = { peers: Peer[]; sides: number[] }
type Queue = { mode: ModeId; parties: Party[]; since: number; lastStatus: number; custom?: boolean }
type Options = { wait?: number }

/** Puts players who pick the same mode into a match. */
export class Matchmaker {
  readonly rooms = new Set<Room>()
  /** Called with everyone who has just started or stopped queueing or playing. */
  onChange: (peers: Peer[]) => void = () => {}
  /** Called when a match has been played to the end. */
  onFinish: (room: Room) => void = () => {}
  /** Called when someone walks out of a match that isn't over. */
  onAbandon: (room: Room, player: Player) => void = () => {}
  /** How many people are connected, playing or not. */
  countPeople: () => number = () => Infinity
  private queues = new Set<Queue>()
  private map: Octree
  private nav: Nav
  private wait: number

  constructor(map: Octree, nav: Nav, { wait = DEFAULT_WAIT }: Options = {}) {
    this.map = map
    this.nav = nav
    this.wait = wait
  }

  join(peers: Peer[], mode: ModeId, now: number, sides = peers.map(() => 0)) {
    for (const peer of peers) this.leave(peer)
    const party = { peers, sides }
    let queue = [...this.queues].find((other) => other.mode === mode && seat(mode, [...other.parties, party]))
    if (!queue) this.queues.add((queue = { mode, parties: [], since: now, lastStatus: 0 }))
    queue.parties.push(party)
    this.sendStatus(queue, now)
    if (peersIn(queue).length >= placesIn(mode)) this.start(queue, now)
    else this.onChange(peers)
  }

  /** Starts a custom game right away, with bots in the empty places. It doesn't count for anyone's rank. */
  startPrivate(peers: Peer[], mode: ModeId, now: number, sides: number[]) {
    for (const peer of peers) this.leave(peer)
    this.start({ mode, parties: [{ peers, sides }], since: now, lastStatus: now, custom: true }, now)
  }

  /** Takes a player out of their match, or out of their queue with their whole party. */
  leave(peer: Peer) {
    for (const queue of this.queues) {
      const party = queue.parties.find(({ peers }) => peers.includes(peer))
      if (!party) continue
      queue.parties = queue.parties.filter((other) => other !== party)
      if (queue.parties.length === 0) this.queues.delete(queue)
      this.onChange(party.peers)
    }
    const room = this.roomOf(peer)
    if (!room) return
    this.onAbandon(room, room.players.find((player) => player.peer === peer)!)
    room.leave(peer)
    this.onChange([peer])
  }

  roomOf(peer: Peer) {
    for (const room of this.rooms) {
      if (!room.closed && room.players.some((player) => player.peer === peer && !player.gone)) return room
    }
    return null
  }

  isQueued(peer: Peer) {
    return [...this.queues].some((queue) => peersIn(queue).includes(peer))
  }

  get waiting() {
    return [...this.queues].reduce((sum, queue) => sum + peersIn(queue).length, 0)
  }

  tick(now: number) {
    for (const queue of this.queues) {
      if (now - queue.since >= this.waitFor(queue)) this.start(queue, now)
      else if (now - queue.lastStatus >= STATUS_EVERY) this.sendStatus(queue, now)
    }
    for (const room of this.rooms) {
      room.tick(now)
      if (!room.closed) continue
      this.rooms.delete(room)
      if (room.results) this.onFinish(room)
      this.onChange(room.players.flatMap(({ peer }) => peer ?? []))
    }
  }

  private waitFor(queue: Queue) {
    return this.countPeople() <= peersIn(queue).length ? Math.min(WAIT_ALONE, this.wait) : this.wait
  }

  private start(queue: Queue, now: number) {
    const { mode, parties, custom } = queue
    // Friends on both sides could decide between them who wins
    const fair = MODES[mode].teams > 2 || parties.every(({ sides }) => sides.every((side) => side === sides[0]))
    this.queues.delete(queue)
    this.rooms.add(new Room(mode, seat(mode, parties) ?? peersIn(queue), this.map, this.nav, now, !custom && fair))
    this.onChange(peersIn(queue))
  }

  private sendStatus(queue: Queue, now: number) {
    queue.lastStatus = now
    const startsIn = Math.max(0, Math.ceil((queue.since + this.waitFor(queue) - now) / 1000))
    const { mode } = queue
    const peers = peersIn(queue)
    for (const peer of peers) {
      peer.send({ t: 'queued', mode, players: peers.length, needed: placesIn(mode), startsIn })
    }
  }
}

const peersIn = ({ parties }: Queue) => parties.flatMap(({ peers }) => peers)

/** Finds everyone a seat so that parties stay together, or returns null if they don't fit. */
export function seat(mode: ModeId, parties: Party[]): (Peer | null)[] | null {
  const { teams, teamSize } = MODES[mode]
  const sitDown = (members: Peer[][]) => {
    const seats: (Peer | null)[] = Array.from({ length: teams * teamSize }, () => null)
    members.forEach((team, t) => team.forEach((peer, i) => (seats[i * teams + t] = peer)))
    return seats
  }
  if (teams > 2) {
    const members: Peer[][] = Array.from({ length: teams }, () => [])
    // The largest groups first. With teams of up to 4, that always finds room if there is any
    for (const group of parties.flatMap(({ peers }) => split(peers, teamSize)).sort((a, b) => b.length - a.length)) {
      const team = members.find((team) => team.length + group.length <= teamSize)
      if (!team) return null
      team.push(...group)
    }
    return sitDown(members)
  }
  // Two teams: every party can play either way round, so try both
  const place = (index: number, members: Peer[][]): Peer[][] | null => {
    if (index === parties.length) return members
    const { peers, sides } = parties[index]
    for (const turned of [0, 1]) {
      const next = members.map((team, i) => [...team, ...peers.filter((_, p) => (sides[p] ^ turned) === i)])
      const found = next.every((team) => team.length <= teamSize) && place(index + 1, next)
      if (found) return found
    }
    return null
  }
  const members = place(0, [[], []])
  return members && sitDown(members)
}

/** A party too large for one team plays as several, in the order of the lobby (Home.tsx says so too). */
const split = (peers: Peer[], teamSize: number) =>
  Array.from({ length: Math.ceil(peers.length / teamSize) }, (_, i) => peers.slice(i * teamSize, (i + 1) * teamSize))
