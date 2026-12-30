import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { CollisionWorld } from '../../frontend/src/shared/collisionWorld.ts'
import { loadMap } from './map.ts'
import { Nav } from './nav.ts'

const FOLDER = new URL('../node_modules/.cache/', import.meta.url)
const FILE = new URL('nav.bin', FOLDER)
const SHARED = new URL('../../frontend/src/shared/', import.meta.url)
const DIGEST = 32 // bytes

/** Changes along with anything that can change where you can walk. */
function fingerprint() {
  const hash = createHash('sha256')
  const sources = readdirSync(SHARED).filter((name) => name.endsWith('.ts')).sort().map((name) => new URL(name, SHARED))
  for (const file of [
    ...sources,
    new URL('nav.ts', import.meta.url),
    new URL('map.ts', import.meta.url),
    new URL('../../frontend/src/models/map.glb', import.meta.url),
    new URL('../../frontend/package-lock.json', import.meta.url),
  ]) hash.update(readFileSync(file))
  return hash.digest()
}

/** The survey from last time if nothing has changed since, or else a new one. Hosts that put the
 * server to sleep start it often, and players wait for that. */
export function loadNav(world: CollisionWorld) {
  const current = fingerprint()
  try {
    const file = readFileSync(FILE)
    if (file.subarray(0, DIGEST).equals(current)) return new Nav(world, file.subarray(DIGEST))
  } catch {
    // There is none yet
  }
  const nav = new Nav(world)
  try {
    mkdirSync(FOLDER, { recursive: true })
    // In one go, so that nobody ever reads half a file
    const draft = new URL(`nav.${process.pid}.tmp`, FOLDER)
    writeFileSync(draft, Buffer.concat([current, nav.saved]))
    renameSync(draft, FILE)
  } catch (error) {
    console.warn('Could not keep the survey of the map, so the next start will be slow too.', error)
  }
  return nav
}

// The build runs this file, so that the server never has to do the survey itself
if (import.meta.main) loadNav(new CollisionWorld(await loadMap()))
