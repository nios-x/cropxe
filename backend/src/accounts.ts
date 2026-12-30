import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { rateMatch } from '../../frontend/src/shared/ranks.ts'
import { CHALLENGE_XP, LONGEST_STREAK_BONUS, STREAK_XP, challenge, challengesOn, dayOf, type DailyProgress, type Tally } from '../../frontend/src/shared/challenges.ts'
import type { Friend, Leader, Profile } from '../../frontend/src/shared/protocol.ts'
import { isSkinId, type SkinId } from '../../frontend/src/shared/skins.ts'

type Row = { id: string; name: string; tag: string; skin: string; xp: number; matches: number; wins: number; kills: number; rating: number; daily: string | null }

const XP = { match: 50, kill: 20, win: 100 }
const MAX_FRIENDS = 100

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const levelOf = (xp: number) => Math.floor(Math.sqrt(xp / 100)) + 1
const xpFor = (level: number) => (level - 1) ** 2 * 100

/**
 * Accounts, friends and statistics, in an SQLite file. Whoever has the token of an account is
 * signed in to it: the browser keeps the token, and only a hash of it is stored here.
 */
export class Accounts {
  /** Whether the file was there before. */
  readonly existed: boolean
  private file: string
  private db: DatabaseSync

  constructor(file: string) {
    this.file = file
    this.existed = existsSync(file)
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = open(file)
  }

  /** Finds the account a token belongs to, or creates one. */
  signIn(token: string | null, name: string, skin: SkinId): { profile: Profile; token?: string } {
    const known = token && this.db.prepare('SELECT id FROM accounts WHERE token_hash = ?').get(hash(token))
    if (known) return { profile: this.update(String(known.id), name, skin) }
    const id = randomUUID()
    const secret = randomBytes(32).toString('base64url')
    this.db.prepare('INSERT INTO accounts (id, token_hash, name, tag, skin) VALUES (?, ?, ?, ?, ?)').run(id, hash(secret), name, this.freeTag(name), skin)
    return { profile: this.profile(id), token: secret }
  }

  update(id: string, name: string, skin: SkinId) {
    const { name: before, tag } = this.row(id)
    const next = name.toLowerCase() === before.toLowerCase() || !this.find(name, tag) ? tag : this.freeTag(name)
    this.db.prepare('UPDATE accounts SET name = ?, tag = ?, skin = ? WHERE id = ?').run(name, next, skin, id)
    return this.profile(id)
  }

  profile(id: string): Profile {
    const { xp, name, tag, matches, wins, kills, rating, daily, ...row } = this.row(id)
    const level = levelOf(xp)
    const progress = (xp - xpFor(level)) / (xpFor(level + 1) - xpFor(level))
    return { id, name, tag, skin: skinOf(row.skin), level, progress, matches, wins, kills, rating, daily: today(daily) }
  }

  /** Writes down a match. Returns the experience it was worth, and the challenges it finished. */
  record(id: string, tally: Tally, now = Date.now()) {
    const daily = today(this.row(id).daily, now)
    let xp = XP.match + tally.kills * XP.kill + tally.wins * XP.win
    const saved: DailyProgress | null = JSON.parse(this.row(id).daily ?? 'null')
    if (saved?.day !== daily.day) {
      daily.streak++
      xp += Math.min(daily.streak, LONGEST_STREAK_BONUS) * STREAK_XP
    }
    const challenges: string[] = []
    for (const entry of daily.done) {
      const { goal, text } = challenge(entry.id)
      const before = entry.count
      entry.count = Math.min(goal, before + tally[entry.id])
      if (before < goal && entry.count === goal) challenges.push(text)
    }
    xp += challenges.length * CHALLENGE_XP
    this.db.prepare('UPDATE accounts SET matches = matches + 1, wins = wins + ?, kills = kills + ?, xp = xp + ?, daily = ? WHERE id = ?').run(tally.wins, tally.kills, xp, JSON.stringify(daily), id)
    return { xp, challenges }
  }

  /** Changes the rating after a ranked match. */
  rate(id: string, outcome: Parameters<typeof rateMatch>[1]) {
    const { rating: before } = this.row(id)
    const after = rateMatch(before, outcome)
    this.db.prepare('UPDATE accounts SET rating = ? WHERE id = ?').run(after, id)
    return { before, after }
  }

  /** The best players, and where `id` stands. Whoever has never finished a match has no place yet. */
  leaderboard(id: string, count = 50): { leaders: Leader[]; you: Leader | null } {
    const ranked = `SELECT *, row_number() OVER (ORDER BY rating DESC, wins DESC, kills DESC, created) AS place FROM accounts WHERE matches > 0`
    const leader = ({ place, id, name, tag, skin, rating, wins, kills }: Row & { place: number }): Leader =>
      ({ place, id, name, tag, skin: skinOf(skin), rating, wins, kills })
    const leaders = this.db.prepare(`${ranked} ORDER BY place LIMIT ?`).all(count) as (Row & { place: number })[]
    const you = this.db.prepare(`SELECT * FROM (${ranked}) WHERE id = ?`).get(id) as (Row & { place: number }) | undefined
    return { leaders: leaders.map(leader), you: you ? leader(you) : null }
  }

  /** Asks for friendship, or accepts if the other one asked first. Returns what to tell the player. */
  addFriend(id: string, fullName: string): { message: string; other?: string } {
    const [, name, tag] = /^(.+?)\s*#\s*(\d{4})$/.exec(fullName.trim()) ?? []
    if (!name) return { message: 'Write the full name with its number, such as Sam#1234.' }
    const other = this.find(name, tag)
    if (!other) return { message: `Nobody is called ${name}#${tag}. Check the spelling and the number.` }
    if (other === id) return { message: 'That is you.' }
    if (this.linked(id, other, 1)) return { message: `You and ${name} are already friends.` }
    if (this.db.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').get(other, id)) {
      this.acceptFriend(id, other)
      return { message: `You and ${name} are now friends.`, other }
    }
    const count = this.db.prepare('SELECT count(*) AS n FROM friends WHERE a = ?').get(id)
    if (Number(count?.n) >= MAX_FRIENDS) return { message: `You can add up to ${MAX_FRIENDS} friends.` }
    this.db.prepare('INSERT OR IGNORE INTO friends (a, b) VALUES (?, ?)').run(id, other)
    return { message: `Friend request sent to ${name}.`, other }
  }

  acceptFriend(id: string, other: string) {
    this.db.prepare('UPDATE friends SET accepted = 1 WHERE a = ? AND b = ?').run(other, id)
  }

  removeFriend(id: string, other: string) {
    this.db.prepare('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)').run(id, other, other, id)
  }

  areFriends(id: string, other: string) {
    return this.linked(id, other, 1)
  }

  friends(id: string) {
    return this.people('SELECT CASE a WHEN ? THEN b ELSE a END AS id FROM friends WHERE (a = ? OR b = ?) AND accepted = 1', id, id, id)
  }

  /** People who asked and are waiting for an answer. */
  requests(id: string) {
    return this.people('SELECT a AS id FROM friends WHERE b = ? AND accepted = 0', id)
  }

  /** Goes up with every change. */
  get changes() {
    return Number(this.db.prepare('SELECT total_changes() AS n').get()?.n)
  }

  /** The contents of a complete accounts file. */
  copy() {
    const file = `${this.file}.copy`
    rmSync(file, { force: true })
    this.db.prepare('VACUUM INTO ?').run(file)
    const contents = readFileSync(file)
    rmSync(file, { force: true })
    return contents
  }

  /** Replaces everything with such a copy. */
  replace(contents: Uint8Array) {
    const fresh = `${this.file}.fresh`
    writeFileSync(fresh, contents)
    // Throws if it is damaged, while the old file is still in use
    open(fresh).close()
    rmSync(fresh, { force: true })
    this.db.close()
    for (const end of ['', '-wal', '-shm']) rmSync(this.file + end, { force: true })
    writeFileSync(this.file, contents)
    this.db = open(this.file)
  }

  close() {
    this.db.close()
  }

  private people(query: string, ...values: string[]): Omit<Friend, 'status'>[] {
    return this.db.prepare(query).all(...values).map((found) => {
      const { id, name, tag, skin, xp, rating } = this.row(String(found.id))
      return { id, name, tag, skin: skinOf(skin), level: levelOf(xp), rating }
    })
  }

  private linked(a: string, b: string, accepted: number) {
    return this.db.prepare('SELECT 1 FROM friends WHERE ((a = ? AND b = ?) OR (a = ? AND b = ?)) AND accepted = ?').get(a, b, b, a, accepted) !== undefined
  }

  private find(name: string, tag: string) {
    const found = this.db.prepare('SELECT id FROM accounts WHERE lower(name) = lower(?) AND tag = ?').get(name, tag)
    return found && String(found.id)
  }

  private freeTag(name: string) {
    for (let i = 0; i < 200; i++) {
      const tag = String(randomInt(10_000)).padStart(4, '0')
      if (!this.find(name, tag)) return tag
    }
    throw new Error(`Too many people are called ${name}`)
  }

  private row(id: string) {
    return this.db.prepare('SELECT id, name, tag, skin, xp, matches, wins, kills, rating, daily FROM accounts WHERE id = ?').get(id) as unknown as Row
  }
}

/** Opens an accounts file, and adds what is missing in it. */
function open(file: string) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, tag TEXT NOT NULL, skin TEXT NOT NULL,
      xp INTEGER NOT NULL DEFAULT 0, matches INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0,
      created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS account_names ON accounts (lower(name), tag);
    -- "a" asked "b"; they are friends once accepted
    CREATE TABLE IF NOT EXISTS friends (
      a TEXT NOT NULL REFERENCES accounts (id), b TEXT NOT NULL REFERENCES accounts (id), accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (a, b)
    );
    CREATE INDEX IF NOT EXISTS friends_b ON friends (b);
  `)
  // Added later: files from before that don't have it yet
  const columns = db.prepare('PRAGMA table_info(accounts)').all()
  if (!columns.some(({ name }) => name === 'rating')) db.exec('ALTER TABLE accounts ADD COLUMN rating INTEGER NOT NULL DEFAULT 0')
  if (!columns.some(({ name }) => name === 'daily')) db.exec('ALTER TABLE accounts ADD COLUMN daily TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS account_ratings ON accounts (rating DESC, wins DESC, kills DESC, created) WHERE matches > 0')
  return db
}

/** How far someone is with the challenges of today. The days in a row end when one is left out. */
function today(saved: string | null, now = Date.now()): DailyProgress {
  const day = dayOf(now)
  const last: DailyProgress | null = JSON.parse(saved ?? 'null')
  if (last?.day === day) return last
  return { day, done: challengesOn(day).map((id) => ({ id, count: 0 })), streak: last?.day === day - 1 ? last.streak : 0 }
}

const skinOf = (skin: string): SkinId => (isSkinId(skin) ? skin : 'kite')
