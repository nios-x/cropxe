// The words, drawn on a canvas over the picture. Times are in beats from the start of a shot.
import { B, CUTS } from './timeline.mjs'

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const out = (x) => 1 - (1 - clamp(x)) ** 4
const inOut = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const FONT = 'Dune Rise'
const [W, H] = [1920, 1080]
export const COLOR = { white: '#ffffff', sun: '#ffd23d', friend: '#38b6ff' }

let x
const width = (text, size, spacing) => { x.font = `${size}px '${FONT}'`; let sum = 0; for (const c of text) sum += x.measureText(c).width + spacing; return sum - spacing }

/** Letters that come in one after the other, and leave together. */
function line(text, { size, at: [cx, cy], align = 'center', color = COLOR.white, spacing = 0.06, t, from = 0, to = 99, stagger = 0.045, rise = 0.55, shade = 0.55 }) {
  const age = (t - from) * B, left = (to - t) * B
  if (age < 0 || left < 0) return
  // Never wider than the picture, with room at the sides, however far the letters drift apart
  if (align === 'center') size *= Math.min(1, (W * 0.84) / width(text, size, size * spacing * 1.12))
  const gap = size * spacing * (1 + 0.5 * (1 - out(age / 0.9)) + 0.04 * Math.min(age, 3))
  const wide = width(text, size, gap)
  let px = align === 'center' ? cx - wide / 2 : align === 'right' ? cx - wide : cx
  const away = inOut(left / 0.14)
  x.textAlign = 'left'
  x.textBaseline = 'alphabetic'
  x.font = `${size}px '${FONT}'`
  x.fillStyle = color
  for (const [i, c] of [...text].entries()) {
    const k = out((age - i * stagger) / 0.32)
    if (k > 0 && c !== ' ') {
      x.save()
      x.globalAlpha = clamp(k * 1.4) * away
      x.shadowColor = `rgba(6,14,28,${shade})`
      x.shadowBlur = size * 0.32
      x.shadowOffsetY = size * 0.03
      x.translate(px, cy + (1 - k) * size * rise)
      x.fillText(c, 0, 0)
      x.shadowBlur = 0
      x.shadowOffsetY = 0
      x.fillText(c, 0, 0)
      x.restore()
    }
    px += x.measureText(c).width + gap
  }
  return { wide, k: out(age / 0.4), away }
}

/** What you are looking at: a bar in its colour, the name, and a few words. */
function tag(name, detail, color, t, { from = 0.25, to = 3.7, y = 800, size = 66, left = 96, align = 'left' } = {}) {
  const age = (t - from) * B
  if (age < 0 || t > to) return
  const away = inOut(((to - t) * B) / 0.14), k = out(age / 0.3), right = align === 'right'
  const px = right ? W - left : left
  // Shade behind the words, so that they read on sand and sky
  x.save()
  const shade = x.createRadialGradient(0, 0, 0, 0, 0, 1)
  shade.addColorStop(0, 'rgba(6,14,28,.62)')
  shade.addColorStop(0.55, 'rgba(6,14,28,.3)')
  shade.addColorStop(1, 'rgba(6,14,28,0)')
  x.globalAlpha = k * away
  x.translate(right ? px - 280 : px + 280, y - 4)
  x.scale(720, 190)
  x.fillStyle = shade
  x.fillRect(-1, -1, 2, 2)
  x.restore()
  x.save()
  x.globalAlpha = away
  x.fillStyle = color
  x.shadowColor = 'rgba(6,14,28,.4)'
  x.shadowBlur = 14
  x.fillRect(right ? px - 9 : px, y - size * 0.78 + (1 - k) * size, 9, (size * 0.84 + (detail ? 46 : 0)) * k)
  x.restore()
  const tx = right ? px - 34 : px + 34
  line(name, { size, at: [tx, y], align, t, from: from + 0.1, to, spacing: 0.04, stagger: 0.018 })
  if (detail) line(detail, { size: 30, at: [tx, y + 47], align, color: '#eef5ff', t, from: from + 0.45, to, spacing: 0.12, stagger: 0.01, shade: 0.9 })
}

const AGENTS = [['ig_sxoo', 'bulwark', '#cfe6f7'], ['kido', 'demolition', '#f2b134'], ['atomic', 'shadow', '#b7a0ff'], ['aksh', 'runner', '#ff7d66'], ['lynx', 'duellist', '#ff6f9f'], ['monkey', 'scout', '#a8dd8b'], ['abhi', 'hacker', '#3fd0e0'], ['xalxo', 'tracker', '#f0b768']]
const big = (text, t, options = {}) => line(text, { size: 132, at: [W / 2, 590], t, from: 0, ...options })
const say = (text, t, options = {}) => line(text, { size: 82, at: [W / 2, 930], t, from: 0.6, spacing: 0.1, ...options })

const DRAW = {
  ocean: (t) => say('one island', t, { from: 2, to: 7.2, stagger: 0.07, at: [W / 2, 420], size: 96 }),
  skydive: (t) => say('twenty drop in', t, { from: 2.6, to: 7.4, stagger: 0.05 }),
  stare: (t) => say('one walks out', t, { from: 1, to: 3.8, stagger: 0.05, size: 78 }),
  title: (t) => line('a free shooter in your browser', { size: 40, at: [W / 2, 985], t, from: 1, spacing: 0.16, stagger: 0.012, shade: 0.9 }),
  repeater: (t) => { big('six guns', t, { from: 0, to: 1.8, stagger: 0.03 }); tag('solar repeater', 'hold the trigger', '#ffb020', t, { from: 2.1, to: 7.7 }) },
  rail: (t) => tag('phantom rail', 'one shot', '#c9d4ff', t, { from: 0.25, to: 7.6 }),
  scatter: (t) => tag('ember scatter', 'up close', '#ff5a6e', t),
  bubble: (t) => tag('bubble blaster', 'it bursts', '#ff9a4a', t, { y: 950 }),
  arc: (t) => tag('arc lance', 'hold it on them', '#6fbaff', t, { y: 950, align: 'right' }),
  tide: (t) => tag('tide burst', 'three at a time', '#1fe3e0', t, { y: 950 }),
  gloo: (t) => tag('gloo wall', 'cover, anywhere', '#8fdcff', t, { y: 950, align: 'right' }),
  agents(t) {
    const i = Math.min(7, Math.floor(t + 1e-6)), [name, role, color] = AGENTS[i], u = t - i
    // On the empty side of the picture
    const side = i % 2 ? { align: 'left', px: 1010 } : { align: 'left', px: 150 }
    // Shade behind the name, as with the guns
    const shade = x.createRadialGradient(0, 0, 0, 0, 0, 1)
    shade.addColorStop(0, 'rgba(6,14,28,.6)')
    shade.addColorStop(1, 'rgba(6,14,28,0)')
    x.save()
    x.translate(side.px + 330, 565)
    x.scale(620, 230)
    x.fillStyle = shade
    x.fillRect(-1, -1, 2, 2)
    x.restore()
    line(name, { size: 118, at: [side.px, 560], align: 'left', t: u, from: -0.3, spacing: 0.03, stagger: 0.012, rise: 0.3 })
    line(role, { size: 50, at: [side.px + 6, 630], align: 'left', color, t: u, from: -0.35, spacing: 0.14, stagger: 0.008, shade: 0.8 })
  },
  duel: (t) => big('1v1', t, { from: -0.2, size: 250, at: [W / 2, 420], stagger: 0.02 }),
  pairs: (t) => big('2v2', t, { from: -0.2, size: 250, at: [W / 2, 420], stagger: 0.02 }),
  squad: (t) => big('4v4', t, { from: -0.2, size: 250, at: [W / 2, 420], stagger: 0.02 }),
  twenty: (t) => big('battleground', t, { from: -0.2, size: 170, at: [W / 2, 640], stagger: 0.012 }),
  zip: (t) => tag('ziplines', 'over all of it', '#ffd23d', t, { from: 0.5, to: 7.4, y: 950 }),
  knife: (t) => tag('knife', 'from behind', '#5fe0ff', t, { from: 0.1 }),
  zone: (t) => say('keep moving', t, { from: 0.4, to: 3.8, stagger: 0.03, at: [W / 2, 300], size: 96 }),
  final: (t) => say('be the last one standing', t, { from: 1.9, to: 6.7, stagger: 0.03 }),
  end(t) {
    const mark = line('CRoPXe', { size: 262, at: [W / 2, 400], color: COLOR.sun, t, from: -0.25, spacing: 0.05, stagger: 0.03, shade: 0.35 })
    if (mark) {
      line('free. in your browser.', { size: 58, at: [W / 2, 520], t, from: 2, spacing: 0.12, stagger: 0.018, shade: 0.9 })
      const k = out(((t - 4) * B) / 0.45)
      if (k > 0) {
        // Something to press
        const text = 'cropxe.rwaft.live', size = 46, wide = width(text, size, size * 0.08) + 110, high = 92, y = 575
        x.save()
        x.globalAlpha = clamp(k * 1.5)
        x.fillStyle = COLOR.sun
        x.shadowColor = 'rgba(6,14,28,.35)'
        x.shadowBlur = 30
        x.beginPath()
        x.roundRect(W / 2 - (wide / 2) * k, y, wide * k, high, 14)
        x.fill()
        x.restore()
        line(text, { size, at: [W / 2, y + 62], color: '#0b1526', t, from: 4.3, spacing: 0.08, stagger: 0.012, shade: 0 })
      }
      const fade = inOut(((t - 7) * B) / 0.6)
      x.save()
      x.globalAlpha = fade
      x.font = "500 19px 'Segoe UI', sans-serif"
      x.textAlign = 'center'
      x.fillStyle = 'rgba(255,255,255,.92)'
      x.shadowColor = 'rgba(6,14,28,.9)'
      x.shadowBlur = 8
      for (let i = 0; i < 2; i++) {
        x.fillText('Made by soumya_7708. All footage is from the game.', W / 2, 1018)
        x.fillText('Models: Battle Guy map by amogusstrikesback2 (CC BY-NC-SA) · Astro Guns by elite large cameraman, Space Gun by nomercy.rms, SCI-FI GUN by NEYCER (CC BY) · Font: Dune Rise (OFL)', W / 2, 1046)
      }
      x.restore()
    }
  },
}

export function draw(context, time) {
  x = context
  x.clearRect(0, 0, W, H)
  const cut = CUTS.findLast(({ start }) => time >= start - 1e-6)
  DRAW[cut.name]?.((time - cut.start) / B, cut)
}
