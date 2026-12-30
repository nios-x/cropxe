// The words on the upright films, larger and heavier than the trailer's: people see these on a phone.
import { B } from '../edit/timeline.mjs'

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const out = (x) => 1 - (1 - clamp(x)) ** 4
export const [W, H] = [1080, 1920]
const FONT = 'Dune Rise'

/** One centred line. The font is thin, so it gets an outline in its own colour. */
export function line(x, text, { y, size, color = '#ffffff', age = 9, left = 9, widest = 0.88, stagger = 0.018, spacing = 0.04, shade = 0.6 }) {
  if (age < 0 || left < 0) return
  const measure = () => { x.font = `${size}px '${FONT}'`; return [...text].reduce((sum, c) => sum + x.measureText(c).width + size * spacing, -size * spacing) }
  size *= Math.min(1, (W * widest) / measure())
  let px = (W - measure()) / 2
  const away = clamp(left / 0.1)
  x.textAlign = 'left'
  x.textBaseline = 'alphabetic'
  x.fillStyle = x.strokeStyle = color
  x.lineWidth = size * 0.045
  x.lineJoin = 'round'
  for (const [i, c] of [...text].entries()) {
    const k = out((age - i * stagger) / 0.26)
    if (k > 0 && c !== ' ') {
      x.save()
      x.globalAlpha = clamp(k * 1.5) * away
      x.shadowColor = `rgba(6,14,28,${shade})`
      x.shadowBlur = size * 0.3
      x.shadowOffsetY = size * 0.03
      x.translate(px, y + (1 - k) * size * 0.45)
      x.strokeText(c, 0, 0)
      x.shadowColor = 'transparent'
      x.fillText(c, 0, 0)
      x.restore()
    }
    px += x.measureText(c).width + size * spacing
  }
}

export function button(x, y, k = 1, text = 'cropxe.rwaft.live') {
  if (k <= 0) return
  const [wide, high] = [800, 124]
  x.save()
  x.globalAlpha = clamp(k * 1.5)
  x.fillStyle = '#ffd23d'
  x.shadowColor = 'rgba(6,14,28,.4)'
  x.shadowBlur = 36
  x.beginPath()
  x.roundRect((W - wide * k) / 2, y, wide * k, high, 18)
  x.fill()
  x.restore()
  line(x, text, { y: y + 82, size: 58, color: '#0b1526', shade: 0, widest: 0.66, age: (k - 0.6) })
}

export const CREDITS = ['Models: Battle Guy map by amogusstrikesback2 (CC BY-NC-SA)', 'Astro Guns by elite large cameraman, Space Gun by nomercy.rms, SCI-FI GUN by NEYCER (CC BY)']
export function credits(x, y, k = 1) {
  x.save()
  x.globalAlpha = clamp(k) * 0.9
  x.font = "600 20px 'Segoe UI', sans-serif"
  x.textAlign = 'center'
  x.fillStyle = '#fff'
  x.shadowColor = 'rgba(6,14,28,.95)'
  x.shadowBlur = 8
  CREDITS.forEach((text, i) => { x.fillText(text, W / 2, y + i * 28); x.fillText(text, W / 2, y + i * 28) })
  x.restore()
}

/** The words of a cut, `t` in beats from its start. */
export function draw(x, words, t) {
  x.clearRect(0, 0, W, H)
  const shown = words.filter(([, , , from, to]) => t >= from && t < to)
  if (shown.length) {
    // Shade behind them, so that they read on bright sky
    const shade = x.createLinearGradient(0, 0, 0, 1000)
    for (const [at, dark] of [[0, 0.5], [0.45, 0.32], [1, 0]]) shade.addColorStop(at, `rgba(8,26,64,${dark})`)
    x.fillStyle = shade
    x.fillRect(0, 0, W, 1000)
  }
  for (const [text, y, size, from, to, color, ahead = 0] of shown) {
    const [age, left] = [(t - from + ahead) * B, (to - t) * B]
    if (text === 'button') button(x, y, out(age / 0.4))
    else if (text === 'credits') credits(x, y, age / 0.4)
    else line(x, text, { y, size, color, age, left })
  }
}
