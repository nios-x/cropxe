// Runs before the game loads. Once `clock.start()` has been called, time only moves when `clock.step()`
// says so: performance.now, Date.now, timers, animation frames and CSS animations all follow it.
// It also stands in for the connection to the game server, and records sound instead of playing it.
;(() => {
  const real = {
    now: performance.now.bind(performance), date: Date.now.bind(Date),
    raf: requestAnimationFrame.bind(window), caf: cancelAnimationFrame.bind(window),
    setTimeout: setTimeout.bind(window), clearTimeout: clearTimeout.bind(window),
    setInterval: setInterval.bind(window), clearInterval: clearInterval.bind(window),
  }
  performance.setResourceTimingBufferSize(5000)
  let on = false
  let now = 0
  let dateOffset = 0
  let nextId = 1e6
  let frames = new Map()
  const timers = new Map()
  const seen = new WeakMap()

  performance.now = () => (on ? now : real.now())
  Date.now = () => (on ? dateOffset + now : real.date())
  window.requestAnimationFrame = (f) => {
    if (!on) return real.raf(f)
    frames.set(++nextId, f)
    return nextId
  }
  window.cancelAnimationFrame = (id) => (frames.delete(id) ? undefined : real.caf(id))
  const timer = (every) => (f, ms = 0, ...args) => {
    if (!on) return real[every ? 'setInterval' : 'setTimeout'](f, ms, ...args)
    timers.set(++nextId, { due: now + Math.max(ms, 0), every: every ? Math.max(ms, 1) : 0, run: () => f(...args) })
    return nextId
  }
  window.setTimeout = timer(false)
  window.setInterval = timer(true)
  window.clearTimeout = window.clearInterval = (id) => (timers.delete(id) ? undefined : (real.clearTimeout(id), real.clearInterval(id)))

  const settle = () => new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => done()
    port2.postMessage(0)
  })

  /** Holds every CSS animation and transition at the right moment. */
  function pose() {
    for (const animation of document.getAnimations()) {
      if (!seen.has(animation)) {
        animation.pause()
        seen.set(animation, now)
      }
      const at = now - seen.get(animation)
      const { endTime } = animation.effect.getComputedTiming()
      if (at >= endTime) animation.finish()
      else animation.currentTime = at
    }
  }

  window.clock = {
    real, settle, pose,
    get now() { return now },
    get on() { return on },
    async start() {
      now = real.now()
      dateOffset = real.date() - now
      on = true
      await new Promise((done) => real.setTimeout(done, 120))
    },
    /** Moves time on by `ms`: first what is due, then one frame of the game. */
    step(ms, before) {
      const until = now + ms
      for (;;) {
        let first = null
        for (const [id, entry] of timers) if (entry.due <= until && (!first || entry.due < first[1].due)) first = [id, entry]
        if (!first) break
        const [id, entry] = first
        now = Math.max(now, entry.due)
        if (entry.every) entry.due += entry.every
        else timers.delete(id)
        entry.run()
      }
      now = until
      before?.()
      const due = frames
      frames = new Map()
      for (const f of due.values()) f(now)
    },
  }

  // ---- The connection. The lobby gets answers from here; matches run in the page (director.js).
  const RealSocket = window.WebSocket
  window.WebSocket = class extends EventTarget {
    static OPEN = 1
    readyState = 0
    constructor(url, protocols) {
      if (!String(url).endsWith('/ws')) return new RealSocket(url, protocols)
      super()
      window.gameSocket = this
      real.setTimeout(() => {
        this.readyState = 1
        this.onopen?.()
      }, 0)
    }
    answer(message) {
      this.onmessage?.({ data: JSON.stringify(message) })
    }
    send(data) {
      if (typeof data !== 'string') return window.onInputs?.(data)
      const message = JSON.parse(data)
      const { t } = message
      if (t === 'ping') this.answer({ t: 'pong', sent: message.sent, now: message.sent })
      if (t === 'hello') this.answer({ t: 'account', me: { id: 'me', name: 'You', tag: '0001', skin: message.skin, level: 12, progress: 0.4, matches: 40, wins: 19, kills: 210, rating: 1240 } })
    }
    close() {}
  }

  // ---- Sound: the game's own, written into an offline context at the time of the film.
  const Offline = window.OfflineAudioContext
  window.sound = { context: null, at: 0, seconds: 40 }
  window.AudioContext = function () {
    const context = new Offline(2, Math.ceil(window.sound.seconds * 48000), 48000)
    window.sound.context = context
    Object.defineProperty(context, 'currentTime', { get: () => window.sound.at })
    Object.defineProperty(context, 'state', { get: () => 'running' })
    context.resume = async () => {}
    const { listener } = context
    for (const name of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ']) {
      const param = listener[name]
      let last = null
      Object.defineProperty(param, 'value', { get: () => last ?? 0, set: (value) => {
        if (last !== null && Math.abs(last - value) < 1e-3) return
        last = value
        param.setValueAtTime(value, window.sound.at)
      } })
    }
    return context
  }
  const { start } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (when, ...rest) {
    return start.call(this, when ?? window.sound.at, ...rest)
  }
  const { setTargetAtTime } = AudioParam.prototype
  AudioParam.prototype.setTargetAtTime = function (value, when, constant) {
    // Called every frame, mostly with the same value
    if (this.lastTarget === value) return this
    this.lastTarget = value
    return setTargetAtTime.call(this, value, when, constant)
  }

  // Every take has to come out the same
  let state = 1
  window.reseed = (seed) => (state = seed >>> 0)
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
})()
