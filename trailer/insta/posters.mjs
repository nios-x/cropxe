// Draws the still stories and the pictures for the feed.
//   node insta/posters.mjs [name …]   →  ../insta/stories/*.jpg and ../insta/feed/*.jpg
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from '../capture/browser.mjs'

const TRAILER = fileURLToPath(new URL('../', import.meta.url)), out = join(TRAILER, 'out/insta'), done = join(TRAILER, '../insta')
for (const folder of [join(out, 'pictures'), join(done, 'stories'), join(done, 'feed')]) mkdirSync(folder, { recursive: true })
const ffmpeg = (...args) => { const { status, stderr } = spawnSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', ...args]); if (status) throw new Error(stderr.toString()) }
/** The moment of a take that makes a good picture, in seconds. */
const MOMENT = { crew: 3.4, zip: 1.5, final: 1.9, squad: 0.45, twenty: 0.4, skydive: 2.7 }
function picture(name) {
  const file = join(out, 'pictures', `${name}.png`)
  if (name in MOMENT) {
    const take = join(TRAILER, 'out/takes/tall', `${name}.mkv`), hud = take.replace('.mkv', '.hud.mkv'), at = ['-ss', String(MOMENT[name])]
    if (existsSync(hud)) ffmpeg(...at, '-i', take, ...at, '-i', hud, '-filter_complex', '[0]format=rgba[a];[a][1]overlay=format=rgb', '-frames:v', '1', file)
    else ffmpeg(...at, '-i', take, '-frames:v', '1', file)
  } else ffmpeg('-i', join(TRAILER, 'out/stills/tall', `${name}-0.30.jpg`), file)
  return readFileSync(file)
}
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf', '.png': 'image/png' }
const server = createServer((request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0])
  try {
    const body = path.startsWith('/picture/') ? picture(path.slice(9, -4)) : readFileSync(path === '/dune-rise.ttf' ? join(TRAILER, '../frontend/public/dune-rise.ttf') : normalize(join(TRAILER, path)))
    response.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream')
    response.end(body)
  } catch { response.statusCode = 404; response.end() }
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const page = await openChrome({ width: 400, height: 400 })
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/insta/posters.html` })
  const names = await page.run(`for (let i = 0; i < 200 && !window.ready; i++) await new Promise((ok) => setTimeout(ok, 50)); return window.names`)
  const wanted = process.argv.slice(2)
  for (const [name] of names.filter(([name]) => !wanted.length || wanted.includes(name))) {
    const png = join(out, 'pictures', `poster-${name}.png`)
    writeFileSync(png, Buffer.from(await page.run(`return poster(${JSON.stringify(name)})`), 'base64'))
    const jpg = (folder, file, ...filter) => ffmpeg('-i', png, ...filter, '-q:v', '2', '-pix_fmt', 'yuvj444p', join(done, folder, `${file}.jpg`))
    if (name === 'reel-cover') jpg('', name)
    else if (!name.startsWith('feed')) jpg('stories', name)
    const number = name === 'feed-cover' ? 1 : name === 'feed-last' ? 10 : name.startsWith('agent') ? Number(name[6]) + 1 : Number(name.match(/^feed-(\d+)-/)?.[1] ?? 0)
    if (number) jpg('feed', `${String(number).padStart(2, '0')}-${name.replace(/^(agent-\d|feed(-\d+)?)-/, '')}`, '-vf', 'crop=1080:1350:0:285')
    console.log(name)
  }
} catch (error) { console.error(error, page.errors); process.exitCode = 1 } finally { await page.close(); process.exit() }
