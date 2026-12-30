/** Plates that throw you into the air. Most are next to a building, whose roof you can land on. */
export const JUMP_PADS: [x: number, y: number, z: number][] = [
  [-41.59, 0, 49.9], [37.1, 0.02, 62.98], [22.85, 0, -110.65], [-136.88, 0.02, 50.99], [110.96, 2.34, 93.02], [-102.21, 0.03, -105.47],
  [-107.9, 0.01, 79], [-81.88, 0.05, 135.5], [-121.28, 0.02, -40.59], [50.62, 0, -55.22], [-19.43, 0.07, -61.33], [4.84, 0.04, 124.95],
  [-56.61, 0.03, -30.82], [-3.15, 0.02, 2.93], [88.68, 0.03, -10.78], [-31.26, 0.02, -137.48], [78.89, 0, -108.86], [139.36, 0.02, -5.32],
]
export const PAD_RADIUS = 1.2
/** Upwards, in units per second. Takes you about 12.5 units high: just over the highest roof. */
export const PAD_SPEED = 23.5

/** Whether someone whose feet are here stands on a jump pad. */
export const onPad = (x: number, feet: number, z: number) =>
  JUMP_PADS.some(([px, py, pz]) => Math.abs(feet - py) < 0.4 && (px - x) ** 2 + (pz - z) ** 2 < PAD_RADIUS ** 2)
