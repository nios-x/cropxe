import type { Vector3 } from 'three'
import { GUNSHOTS, gunshot, reloading } from './gunSounds'
import { settings } from './settings'
import type { PowerId } from './shared/powers'

type Point = { x: number; y: number; z: number }
type Tone = { type?: OscillatorType; from: number; to?: number; time: number; gain: number; delay?: number }
type Noise = { filter?: BiquadFilterType; from: number; to?: number; q?: number; time: number; gain: number; delay?: number }

const VOLUME_KEY = 'cropxey-volume'
const HEARING = 130
/** For every gun; the ones that fire quickly are held back a little. */
const LOUDNESS = [0.62, 1.15, 1.05, 0.6, 0.8, 0.8]
const MAX_VOICES = 60
/** On slow devices. */
const FEW_VOICES = 10

/**
 * Every sound in the game, synthesised from oscillators and noise. Sounds with a position are
 * placed in 3D around the listener.
 */
class GameAudio {
  volume = Number(localStorage.getItem(VOLUME_KEY) ?? 0.7)
  private context: AudioContext | null = null
  private master!: GainNode
  private echo!: ConvolverNode
  private noiseBuffer!: AudioBuffer
  private voices = 0
  private rush: GainNode | null = null
  private ear: Point = { x: 0, y: 0, z: 0 }
  private lastImpact = 0
  private lastArc = new Map<number, number>()
  private gunshots: AudioBuffer[][] = []
  /** By how long they take. */
  private reloads = new Map<number, AudioBuffer>()

  /** Browsers only allow sound after a click or key press; call this from one. */
  unlock() {
    if (this.context) return void this.context.resume()
    const context = new AudioContext()
    this.context = context
    this.master = context.createGain()
    this.master.gain.value = this.volume
    const limiter = context.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.ratio.value = 6
    limiter.attack.value = 0.005
    this.master.connect(limiter).connect(context.destination)

    this.noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
    const samples = this.noiseBuffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

    // Outdoor echo: noise that dies away
    const tail = context.createBuffer(2, context.sampleRate * 1.6, context.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = tail.getChannelData(channel)
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 4
    }
    this.echo = context.createConvolver()
    this.echo.buffer = tail
    const wet = context.createGain()
    wet.gain.value = 0.35
    this.echo.connect(wet).connect(this.master)
    this.startAmbience()
    // One at a time, so that nothing stutters
    for (let weapon = 0; weapon < GUNSHOTS; weapon++) setTimeout(() => this.gunshots[weapon] ?? this.prepare(weapon), 300 + weapon * 250)
  }

  setVolume(volume: number) {
    this.volume = volume
    localStorage.setItem(VOLUME_KEY, String(volume))
    if (this.context) this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.02)
  }

  /** Call every frame with where the camera is and which way it looks. */
  listen(position: Vector3, forward: Vector3) {
    this.ear = position
    if (!this.context) return
    const { listener } = this.context
    if (listener.positionX) {
      listener.positionX.value = position.x
      listener.positionY.value = position.y
      listener.positionZ.value = position.z
      listener.forwardX.value = forward.x
      listener.forwardY.value = forward.y
      listener.forwardZ.value = forward.z
    } else {
      // Firefox
      listener.setPosition(position.x, position.y, position.z)
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0)
    }
  }

  /** Leave `at` out for your own gun. */
  shot(weapon: number, at?: Point) {
    const out = this.output(at, LOUDNESS[weapon], true)
    if (!out) return
    const sounds = this.gunshots[weapon] ?? this.prepare(weapon)
    if (sounds.length > 0) this.sample(out, sounds[Math.floor(Math.random() * sounds.length)], 0.96 + Math.random() * 0.08)
  }

  /** Works out how a gun sounds. Slow devices get one simpler version of each. */
  private prepare(weapon: number) {
    const sounds: AudioBuffer[] = (this.gunshots[weapon] = [])
    if (weapon >= GUNSHOTS) return sounds
    const cheap = settings.get().graphics === 'low'
    for (let i = 0; i < (cheap ? 1 : 3); i++) sounds.push(this.toBuffer((rate) => gunshot(weapon, rate), cheap))
    return sounds
  }

  private toBuffer(make: (rate: number) => Float32Array<ArrayBuffer>, cheap = false) {
    const rate = cheap ? 22050 : 44100
    const samples = make(rate)
    const buffer = this.context!.createBuffer(1, samples.length, rate)
    buffer.copyToChannel(samples, 0)
    return buffer
  }

  private sample(out: AudioNode, buffer: AudioBuffer, speed = 1) {
    const source = this.context!.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = speed
    source.connect(out)
    this.voices++
    source.onended = () => {
      this.voices--
      out.disconnect()
    }
    source.start()
  }

  /** A knife through the air. */
  swing(stab: boolean, at?: Point) {
    const out = this.output(at, 0.8)
    if (!out) return
    this.noise(out, { filter: 'bandpass', from: stab ? 500 : 900, to: stab ? 2400 : 3800, q: 1.4, time: stab ? 0.24 : 0.16, gain: 0.85 })
    this.tone(out, { type: 'triangle', from: stab ? 1500 : 2600, to: stab ? 2300 : 1700, time: 0.12, gain: 0.05, delay: 0.03 })
  }

  /** The Arc Lance crackles for as long as it is held. Call every frame while it is. */
  arc(shooter: number, at?: Point) {
    const now = this.context?.currentTime ?? 0
    if (now - (this.lastArc.get(shooter) ?? -1) < 0.07) return
    this.lastArc.set(shooter, now)
    const out = this.output(at, 0.8)
    if (!out) return
    this.tone(out, { type: 'sawtooth', from: 95 + Math.random() * 30, time: 0.1, gain: 0.16 })
    this.noise(out, { filter: 'bandpass', from: 2500 + Math.random() * 4500, q: 3, time: 0.08, gain: 0.35 })
  }

  impact(at: Point, size: number) {
    const now = this.context?.currentTime ?? 0
    if (now - this.lastImpact < 0.025) return
    this.lastImpact = now
    const big = size > 1.5
    const out = this.output(at, big ? 1 : 0.5, big)
    if (!out) return
    this.noise(out, { filter: 'lowpass', from: big ? 2600 : 3800, to: 200, time: big ? 0.4 : 0.1, gain: big ? 0.8 : 0.4 })
    if (big) this.tone(out, { from: 110, to: 34, time: 0.4, gain: 0.7 })
  }

  footstep(at?: Point, quiet = false) {
    const out = this.output(at, (at ? 2.2 : 0.5) * (quiet ? 0.3 : 1))
    if (!out) return
    this.noise(out, { filter: 'lowpass', from: 420 + Math.random() * 260, time: 0.08, gain: 0.7 })
    this.noise(out, { filter: 'bandpass', from: 1900 + Math.random() * 900, q: 1, time: 0.05, gain: 0.12, delay: 0.02 })
  }

  jump() {
    const out = this.output(undefined, 0.7)
    if (out) this.noise(out, { filter: 'bandpass', from: 500, to: 1300, q: 1, time: 0.14, gain: 0.4 })
  }

  land() {
    const out = this.output(undefined, 0.45)
    if (!out) return
    this.tone(out, { from: 120, to: 50, time: 0.12, gain: 0.6 })
    this.noise(out, { filter: 'lowpass', from: 600, time: 0.1, gain: 0.5 })
  }

  /** Something new in your hands. */
  draw(blade = false) {
    const out = this.output(undefined, 0.35)
    if (!out) return
    if (blade) {
      this.noise(out, { filter: 'bandpass', from: 3600, to: 6500, q: 7, time: 0.22, gain: 0.7 })
      this.tone(out, { type: 'triangle', from: 2300, to: 2700, time: 0.3, gain: 0.12, delay: 0.05 })
      return
    }
    this.noise(out, { filter: 'bandpass', from: 2200, q: 6, time: 0.04, gain: 0.6 })
    this.tone(out, { type: 'triangle', from: 300, to: 900, time: 0.22, gain: 0.2, delay: 0.05 })
  }

  pickup(gun: boolean) {
    const out = this.output(undefined, 0.5)
    if (!out) return
    this.noise(out, { filter: 'bandpass', from: gun ? 1500 : 900, q: 4, time: 0.07, gain: 0.8 })
    this.tone(out, { type: 'triangle', from: gun ? 520 : 700, to: gun ? 1040 : 1050, time: 0.16, gain: 0.3, delay: 0.04 })
  }

  /** The old magazine comes out, a new one goes in, and the gun is cocked. */
  reload(time: number) {
    const out = this.output(undefined, 0.75)
    if (!out) return
    if (!this.reloads.has(time)) this.reloads.set(time, this.toBuffer((rate) => reloading(time, rate)))
    this.sample(out, this.reloads.get(time)!)
  }

  parachute(at?: Point) {
    const out = this.output(at, 1)
    if (!out) return
    this.noise(out, { filter: 'lowpass', from: 2600, to: 300, time: 0.5, gain: 0.9 })
    this.tone(out, { from: 120, to: 45, time: 0.3, gain: 0.6 })
  }

  /** Air rushing past, from 0 to 1. Call every frame. */
  wind(strength: number) {
    const { context } = this
    if (!context || (strength === 0 && !this.rush)) return
    if (!this.rush) {
      const source = context.createBufferSource()
      source.buffer = this.noiseBuffer
      source.loop = true
      const filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = 520
      filter.Q.value = 0.6
      this.rush = context.createGain()
      this.rush.gain.value = 0
      source.connect(filter).connect(this.rush).connect(this.master)
      source.start()
    }
    this.rush.gain.setTargetAtTime(strength * 0.5, context.currentTime, 0.15)
  }

  /** Getting on a zipline, or off it. */
  zip(on: boolean) {
    const out = this.output(undefined, 1)
    if (!out) return
    this.noise(out, { filter: 'bandpass', from: on ? 900 : 2600, to: on ? 3600 : 700, q: 3, time: on ? 0.5 : 0.22, gain: 0.45 })
  }

  wallRaise(at: Point) {
    const out = this.output(at, 3.5)
    if (!out) return
    this.noise(out, { filter: 'bandpass', from: 700, to: 4200, q: 1.2, time: 0.32, gain: 0.7 })
    for (let i = 0; i < 4; i++) this.tone(out, { from: 1300 + i * 420, time: 0.18, gain: 0.07, delay: 0.08 + i * 0.045 })
    this.tone(out, { from: 90, to: 60, time: 0.2, gain: 0.5, delay: 0.25 })
  }

  wallCrack(at: Point) {
    const out = this.output(at, 0.6)
    if (!out) return
    this.noise(out, { filter: 'highpass', from: 3400, time: 0.06, gain: 0.4 })
    this.tone(out, { type: 'triangle', from: 2100 + Math.random() * 900, to: 1500, time: 0.08, gain: 0.14 })
  }

  wallShatter(at: Point) {
    const out = this.output(at, 1)
    if (!out) return
    this.noise(out, { filter: 'highpass', from: 1800, time: 0.5, gain: 0.7 })
    for (let i = 0; i < 9; i++) {
      this.tone(out, { type: 'triangle', from: 1400 + Math.random() * 3200, time: 0.16, gain: 0.1, delay: Math.random() * 0.35 })
    }
  }

  /** A jump pad throws you up. */
  launch() {
    const out = this.output(undefined, 1)
    if (!out) return
    this.tone(out, { type: 'triangle', from: 170, to: 1050, time: 0.38, gain: 0.35 })
    this.noise(out, { filter: 'bandpass', from: 500, to: 3200, q: 1.5, time: 0.55, gain: 0.5 })
  }

  explosion(at: Point) {
    const out = this.output(at, 4, true)
    if (!out) return
    this.tone(out, { from: 130, to: 28, time: 0.9, gain: 1.1 })
    this.noise(out, { filter: 'lowpass', from: 3800, to: 160, time: 1.1, gain: 1.2 })
    this.noise(out, { filter: 'highpass', from: 2200, time: 0.09, gain: 0.7 })
    for (let i = 0; i < 5; i++) this.noise(out, { filter: 'bandpass', from: 700 + Math.random() * 1800, q: 5, time: 0.07, gain: 0.35, delay: 0.25 + Math.random() * 0.7 })
  }

  /** An agent uses their power. */
  power(kind: PowerId, at?: Point) {
    if (kind === 'shockwave') {
      const out = this.output(at, 2.5, true)
      if (!out) return
      this.tone(out, { from: 210, to: 34, time: 0.6, gain: 1 })
      this.noise(out, { filter: 'bandpass', from: 2600, to: 220, q: 0.8, time: 0.55, gain: 0.9 })
      return
    }
    const out = this.output(at, 1.4)
    if (!out) return
    const rush = kind === 'dash' || kind === 'leap' || kind === 'sprint'
    if (rush) {
      this.noise(out, { filter: 'bandpass', from: 700, to: 3800, q: 1.2, time: 0.3, gain: 0.8 })
      this.tone(out, { type: 'triangle', from: 260, to: 880, time: 0.2, gain: 0.25 })
    } else if (kind === 'cloak') {
      this.tone(out, { type: 'sine', from: 1200, to: 180, time: 0.6, gain: 0.35 })
      this.noise(out, { filter: 'highpass', from: 4200, time: 0.5, gain: 0.2 })
    } else {
      const pitches = kind === 'reveal' ? [1320, 990, 1320] : kind === 'repair' ? [523, 659, 988] : [330, 495, 660]
      pitches.forEach((from, i) => this.tone(out, { type: 'triangle', from, time: 0.3, gain: 0.3, delay: i * 0.08 }))
    }
  }

  /** A crate has left the plane. */
  supply() {
    this.notes([392, 523, 392, 523, 784], 0.12, 0.22, 'triangle')
  }

  crateOpens(at: Point) {
    const out = this.output(at, 2)
    if (!out) return
    this.tone(out, { from: 110, to: 45, time: 0.25, gain: 0.9 })
    this.noise(out, { filter: 'bandpass', from: 1500, to: 500, q: 1, time: 0.3, gain: 0.7 })
  }

  /** Somebody in your team points something out. */
  mark(enemy: boolean) {
    this.notes(enemy ? [988, 740] : [740, 988], 0.07, 0.12, 'triangle')
  }

  /** Several kills in a row: higher every time. */
  streak(kills: number) {
    const step = 2 ** ((Math.min(kills, 6) - 2) / 6)
    this.notes([784, 988, 1175, 1568].map((pitch) => pitch * step), 0.06, 0.35, 'triangle')
  }

  hitMarker(head: boolean) {
    const out = this.output(undefined, 1)
    if (!out) return
    this.tone(out, { type: 'triangle', from: head ? 2100 : 1500, to: head ? 2000 : 1300, time: 0.06, gain: 0.35 })
    if (head) this.tone(out, { type: 'triangle', from: 3150, time: 0.14, gain: 0.25, delay: 0.03 })
  }

  kill() {
    this.notes([659, 988, 1319], 0.07, 0.25, 'triangle')
  }

  hurt() {
    const out = this.output(undefined, 1)
    if (!out) return
    this.tone(out, { from: 190, to: 60, time: 0.16, gain: 0.7 })
    this.noise(out, { filter: 'lowpass', from: 900, time: 0.1, gain: 0.6 })
  }

  death(at?: Point) {
    const out = this.output(at, 3, true)
    if (!out) return
    this.tone(out, { type: 'sawtooth', from: 420, to: 40, time: 0.7, gain: 0.25 })
    this.noise(out, { filter: 'bandpass', from: 3500, to: 300, q: 1, time: 0.6, gain: 0.6 })
  }

  /** Something needs attention: the zone is about to move, or you are outside it. */
  zoneWarning() {
    this.notes([587, 440, 587, 440], 0.16, 0.18, 'square')
  }

  zoneTick() {
    const out = this.output(undefined, 1)
    if (out) this.tone(out, { type: 'sawtooth', from: 95, to: 80, time: 0.35, gain: 0.22 })
  }

  countdown(go: boolean) {
    this.notes(go ? [880, 1175] : [587], 0.05, go ? 0.5 : 0.18, 'triangle')
  }

  matchFound() {
    this.notes([523, 659, 784, 1047], 0.09, 0.3, 'triangle')
  }

  roundEnd(won: boolean) {
    this.notes(won ? [523, 659, 784, 1047] : [494, 440, 370, 330], won ? 0.11 : 0.18, 0.4, 'triangle')
  }

  click() {
    this.notes([1050], 0, 0.05, 'triangle')
  }

  private notes(pitches: number[], gap: number, time: number, type: OscillatorType) {
    const out = this.output(undefined, 0.6)
    if (out) pitches.forEach((from, i) => this.tone(out, { type, from, time, gain: 0.35, delay: i * gap }))
  }

  /** Where to send a new sound, or null if it can't be heard. */
  private output(at: Point | undefined, gain: number, echo = false): AudioNode | null {
    const { context } = this
    if (!context || context.state !== 'running' || this.volume === 0) return null
    const cheap = settings.get().graphics === 'low'
    const distance = at ? Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z) : 0
    // Quiet sounds, such as footsteps, don't carry as far
    if (distance > Math.min(HEARING, 30 + gain * 110)) return null
    if (this.voices > (cheap ? FEW_VOICES : MAX_VOICES) && distance > (cheap ? 12 : 25)) return null
    const out = context.createGain()
    out.gain.value = gain
    let end: AudioNode = out
    if (at) {
      const panner = context.createPanner()
      panner.panningModel = cheap ? 'equalpower' : 'HRTF'
      panner.distanceModel = 'inverse'
      panner.refDistance = 5
      panner.rolloffFactor = 1.1
      panner.positionX.value = at.x
      panner.positionY.value = at.y
      panner.positionZ.value = at.z
      if (!cheap) {
        // Air swallows high notes over distance
        const air = context.createBiquadFilter()
        air.type = 'lowpass'
        air.frequency.value = 18000 * Math.exp(-distance / 38) + 500
        end = out.connect(air)
      }
      end = end.connect(panner)
    }
    end.connect(this.master)
    if (echo && !cheap) end.connect(this.echo)
    return out
  }

  private tone(out: AudioNode, { type = 'sine', from, to = from, time, gain, delay = 0 }: Tone) {
    const context = this.context!
    const start = context.currentTime + delay
    const oscillator = context.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + time)
    this.play(oscillator, oscillator, out, start, time, gain)
  }

  private noise(out: AudioNode, { filter = 'lowpass', from, to = from, q = 0.7, time, gain, delay = 0 }: Noise) {
    const context = this.context!
    const start = context.currentTime + delay
    const source = context.createBufferSource()
    source.buffer = this.noiseBuffer
    source.loop = true
    source.loopStart = Math.random()
    const shape = context.createBiquadFilter()
    shape.type = filter
    shape.Q.value = q
    shape.frequency.setValueAtTime(from, start)
    shape.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + time)
    this.play(source, source.connect(shape), out, start, time, gain)
  }

  private play(source: AudioScheduledSourceNode, end: AudioNode, out: AudioNode, start: number, time: number, gain: number) {
    const envelope = this.context!.createGain()
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(gain, start + 0.003)
    envelope.gain.exponentialRampToValueAtTime(0.0005, start + time)
    end.connect(envelope).connect(out)
    this.voices++
    source.onended = () => {
      this.voices--
      envelope.disconnect()
    }
    source.start(start)
    source.stop(start + time + 0.02)
  }

  /** Wind and distant surf. */
  private startAmbience() {
    const context = this.context!
    const layers = [
      { type: 'bandpass' as const, frequency: 320, sway: 170, rate: 0.07, gain: 0.05 },
      { type: 'lowpass' as const, frequency: 520, sway: 260, rate: 0.13, gain: 0.035 },
    ]
    for (const { type, frequency, sway, rate, gain } of layers) {
      const source = context.createBufferSource()
      source.buffer = this.noiseBuffer
      source.loop = true
      const filter = context.createBiquadFilter()
      filter.type = type
      filter.frequency.value = frequency
      const level = context.createGain()
      level.gain.value = gain
      const wave = context.createOscillator()
      wave.frequency.value = rate
      const toFrequency = context.createGain()
      toFrequency.gain.value = sway
      const toLevel = context.createGain()
      toLevel.gain.value = gain * 0.6
      wave.connect(toFrequency).connect(filter.frequency)
      wave.connect(toLevel).connect(level.gain)
      source.connect(filter).connect(level).connect(this.master)
      source.start()
      wave.start()
    }
  }
}

export const audio = new GameAudio()
