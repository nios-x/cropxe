/** What counts towards the challenges of the day, for one match. */
export type Tally = { matches: number; wins: number; kills: number; headshots: number; damage: number; pads: number; barrels: number }

export type ChallengeId = keyof Tally
const POOL: Record<ChallengeId, { goal: number; text: string }> = {
  kills: { goal: 10, text: 'Get 10 kills' },
  matches: { goal: 3, text: 'Finish 3 matches' },
  wins: { goal: 1, text: 'Win a match' },
  headshots: { goal: 3, text: 'Get 3 headshot kills' },
  damage: { goal: 1000, text: 'Deal 1000 damage' },
  pads: { goal: 5, text: 'Use 5 jump pads' },
  barrels: { goal: 3, text: 'Blow up 3 barrels' },
}
/** Easier and harder ones, so that every day has some of both. */
const GROUPS: ChallengeId[][] = [['matches', 'damage', 'pads'], ['kills', 'headshots'], ['wins', 'barrels']]

export const CHALLENGE_XP = 150
/** For the first match of a day, times the number of days in a row. */
export const STREAK_XP = 25
export const LONGEST_STREAK_BONUS = 7

export const challenge = (id: ChallengeId) => POOL[id]
export const dayOf = (time = Date.now()) => Math.floor(time / 86_400_000)
/** The same three for everybody, new ones every day (at midnight UTC). */
export const challengesOn = (day: number) => GROUPS.map((group, i) => group[(day + i) % group.length])

export type DailyProgress = { day: number; done: { id: ChallengeId; count: number }[]; streak: number }
