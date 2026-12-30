import { useSyncExternalStore } from 'react'

/** Size of the map, the guns and the agents together. */
const EXPECTED = 42_660_000
const received = new Map<string, number>()
const listeners = new Set<() => void>()
let share = 0

/** Pass this to a loader to have its download counted. Files are told apart by their size. */
export const countDownload = (name: string) => ({ loaded, total }: ProgressEvent) => {
  const key = `${name} ${total}`
  received.set(key, Math.max(loaded, received.get(key) ?? 0))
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
