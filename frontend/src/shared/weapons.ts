type FireMode =
  /** Fast glowing projectiles. `burst` shots per trigger pull, `pellets` per shot. */
  | { kind: 'bolt'; speed: number; spread: number; pellets: number; burst: number }
  /** Instant beam. */
  | { kind: 'rail' }
  /** Slow plasma balls that bounce, then burst. */
  | { kind: 'orb'; speed: number; bounces: number }
  /** Continuous lightning while the trigger is held. */
  | { kind: 'arc'; range: number }
  /** Slashes with the fire button, and stabs with the other: slower, but it hurts more. */
  | { kind: 'melee'; range: number; stab: { damage: number; cooldown: number } }

export type Weapon = {
  name: string
  url: string
  /** Which object in the file to use; the whole file if omitted. */
  node?: string
  /** Rotation that points the barrel along -Z. */
  yaw: number
  /** Length in the player's hands. */
  length: number
  offset: [number, number, number]
  color: string
  /** Seconds between shots. */
  cooldown: number
  /** Keeps firing while the button is held. */
  automatic: boolean
  recoil: number
  /** Per hit; a gloo wall has 100 health. */
  damage: number
  /** Shots before reloading, and how many seconds that takes. */
  magazine: number
  reload: number
  /** Magnification while aiming. */
  zoom: number
  /** Aims through a full-screen lens instead of over the gun. */
  scoped?: boolean
  fire: FireMode
}

const ASTRO = {
  url: '/astro_guns.glb',
  yaw: 0,
  length: 0.78,
  offset: [0.29, -0.25, -0.66] as [number, number, number],
}

export const WEAPONS: Weapon[] = [
  {
    ...ASTRO,
    name: 'Solar Repeater',
    node: 'Object_4001_0',
    color: '#ffb020',
    cooldown: 0.09,
    automatic: true,
    recoil: 0.35,
    damage: 8,
    magazine: 30,
    reload: 1.7,
    zoom: 1.6,
    fire: { kind: 'bolt', speed: 110, spread: 0.012, pellets: 1, burst: 1 },
  },
  {
    ...ASTRO,
    name: 'Phantom Rail',
    node: 'Object_4002_1',
    color: '#b9c8ff',
    cooldown: 0.9,
    automatic: false,
    recoil: 1.3,
    damage: 70,
    magazine: 5,
    reload: 2.4,
    zoom: 5,
    scoped: true,
    fire: { kind: 'rail' },
  },
  {
    ...ASTRO,
    name: 'Ember Scatter',
    node: 'Object_4003_2',
    color: '#ff2f45',
    cooldown: 0.65,
    automatic: false,
    recoil: 1.1,
    damage: 9,
    magazine: 6,
    reload: 2.2,
    zoom: 1.3,
    fire: { kind: 'bolt', speed: 95, spread: 0.07, pellets: 9, burst: 1 },
  },
  {
    ...ASTRO,
    name: 'Tide Burst',
    node: 'Object_4004_3',
    color: '#1fe3e0',
    cooldown: 0.42,
    automatic: true,
    recoil: 0.45,
    damage: 12,
    magazine: 24,
    reload: 1.9,
    zoom: 3,
    scoped: true,
    fire: { kind: 'bolt', speed: 130, spread: 0.006, pellets: 1, burst: 3 },
  },
  {
    name: 'Bubble Blaster',
    url: '/space_gun.glb',
    yaw: -Math.PI / 2,
    length: 0.4,
    offset: [0.27, -0.23, -0.64],
    color: '#ff7a1a',
    cooldown: 0.3,
    automatic: true,
    recoil: 0.7,
    damage: 20,
    magazine: 12,
    reload: 1.9,
    zoom: 1.3,
    fire: { kind: 'orb', speed: 26, bounces: 3 },
  },
  {
    name: 'Arc Lance',
    url: '/sci_fi_gun.glb',
    yaw: 0,
    length: 0.82,
    offset: [0.29, -0.27, -0.68],
    color: '#4aa8ff',
    cooldown: 0,
    automatic: true,
    recoil: 0.12,
    damage: 5,
    magazine: 210,
    reload: 2.1,
    zoom: 1.7,
    fire: { kind: 'arc', range: 45 },
  },
]

/** Everyone always has this one, also before they have found a gun. */
export const KNIFE: Weapon = {
  name: 'Knife',
  url: '',
  yaw: 0,
  length: 0.4,
  offset: [0.25, -0.2, -0.62],
  color: '#5fe0ff',
  cooldown: 0.5,
  automatic: true,
  recoil: 0,
  damage: 50,
  magazine: 0,
  reload: 1,
  zoom: 1,
  fire: { kind: 'melee', range: 2.4, stab: { damage: 75, cooldown: 1 } },
}
/** The number of the knife. */
export const MELEE = WEAPONS.length
/** Everything you can have in your hands. */
export const HELD: Weapon[] = [...WEAPONS, KNIFE]
/** What a kill by an exploding barrel counts as. */
export const EXPLOSION = HELD.length
/** What a kill by a shockwave counts as. */
export const SHOCK = HELD.length + 1
/** How much faster you run with a knife, and how much more it hurts from behind. */
export const KNIFE_PACE = 1.18
export const BACKSTAB = 2
