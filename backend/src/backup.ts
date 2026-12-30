import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { Accounts } from './accounts.ts'

const BUCKET = 'cropxe'
const OBJECT = 'accounts.db.gz'
const EVERY = 20_000 // ms
const ATTEMPTS = 3

/**
 * Keeps a copy of the accounts file in Supabase Storage, for hosts that forget their files whenever
 * they restart. The bucket is private: only the secret key of the project can read it.
 */
export class Backup {
  private url: string
  private key: string
  private file: string
  private saved = 0
  private saving: Promise<void> | null = null
  /** Only once it is certain that there is nothing newer up there. */
  private safe = false

  constructor(url: string, key: string, file: string) {
    this.url = `${url.replace(/\/$/, '')}/storage/v1`
    this.key = key
    this.file = file
  }

  /** Fetches the latest copy, unless there is a file already. Call this before opening it. */
  async restore() {
    if (existsSync(this.file)) return void (this.safe = true)
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await this.request(`object/authenticated/${BUCKET}/${OBJECT}`)
        if (response.ok) {
          const copy = gunzipSync(Buffer.from(await response.arrayBuffer()))
          mkdirSync(dirname(this.file), { recursive: true })
          writeFileSync(this.file, copy)
          console.log('Restored the accounts')
        } else if (!(await isMissing(response))) throw new Error(`Storage answered ${response.status}`)
        this.safe = true
        return
      } catch (error) {
        if (attempt === ATTEMPTS) {
          // Saving now could replace the real accounts with empty ones
          console.error('Could not restore the accounts, so nothing will be saved until the next start.', error)
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
      }
    }
  }

  /** Saves every change from now on. Returns a function that saves one last time. */
  watch(accounts: Accounts) {
    const save = () => (this.saving ??= this.save(accounts).catch((error) => console.error('Could not save the accounts.', error)).finally(() => (this.saving = null)))
    const timer = setInterval(save, EVERY)
    return async () => {
      clearInterval(timer)
      await this.saving
      await save()
    }
  }

  private async save(accounts: Accounts) {
    const { changes } = accounts
    if (!this.safe || changes === this.saved) return
    const copy = `${this.file}.copy`
    rmSync(copy, { force: true })
    accounts.copyTo(copy)
    const body = gzipSync(readFileSync(copy))
    rmSync(copy, { force: true })
    const upload = () => this.request(`object/${BUCKET}/${OBJECT}`, { method: 'POST', body, headers: { 'Content-Type': 'application/gzip', 'x-upsert': 'true' } })
    let response = await upload()
    if (!response.ok && (await isMissing(response))) {
      await this.request('bucket', { method: 'POST', body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }), headers: { 'Content-Type': 'application/json' } })
      response = await upload()
    }
    if (!response.ok) throw new Error(`Storage answered ${response.status}`)
    this.saved = changes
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
