/** The keys are the names of the models in public/agents.glb. The two leads come first. */
export const SKINS = {
  slate: { name: 'ig_sxoo', role: 'Bulwark', color: '#cfe6f7' },
  wren: { name: 'Wren', role: 'Demolition', color: '#f2b134' },
  nyra: { name: 'Atomic', role: 'Shadow', color: '#9a7bff' },
  kite: { name: 'Aksh23', role: 'Runner', color: '#ff7d66' },
  lynx: { name: 'Kido', role: 'Duellist', color: '#e8558a' },
  koda: { name: 'Monkey', role: 'Scout', color: '#86b86d' },
  volt: { name: 'Abhi', role: 'Hacker', color: '#3fd0e0' },
  dune: { name: 'Xalxo', role: 'Tracker', color: '#dba45f' },
} as const

export type SkinId = keyof typeof SKINS
export const SKIN_IDS = Object.keys(SKINS) as SkinId[]
export const LEADS = SKIN_IDS.slice(0, 2)
export const isSkinId = (value: unknown): value is SkinId => typeof value === 'string' && Object.hasOwn(SKINS, value)
