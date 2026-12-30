import { audio } from './audio'
import { online } from './online'
import { SAYINGS } from './shared/sayings'
import { isTouch, settings } from './settings'
import { game, isInGame } from './store'
import { BUTTON } from './shared/player'
import { hasGun } from './shared/loot'
import { MELEE, WEAPONS } from './shared/weapons'

const KEYS: Record<string, number> = {
  KeyW: BUTTON.forward,
  KeyS: BUTTON.back,
  KeyA: BUTTON.left,
  KeyD: BUTTON.right,
  Space: BUTTON.jump,
  ShiftLeft: BUTTON.crouch,
  ShiftRight: BUTTON.crouch,
}

const RADIANS_PER_PIXEL = 0.002
/** How long a quick slash may take to begin, and how long you see it before the gun comes back, in ms. */
const QUICK_WAIT = 1200
const QUICK_TIME = 480

/** Keyboard and mouse. `take()` gives what is pressed for one tick, `takeTurn()` how far to turn. */
class Controls {
  private keys = new Set<string>()
  private mouse = 0
  /** The stick and buttons on a touch screen. */
  private stick = 0
  private pad = 0
  private canvas: HTMLCanvasElement | null = null
  private capturing = false
  /** Presses that may already be over by the next tick, but must still count. */
  private tapped = 0
  private turn = { yaw: 0, pitch: 0 }
  /** The gun you had in your hands before the knife. */
  private before = 0
  /** A slash with one key: until when to wait for it, or to show it, and whether a gun comes back after it. */
  private quick: { slashed: boolean; until: number; gun: boolean } | null = null
  /** Slows the mouse down while zoomed in. */
  sensitivity = settings.get().sensitivity
  /** Called on a click while dead, to watch somebody else. */
  onSpectate: () => void = () => {}
  /** Called to point out what is in the middle of the screen. */
  onMark: () => void = () => {}

  take() {
    const { playing, dead } = game.get()
    const quick = this.quickButtons(playing && !dead)
    let buttons = 0
    for (const key of this.keys) buttons |= KEYS[key] ?? 0
    buttons |= this.mouse | this.stick | this.pad | this.tapped
    this.tapped = 0
    if (quick !== null) buttons = (buttons & ~(BUTTON.fire | BUTTON.aim)) | quick
    return playing && !dead ? buttons : 0
  }

  /** How far the mouse has turned the view since the last call. */
  takeTurn() {
    const { turn } = this
    this.turn = { yaw: 0, pitch: 0 }
    return turn
  }

  /**
   * Takes hold of the mouse, so the player is in control. Call this from a click. Browsers refuse
   * for a second or so after Escape, so it keeps trying for a little longer than that.
   */
  async capture() {
    audio.unlock()
    if (isTouch) {
      game.set({ playing: true })
      const lock = () => (screen.orientation as unknown as { lock?: (to: string) => Promise<void> }).lock?.('landscape')
      // iPhones have neither of these
      await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(lock).catch(() => {})
      return
    }
    if (this.capturing) return
    this.capturing = true
    const giveUp = performance.now() + 2000
    while (isInGame(game.get().screen) && !document.pointerLockElement && performance.now() < giveUp) {
      try {
        await this.canvas?.requestPointerLock()
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
    }
    this.capturing = false
  }

  /** Lets go again, which pauses. */
  release() {
    if (document.pointerLockElement) document.exitPointerLock()
    else game.set({ playing: false })
    this.letGo()
  }

  /** The stick on a touch screen, from -1 to 1. */
  walk(x: number, y: number) {
    const far = Math.hypot(x, y)
    this.stick = 0
    if (far < 0.25) return
    if (y / far < -0.38) this.stick |= BUTTON.forward
    if (y / far > 0.38) this.stick |= BUTTON.back
    if (x / far < -0.38) this.stick |= BUTTON.left
    if (x / far > 0.38) this.stick |= BUTTON.right
  }

  press(button: number) {
    this.pad |= button
    this.tapped |= button
  }

  unpress(button: number) {
    this.pad &= ~button
  }

  look(x: number, y: number) {
    this.turn.yaw -= x * RADIANS_PER_PIXEL * this.sensitivity
    this.turn.pitch -= y * RADIANS_PER_PIXEL * this.sensitivity
  }

  /** Set when you want to see what you are holding from all sides. */
  inspecting = false

  /** Takes out the knife, or whatever you had before it. */
  knife() {
    const { weapon, guns } = game.get()
    if (weapon !== MELEE) {
      this.before = weapon
      game.set({ weapon: MELEE })
    } else {
      const gun = hasGun(guns, this.before) ? this.before : [...WEAPONS.keys()].find((other) => hasGun(guns, other))
      if (gun !== undefined) game.set({ weapon: gun })
    }
  }

  /** Takes out the knife, slashes, and goes back to the gun. */
  quickSlash() {
    const { weapon, drop } = game.get()
    if (this.quick || drop) return
    this.quick = { slashed: false, until: performance.now() + QUICK_WAIT, gun: weapon !== MELEE }
    if (weapon !== MELEE) this.knife()
  }

  get slashing() {
    return this.quick !== null
  }

  /** The knife has been swung. */
  slashed() {
    if (this.quick?.gun) this.quick = { slashed: true, until: performance.now() + QUICK_TIME, gun: true }
    else this.quick = null
  }

  /** What a quick slash does with the trigger in this tick, or null if there is none. */
  private quickButtons(able: boolean) {
    if (!this.quick) return null
    const { slashed, until, gun } = this.quick
    const switched = game.get().weapon !== MELEE
    if (able && !switched && performance.now() < until) return slashed ? 0 : BUTTON.fire
    this.quick = null
    if (gun && !switched) this.knife()
    return null
  }

  /** Opens the list of things to say, or closes it. */
  talk() {
    const { screen, talking } = game.get()
    game.set({ talking: screen === 'match' && !talking })
  }

  private letGo() {
    this.keys.clear()
    this.mouse = this.tapped = this.stick = this.pad = 0
    game.set({ board: false, talking: false })
  }

  /** Starts listening. Returns a function that stops again. */
  attach(canvas: HTMLCanvasElement) {
    const stop = new AbortController()
    const { signal } = stop
    this.canvas = canvas
    const release = () => this.letGo()
    document.addEventListener('visibilitychange', () => {
      if (isTouch && document.hidden) this.release()
    }, { signal })
    document.addEventListener('pointerlockchange', () => {
      release()
      game.set({ playing: document.pointerLockElement !== null })
    }, { signal })
    window.addEventListener('blur', release, { signal })
    window.addEventListener('pointerdown', () => audio.unlock(), { signal })
    window.addEventListener('keydown', () => audio.unlock(), { signal })

    window.addEventListener('mousedown', (e) => {
      const { dead } = game.get()
      // Touch screens send these too
      if (!document.pointerLockElement) return
      if (e.button === 1) return this.onMark()
      if (dead) return this.onSpectate()
      const button = e.button === 0 ? BUTTON.fire : e.button === 2 ? BUTTON.aim : 0
      this.mouse |= button
      this.tapped |= button
    }, { signal })
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement) this.look(e.movementX, e.movementY)
    }, { signal })
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse &= ~BUTTON.fire
      if (e.button === 2) this.mouse &= ~BUTTON.aim
    }, { signal })
    window.addEventListener('contextmenu', (e) => {
      if (isInGame(game.get().screen)) e.preventDefault() // right-click aims
    }, { signal })

    window.addEventListener('keydown', (e) => {
      if (!game.get().playing) return
      if (e.code in KEYS) {
        e.preventDefault()
        this.keys.add(e.code)
      }
      if (e.code === 'Tab') {
        e.preventDefault()
        game.set({ board: true })
      }
      if (e.repeat) return
      if (e.code === 'KeyR') this.tapped |= BUTTON.reload
      if (e.code === 'KeyQ') this.tapped |= BUTTON.wall
      if (e.code === 'KeyM') audio.setVolume(audio.volume > 0 ? 0 : 0.7)
      if (e.code === 'KeyC') this.tapped |= BUTTON.power
      if (e.code === 'KeyF') this.tapped |= BUTTON.use
      if (e.code === 'KeyY') this.inspecting = true
      if (e.code === 'KeyE') this.quickSlash()
      if (e.code === 'KeyV' || (e.code === 'Digit7' && !game.get().talking)) this.knife()
      if (e.code === 'KeyZ') this.onMark()
      if (e.code === 'KeyT') this.talk()
      const index = Number(/^Digit(\d)$/.exec(e.code)?.[1]) - 1
      if (game.get().talking) return void (index in SAYINGS && online.say(index))
      if (index in WEAPONS && hasGun(game.get().guns, index)) game.set({ weapon: index })
    }, { signal })
    // keyup never arrives if the window loses focus, which is why blur releases everything
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'Tab') game.set({ board: false })
    }, { signal })

    let lastWheel = 0
    window.addEventListener('wheel', (e) => {
      const { playing, weapon, guns } = game.get()
      if (!playing || e.deltaY === 0 || e.timeStamp - lastWheel < 120) return
      lastWheel = e.timeStamp
      const mine = [...[...WEAPONS.keys()].filter((gun) => hasGun(guns, gun)), MELEE]
      game.set({ weapon: mine[(mine.indexOf(weapon) + Math.sign(e.deltaY) + mine.length) % mine.length] })
    }, { signal, passive: true })

    return () => stop.abort()
  }
}

export const controls = new Controls()
