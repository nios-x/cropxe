import type { Mode } from '../../frontend/src/shared/modes.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import type { Nav } from './nav.ts'

export type Arena = { x: number; z: number; radius: number; spawns: THREE.Vector3[]; yaws: number[] }

/** Picks where a round is played, and a spawn point for every player. */
export function pickArena(nav: Nav, mode: Mode, teams: number[]): Arena {
  const { x, z } = mode.teams > 2 ? { x: 0, z: 0 } : pickCenter(nav, mode.radius)
  const { radius } = mode
  const places = mode.teams > 2 ? spread(nav, radius * 0.9, mode.teams) : opposite(x, z, radius)
  const spawns = gather(nav, x, z, radius * 0.9, teams.map((team) => places[team])).map((cell) => nav.spawnPoint(cell))
  const yaws = spawns.map((spawn) => Math.atan2(spawn.x - x, spawn.z - z)) // face the middle
  return { x, z, radius, spawns, yaws }
}

/** Tries a few places and keeps one with plenty of open ground. */
function pickCenter(nav: Nav, radius: number) {
  let best = { x: 0, z: 0 }
  let bestScore = -1
  for (let i = 0; i < 12; i++) {
    const center = nav.center(nav.randomCell())
    const score = nav.cellsWithin(center.x, center.z, radius).length * (0.8 + Math.random() * 0.2)
    if (score > bestScore) [best, bestScore] = [center, score]
  }
  return best
}

type Place = { x: number; z: number }

/** Two teams start on opposite sides of the arena. */
function opposite(x: number, z: number, radius: number): Place[] {
  const angle = Math.random() * Math.PI * 2
  return [angle, angle + Math.PI].map((side) => ({ x: x + Math.cos(side) * radius * 0.75, z: z + Math.sin(side) * radius * 0.75 }))
}

/** The free cell closest to where each player should start, so that a team stands together. */
function gather(nav: Nav, x: number, z: number, radius: number, goals: Place[]) {
  const cells = nav.cellsWithin(x, z, radius).map((cell) => ({ cell, at: nav.center(cell) }))
  const taken: Place[] = []
  return goals.map((goal) => {
    let best = cells[0]
    let bestDistance = Infinity
    for (const candidate of cells) {
      const { at } = candidate
      const distance = Math.hypot(at.x - goal.x, at.z - goal.z)
      if (distance >= bestDistance || taken.some((other) => Math.hypot(other.x - at.x, other.z - at.z) < 3)) continue
      ;[best, bestDistance] = [candidate, distance]
    }
    taken.push(best.at)
    return best.cell
  })
}

/** Many teams start as far apart as possible. */
function spread(nav: Nav, radius: number, count: number): Place[] {
  const cells = nav.cellsWithin(0, 0, radius)
  const chosen: Place[] = []
  while (chosen.length < count) {
    let best = { x: 0, z: 0 }
    let bestDistance = -1
    for (let i = 0; i < 30; i++) {
      const at = nav.center(cells[Math.floor(Math.random() * cells.length)])
      const distance = Math.min(...chosen.map((other) => Math.hypot(other.x - at.x, other.z - at.z)))
      if (distance > bestDistance) [best, bestDistance] = [at, distance]
    }
    chosen.push(best)
  }
  return chosen
}
