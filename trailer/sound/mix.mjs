// Lays the game's own sounds, recorded with every take, over the music.
//   node sound/mix.mjs   →  out/sound.wav, at -14 LUFS
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { B, CUTS, DURATION } from '../edit/timeline.mjs'

const OUT = fileURLToPath(new URL('../out', import.meta.url))
const SR = 48000, N = Math.round(DURATION * SR)
const ffmpeg = (...args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { maxBuffer: 1 << 28 })
const read = (file) => { const { stdout } = ffmpeg('-loglevel', 'error', '-i', file, '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-'); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~7))) }

/** How loud each shot is under the music, and how long it rings on after its cut. */
const SHOTS = {
  ocean: [0.5, 0.4], skydive: [0.55, 0.3], chutes: [0.8, 0.4], pickup: [0.9, 0.1], stare: [0.5, 0.05], title: [0.55, 0.5],
  repeater: [0.75, 0.3], rail: [1.1, 0.25], scatter: [0.95, 0.4], bubble: [0.9, 0.5], arc: [0.7, 0.2], tide: [0.8, 0.4], gloo: [0.85, 0.4],
  agents: [0, 0], duel: [0.4, 0.2], pairs: [0.4, 0.2], squad: [0.4, 0.2], twenty: [0.4, 0.2], zip: [0.75, 0.3], knife: [1, 0.4], zone: [0.8, 0.3], final: [0.85, 0.05], end: [0, 0],
}
const START = 0.05 // the recorder runs this far ahead of the picture
const game = new Float32Array(N * 2)
for (const { name, start, end } of CUTS) {
  const [gain, ring] = SHOTS[name]
  const file = join(OUT, 'takes', `${name}.wav`)
  if (!gain || !existsSync(file)) { if (gain) console.log('no sound for', name); continue }
  const data = read(file), first = Math.round(start * SR), length = Math.round((end - start + ring) * SR), skip = Math.round(START * SR)
  let peak = 0
  for (let i = 0; i < length && first + i < N; i++) {
    const inside = Math.min(1, i / 200, (length - i) / Math.max(1, ring * SR))
    for (let c = 0; c < 2; c++) {
      const v = (data[(i + skip) * 2 + c] ?? 0) * gain * inside
      game[(first + i) * 2 + c] += v
      peak = Math.max(peak, Math.abs(v))
    }
  }
  console.log(name.padEnd(9), 'peak', peak.toFixed(2))
}
const music = read(join(OUT, 'music.wav'))
const mix = Buffer.alloc(N * 8)
let level = 0
for (let i = 0; i < N; i++) {
  // Loud moments are rounded off; the music steps back a little when something happens
  const l = Math.tanh(game[i * 2] * 1.2), r = Math.tanh(game[i * 2 + 1] * 1.2), now = Math.max(Math.abs(l), Math.abs(r))
  level += (now - level) * (now > level ? 0.004 : 0.00008)
  const duck = 1 - Math.min(0.3, level * 0.6)
  const t = i / SR, fade = Math.min(1, t / 0.01, Math.max(0, (DURATION - t) / 0.5))
  mix.writeFloatLE((music[i * 2] * duck * 0.8 + l * 0.75) * fade, i * 8)
  mix.writeFloatLE((music[i * 2 + 1] * duck * 0.8 + r * 0.75) * fade, i * 8 + 4)
}
const raw = join(OUT, 'mix.f32')
writeFileSync(raw, mix)
const input = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw]
const loudness = (args) => { const text = ffmpeg(...args, '-af', 'ebur128=peak=true', '-f', 'null', '-').stderr.toString(); return { lufs: Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(text)[1]), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(text)[1]) } }
let gain = -14 - loudness(input).lufs
for (let pass = 0; pass < 3; pass++) {
  // Limited at four times the rate, so that nothing slips through between the samples
  ffmpeg('-loglevel', 'error', ...input, '-af', `volume=${gain}dB,aresample=192000,alimiter=limit=0.82:attack=3:release=60:level=false,aresample=${SR}`, '-c:a', 'pcm_s24le', join(OUT, 'sound.wav'))
  const now = loudness(['-i', join(OUT, 'sound.wav')])
  console.log(`${now.lufs} LUFS, peak ${now.peak} dBTP`)
  if (Math.abs(now.lufs + 14) < 0.3) break
  gain += -14 - now.lufs
}
