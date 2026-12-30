// The sound of an upright film: pieces of the trailer's music, cut on the beat, under the game's own sounds.
//   node insta/mix.mjs reel   →  out/insta/reel.wav, at -14 LUFS
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { B } from '../edit/timeline.mjs'
import { films, lengthOf } from './films.mjs'

const OUT = fileURLToPath(new URL('../out', import.meta.url)), SR = 48000, EDGE = 0.012, START = 0.05
/** How loud each take is under the music. */
const LOUD = { skydive: 0.55, chutes: 0.8, stare: 0.5, repeater: 0.75, bubble: 0.9, arc: 0.7, tide: 0.8, agents: 0, duel: 0.4, pairs: 0.4, squad: 0.4, twenty: 0.4, zip: 0.75, zone: 0.8, final: 0.85, crew: 0 }
const ffmpeg = (...args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { maxBuffer: 1 << 28 })
const read = (file) => { const { stdout } = ffmpeg('-loglevel', 'error', '-i', file, '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-'); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~7))) }
const music = read(join(OUT, 'music.wav'))

for (const film of process.argv.slice(2)) {
  const length = lengthOf(film), N = Math.round(length * SR), song = new Float32Array(N * 2), game = new Float32Array(N * 2)
  const cuts = films[film]
  // Cuts that follow each other in the music as well stay in one piece
  const pieces = []
  for (const cut of cuts) {
    const last = pieces.at(-1)
    if (last && last.music + last.beats === cut.music) last.beats += cut.beats
    else pieces.push({ music: cut.music, beat: cut.beat, beats: cut.beats })
  }
  for (const piece of pieces) {
    const first = Math.round((piece.beat * B - EDGE) * SR), from = Math.round((piece.music * B - EDGE) * SR), count = Math.round((piece.beats * B + EDGE) * SR)
    for (let i = 0; i < count; i++) {
      const at = first + i
      if (at < 0 || at >= N) continue
      const inside = Math.min(1, i / (EDGE * SR), (count - i) / (EDGE * SR))
      for (let c = 0; c < 2; c++) song[at * 2 + c] += (music[(from + i) * 2 + c] ?? 0) * inside
    }
  }
  for (const { take, from, start, end } of cuts) {
    const file = join(OUT, 'takes/tall', `${take}.wav`), gain = LOUD[take]
    if (!gain) continue
    if (!existsSync(file)) { console.log('no sound for', take); continue }
    const data = read(file), first = Math.round(start * SR), ring = 0.25, count = Math.round((end - start + ring) * SR), skip = Math.round((START + from) * SR)
    for (let i = 0; i < count && first + i < N; i++) {
      const inside = Math.min(1, i / 200, (count - i) / (ring * SR))
      for (let c = 0; c < 2; c++) game[(first + i) * 2 + c] += (data[(i + skip) * 2 + c] ?? 0) * gain * inside
    }
  }
  const mix = Buffer.alloc(N * 8)
  let level = 0
  for (let i = 0; i < N; i++) {
    const l = Math.tanh(game[i * 2] * 1.2), r = Math.tanh(game[i * 2 + 1] * 1.2), now = Math.max(Math.abs(l), Math.abs(r))
    level += (now - level) * (now > level ? 0.004 : 0.00008)
    const duck = 1 - Math.min(0.3, level * 0.6), t = i / SR, fade = Math.min(1, t / 0.005, (length - t) / 0.4)
    mix.writeFloatLE((song[i * 2] * duck * 0.8 + l * 0.75) * fade, i * 8)
    mix.writeFloatLE((song[i * 2 + 1] * duck * 0.8 + r * 0.75) * fade, i * 8 + 4)
  }
  const raw = join(OUT, 'insta', `${film}.f32`), done = join(OUT, 'insta', `${film}.wav`), input = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw]
  writeFileSync(raw, mix)
  const loudness = (args) => { const text = ffmpeg(...args, '-af', 'ebur128=peak=true', '-f', 'null', '-').stderr.toString(); return { lufs: Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(text)[1]), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(text)[1]) } }
  let gain = -14 - loudness(input).lufs
  for (let pass = 0; pass < 3; pass++) {
    ffmpeg('-loglevel', 'error', ...input, '-af', `volume=${gain}dB,aresample=192000,alimiter=limit=0.82:attack=3:release=60:level=false,aresample=${SR}`, '-c:a', 'pcm_s24le', done)
    const now = loudness(['-i', done])
    if (pass === 2 || Math.abs(now.lufs + 14) < 0.3) { console.log(film, `${now.lufs} LUFS, peak ${now.peak} dBTP`); break }
    gain += -14 - now.lufs
  }
}
