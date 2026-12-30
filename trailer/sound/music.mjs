// The music, synthesised from the cut: 140 BPM in F sharp minor. Every note is placed by beat and
// every noise is seeded, so that it is the same each time and stays on the cuts.
//   node sound/music.mjs   →  out/music.wav
import { mkdirSync, writeFileSync } from 'node:fs'
import { B, BEATS, on } from '../edit/timeline.mjs'

const TAU = Math.PI * 2
export const SR = 48000
const N = Math.ceil((BEATS * B + 0.5) * SR)
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0
  let r = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296
}
let seeds = 100
const noise = () => { const next = seeded(seeds++); return () => next() * 2 - 1 }
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))

// ---- Building blocks
const voice = (seconds, fn) => {
  const out = new Float32Array(Math.ceil(seconds * SR))
  for (let i = 0; i < out.length; i++) out[i] = fn(i / SR, i)
  return out
}
function biquad(type, freq, q = 0.707) {
  let b0, b1, b2, a1, a2, x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const filter = {
    set(f, quality = q) {
      const w = (TAU * Math.min(f, SR * 0.45)) / SR, cos = Math.cos(w), alpha = Math.sin(w) / (2 * quality), a0 = 1 + alpha
      const [n0, n1, n2] = type === 'lp' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : type === 'hp' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [alpha, 0, -alpha]
      b0 = n0 / a0; b1 = n1 / a0; b2 = n2 / a0; a1 = (-2 * cos) / a0; a2 = (1 - alpha) / a0
      return filter
    },
    run(x) {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1; x1 = x; y2 = y1; y1 = y
      return y
    },
  }
  return filter.set(freq)
}
/** A saw without the harsh aliases. */
function saw(phase, dt) {
  let v = 2 * phase - 1
  if (phase < dt) { const x = phase / dt; v -= x + x - x * x - 1 } else if (phase > 1 - dt) { const x = (phase - 1) / dt; v -= x * x + x + x + 1 }
  return v
}
const saws = (freq, cents) => {
  const next = seeded(seeds++)
  const phases = cents.map(() => next()), steps = cents.map((c) => (freq * 2 ** (c / 1200)) / SR)
  return () => {
    let s = 0
    for (let k = 0; k < phases.length; k++) { phases[k] += steps[k]; if (phases[k] >= 1) phases[k]--; s += saw(phases[k], steps[k]) }
    return s / Math.sqrt(phases.length)
  }
}
const midi = (n) => 440 * 2 ** ((n - 69) / 12)

// ---- Instruments
const kick = () => { const n = noise(), hp = biquad('hp', 3000); return voice(0.34, (t) => Math.tanh(1.8 * Math.sin(TAU * (47 * t + 150 * 0.026 * (1 - Math.exp(-t / 0.026)))) * Math.exp(-t / 0.11)) * Math.min(1, t / 0.0008) + 0.35 * hp.run(n()) * Math.exp(-t / 0.003)) }
const snare = (tail = 0.15) => {
  const n = noise(), bp = biquad('bp', 1900, 0.7), hp = biquad('hp', 5200)
  return voice(0.6, (t) => {
    let burst = 0
    for (const start of [0, 0.008, 0.017]) if (t >= start) burst = Math.max(burst, Math.exp(-(t - start) / 0.006))
    const x = n(), fall = Math.exp(-t / tail)
    return 1.5 * bp.run(x) * (0.8 * burst + 0.6 * fall) + 0.7 * hp.run(x) * (0.5 * burst + 0.45 * fall) + 0.75 * Math.sin(TAU * (182 * t + 1.6 * (1 - Math.exp(-t / 0.015)))) * Math.exp(-t / 0.07)
  })
}
const hat = (decay) => {
  const n = noise(), a = biquad('hp', 7500), b = biquad('hp', 7500)
  return voice(decay * 6, (t) => {
    let metal = 0
    for (const f of [452, 670, 813, 1150, 1188, 1760]) metal += Math.sin(TAU * f * t) > 0 ? 1 : -1
    return b.run(a.run(0.7 * n() + 0.06 * metal)) * Math.exp(-t / decay) * Math.min(1, t / 0.0004)
  })
}
const tom = (freq) => voice(0.4, (t) => Math.tanh(1.6 * Math.sin(TAU * (freq * t + freq * 0.02 * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.12)))
const sub = (freq, length, from = 0) => {
  let phase = 0
  return voice(length + 0.05, (t) => {
    const f = from && t < 0.09 ? from * (freq / from) ** (t / 0.09) : freq
    phase += (TAU * f * 2 ** ((8 * Math.exp(-t / 0.016)) / 12)) / SR
    const s = Math.sin(phase)
    return (0.6 * Math.tanh(3 * s) + 0.3 * s + 0.22 * Math.sin(2 * phase)) * Math.min(1, t / 0.002) * (0.4 + 0.6 * Math.exp(-t / 0.6)) * (t > length ? Math.max(0, 1 - (t - length) / 0.05) : 1)
  })
}
/** The growl under the riff: detuned saws through a filter that opens on each note. */
const growl = (freq, length, open = 1) => {
  const osc = saws(freq, [-14, 0, 12]), lp = biquad('lp', 400, 1.6), lp2 = biquad('lp', 5200)
  return voice(length + 0.03, (t, i) => {
    if (i % 24 === 0) lp.set(260 + 3000 * open * Math.exp(-t / 0.11) + 260 * open)
    return lp2.run(Math.tanh(2.4 * lp.run(osc()))) * Math.min(1, t / 0.002) * (t > length ? Math.max(0, 1 - (t - length) / 0.03) : 1)
  })
}
const wide = [-22, -13, -5, 4, 12, 21]
/** A chord note of the big stab. */
const stab = (freq, length, bright = 1, shift = 0) => {
  const osc = saws(freq, wide.map((c) => c + shift)), lp = biquad('lp', 4000, 0.8)
  return voice(length + 0.25, (t, i) => {
    if (i % 24 === 0) lp.set(500 + 7500 * bright * Math.exp(-t / 0.22))
    return lp.run(osc()) * Math.min(1, t / 0.002) * (t > length ? Math.exp(-(t - length) / 0.05) : 1)
  })
}
const pad = (freq, length, shift) => {
  const osc = saws(freq, [-11 + shift, shift, 9 + shift]), lp = biquad('lp', 900)
  return voice(length + 1, (t, i) => {
    if (i % 48 === 0) lp.set(500 + 1500 * clamp(t / Math.max(length, 1)))
    return lp.run(osc()) * Math.min(1, t / 0.25) * (t > length ? Math.exp(-(t - length) / 0.3) : 1)
  })
}
const pluck = (freq, bright = 1) => {
  const osc = saws(freq, [-7, 6]), lp = biquad('lp', 2000, 1.1)
  return voice(0.55, (t, i) => {
    if (i % 24 === 0) lp.set(350 + 5200 * bright * Math.exp(-t / 0.07))
    return (0.7 * lp.run(osc()) + 0.4 * Math.sin(TAU * freq * t)) * Math.min(1, t / 0.0015) * Math.exp(-t / 0.15)
  })
}
const riser = (seconds, top = 9000) => {
  const n = noise(), bp = biquad('bp', 300, 1.2)
  return voice(seconds, (t, i) => { const u = t / seconds; if (i % 32 === 0) bp.set(300 * (top / 300) ** (u ** 1.5)); return bp.run(n()) * u ** 2.1 })
}
const siren = (seconds, from, to) => { let p = 0; return voice(seconds, (t) => { const u = t / seconds, f = from * (to / from) ** (u * u); p += f / SR; if (p >= 1) p--; return saw(p, f / SR) * u ** 2 }) }
const crash = (length = 0.6) => {
  const n = noise(), hp = biquad('hp', 3200), lp = biquad('lp', 12000)
  return voice(length * 4.5, (t, i) => { if (i % 64 === 0) lp.set(3000 + 9000 * Math.exp(-t / 0.5)); return lp.run(hp.run(n())) * Math.exp(-t / length) * Math.min(1, t / 0.002) })
}
const boom = () => { const n = noise(), lp = biquad('lp', 220); return voice(2.4, (t) => Math.tanh(2.2 * Math.sin(TAU * (32 * t + 70 * 0.07 * (1 - Math.exp(-t / 0.07)))) * Math.exp(-t / 0.55)) + 1.4 * lp.run(n()) * Math.exp(-t / 0.35)) }
const whoosh = (seconds, low = 300, high = 5000) => { const n = noise(), bp = biquad('bp', 500, 0.9); return voice(seconds, (t, i) => { const u = t / seconds, bell = Math.sin(Math.PI * u) ** 2; if (i % 32 === 0) bp.set(low + (high - low) * bell); return bp.run(n()) * bell }) }

// ---- Buses
const bus = () => [new Float32Array(N), new Float32Array(N)]
const drums = bus(), bass = bus(), chords = bus(), lead = bus(), fx = bus(), echo = bus(), room = bus()
const kicks = []
function place(target, beat, data, gain, pan = 0, reverb = 0, delay = 0) {
  const first = Math.round(beat * B * SR), g = [gain * Math.cos(((pan + 1) * Math.PI) / 4), gain * Math.sin(((pan + 1) * Math.PI) / 4)]
  for (let c = 0; c < 2; c++) for (let i = Math.max(0, -first), end = Math.min(data.length, N - first); i < end; i++) {
    const x = data[i] * g[c]
    target[c][first + i] += x
    if (reverb) room[c][first + i] += x * reverb
    if (delay) echo[c][first + i] += x * delay
  }
}
const K = (beat, gain = 0.62) => { place(drums, beat, kick(), gain); kicks.push([beat * B, gain / 0.62]) }
const S = (beat, gain = 0.5, tail) => place(drums, beat, snare(tail), gain, 0.02, 0.16)
const H = (beat, gain = 0.2, decay = 0.022, pan = 0.25) => place(drums, beat, hat(decay), gain, pan)
const hit = (beat, big = 1) => { place(fx, beat, boom(), 0.5 * big, 0, 0.1); place(fx, beat, crash(0.5 * big), 0.22 * big, -0.3, 0.2); place(fx, beat, crash(0.45 * big), 0.22 * big, 0.3, 0.2) }

// ---- Harmony: F sharp minor, D, A, E, a bar each
const CHORDS = [
  { root: 30, keys: [54, 57, 61, 64], arp: [66, 69, 73, 76] },
  { root: 26, keys: [54, 57, 62, 66], arp: [66, 69, 74, 78] },
  { root: 33, keys: [52, 57, 61, 64], arp: [64, 69, 73, 76] },
  { root: 28, keys: [52, 56, 59, 64], arp: [64, 68, 71, 76] },
]
const chordAt = (beat) => CHORDS[Math.floor(beat / 4) % 4]
const STAB = (beat, length, gain = 1, bright = 1, chord = chordAt(beat)) => {
  for (const n of [...chord.keys, chord.keys[0] + 12]) for (const side of [-1, 1]) place(chords, beat, stab(midi(n), length * B, bright, side * 3), 0.052 * gain, side * 0.75, 0.22)
}
const PAD = (beat, beats, gain = 1, chord = chordAt(beat)) => {
  for (const n of chord.keys) for (const side of [-1, 1]) place(chords, beat, pad(midi(n + 12), beats * B, side * 4), 0.05 * gain, side * 0.7, 0.4)
}
const LOW = (beat, beats, gain = 0.4, from = 0, up = 0) => place(bass, beat, sub(midi(chordAt(beat).root + up), beats * B - 0.02, from), gain)
const ARP = (beat, step, gain, bright) => {
  const { arp } = chordAt(beat), line = [0, 2, 1, 3, 2, 1, 3, 2]
  place(lead, beat, pluck(midi(arp[line[step % 8]] + (step % 16 > 11 ? 12 : 0)), bright), gain, step % 2 ? 0.45 : -0.45, 0.2, 0.35)
}
/** Snares closer and closer together, with a gap before what follows. */
const roll = (from, to, gap = 0.25) => {
  for (let b = from; b < to - gap - 1e-6; b += b < (from + to) / 2 ? 0.5 : b < to - 1 ? 0.25 : 0.125) S(b, 0.13 + 0.32 * ((b - from) / (to - from)) ** 1.4, 0.05)
  for (const pan of [-0.6, 0.6]) place(fx, from, riser((to - gap - from) * B), 0.34, pan, 0.2)
  place(fx, from, siren((to - gap - from) * B, 180, 1450), 0.035, 0, 0.4)
}

// The riff: sixteenths from the start of a bar, in half steps above the root
const RIFF = [[0, 0, 1.4], [3, 0, 0.9], [6, 12, 0.9], [8, 0, 0.9], [10, 0, 0.9], [11, 3, 0.9], [14, 10, 1.6]]
const HOOK = [[0, 73, 2], [3, 76, 2], [6, 78, 3], [10, 76, 1], [12, 73, 2], [14, 71, 2]]
/** A bar of the full beat. */
function groove(beat, { riff = true, hook = false, arp = false, kicksAt = [0, 1.5, 2.5], fill = false, open = 1, last = 4 } = {}) {
  const { root } = chordAt(beat)
  for (const k of kicksAt) if (k < last) K(beat + k)
  if (last > 2) S(beat + 2, 0.56)
  for (let s = 0; s < last * 4; s++) {
    H(beat + s / 4, s % 4 === 2 ? 0.26 : 0.11 + 0.05 * (s % 2 === 0), 0.018, s % 2 ? 0.35 : 0.15)
    if (s === 13 || s === 7) H(beat + s / 4 + 0.125, 0.12, 0.014, -0.3)
  }
  if (last > 3) H(beat + 3.5, 0.2, 0.1, -0.2)
  if (riff) for (const [s, up, len] of RIFF) if (s / 4 < last) {
    const note = root + (up === 3 ? (beat / 4) % 2 ? 4 : 3 : up)
    place(bass, beat + s / 4, sub(midi(note > 38 ? note - 12 : note), (len * B) / 4 - 0.01), 0.36)
    for (const side of [-1, 1]) place(bass, beat + s / 4, growl(midi(note + 12) * (1 + side * 0.002), (len * B) / 4, open), 0.17, side * 0.55, 0.05)
  }
  // Chords between the beats
  if (riff) for (const [s, gain] of [[2, 0.5], [6, 0.6], [12, 0.75]]) if (s / 4 < last) STAB(beat + s / 4, 0.14, gain, 0.7)
  if (hook) for (const [s, n, len] of HOOK) if (s / 4 < last) for (const side of [-1, 1]) place(lead, beat + s / 4, stab(midi(n), (len * B) / 4 - 0.02, 0.9, side * 4), 0.075, side * 0.5, 0.25, 0.3)
  if (arp) for (let s = 0; s < last * 4; s++) ARP(beat + s / 4, s, 0.12, 0.8)
  if (fill) [3, 3.25, 3.5, 3.75].forEach((b, i) => place(drums, beat + b, tom([150, 130, 105, 85][i]), 0.42, 0.4 - i * 0.25, 0.1))
}

// ---- The arrangement
{ // The sea: a held chord, a pulse, a line that opens up
  const at = on('ocean')
  PAD(at, 4, 0.95); PAD(at + 4, 4, 1.1)
  place(bass, at, sub(midi(30), 4 * B, 0), 0.2); place(bass, at + 4, sub(midi(26), 4 * B - 0.05, 0), 0.24)
  for (let s = 0; s < 32; s++) ARP(at + s / 4, s, 0.05 + 0.07 * (s / 32), 0.12 + 0.3 * (s / 32))
  for (let b = 4; b < 8; b++) K(at + b, 0.3)
  place(fx, at + 5, riser(3 * B, 5000), 0.2, 0, 0.3)
}
{ // Falling
  const at = on('skydive')
  hit(at, 0.7)
  PAD(at, 4, 1.2); PAD(at + 4, 4, 1.3)
  LOW(at, 4, 0.32); LOW(at + 4, 4, 0.32)
  for (let s = 0; s < 32; s++) { ARP(at + s / 4, s, 0.13, 0.35 + 0.5 * (s / 32)); if (s >= 8) H(at + s / 4, 0.07 + 0.08 * (s % 4 === 2), 0.018) }
  for (let b = 0; b < 8; b++) K(at + b, 0.5)
  for (const b of [2, 6]) S(at + b, 0.36)
}
{ // A parachute opens on every beat
  const at = on('chutes')
  hit(at, 0.6)
  PAD(at, 4, 1.3); LOW(at, 4, 0.34)
  for (let b = 0; b < 4; b++) { K(at + b, 0.5); STAB(at + b, 0.4, 0.55 + b * 0.08, 0.4 + b * 0.15); S(at + b + 0.5, 0.14, 0.05) }
  for (let s = 0; s < 16; s++) ARP(at + s / 4, s, 0.13, 0.9)
}
{ // Find a gun
  const at = on('pickup')
  for (let b = 0; b < 3; b++) { K(at + b, 0.5); STAB(at + b, 0.25, 0.5, 0.35) }
  LOW(at, 3.6, 0.32)
  for (let s = 0; s < 14; s++) ARP(at + s / 4, s, 0.12, 1)
  roll(at, at + 4, 0.5)
}
{ // Quiet: a heart, and something drawing near
  const at = on('stare')
  place(fx, at, boom(), 0.34, 0, 0.3)
  for (const b of [1, 1.4, 2, 2.4]) place(drums, b + at, tom(46), 0.4)
  for (const pan of [-0.5, 0.5]) place(fx, at + 1.5, crash(0.42).reverse(), 0.2, pan, 0.1)
  place(fx, at + 2, riser(1.85 * B, 7000), 0.3, 0, 0.2)
}
{ // The name
  const at = on('title')
  hit(at, 1.25)
  for (let b = 0; b < 4; b++) { K(at + b, 0.66); STAB(at + b, b === 3 ? 0.35 : 0.7, 1.25, 1) }
  for (const b of [1, 3]) S(at + b, 0.5)
  LOW(at, 1, 0.44); LOW(at + 1, 1, 0.44); LOW(at + 2, 1, 0.44); LOW(at + 3, 0.7, 0.44)
  for (const [s, n, len] of HOOK) for (const side of [-1, 1]) place(lead, at + s / 4, stab(midi(n), (len * B) / 4, 1, side * 4), 0.09, side * 0.5, 0.3, 0.3)
  for (const [i, b] of [3.25, 3.5, 3.75].entries()) place(drums, at + b, tom([140, 110, 85][i]), 0.45, 0.3 - i * 0.3)
}
{ // Six guns
  let at = on('repeater')
  hit(at, 0.9); groove(at, { open: 0.8 }); groove(at + 4, { open: 1, fill: true })
  at = on('rail')
  hit(at, 0.6); groove(at, { last: 3.5, kicksAt: [0, 1.5] })
  // The shot, and time nearly stops
  place(fx, at + 4, boom(), 0.62, 0, 0.5); PAD(at + 4, 3, 1.1)
  for (const b of [5, 5.4, 6, 6.4]) place(drums, at + b, tom(48), 0.32)
  for (const pan of [-0.5, 0.5]) place(fx, at + 5.4, crash(0.5).reverse(), 0.17, pan)
  roll(at + 6.5, at + 8, 0.12)
  at = on('scatter')
  hit(at, 0.9); groove(at, { hook: true })
  groove(on('bubble'), { hook: true, fill: true }); groove(on('arc'), { arp: true }); groove(on('tide'), { arp: true, hook: true }); groove(on('gloo'), { last: 3.5, fill: true })
}
{ // Eight names
  const at = on('agents')
  hit(at, 0.8)
  for (let b = 0; b < 8; b++) {
    K(at + b); S(at + b + 0.5, b % 2 ? 0.3 : 0.2, 0.07)
    STAB(at + b, 0.32, 1.05, 0.55 + b * 0.06)
    LOW(at + b, 0.45, 0.42)
    for (let s = 0; s < 4; s++) ARP(at + b + s / 4, s + b * 4, 0.14, 0.7 + b * 0.05)
    for (const s of [0.25, 0.5, 0.75]) H(at + b + s, s === 0.5 ? 0.24 : 0.13)
  }
}
{ // Four ways to play
  for (const [i, name] of ['duel', 'pairs', 'squad', 'twenty'].entries()) {
    const at = on(name)
    K(at); K(at + 0.75, 0.5); S(at + 1, 0.5); STAB(at, 0.6, 1.1, 0.8 + i * 0.1); STAB(at + 0.75, 0.2, 0.8, 0.8); LOW(at, 0.7, 0.44); LOW(at + 0.75, 1, 0.4)
    for (let s = 0; s < 8; s++) { H(at + s / 4, s % 4 === 2 ? 0.24 : 0.12); ARP(at + s / 4, s + i * 2, 0.12, 0.7 + i * 0.1) }
  }
  roll(on('squad'), on('zip'), 0.25)
}
{ // Everything at once
  let at = on('zip')
  hit(at, 1.1)
  groove(at, { hook: true, arp: true }); groove(at + 4, { hook: true, arp: true, kicksAt: [0, 0.75, 1.5, 2.5, 3.25] }); PAD(at, 4, 0.8); PAD(at + 4, 4, 0.8)
  groove(on('knife'), { hook: true, arp: true, kicksAt: [0, 0.75, 1.5, 2.5], last: 4, fill: true })
  at = on('zone')
  PAD(at, 4, 1.2); LOW(at, 3.6, 0.36)
  for (let b = 0; b < 4; b++) { K(at + b, 0.55); STAB(at + b, 0.3, 0.8, 0.5 + b * 0.15) }
  roll(at, at + 4, 0.25)
}
{ // The last two: one bar of slow time
  const at = on('final')
  hit(at, 1); K(at); STAB(at, 0.8, 1.1, 1); LOW(at, 1.1, 0.44)
  place(fx, at + 1.2, boom(), 0.4, 0, 0.6)
  PAD(at + 1, 3, 1.1); PAD(at + 4, 2.6, 1.2)
  for (const b of [2, 2.4, 3, 3.4, 4, 4.4, 5, 5.4, 6, 6.4]) place(drums, at + b, tom(46), 0.36)
  for (let s = 8; s < 26; s++) ARP(at + s / 4, s, 0.05 + s * 0.002, 0.15 + s * 0.012)
  for (const pan of [-0.5, 0.5]) place(fx, at + 2.9, riser(3.7 * B, 7000), 0.26, pan, 0.2)
}
{ // Who it was
  const at = on('end')
  hit(at, 1.3)
  for (const b of [0, 4]) { groove(at + b, { hook: true, arp: true }); PAD(at + b, 4, 0.9); STAB(at + b, 1.2, 1, 1) }
  groove(at + 8, { hook: true, riff: true, last: 4, fill: true }); STAB(at + 8, 1.2, 1, 1); PAD(at + 8, 4, 0.9)
  hit(at + 12, 1.3); K(at + 12); STAB(at + 12, 2.4, 1.3, 1, CHORDS[0]); PAD(at + 12, 2.2, 1.2, CHORDS[0]); place(bass, at + 12, sub(midi(30), 2.4 * B), 0.42)
  for (let s = 0; s < 6; s++) place(lead, at + 12 + s / 4, pluck(midi([78, 76, 73, 69, 66, 61][s]), 0.8 - s * 0.1), 0.13, s % 2 ? 0.4 : -0.4, 0.4, 0.5)
}
// The cuts that fly past get air
for (const [name, gain] of [['skydive', 0.3], ['pickup', 0.18], ['rail', 0.2], ['bubble', 0.2], ['arc', 0.2], ['tide', 0.2], ['gloo', 0.2], ['zip', 0.3], ['knife', 0.2]]) for (const pan of [-0.5, 0.5]) place(fx, on(name) - 0.6, whoosh(1.1 * B, 300, 6500), gain, pan, 0.1)

// ---- Together
const reverb = (input, seconds = 2.1) => {
  // Eight delays that feed each other
  const sizes = [1423, 1777, 2053, 2399, 2801, 3203, 3607, 4093], lines = sizes.map((n) => new Float32Array(n)), low = sizes.map(() => 0)
  const gains = sizes.map((n) => 10 ** ((-3 * n) / SR / seconds)), out = bus(), hpL = biquad('hp', 220), hpR = biquad('hp', 220)
  for (let i = 0; i < N; i++) {
    let sum = 0, l = 0, r = 0
    const taps = lines.map((line, k) => { const v = line[i % sizes[k]]; low[k] += 0.42 * (v - low[k]); sum += low[k]; if (k % 2) r += low[k] * (k & 2 ? -1 : 1); else l += low[k] * (k & 2 ? -1 : 1); return low[k] })
    sum *= -2 / 8
    const x = hpL.run(input[0][i]), y = hpR.run(input[1][i])
    for (let k = 0; k < 8; k++) lines[k][i % sizes[k]] = (taps[k] + sum) * gains[k] + (k % 2 ? y : x) * 0.5
    out[0][i] = l; out[1][i] = r
  }
  return out
}
{ // Dotted eighths, from side to side
  const n = Math.round(0.75 * B * SR), out = bus()
  for (let i = n; i < N; i++) { out[0][i] = 0.5 * (echo[1][i - n] + 0.75 * out[1][i - n]); out[1][i] = 0.5 * (echo[0][i - n] + 0.75 * out[0][i - n]) }
  for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) { lead[c][i] += out[c][i]; room[c][i] += out[c][i] * 0.2 }
}
const wet = reverb(room)
const duck = new Float32Array(N).fill(1)
for (const [time, depth] of kicks) {
  const first = Math.round(time * SR)
  for (let i = 0; i < 0.24 * SR && first + i < N; i++) duck[first + i] = Math.min(duck[first + i], 1 - 0.62 * depth * (1 - (i / (0.24 * SR)) ** 0.7) * Math.min(1, i / 60))
}
const master = bus()
for (let c = 0; c < 2; c++) {
  const hp = biquad('hp', 28), low = biquad('lp', 900, 0.5), mid = biquad('lp', 5000, 0.5)
  // A little more of everything above the bass, and more again at the top
  const air = (x) => { const l = low.run(x), m = mid.run(x); return x + 0.45 * (x - l) + 0.35 * (x - m) }
  for (let i = 0; i < N; i++) {
    const d = duck[i], soft = 1 - (1 - d) * 0.7
    master[c][i] = air(hp.run(drums[c][i] * 0.95 + bass[c][i] * d * 0.78 + chords[c][i] * soft * 1.25 + lead[c][i] * soft * 1.4 + fx[c][i] * 0.85 + wet[c][i] * soft * 0.6))
  }
}

let peak = 0
for (let c = 0; c < 2; c++) for (let i = 0; i < N; i++) { master[c][i] = Math.tanh(master[c][i] * 1.15); peak = Math.max(peak, Math.abs(master[c][i])) }
const bytes = Buffer.alloc(44 + N * 8)
bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + N * 8, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(3, 20); bytes.writeUInt16LE(2, 22)
bytes.writeUInt32LE(SR, 24); bytes.writeUInt32LE(SR * 8, 28); bytes.writeUInt16LE(8, 32); bytes.writeUInt16LE(32, 34); bytes.write('data', 36); bytes.writeUInt32LE(N * 8, 40)
for (let i = 0; i < N; i++) { bytes.writeFloatLE(master[0][i], 44 + i * 8); bytes.writeFloatLE(master[1][i], 48 + i * 8) }
mkdirSync(new URL('../out/', import.meta.url), { recursive: true })
writeFileSync(new URL('../out/music.wav', import.meta.url), bytes)
console.log(`${(N / SR).toFixed(1)} s, peak ${peak.toFixed(2)}`)
