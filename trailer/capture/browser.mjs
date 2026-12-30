// A private Chrome on the real graphics card, driven over the DevTools protocol.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROMES = [
  process.env.CHROME_PATH,
  join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
]
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export async function openChrome({ width, height, scale = 1 }) {
  const chrome = CHROMES.find((path) => path && existsSync(path))
  if (!chrome) throw new Error('No Chrome found; set CHROME_PATH')
  const port = 9300 + Math.floor(Math.random() * 500)
  const profile = mkdtempSync(join(tmpdir(), 'cropxe-trailer-'))
  const child = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-gpu', '--force_high_performance_gpu',
    '--disable-lcd-text', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank',
  ], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 500 && !target; i++) {
    await sleep(120)
    target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((all) => all.find(({ type }) => type === 'page')).catch(() => null)
  }
  if (!target) { child.kill(); throw new Error('Chrome did not start') }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done) => (socket.onopen = done))
  let closing = false
  socket.onclose = () => { if (!closing) { console.error('Chrome went away'); process.exit(1) } }
  let id = 0
  const waiting = new Map()
  const errors = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) {
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
    } else if (message.method === 'Runtime.exceptionThrown') {
      const { exception, text } = message.params.exceptionDetails
      errors.push(exception?.description ?? text)
    } else if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description).join(' ')
      if (message.params.type === 'error') errors.push(text.slice(0, 600))
      if (message.params.type === 'debug') console.log('   ', text)
    }
  }
  const send = (method, params = {}) => new Promise((done, fail) => {
    waiting.set(++id, (message) => (message.error ? fail(new Error(`${method}: ${message.error.message}`)) : done(message.result)))
    socket.send(JSON.stringify({ id, method, params }))
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
  return {
    send, errors,
    async run(code) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    async close() {
      closing = true
      // It often goes without an answer
      await Promise.race([send('Browser.close').catch(() => {}), sleep(1500)])
      child.kill()
      await sleep(400)
      try { rmSync(profile, { recursive: true, force: true }) } catch { /* Windows may still hold a file */ }
    },
  }
}
