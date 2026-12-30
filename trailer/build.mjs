// Everything from the takes to the finished file: music, mix, picture, film.
//   node build.mjs            (after filming: node capture/shoot.mjs)
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CUTS, DURATION } from './edit/timeline.mjs'

const here = fileURLToPath(new URL('.', import.meta.url)), out = join(here, 'out')
const run = (command, ...args) => { const { status } = spawnSync(command, args, { cwd: here, stdio: 'inherit' }); if (status) process.exit(status) }
const missing = CUTS.filter(({ name }) => !existsSync(join(out, 'takes', `${name}.mkv`)))
if (missing.length) { console.error('Film these first: node capture/shoot.mjs', missing.map(({ name }) => name).join(' ')); process.exit(1) }

run(process.execPath, 'sound/music.mjs')
run(process.execPath, 'sound/mix.mjs')
if (!process.argv.includes('--sound')) run(process.execPath, 'edit/cut.mjs')
run('ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-i', join(out, 'parts.txt'), '-i', join(out, 'sound.wav'), '-t', DURATION.toFixed(3),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-maxrate', '14M', '-bufsize', '20M', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '120', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
  '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-metadata', 'title=Cropxe - Trailer', join(out, 'cropxe-trailer.mp4'))
console.log('out/cropxe-trailer.mp4')
