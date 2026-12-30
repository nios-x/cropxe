import type { SkinId } from './skins.ts'

type Power = {
  name: string
  text: string
  /** Seconds until it can be used again, counted from when it starts, and how long it lasts. */
  rest: number
  time: number
}

export const POWERS = {
  shield: { name: 'Shield', text: 'Armour that takes 50 damage for you.', rest: 25, time: 0.6 },
  shockwave: { name: 'Shockwave', text: 'Hurts enemies around you and breaks gloo walls.', rest: 18, time: 0.4 },
  cloak: { name: 'Cloak', text: 'Almost invisible for 5 seconds, until you attack.', rest: 24, time: 5 },
  sprint: { name: 'Sprint', text: 'Run much faster for 4 seconds.', rest: 16, time: 4 },
  dash: { name: 'Dash', text: 'Shoot forward in the direction you walk.', rest: 8, time: 0.2 },
  leap: { name: 'Leap', text: 'Jump as high as a first floor.', rest: 9, time: 0.3 },
  repair: { name: 'Repair', text: 'Get 50 health back at once.', rest: 25, time: 0.6 },
  reveal: { name: 'Reveal', text: 'Your team sees enemies near you through walls.', rest: 22, time: 4 },
} satisfies Record<string, Power>
export type PowerId = keyof typeof POWERS

/** Every agent has one. */
export const POWER_OF: Record<SkinId, PowerId> = {
  slate: 'shield', wren: 'shockwave', nyra: 'cloak', kite: 'sprint', lynx: 'dash', koda: 'leap', volt: 'repair', dune: 'reveal',
}

export const SHIELD = 50
export const REPAIR = 50
export const SPRINT_PACE = 1.6
export const DASH_SPEED = 27
export const LEAP_SPEED = 14
export const SHOCKWAVE = { radius: 7.5, damage: 40 }
export const REVEAL_RADIUS = 45
