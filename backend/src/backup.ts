import { gunzipSync, gzipSync } from 'node:zlib'

const BUCKET = 'cropxe'
const ACCOUNTS = 'accounts.db.gz'
const OWNER = 'owner.json'
const ATTEMPTS = 3

/** Which server the accounts belong to at the moment: a number for this one run of it, and its address. */
export type Owner = { id: string; url: string | null }

/** Where the accounts are kept for all servers together. */
export type Store = {
  owner(): Promise<Owner | null>
  claim(owner: Owner): Promise<void>
  /** An accounts file, or null if there has never been one. */
  load(): Promise<Uint8Array | null>
  save(accounts: Uint8Array): Promise<void>
}

/**
 * Keeps a copy of the accounts file in Supabase Storage, for hosts that forget their files whenever
 * they restart. The bucket is private: only the secret key of the project can read it.
 */
export class Backup implements Store {
  private url: string
  private key: string

  constructor(url: string, key: string) {
    this.url = `${url.replace(/\/$/, '')}/storage/v1`
    this.key = key
  }

  async owner(): Promise<Owner | null> {
    const found = await this.download(OWNER)
    return found && JSON.parse(found.toString())
  }

  claim(owner: Owner) {
    return this.upload(OWNER, JSON.stringify(owner), 'application/json')
  }

  async load() {
    const found = await this.download(ACCOUNTS)
    return found && gunzipSync(found)
  }

  save(accounts: Uint8Array) {
    return this.upload(ACCOUNTS, gzipSync(accounts), 'application/gzip')
  }

  private async download(name: string) {
    for (let attempt = 1; ; attempt++) {
      try {
        // A different address every time, so that no cache on the way answers with an old copy
        const response = await this.request(`object/authenticated/${BUCKET}/${name}?at=${Date.now()}`)
        if (response.ok) return Buffer.from(await response.arrayBuffer())
        if (await isMissing(response)) return null
        throw new Error(`Storage answered ${response.status}`)
      } catch (error) {
        if (attempt === ATTEMPTS) throw error
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
      }
    }
  }

  private async upload(name: string, body: string | Buffer<ArrayBuffer>, type: string) {
    const send = () => this.request(`object/${BUCKET}/${name}`, { method: 'POST', body, headers: { 'Content-Type': type, 'Cache-Control': 'max-age=0', 'x-upsert': 'true' } })
    let response = await send()
    if (!response.ok && (await isMissing(response))) {
      await this.request('bucket', { method: 'POST', body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }), headers: { 'Content-Type': 'application/json' } })
      response = await send()
    }
    if (!response.ok) throw new Error(`Storage answered ${response.status}`)
  }

  private request(path: string, { headers, ...options }: RequestInit = {}) {
    return fetch(`${this.url}/${path}`, { ...options, headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, ...headers }, signal: AbortSignal.timeout(15_000) })
  }
}

/** Storage says 400 with a code inside for some things that aren't there. */
async function isMissing(response: Response) {
  if (response.status === 404) return true
  const answer = await response.json().catch(() => null)
  return response.status === 400 && String(answer?.statusCode) === '404'
}
