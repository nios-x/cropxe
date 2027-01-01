/** Seconds to wait, then seconds to shrink to `radius` (as a share of the first circle). */
type ZonePhase = { wait: number; shrink: number; radius: number; damage: number }

export type Mode = {
  name: string
  description: string
  teamSize: number
  teams: number
  roundsToWin: number
  /** Radius of the first circle. */
  radius: number
  zone: ZonePhase[]
  /** Gloo walls at the start of a round, and seconds until another is earned. */
  walls: number
  wallRecharge: number
  /** Rounds begin in the sky, with a parachute. */
  drop?: boolean
  /** You start with nothing, and find guns and supplies on the ground. */
  loot?: boolean
  /** Tells apart the battlegrounds, which only differ in the size of the teams. */
  size?: string
}

const ARENA_ZONE: ZonePhase[] = [
  { wait: 30, shrink: 25, radius: 0.5, damage: 6 },
  { wait: 12, shrink: 18, radius: 0.18, damage: 10 },
  { wait: 8, shrink: 12, radius: 0, damage: 20 },
]

/** There are always 20 people on the island, however large the teams are. */
const BATTLEGROUND = {
  name: 'Battleground',
  roundsToWin: 1,
  radius: 205,
  zone: [
    { wait: 40, shrink: 45, radius: 0.55, damage: 2 },
    { wait: 25, shrink: 35, radius: 0.3, damage: 4 },
    { wait: 20, shrink: 25, radius: 0.14, damage: 8 },
    { wait: 15, shrink: 20, radius: 0.05, damage: 12 },
    { wait: 8, shrink: 15, radius: 0, damage: 20 },
  ],
  walls: 0,
  wallRecharge: Infinity,
  drop: true,
  loot: true,
}

export const MODES = {
  '1v1': {
    name: '1v1',
    description: 'Duel. First to 3 rounds.',
    teamSize: 1,
    teams: 2,
    roundsToWin: 3,
    radius: 34,
    zone: ARENA_ZONE,
    walls: 3,
    wallRecharge: 20,
  },
  '2v2': {
    name: '2v2',
    description: 'With a teammate. First to 3 rounds.',
    teamSize: 2,
    teams: 2,
    roundsToWin: 3,
    radius: 44,
    zone: ARENA_ZONE,
    walls: 3,
    wallRecharge: 20,
  },
  '4v4': {
    name: '4v4',
    description: 'Full squads. First to 3 rounds.',
    teamSize: 4,
    teams: 2,
    roundsToWin: 3,
    radius: 60,
    zone: ARENA_ZONE,
    walls: 3,
    wallRecharge: 20,
  },
  battleground: {
    ...BATTLEGROUND,
    size: 'Solo',
    description: 'Land, search for guns, and be the last of 20 standing.',
    teamSize: 1,
    teams: 20,
  },
  duo: {
    ...BATTLEGROUND,
    size: 'Duo',
    description: 'Land with a teammate, find guns, and be the last of 10 teams.',
    teamSize: 2,
    teams: 10,
  },
  squad: {
    ...BATTLEGROUND,
    size: 'Squad',
    description: 'Land in a team of 4, find guns, and be the last of 5 teams.',
    teamSize: 4,
    teams: 5,
  },
} satisfies Record<string, Mode>

export type ModeId = keyof typeof MODES
/** Every size of battleground, smallest teams first. */
export const BATTLEGROUNDS = (['battleground', 'duo', 'squad'] as const) satisfies readonly ModeId[]
export const placesIn = (mode: ModeId) => MODES[mode].teams * MODES[mode].teamSize
export const isModeId = (value: unknown): value is ModeId =>
  typeof value === 'string' && Object.hasOwn(MODES, value)
