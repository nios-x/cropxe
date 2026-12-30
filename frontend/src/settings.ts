import { useSyncExternalStore } from 'react'

export type Graphics = 'extreme' | 'high' | 'medium' | 'low'
type Settings = { graphics: Graphics; sensitivity: number }

/** Whether a quality has all the usual effects. */
export const isRich = (graphics: Graphics) => graphics === 'high' || graphics === 'extreme'

const KEY = 'cropxey-settings'

/** Played with fingers rather than with a mouse. */
export const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches

/** Phones start without any of the costly effects, computers with all but the most extreme ones. */
const suitableGraphics = (): Graphics => (isTouch ? 'low' : 'high')

function load(): Settings {
  const settings: Settings = { graphics: suitableGraphics(), sensitivity: 1 }
  try {
    const { graphics, sensitivity } = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (['extreme', 'high', 'medium', 'low'].includes(graphics)) settings.graphics = graphics
    if (sensitivity >= 0.2 && sensitivity <= 3) settings.sensitivity = sensitivity
  } catch {
    // Unreadable settings are as good as none
  }
  return settings
}

let state = load()
const listeners = new Set<() => void>()

/** Choices that belong to this device, kept in the browser. */
export const settings = {
  get: () => state,
  set(change: Partial<Settings>) {
    state = { ...state, ...change }
    localStorage.setItem(KEY, JSON.stringify(state))
    for (const listener of listeners) listener()
  },
}

export const useSettings = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, settings.get)
