import type { Mode } from '../../frontend/src/shared/modes.ts'
import { THREE } from '../../frontend/src/shared/three.ts'
import type { Nav } from './nav.ts'

export type Arena = { x: number; z: number; radius: number; spawns: THREE.Vector3[]; yaws: number[] }

/** Picks where a round is played, and a spawn point for every player. */
export function pickArena(nav: Nav, mode: Mode, teams: number[]): Arena {
  const { x, z } = mode.teams > 2 ? { x: 0, z: 0 } : pickCenter(nav, mode.radius)
  const { radius } = mode
  const cells = mode.teams > 2 ? spread(nav, radius * 0.9, teams.length) : opposite(nav, x, z, radius, teams)
  const spawns = cells.map((cell) => nav.spawnPoint(cell))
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

/** Each team starts together, on its own side of the arena. */
function opposite(nav: Nav, x: number, z: number, radius: number, teams: number[]) {
  const angle = Math.random() * Math.PI * 2
  const cells = nav.cellsWithin(x, z, radius * 0.9).map((cell) => ({ cell, at: nav.center(cell) }))
  const taken: { x: number; z: number }[] = []
  return teams.map((team) => {
    const side = angle + team * Math.PI
    const goalX = x + Math.cos(side) * radius * 0.75
    const goalZ = z + Math.sin(side) * radius * 0.75
    let best = cells[0]
    let bestDistance = Infinity
    for (const candidate of cells) {
      const { at } = candidate
      if (taken.some((other) => Math.hypot(other.x - at.x, other.z - at.z) < 3)) continue
      const distance = Math.hypot(at.x - goalX, at.z - goalZ)
      if (distance < bestDistance) [best, bestDistance] = [candidate, distance]
    }
    taken.push(best.at)
    return best.cell
  })
}

/** Everyone for themselves: as far apart as possible. */
function spread(nav: Nav, radius: number, count: number) {
  const cells = nav.cellsWithin(0, 0, radius)
  const chosen: number[] = []
  while (chosen.length < count) {
    let best = cells[0]
    let bestDistance = -1
    for (let i = 0; i < 30; i++) {
      const cell = cells[Math.floor(Math.random() * cells.length)]
      const at = nav.center(cell)
      const distance = Math.min(
        ...chosen.map((other) => {
          const there = nav.center(other)
          return Math.hypot(there.x - at.x, there.z - at.z)
        }),
      )
      if (distance > bestDistance) [best, bestDistance] = [cell, distance]
    }
    chosen.push(best)
  }
  return chosen
}
