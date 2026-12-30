import { TICK } from './constants.ts'
import { BUTTON } from './player.ts'
import { KNIFE, MELEE, WEAPONS } from './weapons.ts'

const DRAW_TIME = 0.5
const KNIFE_DRAW_TIME = 0.32
const DRAWN_ENOUGH = 0.8
const BURST_INTERVAL = 0.055

/** With a knife, the button that aims a gun stabs. */
export const isStab = (buttons: number) => (buttons & BUTTON.fire) === 0

/** Decides when a held gun fires. Runs identically on the server and in the client. */
export class WeaponControl {
  weapon = 0
  /** 0 when the gun has just been picked, 1 when fully drawn. */
  drawn = 0
  /** 0 at the hip, 1 fully aimed. */
  ads = 0
  /** Shots left in every gun. */
  readonly ammo = WEAPONS.map(({ magazine }) => magazine)
  /** Seconds until the gun is loaded again, or 0. */
  reloading = 0
  private cooldown = 0
  private burst = 0
  private wasFiring = false
  /** Reload was pressed while the gun was still busy. */
  private wantsReload = false

  /** Advances one tick and returns whether a shot leaves the gun in it. */
  step(buttons: number, weapon: number): boolean {
    if (weapon !== this.weapon) {
      this.weapon = weapon
      this.drawn = 0
      this.burst = 0
      this.cooldown = 0
      this.reloading = 0
      this.wantsReload = false
    }
    if (weapon === MELEE) return this.swing(buttons)
    const { automatic, cooldown, fire, magazine, reload } = WEAPONS[weapon]
    this.drawn = Math.min(1, this.drawn + TICK / DRAW_TIME)
    const ready = this.drawn >= DRAWN_ENOUGH
    const aiming = (buttons & BUTTON.aim) !== 0 && ready && this.reloading === 0
    this.ads += (Number(aiming) - this.ads) * (1 - Math.exp(-16 * TICK))
    if (this.ads < 0.001) this.ads = 0
    this.cooldown = Math.max(this.cooldown - TICK, -TICK)

    const firing = (buttons & BUTTON.fire) !== 0
    const pulled = firing && !this.wasFiring
    this.wasFiring = firing

    if (buttons & BUTTON.reload && this.reloading === 0 && this.ammo[weapon] < magazine) this.wantsReload = true
    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - TICK)
      if (this.reloading === 0) this.ammo[weapon] = magazine
      return false
    }
    if (this.cooldown > 0) return false
    const empty = this.ammo[weapon] === 0
    if (ready && (empty || (this.wantsReload && this.burst === 0))) {
      this.reloading = reload
      this.wantsReload = false
      this.burst = 0
      return false
    }

    if (this.burst > 0) {
      this.burst--
      this.ammo[weapon]--
      this.cooldown += this.burst > 0 ? BURST_INTERVAL : cooldown
      return true
    }
    if (!ready || !(pulled || (firing && automatic))) return false
    this.burst = (fire.kind === 'bolt' ? fire.burst : 1) - 1
    this.cooldown += this.burst > 0 ? BURST_INTERVAL : cooldown
    this.ammo[weapon]--
    return true
  }

  private swing(buttons: number) {
    this.ads = 0
    this.drawn = Math.min(1, this.drawn + TICK / KNIFE_DRAW_TIME)
    this.cooldown = Math.max(0, this.cooldown - TICK)
    this.wasFiring = (buttons & BUTTON.fire) !== 0
    if (!(buttons & (BUTTON.fire | BUTTON.aim)) || this.cooldown > 0 || this.drawn < DRAWN_ENOUGH) return false
    if (KNIFE.fire.kind === 'melee') this.cooldown = isStab(buttons) ? KNIFE.fire.stab.cooldown : KNIFE.cooldown
    return true
  }
}
