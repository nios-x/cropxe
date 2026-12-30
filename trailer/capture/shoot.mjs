// Films shots from shots.js.
//   node capture/shoot.mjs --still 0.5,1.2 name …    pictures at those seconds → out/stills/
//   node capture/shoot.mjs name …                    whole takes → out/takes/<name>.mkv, .wav (and .hud.mkv)
//   options: --shots insta/shots.js --into tall --samples 6 --width 1280 --height 720 --scale 1.5 --graphics extreme
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openChrome } from './browser.mjs'
import { GAME, PORT, TRAILER, serve } from './serve.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  still: { type: 'string' }, samples: { type: 'string' }, width: { type: 'string', default: '1280' }, height: { type: 'string', default: '720' },
  scale: { type: 'string', default: '1.5' }, graphics: { type: 'string', default: 'extreme' }, eval: { type: 'string' }, timing: { type: 'boolean' },
  shots: { type: 'string', default: 'capture/shots.js' }, into: { type: 'string', default: '.' },
} })
const [width, height, scale] = [Number(values.width), Number(values.height), Number(values.scale)]
const [W, H] = [Math.round(width * scale), Math.round(height * scale)]
const out = join(TRAILER, 'out')
const [stills, takes] = ['stills', 'takes'].map((folder) => join(out, folder, values.into))
for (const folder of [stills, takes]) mkdirSync(folder, { recursive: true })

let sink = null
let loaded = false
const server = await serve(async (name, body) => sink?.(name, body))
const page = await openChrome({ width, height, scale })
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(join(TRAILER, 'capture/clock.js'), 'utf8') })
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('cropxey-settings', JSON.stringify({ graphics: '${values.graphics}', sensitivity: 1 })); localStorage.setItem('cropxey-skin', 'slate'); localStorage.setItem('cropxey-name', 'You'); localStorage.setItem('cropxey-volume', '1')` })

const ffmpeg = (args) => {
  const child = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'] })
  const ended = new Promise((done, fail) => child.on('exit', (code) => (code ? fail(new Error('ffmpeg failed')) : done())))
  child.stdin.on('error', () => {}) // one picture is all it wanted
  child.setMaxListeners(0)
  return { write: (data) => new Promise((done) => { if (child.exitCode !== null || child.stdin.write(data)) done(); else { child.stdin.once('drain', done); child.once('exit', done) } }), end: () => (child.stdin.end(), ended) }
}
const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', '60', '-i', '-']

async function load() {
  await page.send('Page.navigate', { url: `http://localhost:${PORT}/` })
  await page.run(`
    const wait = (ms) => new Promise((done) => setTimeout(done, ms))
    for (let i = 0; i < 1200; i++) { if (window.clock && performance.getEntriesByType('resource').some(({ name }) => name.includes('/src/store.ts'))) break; await wait(50) }
    const { game } = await import('/src/store.ts')
    for (let i = 0; i < 1200 && !game.get().ready; i++) await wait(50)
    const { agents } = await import('/src/agents.ts')
    for (let i = 0; i < 600 && !agents.near; i++) await wait(50)
    await document.fonts.ready
    window.GAME = ${JSON.stringify('/@fs/' + GAME.replaceAll('\\', '/').replace(/^\//, ''))}
    window.D = await import('/trailer/capture/director.js')
    await wait(200)
    await D.prepare()
    window.S = (await import('/trailer/${values.shots}')).shots
    await clock.start()
  `)
}

try {
  for (const name of positionals.length ? positionals : ['']) {
    const began = Date.now()
    // Pictures don't need a fresh page for every shot; takes do, so that they always come out the same
    if (!loaded || !values.still) await load()
    loaded = true
    if (values.timing) console.log('loaded in', Date.now() - began, 'ms')
    if (values.eval) { console.log(JSON.stringify(await page.run(values.eval), null, 1)); continue }
    const info = await page.run(`
      window.shot?.end?.()
      const shot = window.shot = S['${name}']
      if (!shot) throw new Error('No shot called ${name}; there are ' + Object.keys(S))
      reseed(shot.seed ?? 7)
      sound.seconds = shot.seconds + 3
      if (shot.setup) await shot.setup()
      const style = document.head.appendChild(document.createElement('style'))
      style.textContent = (shot.css ?? '') + '.film-hide{visibility:hidden!important} html,body,#root,.bg-slate-900{background:transparent!important} .flex.flex-col.gap-2>.text-sm{display:none!important}'
      audio = D.audio; audio.unlock()
      for (let i = 0; i < (shot.preroll ?? 0.4) * 60; i++) { shot.frame?.(0, 1 / 60, D.film.time); D.advance(1000 / 60); if (i % 8 === 0) { await clock.settle(); clock.pose() } }
      await clock.settle(); clock.pose()
      shot.begin?.()
      const gl = D.parts.gl.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info')
      return { seconds: shot.seconds, hud: shot.hud ?? false, samples: shot.samples, shutter: shot.shutter, size: [gl.canvas.width, gl.canvas.height], gpu: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) }
    `.replace('audio = D.audio; audio.unlock()', 'D.audio.unlock()'))
    if (info.size[0] !== W || info.size[1] !== H) throw new Error(`${name} is ${info.size.join('x')} instead of ${W}x${H}`)
    if (positionals[0] === name) console.log(info.gpu, info.size.join('x'))
    const samples = Number(values.samples ?? info.samples ?? 6)
    const count = Math.round(info.seconds * 60)
    // Only the interface, with nothing behind it
    const hud = async (format = 'png') => {
      await page.run(`document.querySelector('canvas').parentElement.classList.add('film-hide')`)
      const { data } = await page.send('Page.captureScreenshot', { format, optimizeForSpeed: true })
      return Buffer.from(data, 'base64')
    }
    if (info.hud) await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })

    if (values.still) {
      const times = values.still.split(',').map(Number)
      let n = 0
      for (const time of times) {
        const at = Math.min(count - 1, Math.round(time * 60))
        await page.run(`for (let n = ${n}; n < ${at}; n++) await D.frame(shot, n, { samples: 1, grab: false })`)
        n = at + 1
        let picture = null
        sink = (_, body) => void (picture = body)
        await page.run(`const pixels = await D.frame(shot, ${at}, { samples: ${samples}, shutter: ${info.shutter ?? 0.5} }); await fetch('/frame', { method: 'POST', body: pixels })`)
        const file = join(stills, `${name}-${time.toFixed(2)}.jpg`)
        if (info.hud) {
          const over = join(stills, `.hud-${PORT}.png`)
          writeFileSync(over, await hud())
          const mix = ffmpeg([...raw, '-i', over, '-filter_complex', '[0][1]overlay=format=rgb', '-frames:v', '1', '-q:v', '2', file])
          await mix.write(picture); await mix.end()
        } else {
          const save = ffmpeg([...raw, '-frames:v', '1', '-q:v', '2', file])
          await save.write(picture); await save.end()
        }
        console.log(file)
      }
    } else {
      const video = ffmpeg([...raw, '-c:v', 'libx264', '-preset', 'veryfast', '-qp', '9', '-pix_fmt', 'yuv444p', '-color_range', 'pc', '-colorspace', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=pc', join(takes, `${name}.mkv`)])
      const over = info.hud && ffmpeg(['-f', 'image2pipe', '-c:v', 'png', '-framerate', '60', '-i', '-', '-c:v', 'ffv1', '-pix_fmt', 'bgra', join(takes, `${name}.hud.mkv`)])
      sink = (_, body) => video.write(body)
      if (info.hud) {
        for (let n = 0; n < count; n++) {
          await page.run(`const pixels = await D.frame(shot, ${n}, { samples: ${samples}, shutter: ${info.shutter ?? 0.5} }); await fetch('/frame', { method: 'POST', body: pixels })`)
          await over.write(await hud())
        }
        await over.end()
      } else {
        for (let from = 0; from < count; from += 30) {
          await page.run(`let sent; for (let n = ${from}; n < ${Math.min(count, from + 30)}; n++) { const pixels = await D.frame(shot, n, { samples: ${samples}, shutter: ${info.shutter ?? 0.5} }); await sent; sent = fetch('/frame', { method: 'POST', body: pixels.slice() }) } await sent`)
        }
      }
      await video.end()
      let sound = null
      sink = (_, body) => void (sound = body)
      await page.run(`const samples = await D.recordSound(${info.seconds + 2.5}); if (samples) await fetch('/frame', { method: 'POST', body: samples })`)
      if (sound) {
        const wav = ffmpeg(['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_f32le', join(takes, `${name}.wav`)])
        await wav.write(sound); await wav.end()
      }
      const took = (Date.now() - began) / 1000
      console.log(`${name}: ${count} frames in ${took.toFixed(0)} s`)
    }
    if (page.errors.length) console.log('  errors:', [...new Set(page.errors.splice(0))].slice(0, 4).join('\n  '))
  }
} catch (error) {
  console.error(error)
  console.log([...new Set(page.errors)].slice(0, 6).join('\n'))
  process.exitCode = 1
} finally {
  await page.close()
  await server.close()
  process.exit()
}
