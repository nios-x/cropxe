import { useSyncExternalStore } from 'react'

/** Size of everything loadModels() loads, unpacked by the browser but not yet by us. */
const EXPECTED = 8_440_000
const received = new Map<string, number>()
const listeners = new Set<() => void>()
let share = 0

/** Pass this to a loader to have its download counted. */
export const countDownload = (name: string) => ({ loaded }: ProgressEvent) => {
  received.set(name, Math.max(loaded, received.get(name) ?? 0))
  const sum = [...received.values()].reduce((a, b) => a + b, 0)
  share = Math.min(1, sum / EXPECTED)
  for (const listener of listeners) listener()
}

/** How much of the game has been downloaded, from 0 to 1. */
export const useDownloaded = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, () => share)
