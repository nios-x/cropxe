// Cuts an upright film from the takes in out/takes/tall.
//   node insta/cut.mjs reel                 →  out/insta/reel.mkv
//   node insta/cut.mjs reel --still 1,5     →  out/stills/tall/cut-reel-<seconds>.jpg
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openChrome } from '../capture/browser.mjs'
import { FPS } from '../edit/timeline.mjs'
import { lengthOf } from './films.mjs'

const TRAILER = fileURLToPath(new URL('../', import.meta.url)), out = join(TRAILER, 'out')
const [W, H] = [1080, 1920], SIZE = W * H * 4
const { values, positionals: [film] } = parseArgs({ allowPositionals: true, options: { still: { type: 'string' } } })
const TOTAL = Math.round(lengthOf(film) * FPS)
mkdirSync(join(out, 'insta'), { recursive: true })

/** Reads a take frame by frame. Asking for another frame than the next one starts it again from there. */
class Take {
  constructor(file) { this.file = file; this.next = -1 }
  open(n) {
    this.child?.kill()
    this.next = n
    this.child = spawn('ffmpeg', ['-loglevel', 'error', '-ss', Math.max(0, (n - 0.5) / FPS).toFixed(5), '-i', this.file, '-vf', 'scale=in_color_matrix=bt709:out_color_matrix=bt709', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
    this.reader = this.child.stdout[Symbol.asyncIterator]()
    this.rest = []
    this.length = 0
  }
  async frame(n) {
    if (n !== this.next) this.open(n)
    this.next++
    while (this.length < SIZE) {
      const { value, done } = await this.reader.next()
      if (done) return this.last // the take is over: hold its last picture
      this.rest.push(value)
      this.length += value.length
    }
    const all = Buffer.concat(this.rest)
    this.rest = [all.subarray(SIZE)]
    this.length = all.length - SIZE
    return (this.last = all.subarray(0, SIZE))
  }
}
const takes = new Map()
let sink = null
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf' }
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0])
  if (request.method === 'POST') {
    const parts = []
    for await (const part of request) parts.push(part)
    await sink(Buffer.concat(parts))
    return response.end()
  }
  const [, take, name, n] = path.split('/')
  if (take === 'take') {
    const file = join(out, 'takes/tall', `${name}.mkv`)
    if (!existsSync(file)) { response.statusCode = 204; return response.end() }
    for (const [other, { child }] of takes) if (other.replace('.hud', '') !== name.replace('.hud', '')) { child?.kill(); takes.delete(other) }
    if (!takes.has(name)) takes.set(name, new Take(file))
    return response.end(await takes.get(name).frame(Number(n)))
  }
  const file = path === '/dune-rise.ttf' ? join(TRAILER, '../frontend/public/dune-rise.ttf') : normalize(join(TRAILER, path === '/' ? 'insta/index.html' : path))
  if (!existsSync(file)) { response.statusCode = 404; return response.end() }
  response.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(response)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
if (process.env.DEBUG) console.log('serving', server.address().port)
const page = await openChrome({ width: W, height: H })
if (process.env.DEBUG) console.log('chrome is up')
const encode = (args) => {
  const child = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', String(FPS), '-i', '-', '-vf', 'vflip,scale=out_color_matrix=bt709', ...args], { stdio: ['pipe', 'inherit', 'inherit'] })
  const ended = new Promise((done, fail) => child.on('exit', (code) => (code ? fail(new Error('ffmpeg failed')) : done())))
  child.stdin.on('error', () => {}) // one picture is all it wanted
  child.setMaxListeners(0)
  return { write: (data) => new Promise((done) => { if (child.exitCode !== null || child.stdin.write(data)) done(); else { child.stdin.once('drain', done); child.once('exit', done) } }), end: () => (child.stdin.end(), ended) }
}
try {
  await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?film=${film}` })
  if (process.env.DEBUG) console.log('page', page.errors)
  await page.run(`for (let i = 0; i < 400 && !window.ready; i++) await new Promise((done) => setTimeout(done, 50)); if (!window.ready) throw new Error('The page did not start')`)
  if (values.still) {
    for (const time of values.still.split(',').map(Number)) {
      const save = encode(['-frames:v', '1', '-q:v', '2', join(out, 'stills/tall', `cut-${film}-${time.toFixed(2)}.jpg`)])
      sink = (body) => save.write(body)
      await page.run(`await compose(${Math.round(time * FPS)})`)
      await save.end()
    }
  } else {
    const video = encode(['-c:v', 'libx264', '-preset', 'veryfast', '-qp', '10', '-pix_fmt', 'yuv444p', '-colorspace', 'bt709', join(out, 'insta', `${film}.mkv`)])
    sink = (body) => video.write(body)
    for (let n = 0; n < TOTAL; n += 60) await page.run(`for (let n = ${n}; n < ${Math.min(TOTAL, n + 60)}; n++) await compose(n)`)
    await video.end()
  }
  if (page.errors.length) console.log([...new Set(page.errors)].slice(0, 4).join('\n'))
} catch (error) {
  console.error(error, page.errors.slice(0, 4).join('\n'))
  process.exitCode = 1
} finally {
  for (const { child } of takes.values()) child?.kill()
  await page.close()
  process.exit()
}
