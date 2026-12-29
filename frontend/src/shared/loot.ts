import { WEAPONS } from './weapons.ts'

/** What an item on the ground is: a gun, by its place in WEAPONS, or one of these. */
export const ARMOUR = WEAPONS.length
export const MEDKIT = WEAPONS.length + 1
export const WALL_PACK = WEAPONS.length + 2

export const MAX_ARMOUR = 50
export const MEDKIT_HEALTH = 50
export const WALLS_IN_PACK = 2
export const MAX_WALLS = 8

/** The guns you have are one number, with a bit for each. */
export const ALL_GUNS = (1 << WEAPONS.length) - 1
export const hasGun = (guns: number, weapon: number) => (guns & (1 << weapon)) !== 0

/** Somewhere to stand on, at floor height. */
export type LootItem = { id: number; kind: number; x: number; y: number; z: number }
