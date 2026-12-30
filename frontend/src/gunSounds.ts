type Clack = { at: number; pitch: number; gain: number }
type Recipe = {
  /** Seconds. */
  length: number
  /** The snap at the very start, and how fast the blast after it dies away (in seconds). */
  crack: number
  blast: number
  decay: number
  /** Where the blast starts and ends, in Hz: high is sharp, low is muffled. */
  bright: number
  dull: number
  /** The kick you feel: its pitch falls from `high` to `low`. */
  thump: number
  high: number
  low: number
  /** The sound rolling away over the island. */
  tail: number
  roll: number
  /** How hard everything is pushed into distortion. */
  drive: number
  /** Metal parts moving: a bolt, or a pump. */
  clacks: Clack[]
}

/** Numbered like WEAPONS. The Arc Lance crackles instead. */
const RECIPES: Recipe[] = [
  // Automatic rifle: short, hard and dry
  { length: 0.75, crack: 1, blast: 1, decay: 0.032, bright: 9000, dull: 900, thump: 1.1, high: 190, low: 52, tail: 0.16, roll: 0.17, drive: 3.4, clacks: [{ at: 0.034, pitch: 2300, gain: 0.16 }, { at: 0.06, pitch: 1700, gain: 0.12 }] },
  // Sniper: an enormous crack that keeps rolling, and then the bolt
  { length: 2.4, crack: 1.4, blast: 1.3, decay: 0.09, bright: 12000, dull: 420, thump: 1.5, high: 150, low: 32, tail: 0.42, roll: 0.62, drive: 5, clacks: [{ at: 0.46, pitch: 1900, gain: 0.2 }, { at: 0.54, pitch: 1300, gain: 0.16 }, { at: 0.7, pitch: 1500, gain: 0.2 }, { at: 0.76, pitch: 2200, gain: 0.18 }] },
  // Shotgun: a wide boom, and the pump
  { length: 1.7, crack: 0.8, blast: 1.5, decay: 0.075, bright: 6500, dull: 300, thump: 1.5, high: 130, low: 36, tail: 0.32, roll: 0.36, drive: 4.6, clacks: [{ at: 0.27, pitch: 1150, gain: 0.3 }, { at: 0.3, pitch: 1900, gain: 0.18 }, { at: 0.41, pitch: 1450, gain: 0.32 }, { at: 0.43, pitch: 2300, gain: 0.16 }] },
  // Burst rifle: lighter and sharper
  { length: 0.6, crack: 1.2, blast: 0.9, decay: 0.022, bright: 11000, dull: 1500, thump: 0.8, high: 240, low: 70, tail: 0.13, roll: 0.14, drive: 3, clacks: [{ at: 0.03, pitch: 2900, gain: 0.14 }] },
  // Launcher: a hollow thunk
  { length: 0.8, crack: 0.3, blast: 0.7, decay: 0.045, bright: 2200, dull: 260, thump: 1.7, high: 260, low: 62, tail: 0.12, roll: 0.2, drive: 2.2, clacks: [{ at: 0.12, pitch: 1300, gain: 0.16 }] },
]
export const GUNSHOTS = RECIPES.length

/** Echoes from the hills: seconds, and how loud. */
const ECHOES = [[0.085, 0.3], [0.16, 0.2], [0.27, 0.13], [0.41, 0.08]]

/** A low-pass filter whose frequency can change with every sample. */
function lowpass(rate: number) {
  let [low, band] = [0, 0]
  return (value: number, frequency: number) => {
    const f = 2 * Math.sin(Math.PI * Math.min(0.24, frequency / rate))
    low += f * band
    band += f * (value - low - band * 1.1)
    return low
  }
}

/** Metal on metal: a few high notes that don't fit together, and die away at once. */
function addClack(samples: Float32Array, rate: number, { at, pitch, gain }: Clack) {
  const start = Math.floor(at * rate)
  const count = Math.min(samples.length - start, Math.floor(rate * 0.07))
  for (let i = 0; i < count; i++) {
    const t = i / rate
    const ring = Math.sin(t * pitch * 6.283) + 0.7 * Math.sin(t * pitch * 1.483 * 6.283) + 0.5 * Math.sin(t * pitch * 2.117 * 6.283)
    const noise = (Math.random() * 2 - 1) * Math.exp(-t / 0.004) * 1.6
    samples[start + i] += (ring * Math.exp(-t / 0.011) * 0.5 + noise) * gain * Math.min(1, i / 12)
  }
}

/** One shot, a little different every time. Values stay between -1 and 1. */
export function gunshot(weapon: number, rate: number) {
  const { length, crack, blast, decay, bright, dull, thump, high, low, tail, roll, drive, clacks } = RECIPES[weapon]
  const samples: Float32Array<ArrayBuffer> = new Float32Array(Math.floor(length * rate))
  const vary = () => 0.93 + Math.random() * 0.14
  const [blastFilter, midFilter, tailFilter] = [lowpass(rate), lowpass(rate), lowpass(rate)]
  const [reach, pitch, open] = [decay * vary(), vary(), bright * vary()]
  let phase = 0
  let before = 0
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate
    const noise = Math.random() * 2 - 1
    // The bullet breaks the sound barrier: a few milliseconds of bright noise
    const snap = (noise - before) * Math.exp(-t / 0.0022) * crack
    before = noise
    const boom = blastFilter(noise, dull + open * Math.exp(-t / (reach * 0.8))) * Math.exp(-t / reach) * blast * 1.5
    // The bark in the middle that makes it sound like a barrel instead of a snare drum
    const bark = midFilter(noise * Math.sin(t * 900 * pitch * 6.283), 1600) * Math.exp(-t / (reach * 1.4)) * blast * 1.3
    phase += ((low + (high * pitch - low) * Math.exp(-t / 0.028)) / rate) * 6.283
    const kick = Math.sin(phase) * Math.exp(-t / (reach * 1.15 + 0.012)) * thump
    const far = tailFilter(noise, 260 + 1500 * Math.exp(-t / (roll * 0.6))) * Math.exp(-t / roll) * tail * Math.min(1, t / 0.02) * 1.8
    samples[i] = Math.tanh((snap + boom + bark + kick) * drive * 0.55) + far
  }
  for (const [delay, gain] of ECHOES) {
    const shift = Math.floor(delay * vary() * rate)
    const soft = lowpass(rate)
    // Backwards, so that echoes don't echo themselves
    const dry = samples.slice(0, Math.max(0, samples.length - shift))
    for (let i = 0; i < dry.length; i++) samples[i + shift] += soft(dry[i], 1300) * gain * (tail / 0.3)
  }
  for (const clack of clacks) addClack(samples, rate, clack)

  const fade = Math.floor(rate * 0.08)
  let peak = 0
  for (const value of samples) peak = Math.max(peak, Math.abs(value))
  for (let i = 0; i < samples.length; i++) samples[i] *= (0.95 / peak) * Math.min(1, (samples.length - i) / fade)
  return samples
}

/** The magazine comes out, a new one goes in, and the bolt is pulled back and let go. */
export function reloading(time: number, rate: number) {
  const samples = new Float32Array(Math.floor((time + 0.15) * rate))
  const clacks: Clack[] = [
    { at: 0.1, pitch: 1500, gain: 0.45 }, { at: 0.13, pitch: 950, gain: 0.35 },
    { at: time * 0.58, pitch: 800, gain: 0.5 }, { at: time * 0.58 + 0.045, pitch: 1350, gain: 0.7 },
    { at: time * 0.83, pitch: 1900, gain: 0.5 }, { at: time * 0.83 + 0.11, pitch: 1450, gain: 0.8 }, { at: time * 0.83 + 0.125, pitch: 2500, gain: 0.4 },
  ]
  for (const clack of clacks) addClack(samples, rate, clack)
  const slide = lowpass(rate)
  // The magazine sliding in
  for (let i = Math.floor(time * 0.46 * rate); i < time * 0.58 * rate; i++) samples[i] += slide(Math.random() * 2 - 1, 2600) * 0.08
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh(samples[i] * 1.2) * 0.8
  return samples
}
