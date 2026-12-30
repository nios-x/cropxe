// Everything for Instagram, from the takes in out/takes/tall.
//   node insta/build.mjs [film …]   →  ../insta/*.mp4, 1080 by 1920
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { films } from './films.mjs'

const here = fileURLToPath(new URL('../', import.meta.url)), work = join(here, 'out/insta'), done = join(here, '../insta')
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(films)
mkdirSync(work, { recursive: true })
mkdirSync(join(done, 'stories'), { recursive: true })
const run = (...args) => new Promise((ok, fail) => spawn(process.execPath, args, { cwd: here, stdio: 'inherit' }).on('exit', (code) => (code ? fail(new Error(args.join(' '))) : ok())))
await run('insta/mix.mjs', ...names)
for (const name of names) {
  await run('insta/cut.mjs', name)
  const file = join(done, name === 'reel' ? '' : 'stories', `${name}.mp4`)
  const { status } = spawnSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-i', join(work, `${name}.mkv`), '-i', join(work, `${name}.wav`), '-shortest',
    '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-maxrate', '16M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', '60', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', file], { stdio: 'inherit' })
  if (status) process.exit(status)
  console.log(file)
}
