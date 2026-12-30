import { randomInt } from 'node:crypto'
import { LOBBY_SIZE } from '../../frontend/src/shared/constants.ts'
import { MODES, placesIn, type ModeId } from '../../frontend/src/shared/modes.ts'
import type { Matchmaker } from './matchmaker.ts'
import type { Peer } from './player.ts'

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // nothing that looks alike
const CODE_LENGTH = 5

type Member = { id: number; peer: Peer; side: number; ready: boolean }
type Lobby = { code: string; mode: ModeId; open: boolean; members: Member[]; nextId: number }

/** Groups of friends who gather, choose a mode and play together, as often as they like. */
export class Lobbies {
  private lobbies = new Map<string, Lobby>()
  private matchmaker: Matchmaker

  constructor(matchmaker: Matchmaker) {
    this.matchmaker = matchmaker
  }

  /** Tells lobbies that some of their members have started or stopped playing. */
  refresh(peers: Peer[]) {
    for (const lobby of new Set(peers.map((peer) => this.lobbyOf(peer)))) if (lobby) this.send(lobby)
  }

  create(peer: Peer) {
    let code: string
    do code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    while (this.lobbies.has(code))
    this.lobbies.set(code, { code, mode: '2v2', open: true, members: [], nextId: 1 })
    this.join(peer, code)
  }

  join(peer: Peer, code: string) {
    const lobby = this.lobbies.get(code)
    if (lobby?.members.some((member) => member.peer === peer)) return this.send(lobby)
    if (!lobby) return peer.send({ t: 'notice', message: `There is no lobby ${code}. Check the code with your friend.` })
    if (lobby.members.length >= LOBBY_SIZE) return peer.send({ t: 'notice', message: `Lobby ${code} is full.` })
    this.leave(peer)
    this.matchmaker.leave(peer)
    // In a custom game, whoever joins evens out the teams
    const count = (side: number) => lobby.members.filter((member) => member.side === side).length
    const side = !lobby.open && count(1) < count(0) ? 1 : 0
    lobby.members.push({ id: lobby.nextId++, peer, side, ready: false })
    this.arrange(lobby)
    this.send(lobby)
  }

  leave(peer: Peer) {
    const lobby = this.lobbyOf(peer)
    if (!lobby) return
    // A party that is still looking for a match stops looking, as it is no longer complete
    this.matchmaker.leave(peer)
    lobby.members = lobby.members.filter((member) => member.peer !== peer)
    if (lobby.members.length === 0) this.lobbies.delete(lobby.code)
    this.send(lobby)
  }

  setReady(peer: Peer, ready: boolean) {
    const lobby = this.lobbyOf(peer)
    const member = lobby?.members.find((member) => member.peer === peer)
    if (!lobby || !member) return
    member.ready = ready
    this.send(lobby)
  }

  /** Puts someone on the other team: yourself, or if you are the host, the member with this `id`. */
  switchSide(peer: Peer, id?: number) {
    const lobby = this.lobbyOf(peer)
    if (!lobby || this.isSearching(lobby) || (id !== undefined && lobby.members[0].peer !== peer)) return
    const member = lobby.members.find((member) => (id === undefined ? member.peer === peer : member.id === id))
    if (!member) return
    const side = 1 - member.side
    if (lobby.members.filter((other) => other.side === side).length >= MODES[lobby.mode].teamSize) return
    member.side = side
    this.send(lobby)
  }

  setup(peer: Peer, mode: ModeId, open: boolean) {
    const lobby = this.lobbyOf(peer)
    if (lobby?.members[0].peer !== peer || this.isSearching(lobby)) return
    lobby.mode = mode
    // Friends play a custom game against each other, and a ranked one together
    if (open !== lobby.open) lobby.members.forEach((member, i) => (member.side = open ? 0 : i % 2))
    lobby.open = open
    this.arrange(lobby)
    this.send(lobby)
  }

  start(peer: Peer, now: number) {
    const lobby = this.lobbyOf(peer)
    if (!lobby || this.isSearching(lobby)) return
    const { mode, open, members } = lobby
    const [host, ...others] = members
    const everyoneIsReady = others.every(({ peer, ready }) => ready && !this.matchmaker.roomOf(peer))
    if (host.peer !== peer || !everyoneIsReady || members.length > placesIn(mode)) return
    const peers = members.map(({ peer }) => peer)
    const sides = members.map(({ side }) => side)
    for (const member of members) member.ready = false
    if (open) this.matchmaker.join(peers, mode, now, sides)
    else this.matchmaker.startPrivate(peers, mode, now, sides)
  }

  codeOf(peer: Peer) {
    return this.lobbyOf(peer)?.code
  }

  private lobbyOf(peer: Peer) {
    for (const lobby of this.lobbies.values()) if (lobby.members.some((member) => member.peer === peer)) return lobby
    return null
  }

  private isSearching({ members }: Lobby) {
    return members.some(({ peer }) => this.matchmaker.isQueued(peer))
  }

  /** Moves people to the other side where theirs has become too full. */
  private arrange({ mode, members }: Lobby) {
    const { teamSize } = MODES[mode]
    const count = [0, 0]
    for (const member of members) {
      if (count[member.side] >= teamSize && count[1 - member.side] < teamSize) member.side = 1 - member.side
      count[member.side]++
    }
  }

  private send(lobby: Lobby) {
    const { code, mode, open } = lobby
    const searching = this.isSearching(lobby)
    const members = lobby.members.map(({ id, peer, side, ready }) => {
      return { id, account: peer.account, name: peer.name, level: peer.level, rating: peer.rating, skin: peer.skin, side, ready, playing: this.matchmaker.roomOf(peer) !== null }
    })
    for (const { id, peer } of lobby.members) peer.send({ t: 'lobby', code, mode, open, searching, you: id, members })
  }
}
