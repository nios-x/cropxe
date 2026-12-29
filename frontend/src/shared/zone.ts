/** The safe circle, on its way from one position to the next. Times are server milliseconds. */
export type Zone = {
  fromX: number
  fromZ: number
  fromRadius: number
  toX: number
  toZ: number
  toRadius: number
  /** Shrinking starts and ends at these times. */
  start: number
  end: number
  /** Health lost per second outside. */
  damage: number
  phase: number
}

export function zoneAt(zone: Zone, now: number) {
  const t = Math.min(1, Math.max(0, (now - zone.start) / Math.max(1, zone.end - zone.start)))
  return {
    x: zone.fromX + (zone.toX - zone.fromX) * t,
    z: zone.fromZ + (zone.toZ - zone.fromZ) * t,
    radius: zone.fromRadius + (zone.toRadius - zone.fromRadius) * t,
  }
}
