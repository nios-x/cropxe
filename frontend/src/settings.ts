import { useSyncExternalStore } from 'react'

export type Graphics = 'high' | 'medium' | 'low'
type Settings = { graphics: Graphics; sensitivity: number }

const KEY = 'cropxey-settings'

/** Played with fingers rather than with a mouse. */
export const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches

/** Phones and weak computers start without any of the costly effects. */
function suitableGraphics(): Graphics {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
  const cores = navigator.hardwareConcurrency || 8
  if (isTouch || memory <= 4 || cores <= 4) return 'low'
  return cores <= 6 ? 'medium' : 'high'
}

function load(): Settings {
  const settings: Settings = { graphics: suitableGraphics(), sensitivity: 1 }
  try {
    const { graphics, sensitivity } = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (['high', 'medium', 'low'].includes(graphics)) settings.graphics = graphics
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
