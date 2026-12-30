import { randomUUID } from 'node:crypto'
import type { Accounts } from './accounts.ts'
import type { Store } from './backup.ts'

const EVERY = 20_000 // ms
const HEALTH_PATIENCE = 3000

export type DutyOptions = {
  store?: Store | null
  /** The address of this server, such as https://example.com. */
  here?: string | null
  /** Only for the second server: the address of the main one, which it takes over from. */
  main?: string | null
  /** How often to save, in milliseconds. */
  every?: number
}

/**
 * There can be a second server that takes over while the main one is down, but only one of them is
 * ever on duty and lets players in. Matches and lobbies live in memory, so people can only meet on
 * the same server, and the accounts are a single file that two servers would overwrite for each other.
 *
 * A server goes on duty when somebody wants to play and no other server is on duty. It writes down that
 * the accounts are its own now, and fetches the latest copy. Once everybody has left, it is off duty.
 */
export class Duty {
  on = false
  /** Whether these are the real accounts. If not, nothing is saved, and nobody is given a new account to keep. */
  trusted = false
  private id: string = randomUUID()
  private store: Store | null
  private here: string | null
  private main: string | null
  private accounts: Accounts
  private countPeople: () => number
  private dismiss: () => void
  private beginning: Promise<boolean> | null = null
  private checking: Promise<void> | null = null
  private retired = false
  private saved: number
  /** There was a file on the disk already when the server started. */
  private kept: boolean
  /** The accounts here were the latest when this server was last on duty. */
  private complete = false
  private timer: NodeJS.Timeout

  constructor(accounts: Accounts, countPeople: () => number, dismiss: () => void, { store = null, here = null, main = null, every = EVERY }: DutyOptions = {}) {
    this.accounts = accounts
    this.countPeople = countPeople
    this.dismiss = dismiss
    this.store = store
    this.here = here && address(here)
    this.main = main && address(main)
    this.saved = accounts.changes
    this.kept = accounts.existed
    this.timer = setInterval(() => this.check(), every)
  }

  /** Whether players may come in. Goes on duty for the first one, if no other server is. */
  async admit() {
    if (this.retired) return false
    return this.on || (this.beginning ??= this.begin().finally(() => (this.beginning = null)))
  }

  /** Saves one last time. Nobody is let in after this. */
  async retire() {
    this.stop()
    await this.beginning
    await this.checking
    await this.check()
    this.on = false
  }

  stop() {
    this.retired = true
    clearInterval(this.timer)
  }

  private async begin() {
    // The last ones are still leaving
    if (this.countPeople() > 0) return false
    if (this.main && (await isUp(this.main))) return false
    try {
      if (!(await this.takeAccounts())) return false
      this.trusted = this.store !== null || this.main === null
    } catch (error) {
      // Better to play without the accounts than not at all
      console.error('Could not fetch the accounts, so nothing is saved until everybody has left.', error)
      this.trusted = false
    }
    this.on = true
    if (this.store) console.log(this.main ? 'The main server is down, so this one takes over' : 'On duty')
    return true
  }

  /** Makes this the server that the accounts belong to, unless another one is using them. */
  private async takeAccounts() {
    const { store, id, here } = this
    if (!store) return true
    const owner = await store.owner()
    if (owner?.url && owner.url !== here && owner.url !== this.main && (await health(owner.url))?.onDuty) return false
    await store.claim({ id, url: here })
    // What is here already is the latest, if nobody else has had the accounts since
    const latest = (owner?.id === id && this.complete) || (this.kept && (!owner || owner.url === here))
    this.kept = this.complete = false
    const copy = latest ? null : await store.load()
    if (copy) {
      this.accounts.replace(copy)
      this.saved = this.accounts.changes
      console.log('Restored the accounts')
    }
    this.complete = true
    // Two servers can have done this at the same time
    return (await store.owner())?.id === id
  }

  private check() {
    return (this.checking ??= this.saveOrLeave()
      .catch((error) => console.error('Could not save the accounts.', error))
      .finally(() => (this.checking = null)))
  }

  private async saveOrLeave() {
    if (!this.on) return
    if (this.store && this.trusted) {
      const owner = await this.store.owner()
      if (owner && owner.id !== this.id) {
        console.log('Another server has taken over')
        this.on = false
        return this.dismiss()
      }
      const { changes } = this.accounts
      if (changes !== this.saved) {
        await this.store.save(this.accounts.copy())
        this.saved = changes
      }
    }
    if (this.countPeople() === 0 && (!this.trusted || !this.store || this.accounts.changes === this.saved)) this.on = false
  }
}

const address = (url: string) => new URL(url).origin

type Health = { onDuty?: boolean }

/** What a server says about itself, or null if it is down. */
async function health(url: string): Promise<Health | null> {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(HEALTH_PATIENCE) })
    return response.ok ? ((await response.json()) as Health) : null
  } catch {
    return null
  }
}

/** Asks twice, so that one hiccup doesn't count. */
async function isUp(url: string) {
  if (await health(url)) return true
  await new Promise((resolve) => setTimeout(resolve, 500))
  return (await health(url)) !== null
}
