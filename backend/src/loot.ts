import { ARMOUR, MEDKIT, WALL_PACK, type LootItem } from '../../frontend/src/shared/loot.ts'
import type { Nav } from './nav.ts'

/** How many of each lie on the island. The first six are the guns, in the order of WEAPONS. */
const GUNS = [18, 8, 14, 12, 12, 10]
const SUPPLIES: [kind: number, count: number][] = [[ARMOUR, 26], [MEDKIT, 30], [WALL_PACK, 22]]
const INDOORS = 0.4

const shuffled = (counts: [number, number][]) =>
  counts.flatMap(([kind, count]) => Array.from({ length: count }, () => kind)).sort(() => Math.random() - 0.5)

/** Spreads items over the island. Guns keep their distance from each other, so there is one near anywhere. */
export function scatterLoot(nav: Nav): Omit<LootItem, 'id'>[] {
  const used = new Set<number>()
  const place = (kinds: number[]) => {
    const placed: Omit<LootItem, 'id'>[] = []
    for (const kind of kinds) {
      let best: Omit<LootItem, 'id'> | null = null
      let bestCell = -1
      let bestDistance = -1
      for (let i = 0; i < 14; i++) {
        const cell = nav.lootCell(Math.random() < INDOORS)
        if (used.has(cell)) continue
        const { x, z } = nav.center(cell)
        const y = nav.floor(cell)
        const distance = Math.min(...placed.map((other) => Math.hypot(other.x - x, (other.y - y) * 3, other.z - z)))
        if (distance > bestDistance) [best, bestCell, bestDistance] = [{ kind, x, y, z }, cell, distance]
      }
      if (!best) continue
      used.add(bestCell)
      placed.push(best)
    }
    return placed
  }
  return [...place(shuffled(GUNS.map((count, kind) => [kind, count]))), ...place(shuffled(SUPPLIES))]
}
