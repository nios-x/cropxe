const TIERS = [
  { name: 'Bronze', color: '#d08a55' },
  { name: 'Silver', color: '#c9d4e2' },
  { name: 'Gold', color: '#ffc93d' },
  { name: 'Platinum', color: '#4fd6c4' },
  { name: 'Diamond', color: '#8fa2ff' },
  { name: 'Master', color: '#ff6f91' },
] as const
const DIVISIONS = 3
const STEP = 100 // points in a division
const TOP = TIERS.length * DIVISIONS * STEP

export type Rank = {
  name: string
  color: string
  /** From 0 for Bronze to 6 for Legend. */
  tier: number
  /** From 1 to 3, or 0 for Legend, which has none. */
  division: number
  points: number
  /** Points needed for the next division, or null at the top. */
  needed: number | null
}

/** Everybody starts at 0, which is Bronze 1. */
export function rankOf(rating: number): Rank {
  if (rating >= TOP) return { name: 'Legend', color: '#ffffff', tier: TIERS.length, division: 0, points: rating - TOP, needed: null }
  const step = Math.floor(rating / STEP)
  const tier = Math.floor(step / DIVISIONS)
  const division = (step % DIVISIONS) + 1
  return { name: `${TIERS[tier].name} ${division}`, color: TIERS[tier].color, tier, division, points: rating % STEP, needed: STEP }
}

/** Points for a place among 20 in a battleground, best first: up to this place, that many. */
const PLACES = [[1, 40], [3, 26], [6, 16], [10, 6], [15, -8], [Infinity, -14]]

/** `solo` is for a battleground, where the place counts. */
type Outcome = { solo: boolean; won: boolean; place: number; kills: number }

/** Where a team came, as a place among everyone: as if the others in it had all done better. */
export const placeAmongAll = (place: number, teamSize: number) => (place === 1 ? 1 : place * teamSize)

/** The rating after a ranked match. */
export function rateMatch(rating: number, { solo, won, place, kills }: Outcome) {
  const base = solo ? PLACES.find(([upTo]) => place <= upTo)![1] : won ? 24 : -20
  let change = base + Math.min(kills * (solo ? 3 : 1), solo ? 15 : 8)
  // Losing hurts less at the beginning
  if (change < 0 && rating < DIVISIONS * STEP) change = Math.ceil(change / 2)
  return Math.max(0, rating + change)
}
