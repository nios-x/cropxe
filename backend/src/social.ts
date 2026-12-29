import type { Friend } from '../../frontend/src/shared/protocol.ts'
import type { Accounts } from './accounts.ts'
import type { Lobbies } from './lobby.ts'
import type { Matchmaker } from './matchmaker.ts'
import type { Peer } from './player.ts'
import type { Room } from './room.ts'

/** Keeps everyone up to date about their friends: who is online, who is playing, who is inviting. */
export class Social {
  private online = new Map<string, Set<Peer>>()
  /** Accounts whose friends list has to be sent again. */
  private outdated = new Set<string>()
  private accounts: Accounts
  private matchmaker: Matchmaker
  private lobbies: Lobbies

  constructor(accounts: Accounts, matchmaker: Matchmaker, lobbies: Lobbies) {
    this.accounts = accounts
    this.matchmaker = matchmaker
    this.lobbies = lobbies
  }

  arrive(peer: Peer) {
    const id = peer.account!
    this.online.set(id, (this.online.get(id) ?? new Set()).add(peer))
    this.changed(id)
    this.outdated.add(id)
  }

  depart(peer: Peer) {
    const peers = peer.account && this.online.get(peer.account)
    if (!peers) return
    peers.delete(peer)
    if (peers.size === 0) this.online.delete(peer.account!)
    this.changed(peer.account!)
  }

  /** Something about this account that its friends can see is different now. */
  changed(id: string) {
    for (const friend of this.accounts.friends(id)) if (this.online.has(friend.id)) this.outdated.add(friend.id)
  }

  add(peer: Peer, name: string) {
    const { message, other } = this.accounts.addFriend(peer.account!, name)
    peer.send({ t: 'notice', message })
    if (other) this.both(peer.account!, other)
  }

  accept(peer: Peer, other: string) {
    this.accounts.acceptFriend(peer.account!, other)
    this.both(peer.account!, other)
  }

  remove(peer: Peer, other: string) {
    this.accounts.removeFriend(peer.account!, other)
    this.both(peer.account!, other)
  }

  invite(peer: Peer, other: string) {
    const code = this.lobbies.codeOf(peer)
    if (!code || !this.accounts.areFriends(peer.account!, other)) return
    for (const friend of this.online.get(other) ?? []) friend.send({ t: 'invite', from: peer.name, code })
  }

  /** Writes down how a match went. */
  record({ results, players }: Room) {
    for (const { peer, gone, team, kills } of players) {
      if (!peer?.account || gone) continue
      this.accounts.record(peer.account, team === results!.winner, kills)
      const me = this.accounts.profile(peer.account)
      peer.level = me.level
      peer.send({ t: 'account', me })
      this.changed(peer.account)
    }
  }

  /** Sends the lists that have changed. Call this now and then. */
  flush() {
    for (const id of this.outdated) {
      const withStatus = (person: Omit<Friend, 'status'>): Friend => ({ ...person, status: this.statusOf(person.id) })
      const friends = this.accounts.friends(id).map(withStatus)
      const requests = this.accounts.requests(id).map(withStatus)
      for (const peer of this.online.get(id) ?? []) peer.send({ t: 'friends', friends, requests })
    }
    this.outdated.clear()
  }

  private both(a: string, b: string) {
    this.outdated.add(a).add(b)
  }

  private statusOf(id: string): Friend['status'] {
    const peers = [...(this.online.get(id) ?? [])]
    if (peers.length === 0) return 'offline'
    return peers.some((peer) => this.matchmaker.roomOf(peer)) ? 'playing' : 'online'
  }
}
