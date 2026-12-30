/*
 * Sculpts the characters and writes public/agents.glb (for a distance and for phones)
 * and public/agents-near.glb (three times as fine).
 *   node tools/agents.mjs            all of them
 *   node tools/agents.mjs kite out.glb   just some, to another file
 * Every body part is modelled around the joint it turns on, facing -Z, with +X to the right.
 */
import { writeFileSync } from 'node:fs'
import { ball, blend, box, carve, clamp, creases, grow, join, limb, mesh, mirror, mix, move, noise, only, patch, smooth, strand, toGlb, turn, where } from './sculpt.mjs'

const EYE = [0.033, -0.001, -0.077]
const { abs, sin, cos, atan2, hypot, max, min, PI } = Math
const BLACK = '#17191f'
const RUBBER = '#22252c'
const TWIST = -0.35 // left shoulder forward, to hold a gun

// ---------------------------------------------------------------- bodies

const bodyOf = (woman) => {
  const s = woman ? { shoulder: 0.172, chest: 0.142, waist: 0.112, hip: 0.166, arm: 0.88, leg: 1.1 } : { shoulder: 0.228, chest: 0.182, waist: 0.152, hip: 0.165, arm: 1.1, leg: 1.14 }
  const upper = blend(0.05,
    ball(0, 0.45, 0.005, s.chest, 0.2, woman ? 0.108 : 0.125),
    ball(0, 0.2, 0, s.waist, 0.17, woman ? 0.086 : 0.1),
    mirror(limb([0, 0.62, 0.02], [s.shoulder * 0.86, 0.63, 0.01], 0.056, 0.046)),
    mirror(limb([0.02, 0.73, 0.035], [s.shoulder * 0.7, 0.655, 0.025], 0.04, 0.038)),
    mirror(ball(s.shoulder * 0.98, 0.632, 0, 0.058 * s.arm)),
  )
  const front = woman
    ? mirror(ball(0.06, 0.475, -0.075, 0.056, 0.06, 0.05))
    : mirror(ball(0.075, 0.515, -0.075, 0.085, 0.06, 0.05))
  const hips = blend(0.06, ball(0, 0.03, 0.005, s.hip, 0.125, 0.115), mirror(ball(0.07, -0.015, 0.035, 0.075, 0.09, 0.07)))
  const straight = blend(0.05, blend(0.045, upper, front), hips)
  // The chest is turned, the hips are not
  const torso = (x, y, z) => {
    const a = TWIST * smooth(0.08, 0.42, y)
    return straight(x * cos(a) - z * sin(a), y, x * sin(a) + z * cos(a))
  }
  return { ...s, torso, woman }
}
/** Undoes the twist of the chest, so that details can be placed as if it faced forward. */
const onChest = (g) => (x, y, z) => {
  const a = TWIST * smooth(0.08, 0.42, y)
  return g(x * cos(a) - z * sin(a), y, x * sin(a) + z * cos(a))
}
const chestBox = (...args) => onChest(box(...args))

const lerp3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
/** Shoulder, elbow and hand of both arms, relative to the middle of the shoulders. */
const armsOf = ({ shoulder }) => {
  const at = (side) => [side * shoulder * cos(TWIST), -0.01, -side * shoulder * sin(TWIST)]
  return {
    right: { shoulder: at(1), elbow: [0.315, -0.265, -0.06], hand: [0.155, -0.185, -0.31] },
    left: { shoulder: at(-1), elbow: [-0.165, -0.265, -0.33], hand: [0.06, -0.15, -0.525] },
  }
}

// ---------------------------------------------------------------- heads

const headOf = ({ woman, jaw = 1, nose = 1 }) => {
  const w = woman ? 0.93 : 1
  const j = woman ? 0.72 * jaw : jaw
  const solid = blend(0.03,
    ball(0, 0.045, 0.028, 0.102 * w, 0.112, 0.122),
    ball(0, woman ? -0.042 : -0.036, -0.018, (woman ? 0.08 : 0.078) * w, woman ? 0.09 : 0.094, 0.086),
    mirror(limb([(woman ? 0.05 : 0.055) * w, woman ? -0.066 : -0.07, 0.008], [(woman ? 0.016 : 0.0175) * j, woman ? -0.111 : -0.1185, -0.069], (woman ? 0.028 : 0.0225) * j, woman ? 0.0164 : 0.0165)),
    ball(0, woman ? -0.114 : -0.12, woman ? -0.073 : -0.0765, 0.022 * j, woman ? 0.015 : 0.0145, woman ? 0.018 : 0.0165),
  )
  const face = blend(woman ? 0.03 : 0.026,
    solid,
    mirror(woman ? ball(0.047 * w, -0.027, -0.064, 0.021, 0.017, 0.02) : ball(0.05 * w, -0.027, -0.0625, 0.022, 0.0165, 0.0215)),
    limb([0, 0.03, -0.092], [0, 0.03, -0.09], 0.02, 0.02),
    mirror(limb([0.012, 0.027, -0.098], [0.054 * w, 0.027, -0.077], woman ? 0.004 : 0.0065, woman ? 0.004 : 0.005)),
  )
  const nosed = blend(0.012,
    face,
    limb([0, 0.012, woman ? -0.098 : -0.102], [0, woman ? -0.033 : -0.037, (woman ? -0.1135 : -0.1195) * nose], woman ? 0.0056 : 0.0064, woman ? 0.0068 : 0.0082),
    mirror(ball(woman ? 0.0078 : 0.0098, woman ? -0.0365 : -0.0405, woman ? -0.105 : -0.1055, woman ? 0.0058 : 0.0068, woman ? 0.0055 : 0.0058, 0.0095)),
  )
  // Sockets, with lids over the eyeballs and an almond-shaped opening between them
  const socketed = carve(nosed, mirror(ball(0.034, -0.001, -0.112, woman ? 0.022 : 0.0235, woman ? 0.0125 : 0.0138, woman ? 0.0145 : 0.0155)), 0.016)
  const [ex, ey, ez] = EYE
  const opening = turn(ball(ex, ey - 0.001, ez - 0.02, woman ? 0.0192 : 0.0204, woman ? 0.0092 : 0.0098, 0.03), [0, 0, woman ? 0.17 : 0.12], [ex, ey, ez])
  const eyed = carve(blend(0.007, socketed, mirror(ball(ex, ey, ez, 0.0225))), mirror(opening), 0.0018)
  // Lips with a bow in the middle and corners that turn up a little
  const [full, my, bow] = woman ? [1, 0.005, 0.0045] : [0.74, 0.003, 0.002]
  const lips = move(mirror(blend(0.004,
    limb([bow, -0.0738, -0.0995], [woman ? 0.0205 : 0.023, woman ? -0.0766 : -0.0748, -0.0945], 0.0036 * full, 0.0022 * full),
    limb([woman ? 0.0075 : 0.004, woman ? -0.0838 : -0.0826, -0.0982], [woman ? 0.0185 : 0.021, woman ? -0.0786 : -0.0765, -0.0945], 0.0056 * full, 0.0024 * full),
  )), 0, my, woman ? 0 : 0.0005)
  const mouth = move(mirror(limb([0, -0.0785, -0.1035], [woman ? 0.0235 : 0.0265, woman ? -0.0758 : -0.0735, woman ? -0.0975 : -0.0955], 0.0012, 0.0009)), 0, my, 0)
  const ears = mirror(blend(0.01, turn(ball(0.1 * w, -0.008, 0.022, 0.009, 0.03, 0.018), [0.15, 0.35, 0], [0.1 * w, -0.008, 0.022]), ball(0.096 * w, -0.034, 0.014, 0.007, 0.01, 0.009)))
  const neck = limb([0, -0.1, 0.03], [0, -0.3, 0.05], woman ? 0.043 : 0.055, woman ? 0.047 : 0.062)
  const skin = blend(0.02, carve(blend(0.004, eyed, lips), mouth, 0.0025), neck)
  return { skin, skull: solid, neck, ears, lips, opening, w }
}
const FINE = (x, y, z) => abs(x) < 0.066 && y > -0.108 && y < 0.034 && z < -0.045
const HEAD = [-0.2, -0.32, -0.22, 0.2, 0.26, 0.26]
const FACE = [-0.09, -0.12, -0.14, 0.09, 0.06, -0.03]
const darker = (hex, by) => '#' + [1, 3, 5].map((i) => Math.round(clamp((parseInt(hex.slice(i, i + 2), 16) / 255) * by) * 255).toString(16).padStart(2, '0')).join('')
const mixed = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), clamp(t))).toString(16).padStart(2, '0')).join('')

/** Skin, eyes, eyebrows and lips. */
const faceLayers = (h, { skin, eyes, brows, lips, woman, covered, stubble }) => {
  const warm = darker(skin, 0.82)
  const [ex, ey, ez] = EYE
  const paint = {
    f: h.skin, detail: 0.0016, ao: 0.36, bounds: HEAD, rough: 0.55,
    color: (x, y, z) => {
      const lash = covered === 'all' ? 1 : h.opening(abs(x), y, z)
      const wing = woman ? hypot(max(abs(x) - 0.056, 0.049 - abs(x), 0), y - ey - 0.0045 - (abs(x) - 0.049) * 0.75) : 1
      if (z < -0.045 && (lash < (y > ey ? (woman ? 0.0031 : 0.0027) : 0.0007) || wing < 0.0015)) return '#1a1114'
      const shade = woman && covered !== 'all' && y > ey ? smooth(0.011, 0.003, lash) * 0.3 : 0
      const cheek = Math.exp(-((abs(x) - 0.05) ** 2 + (y + 0.045) ** 2) / 0.0007) * (z < -0.03 ? 1 : 0)
      const lip = !covered && z < -0.08 ? smooth(0.0022, 0.0008, h.lips(x, y, z)) : 0
      const beard = !stubble ? 0 : smooth(0.012, -0.014, y + 0.052 - 0.05 * smooth(0.045, 0.085, abs(x))) * smooth(0.03, -0.005, z) * smooth(-0.15, -0.125, y) * (1 - 0.6 * smooth(0.016, 0.009, hypot(x * 0.55, (y + 0.091) * 1.05)))
      const base = mixed(mixed(skin, mixed(skin, '#d0453a', 0.3), cheek * 0.4 + shade), stubble ?? skin, beard * (0.2 + 0.06 * noise(x * 300, y * 300, z * 300)))
      return mixed(base, lips ?? mixed(skin, '#a03a3a', 0.26), lip)
    },
  }
  const layers = [{ ...paint, cell: 0.0072, keep: (...p) => !FINE(...p) }, { ...paint, cell: 0.0021, keep: FINE }, { f: h.ears, cell: 0.005, bounds: HEAD, color: warm, rough: 0.6 }]
  if (covered === 'all') return layers
  const browAt = (x, y) => {
    const t = clamp((abs(x) - 0.012) / 0.044)
    return woman
      ? abs(y - (0.0288 + 0.0052 * sin(t * 2.2))) - mix(0.0027, 0.0011, t)
      : abs(y - (0.0262 + 0.0046 * sin(t * 2.5))) - mix(0.0048, 0.0019, t * t)
  }
  layers.push(
    {
      f: mirror(ball(ex, ey, ez, 0.0206)), cell: 0.0015, bounds: FACE, rough: 0.12, soft: true,
      color: (x, y) => {
        const r = hypot(abs(x) - ex + 0.0008, y - ey - 0.0002)
        const spark = hypot(x - (x > 0 ? ex : -ex) + 0.0035, y - ey - 0.0038)
        const iris = woman ? 0.0114 : 0.0124
        if (spark < 0.0024) return '#ffffff'
        if (r < iris * 0.42) return '#08080b'
        if (r < iris) return r > iris * 0.86 ? darker(eyes, 0.35) : mixed(darker(eyes, 0.8), mixed(eyes, '#ffffff', 0.4), smooth(0.004, -0.008, y - ey))
        // The upper lid throws a shadow on the white
        return mixed('#efebe7', '#a99fa3', smooth(0.002, 0.009, y - ey))
      },
    },
    {
      f: patch(h.skin, 0.0028, where((x, y, z) => max(browAt(x, y), z + 0.05, 0.011 - abs(x), abs(x) - 0.057)), 0.002),
      cell: 0.0021, bounds: FACE, color: brows, rough: 0.9, soft: true,
    },
  )
  return layers
}

/** Hair close to the head: `line(x, y, z)` is negative where it grows. */
const scalp = (h, thickness, line, grain = 0.0022) =>
  patch(h.skull, (x, y, z) => thickness + grain * sin(atan2(x, z - 0.03) * 17 + noise(x * 25, y * 9, z * 25) * 2), where(line), 0.01)
/** Rounds off a path. */
const curve = (points) => {
  for (let i = 0; i < 2; i++) points = points.flatMap((p, k) => (k === 0 ? [p] : [lerp3(points[k - 1], p, 0.25), lerp3(points[k - 1], p, 0.75), ...(k === points.length - 1 ? [p] : [])]))
  return points
}
const locks = (list) => {
  const f = blend(0.016, ...list.map(([points, ra, rb]) => strand(curve(points), ra, rb, 0.02)))
  return grow(f, (x, y, z) => 0.0018 * sin(atan2(x, z - 0.03) * 24 + noise(x * 22, y * 8, z * 22) * 2.5))
}
/** A smooth head of hair with a hem at `length`, open around the face. */
const helmetOfHair = (h, { length, volume = 0.03, parting = 0.02, window = 0.064, point = 0.02 }) => {
  const mass = blend(0.05, grow(h.skull, volume), ball(0, -0.02, 0.035, 0.112, 0.14, 0.12), ball(0, length + 0.05, 0.05, 0.1, 0.08, 0.085))
  const face = ball(0, -0.06, -0.13, window, 0.135, 0.12)
  const swoop = where((x, y, z) => max(y - 0.075 + abs(x - parting) * 0.55, z + 0.04))
  const grain = (x, y, z) => 0.0028 * sin(atan2(x - parting, z - 0.03) * 19 + noise(x * 9, y * 2.5, z * 9) * 2)
  const cut = where((x, y, z) => length - y - point * abs(sin(atan2(x, z - 0.03) * 4.5)) + max(0, -z) * -0.35)
  return only(carve(carve(grow(mass, grain), face, 0.012), swoop, 0.014), cut, 0.008)
}
const hairLayer = (f, color, tips, cell = 0.0074) => ({
  f, cell, detail: 0.0022, bounds: [-0.22, -0.4, -0.22, 0.22, 0.3, 0.34], rough: 0.5,
  color: tips ? (x, y, z) => mixed(color, tips.color, smooth(tips.from, tips.to, y + noise(x * 60, y * 20, z * 60) * 0.012)) : color,
})

// ---------------------------------------------------------------- clothes

const hem = (y) => where((_x, py) => y - py) // everything above y
const below = (y) => where((_x, py) => py - y)
const band = (y, half) => where((_x, py) => abs(py - y) - half)

const cloth = (amount, size) => (x, y, z) => amount * creases(x, y, z, size)

/** Trousers, belt and whatever is worn on the hips. */
const waistLayers = (b, { pants, belt = BLACK, metal = '#8d949e', pouches = [] }) => [
  { f: only(grow(b.torso, (x, y, z) => 0.012 + 0.003 * creases(x, y, z, 0.05)), below(0.125)), cell: 0.013, color: pants, rough: 0.9 },
  { f: patch(b.torso, 0.023, band(0.125, 0.021), 0.006), cell: 0.009, color: belt, rough: 0.6 },
  { f: box(0, 0.125, -0.125, 0.026, 0.019, 0.02, 0.005), cell: 0.007, color: metal, rough: 0.35, metal: 0.4 },
  ...pouches.map(([angle, w = 0.04, color = belt]) => {
    const [px, pz] = [sin(angle) * 0.158, -cos(angle) * 0.125]
    const pouch = turn(join(box(px, 0.085, pz, w, 0.045, 0.026, 0.01), box(px, 0.118, pz - 0.002, w + 0.004, 0.014, 0.031, 0.007)), [0, -angle, 0], [px, 0.085, pz])
    return { f: pouch, cell: 0.0095, color, rough: 0.8 }
  }),
]

/**
 * A jacket that hangs open at the front. `open(y)` is half the width of the gap, `accent` colours
 * the edges.
 */
const jacketLayers = (b, { color, lining, accent, glow = 0, from, open, thickness = 0.026, collar = 0.05, yoke, puff = 0.003 }) => {
  const gap = onChest((x, y, z) => (z > -0.02 ? 0.1 : abs(x) - open(y)))
  const whole = only(grow(b.torso, (x, y, z) => thickness + puff * creases(x, y, z, 0.055) + 0.008 * smooth(from + 0.05, from, y)), hem(from))
  const neck = onChest((x, y, z) => hypot(x, (z - 0.03) * 0.92) - 0.074 - (y - 0.7) * 0.28)
  const upright = only(carve(grow(neck, 0.02), neck, 0.004), where((x, y, z) => max(0.665 - y, y - 0.7 - collar - z * 0.22, onChest((px, _y, pz) => (pz > 0 ? -1 : 0.034 - abs(px)))(x, y, z))), 0.006)
  const edge = (x, y, z) => max(-gap(x, y, z), 0)
  return [
    {
      f: carve(whole, gap, 0.008), cell: 0.0115, rough: 0.72,
      color: (x, y, z) => {
        return yoke && onChest((_px, qy, pz) => 0.565 + pz * 0.25 - qy)(x, y, z) < 0 ? yoke : lining && edge(x, y, z) > 0.02 ? lining : color
      },
    },
    ...(accent ? [{ f: patch(whole, 0.0035, where((x, y, z) => max(min(abs(gap(x, y, z) - 0.013) - 0.0055, max(abs(y - from - 0.018) - 0.0055, -gap(x, y, z))), 0.004 - gap(x, y, z))), 0.002), cell: 0.0072, color: accent, glow, rough: 0.5 }] : []),
    { f: upright, cell: 0.0068, color: yoke ?? color, rough: 0.72 },
  ]
}

const neckRing = (color, y0, y1, r = 0.062, grain = 0.002) => ({
  f: onChest((x, y, z) => max(hypot(x, z - 0.035) - r - (0.73 - y) * 0.35 - grain * sin(y * 170), y - y1, y0 - y) * 0.9),
  cell: 0.009, color, rough: 0.9,
})

/** Hand closed around something. `up` is the direction from the little finger to the index. */
const handAt = ([x, y, z], side, r) => blend(0.012,
  ball(x + side * 0.012, y, z + 0.004, 0.03 * r, 0.043 * r, 0.036 * r),
  ...[0, 1, 2, 3].map((i) => strand([
    [x + side * 0.026, y + 0.03 - i * 0.02, z - 0.018],
    [x + side * 0.012, y + 0.031 - i * 0.02, z - 0.045],
    [x - side * 0.018, y + 0.029 - i * 0.019, z - 0.043],
    [x - side * 0.028, y + 0.028 - i * 0.018, z - 0.02],
  ], 0.0115 * r, 0.0095 * r)),
  strand([[x + side * 0.006, y + 0.03, z + 0.02], [x - side * 0.022, y + 0.045, z - 0.002], [x - side * 0.026, y + 0.042, z - 0.026]], 0.0135 * r, 0.0105 * r),
)

/**
 * Both arms. `sleeve(t)` says how thick the sleeve is along the arm (0 shoulder, 1 elbow, 2
 * wrist), or null for bare skin.
 */
const armLayers = (b, { skin, sleeve, cuff, gloves, strap, extras = () => [] }, arms) => {
  const layers = []
  for (const [name, side] of [['right', 1], ['left', -1]]) {
    if (!arms[name]) continue
    const { shoulder, elbow, hand } = arms[name]
    const wrist = lerp3(elbow, hand, 0.84)
    const r = b.arm
    const bare = blend(0.02,
      limb(shoulder, elbow, 0.055 * r, 0.041 * r),
      ball(...lerp3(shoulder, elbow, 0.42), 0.054 * r, 0.06 * r, 0.054 * r),
      limb(elbow, wrist, 0.043 * r, 0.029 * r),
      ball(...lerp3(elbow, wrist, 0.28), 0.046 * r),
    )
    const along = (x, y, z) => {
      const part = (a, c) => {
        const d = c.map((v, i) => v - a[i])
        const t = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1)
        return [t, hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t)]
      }
      const [lower, toLower] = part(elbow, wrist)
      const [upper, toUpper] = part(shoulder, elbow)
      return toLower < toUpper ? 1 + lower : upper
    }
    layers.push({ f: bare, cell: 0.0105, color: skin, rough: 0.55 })
    for (const { from = 0, to = 2, thickness, color, rough = 0.8, fold = 0.004, glow } of sleeve) {
      layers.push({
        f: only(grow(bare, (x, y, z) => {
          const t = along(x, y, z)
          const bent = 0.6 + 1.2 * Math.exp(-((t - 1) ** 2) / 0.06)
          return (typeof thickness === 'function' ? thickness(t) : thickness) + fold * bent * creases(x, y, z, 0.035)
        }), where((x, y, z) => max(from - along(x, y, z), along(x, y, z) - to) * 0.28), 0.006),
        cell: 0.0105, color: typeof color === 'function' ? (x, y, z) => color(along(x, y, z), side, x, y, z) : color, rough, glow: glow ? (x, y, z) => glow(along(x, y, z), side) : 0,
      })
    }
    // Fingerless gloves
    const grip = handAt(hand, side, b.woman ? 0.94 : 1.08)
    layers.push({ f: grip, cell: 0.0068, color: skin, rough: 0.55, ao: 0.45 })
    if (gloves) layers.push(
      { f: patch(grip, 0.0032, where((x, y, z) => hand[2] - 0.036 - z), 0.002), cell: 0.0068, color: gloves, rough: 0.75 },
      { f: patch(grip, 0.0062, box(hand[0] + side * 0.05, hand[1] + 0.004, hand[2] - 0.006, 0.03, 0.03, 0.022, 0.008), 0.004), cell: 0.0062, color: strap ?? cuff ?? gloves, rough: 0.5 },
      { f: patch(bare, 0.0165, where((x, y, z) => (abs(along(x, y, z) - 1.8) - 0.07) * 0.28), 0.004), cell: 0.0075, color: strap ?? cuff ?? gloves, rough: 0.5 },
      { f: patch(bare, 0.012, where((x, y, z) => (1.56 - along(x, y, z)) * 0.28), 0.006), cell: 0.009, color: cuff ?? gloves, rough: 0.6 },
    )
    layers.push(...extras({ name, side, shoulder, elbow, wrist, hand, bare, along }))
  }
  return layers
}
const plateOnArm = ({ bare, along }, from, to, thickness, color, more = {}) => ({
  f: patch(bare, thickness, where((x, y, z) => max(from - along(x, y, z), along(x, y, z) - to) * 0.28), 0.01), cell: 0.0095, color, rough: 0.45, metal: 0.2, ...more,
})

/** One leg; `side` is 1 for the right one, so side * x points outwards. */
const thighLayers = (b, side, { pants, loose = 0.012, baggy = 0.012, pocket, strap, plate, plateColor = '#5a616c' }) => {
  const bare = blend(0.03, limb([0, 0.0, 0.004], [0, -0.5, -0.004], 0.092 * b.leg, 0.057 * b.leg), ball(side * 0.012, -0.17, -0.014, 0.088 * b.leg, 0.18, 0.086 * b.leg))
  const trousers = grow(bare, (x, y, z) => loose + baggy * smooth(-0.12, -0.42, y) + 0.007 * creases(x, y, z, 0.075) * (0.5 + smooth(-0.3, -0.48, y)))
  const layers = [{ f: trousers, cell: 0.0115, color: pants, rough: 0.9 }]
  if (pocket) layers.push({ f: join(patch(trousers, 0.016, box(side * 0.12, -0.25, 0.01, 0.09, 0.075, 0.055, 0.01)), patch(trousers, 0.021, box(side * 0.12, -0.19, 0.01, 0.09, 0.018, 0.059, 0.006))), cell: 0.0095, color: pocket, rough: 0.9 })
  if (strap) {
    layers.push({ f: patch(trousers, 0.008, where((x, y) => min(abs(y + 0.16 - side * x * 0.1), abs(y + 0.25)) - 0.013), 0.004), cell: 0.0085, color: strap, rough: 0.6 })
    layers.push({ f: join(patch(trousers, 0.024, box(side * 0.12, -0.2, -0.005, 0.07, 0.07, 0.034, 0.008)), box(side * 0.118, -0.13, 0.0, 0.014, 0.035, 0.018, 0.006)), cell: 0.0085, color: RUBBER, rough: 0.5 })
  }
  if (plate) layers.push({ f: patch(trousers, 0.018, box(side * 0.05, -0.19, -0.09, 0.075, 0.12, 0.075, 0.03), 0.012), cell: 0.0095, color: plateColor, rough: 0.45, metal: 0.25 })
  return layers
}
const shinLayers = (b, side, { pants, loose = 0.01, baggy = 0.014, sock, boots, sole = '#101216', top = -0.24, laces, knee, kneeColor = RUBBER, plate, plateColor, glow }) => {
  const bare = blend(0.03, limb([0, 0, -0.002], [0, -0.44, 0.012], 0.057 * b.leg, 0.037 * b.leg), ball(0, -0.13, 0.022, 0.056 * b.leg, 0.11, 0.056 * b.leg))
  const trousers = grow(bare, (x, y, z) => loose + baggy * smooth(top - 0.005, top + 0.075, y) + 0.008 * creases(x, y, z, 0.06))
  const foot = blend(0.035,
    limb([0, top, 0.01], [0, -0.46, 0.014], (sock ? 0.05 : 0.064) * b.leg, 0.05 * b.leg),
    limb([0, -0.49, 0.04], [side * 0.008, -0.503, -0.12], 0.054, 0.046),
    ball(side * 0.01, -0.502, -0.14, 0.056, 0.042, 0.066),
    ball(0, -0.48, 0.06, 0.05, 0.05, 0.04),
  )
  const ankle = sock ? -0.415 : top
  const boot = only(foot, where((_x, y, z) => max(-0.53 - y, y - ankle - (sock ? z * 0.5 : 0))), 0.008)
  const layers = [
    { f: only(trousers, hem(top - 0.03)), cell: 0.0115, color: pants, rough: 0.9 },
    { f: boot, cell: 0.0095, color: boots, rough: 0.6 },
    ...(sock ? [{ f: only(grow(foot, -0.005), where((_x, y) => max(y - top, -0.47 - y))), cell: 0.0105, color: sock, rough: 0.9 }] : []),
    { f: only(grow(blend(0.02, limb([0, -0.52, 0.05], [side * 0.01, -0.52, -0.135], 0.062, 0.066)), 0.002), where((_x, y, z) => max(-0.56 - y, y + 0.505 - 0.1 * max(0, z))), 0.006), cell: 0.009, color: sole, rough: 0.9 },
    { f: patch(sock ? join(foot, trousers) : foot, sock ? 0.004 : 0.008, where((_x, y) => abs(y - top + (sock ? 0.012 : 0.022)) - 0.016), 0.005), cell: 0.0085, color: laces ?? RUBBER, rough: 0.7, glow },
    { f: patch(foot, 0.005, box(0, sock ? -0.44 : -0.4, -0.09, 0.022, sock ? 0.05 : 0.11, 0.09, 0.006), 0.004), cell: 0.0075, color: laces ?? RUBBER, rough: 0.8 },
  ]
  if (knee) layers.push({ f: join(patch(trousers, 0.021, box(0, 0.005, -0.08, 0.052, 0.062, 0.07, 0.025), 0.012), patch(trousers, 0.01, band(0.0, 0.016), 0.004)), cell: 0.0095, color: kneeColor, rough: 0.55 })
  if (plate) layers.push({ f: patch(join(trousers, foot), 0.02, box(0, -0.22, -0.09, 0.05, 0.14, 0.09, 0.025), 0.012), cell: 0.0095, color: plateColor, rough: 0.45, metal: 0.25 })
  return layers
}

/** A cloak or the tails of a coat, hanging from the shoulders and swinging. */
const tails = ({ width, length, color, edge, split = 0, from = 0, flare = 0.12 }) => {
  const curve = (x, y) => 0.02 + 0.5 * x * x * 2 - 0.012 * sin(x * 38 + y * 5) * smooth(0, -length, y)
  const half = (y) => width + flare * smooth(0, -length, y)
  return [{
    f: (x, y, z) => max(abs(z - curve(x, y) + 0.05) - 0.013, abs(x) - half(y), y - from, -length - y + 0.03 * sin(x * 30), split ? split * smooth(-0.1, -length, y) - abs(x) : -1) * 0.8,
    thin: true, cell: 0.0095, bounds: [-0.4, -length - 0.1, -0.2, 0.4, 0.15, 0.4], rough: 0.85,
    color: (x, y) => (edge && (half(y) - abs(x) < 0.016 || y + length < 0.022) ? edge : color),
  }]
}

const hoodUp = (h, { color, inside, peak = 0.012 }) => {
  const outer = grow(blend(0.06, h.skull, ball(0, 0.03, 0.05, 0.115, 0.125, 0.13), limb([0, -0.12, 0.05], [0, -0.26, 0.05], 0.095, 0.13)), (x, y, z) => 0.026 + 0.005 * creases(x, y, z, 0.11) + peak * smooth(0.06, 0.14, y) * smooth(0, -0.1, z))
  const window = ball(0, -0.035, -0.15, 0.079, 0.125, 0.115)
  return [{ f: carve(outer, window, 0.012), cell: 0.0095, bounds: [-0.24, -0.34, -0.24, 0.24, 0.26, 0.28], rough: 0.88, color: (x, y, z) => (window(x, y, z) < 0.008 ? inside : color) }]
}
const mask = (h, { color, top = -0.018, thickness = 0.008, stripe, glow }) => ({
  f: patch(blend(0.02, h.skin, ball(0, -0.075, -0.075, 0.045, 0.05, 0.04)), thickness, where((x, y, z) => max(y - top + abs(x) * 0.12 - smooth(0.03, 0, abs(x)) * 0.012, z - 0.03, -0.2 - y)), 0.005),
  cell: 0.0062, bounds: HEAD, rough: 0.6,
  color: (x, y) => (stripe && stripe(x, y) ? glow ?? '#ffffff' : color),
  glow: stripe && glow ? (x, y) => (stripe(x, y) ? 0.8 : 0) : 0,
})
const headset = (h, color, glow) => [
  { f: mirror(box(0.112 * h.w, -0.004, 0.022, 0.014, 0.036, 0.03, 0.012)), cell: 0.006, bounds: HEAD, color, rough: 0.5 },
  { f: mirror(box(0.126 * h.w, -0.004, 0.022, 0.003, 0.016, 0.004, 0.002)), cell: 0.004, bounds: HEAD, color: glow, glow: 0.9 },
]

// ---------------------------------------------------------------- the characters

const AGENTS = {
  // Fast and neat: dark bob with coral tips, cropped cream jacket
  kite() {
    const b = bodyOf(true)
    const h = headOf({ woman: true })
    const teal = '#ff5f6b'
    const suit = '#262c3a'
    return {
      head: [
        ...faceLayers(h, { skin: '#ecbd9f', eyes: '#4a86c9', brows: '#2f2840', lips: '#cf5560', woman: true }),
        hairLayer(helmetOfHair(h, { length: -0.125, parting: 0.03, volume: 0.026, point: 0.012 }), '#2c2842', { color: teal, from: -0.045, to: -0.12 }, 0.0064),
        // A long fringe, combed over from the parting
        hairLayer(blend(0.005,
          ...[0, 1, 2, 3, 4].map((i) => strand(curve([[0.034 - i * 0.004, 0.142, -0.04 - i * 0.008], [0.002 - i * 0.011, 0.134 - i * 0.004, -0.094 - i * 0.003], [-0.046 - i * 0.008, 0.084 - i * 0.008, -0.108 + i * 0.003], [-0.079 - i * 0.002, 0.02 - i * 0.016, -0.092 + i * 0.004], [-0.083, -0.05 - i * 0.012, -0.078 + i * 0.006]]), 0.0125, 0.0062)),
          ...[0, 1, 2].map((i) => strand(curve([[0.038, 0.142, -0.035 - i * 0.01], [0.062 + i * 0.004, 0.118, -0.082 + i * 0.004], [0.085, 0.05 - i * 0.014, -0.082 + i * 0.006], [0.088, -0.05 - i * 0.012, -0.07 + i * 0.007]]), 0.012, 0.006)),
        ), '#322d4b', { color: teal, from: -0.03, to: -0.11 }, 0.0058),
        ...headset(h, '#2b303b', teal),
      ],
      torso: [
        { f: grow(b.torso, 0.006), cell: 0.0125, color: (x, y, z) => (onChest((px, py, pz) => (pz < 0 ? abs(px) - 0.007 : 1))(x, y, z) < 0 ? '#3b4456' : suit), rough: 0.5 },
        neckRing(suit, 0.66, 0.79, 0.05, 0),
        ...waistLayers(b, { pants: '#2f3a55', pouches: [[1.25, 0.034, '#3a4254'], [-1.7, 0.04, '#3a4254']] }),
        ...jacketLayers(b, { color: '#ece5d8', yoke: '#3a4254', accent: teal, glow: 0.55, from: 0.33, open: (y) => 0.035 + 0.06 * smooth(0.62, 0.36, y), collar: 0.055 }),
        { f: patch(b.torso, 0.045, chestBox(0, 0.52, 0.12, 0.075, 0.085, 0.07, 0.02), 0.01), cell: 0.01, color: '#2b303b', rough: 0.5 },
        { f: patch(b.torso, 0.05, chestBox(0, 0.52, 0.12, 0.006, 0.05, 0.07, 0.004), 0.003), cell: 0.005, color: teal, glow: 0.9 },
      ],
      arms: [b, {
        skin: '#e8b698', gloves: '#262b36', cuff: '#3a4254',
        sleeve: [{ to: 1.62, thickness: (t) => 0.016 + 0.006 * smooth(1.2, 1.6, t), color: (t, side) => (t > 1.52 ? teal : t > 0.38 && t < 0.5 && side > 0 ? '#2b303b' : '#ece5d8') }],
        extras: (arm) => (arm.side < 0 ? [plateOnArm(arm, 1.25, 1.6, 0.034, '#2b303b'), plateOnArm(arm, 1.38, 1.46, 0.037, teal, { glow: 0.8 })] : []),
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#2f3a55', loose: 0.014, baggy: 0.034, strap: s > 0 ? '#1b2030' : null }),
      shin: (s) => shinLayers(b, s, { pants: '#2f3a55', baggy: 0.046, sock: '#1b2030', top: -0.25, boots: '#ece5d8', sole: teal, laces: '#1b2030' }),
    }
  },

  // Demolition: high ponytail, orange crop vest, bare arms with heavy gauntlets
  wren() {
    const b = bodyOf(true)
    const h = headOf({ woman: true, jaw: 1.08, nose: 0.98 })
    const orange = '#e06a28'
    const skin = '#7d4c34'
    return {
      head: [
        ...faceLayers(h, { skin, eyes: '#a5682a', brows: '#1d1314', lips: '#8d3a35', woman: true }),
        hairLayer(scalp(h, 0.011, (x, y, z) => max(0.078 + abs(x) * 0.1 - y - max(0, z + 0.045) * 1.9, -0.085 - y), 0.003), '#241719'),
        hairLayer(locks([
          [[[0, 0.13, 0.085], [0, 0.185, 0.15], [0, 0.12, 0.225], [0.01, -0.03, 0.235], [0.015, -0.19, 0.2]], 0.034, 0.014],
          [[[0.02, 0.135, 0.085], [0.035, 0.175, 0.15], [0.045, 0.09, 0.215], [0.05, -0.08, 0.21], [0.04, -0.2, 0.17]], 0.026, 0.01],
          [[[-0.02, 0.135, 0.085], [-0.035, 0.17, 0.15], [-0.045, 0.08, 0.21], [-0.045, -0.07, 0.205], [-0.03, -0.23, 0.18]], 0.026, 0.01],
          [[[0.05, 0.1, -0.075], [0.09, 0.05, -0.07], [0.096, -0.05, -0.05]], 0.01, 0.004],
          [[[-0.05, 0.1, -0.075], [-0.092, 0.04, -0.066], [-0.09, -0.08, -0.055]], 0.01, 0.004],
        ]), '#241719', { color: '#d9632a', from: -0.02, to: -0.2 }),
        { f: strand([[-0.012, 0.145, 0.105], [0.012, 0.145, 0.105]], 0.034, 0.034), cell: 0.006, bounds: HEAD, color: orange },
        // Goggles pushed up
        { f: patch(h.skull, 0.017, where((x, y, z) => abs(y - 0.082 - z * -0.12) - 0.011), 0.004), cell: 0.0058, bounds: HEAD, color: '#2b2320', rough: 0.7 },
        { f: patch(h.skull, 0.034, where((_x, y, z) => max(abs(y - 0.092) - 0.027, z + 0.045)), 0.009), cell: 0.006, bounds: HEAD, color: '#3a3d45', rough: 0.4, metal: 0.3 },
        { f: patch(h.skull, 0.038, mirror(ball(0.04, 0.093, -0.1, 0.03, 0.019, 0.05)), 0.003), cell: 0.0052, bounds: HEAD, color: '#ffb23e', rough: 0.15, glow: 0.35 },
      ],
      torso: [
        { f: grow(b.torso, 0.002), cell: 0.0125, color: skin, rough: 0.55 },
        { f: only(grow(b.torso, 0.008), where((_x, y) => 0.3 - y)), cell: 0.0115, color: '#23252c', rough: 0.8 },
        ...waistLayers(b, { pants: '#3a3a40', metal: orange, pouches: [[0.85, 0.036, '#57483a'], [-0.85, 0.036, '#57483a'], [2.3, 0.045, '#57483a']] }),
        ...jacketLayers(b, { color: orange, yoke: '#b84f1c', accent: '#f0c59a', from: 0.36, open: (y) => 0.05 + 0.04 * smooth(0.6, 0.36, y), collar: 0.07, thickness: 0.03, puff: 0.005 }),
        { f: patch(b.torso, 0.042, onChest((x, y, z) => max(abs(x * 0.75 + y - 0.44) - 0.02, z > 0.2 ? 1 : -1)), 0.005), cell: 0.009, color: '#57483a', rough: 0.7 },
        ...[0, 1, 2, 3].map((i) => ({ f: onChest(limb([-0.06 + i * 0.036, 0.515 - i * 0.027, -0.165 + abs(i - 1) * 0.006], [-0.052 + i * 0.036, 0.472 - i * 0.027, -0.168 + abs(i - 1) * 0.006], 0.0135)), cell: 0.0065, color: i % 2 ? '#c9ccd2' : '#d9472a', rough: 0.4, metal: 0.2 })),
      ],
      arms: [b, {
        skin, gloves: '#2b2d34', cuff: '#2b2d34',
        sleeve: [{ to: 0.16, thickness: 0.03, color: '#b84f1c' }],
        extras: (arm) => [plateOnArm(arm, 1.14, 1.8, 0.03, '#4a4e58'), plateOnArm(arm, 1.22, 1.32, 0.036, orange), plateOnArm(arm, 1.56, 1.64, 0.035, '#ffb23e', { glow: 0.5 }), plateOnArm(arm, 0.52, 0.62, 0.006, orange)],
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#3a3a40', loose: 0.016, baggy: 0.036, pocket: '#46464d', strap: s < 0 ? '#57483a' : null }),
      shin: (s) => shinLayers(b, s, { pants: '#3a3a40', loose: 0.014, baggy: 0.05, boots: '#5b4532', laces: orange, knee: true, kneeColor: '#4a4e58' }),
    }
  },

  // Quiet: hood up, mask, violet cloak
  nyra() {
    const b = bodyOf(true)
    const h = headOf({ woman: true, jaw: 0.95 })
    const violet = '#a05cff'
    const cloak = '#3c2b66'
    return {
      head: [
        ...faceLayers(h, { skin: '#d8a283', eyes: '#8b5cf6', brows: '#2b1c26', woman: true, covered: 'mouth' }),
        hairLayer(locks([
          [[[0.0, 0.12, -0.075], [0.05, 0.075, -0.108], [0.072, -0.02, -0.092], [0.074, -0.11, -0.085]], 0.017, 0.004],
          [[[0.0, 0.12, -0.075], [-0.045, 0.08, -0.106], [-0.074, 0.01, -0.09], [-0.072, -0.07, -0.085]], 0.016, 0.004],
          [[[0.01, 0.12, -0.08], [0.02, 0.085, -0.112], [0.046, 0.034, -0.112]], 0.013, 0.004],
        ]), '#2c1d33', { color: violet, from: 0, to: -0.12 }),
        mask(h, { color: '#1c1a24', top: -0.02, stripe: (x, y) => abs(abs(x) - 0.03 - (y + 0.075) * -0.3) < 0.004 && y > -0.11 && y < -0.045, glow: violet }),
        ...hoodUp(h, { color: cloak, inside: '#1d1531', peak: 0.03 }),
      ],
      torso: [
        { f: grow(b.torso, 0.006), cell: 0.0125, color: '#211f2b', rough: 0.55 },
        ...waistLayers(b, { pants: '#23212d', metal: violet, pouches: [[1.1, 0.032, '#38324a'], [-1.1, 0.032, '#38324a']] }),
        { f: patch(b.torso, 0.02, chestBox(0, 0.36, -0.1, 0.075, 0.13, 0.12, 0.03), 0.012), cell: 0.0105, color: '#34304a', rough: 0.5 },
        { f: patch(b.torso, 0.027, onChest((x, y, z) => max(abs(abs(x) - 0.05 + (y - 0.36) * 0.2) - 0.004, abs(y - 0.36) - 0.1, z)), 0.003), cell: 0.0062, color: violet, glow: 0.8 },
        // Short cape over the shoulders
        {
          f: only(grow(b.torso, (x, y, z) => 0.036 + 0.006 * creases(x, y, z, 0.05) + 0.03 * smooth(0.62, 0.48, y)), onChest((x, y, z) => 0.5 - y - z * 0.35 + 0.05 * smooth(0.12, 0, abs(x)) * (z < 0 ? -1 : 1) + 0.012 * sin(x * 40)), 0.008),
          cell: 0.0115, rough: 0.88, color: (x, y, z) => (onChest((px, py, pz) => abs(0.5 - py - pz * 0.35 + 0.05 * smooth(0.12, 0, abs(px)) * (pz < 0 ? -1 : 1) + 0.012 * sin(px * 40) + 0.012) - 0.007)(x, y, z) < 0 ? violet : cloak),
        },
        { f: onChest(box(0, 0.63, -0.128, 0.018, 0.018, 0.014, 0.005)), cell: 0.006, color: '#c9b6ff', rough: 0.3, metal: 0.4 },
      ],
      arms: [b, {
        skin: '#d8a283', gloves: '#1c1a24', cuff: '#34304a',
        sleeve: [{ thickness: 0.011, color: '#2a2738' }],
        extras: (arm) => [plateOnArm(arm, 1.2, 1.7, 0.024, '#34304a'), plateOnArm(arm, 1.42, 1.48, 0.028, violet, { glow: 0.8 })],
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#23212d', loose: 0.006, strap: '#38324a' }),
      shin: (s) => shinLayers(b, s, { pants: '#23212d', loose: 0.006, boots: '#2f2b40', laces: violet, top: -0.16, knee: true, kneeColor: '#34304a' }),
      flow: tails({ width: 0.15, length: 0.72, color: cloak, edge: violet, flare: 0.1 }),
    }
  },

  // Duellist: black hair with a fringe, red visor, long crimson coat
  lynx() {
    const b = bodyOf(true)
    const h = headOf({ woman: true, jaw: 0.92 })
    const red = '#c9213a'
    return {
      head: [
        ...faceLayers(h, { skin: '#f0cab2', eyes: '#7a1f2c', brows: '#17131a', lips: '#b3223a', woman: true }),
        hairLayer(join(
          helmetOfHair(h, { length: -0.2, parting: 0, window: 0.066, volume: 0.024, point: 0.035 }),
          // A straight fringe
          patch(h.skull, 0.027, where((x, y, z) => max(0.034 + 0.004 * abs(sin(x * 95)) + abs(x) * 0.12 - y, z + 0.035, y - 0.12)), 0.008),
          ball(0, 0.175, 0.075, 0.05, 0.044, 0.05),
        ), '#1b1720', { color: red, from: -0.1, to: -0.22 }),
        { f: turn(limb([-0.1, 0.18, 0.08], [0.1, 0.18, 0.08], 0.0045, 0.003), [0, 0.3, 0.35], [0, 0.18, 0.08]), cell: 0.0045, bounds: HEAD, color: red, rough: 0.3 },
        { f: patch(h.skull, 0.02, where((x, y, z) => max(abs(y - 0.002) - 0.014 - 0.006 * smooth(0.08, 0.02, abs(x)), z + 0.012)), 0.004), cell: 0.0052, bounds: HEAD, color: '#ff3350', rough: 0.15, glow: 0.42 },
        { f: patch(h.skull, 0.021, where((_x, y, z) => max(abs(y - 0.0) - 0.011, z - 0.03, -0.02 - z)), 0.004), cell: 0.0055, bounds: HEAD, color: '#24222a', rough: 0.4 },
      ],
      torso: [
        { f: grow(b.torso, 0.006), cell: 0.0125, color: '#1f1d24', rough: 0.5 },
        neckRing('#1f1d24', 0.66, 0.785, 0.05, 0.001),
        ...waistLayers(b, { pants: '#24222a', belt: '#101014', metal: '#d8b25a', pouches: [[1.5, 0.03, '#33303a']] }),
        ...jacketLayers(b, { color: red, yoke: '#8f1529', accent: '#e8c36a', from: 0.13, open: (y) => 0.028 + 0.05 * smooth(0.35, 0.13, y) + 0.05 * smooth(0.5, 0.64, y), collar: 0.075, thickness: 0.022 }),
        { f: patch(b.torso, 0.034, band(0.255, 0.018), 0.005), cell: 0.009, color: '#141318', rough: 0.45 },
        { f: onChest(box(0, 0.255, -0.128, 0.022, 0.022, 0.014, 0.004)), cell: 0.006, color: '#d8b25a', rough: 0.3, metal: 0.4 },
      ],
      arms: [b, {
        skin: '#f0cab2', gloves: '#17161b', cuff: '#d8b25a',
        sleeve: [{ to: 1.8, thickness: (t) => 0.013 + 0.012 * smooth(1.3, 1.8, t), color: (t) => (t > 1.7 ? '#8f1529' : t > 1.65 ? '#e8c36a' : red) }],
        extras: (arm) => (arm.side < 0 ? [plateOnArm(arm, 0.02, 0.42, 0.034, '#24222a'), plateOnArm(arm, 0.3, 0.35, 0.038, '#e8c36a')] : []),
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#24222a', loose: 0.005, strap: s > 0 ? '#101014' : null }),
      shin: (s) => shinLayers(b, s, { pants: '#24222a', loose: 0.005, boots: '#1a191f', laces: red, sole: red, top: -0.07 }),
      flow: tails({ width: 0.125, length: 1.02, color: red, edge: '#e8c36a', split: 0.05, from: -0.42, flare: 0.14 }),
    }
  },

  // The wall: full armour, dark hair swept up from short sides, with an amber streak
  slate() {
    const b = bodyOf(false)
    b.torso = grow(b.torso, 0.012)
    const h = headOf({ jaw: 0.96, nose: 0.97 })
    const [steel, dark, ochre, amber] = ['#7c8694', '#2b3038', '#d99a2b', '#ffab2e']
    const [skin, hair] = ['#c8946f', '#2a2123']
    /** Thick locks combed up and over to one side. */
    const quiff = grow(blend(0.014,
      ball(0.002, 0.092, 0.012, 0.066, 0.05, 0.094),
      ...[-0.058, -0.04, -0.021, -0.002, 0.017, 0.036, 0.053].map((x, i) => {
        const top = 0.166 - abs(x + 0.012) * 0.62 + (i % 2) * 0.006
        return strand(curve([[x * 0.92, 0.086 - abs(x) * 0.34, -0.079], [x + 0.004, top - 0.022, -0.106 + abs(x) * 0.35], [x * 1.05 + 0.016, top, -0.066], [x * 1.05 + 0.022, top - 0.012, 0.01], [x * 0.95 + 0.012, 0.118, 0.085]]), 0.019, 0.008, 0.022)
      }),
    ), (x, y, z) => 0.0011 * sin((x - z * 0.16 - y * 0.1) * 520 + noise(x * 30, y * 30, z * 14) * 2.2))
    const streak = (x, y, z) => abs(x - 0.03 - max(0, y - 0.09) * 0.16 - max(0, z + 0.08) * 0.1) < 0.0085 && y > 0.07 ? ochre : hair
    return {
      head: [
        ...faceLayers(h, { skin, eyes: '#7a4f2a', brows: hair, covered: null, stubble: '#3a2a26' }),
        // Short at the sides
        hairLayer(scalp(h, 0.0045, (x, y, z) => max(0.082 - 4 * x * x - y - max(0, z + 0.035) * 1.7, -0.07 - y), 0.0008), mixed(hair, skin, 0.16)),
        hairLayer(quiff, streak, null, 0.0052),
        { f: mirror(box(0.112, -0.006, 0.022, 0.011, 0.028, 0.022, 0.009)), cell: 0.0058, bounds: HEAD, color: dark, rough: 0.5 },
        { f: mirror(box(0.123, -0.006, 0.022, 0.0035, 0.015, 0.0045, 0.002)), cell: 0.004, bounds: HEAD, color: amber, glow: 0.9 },
      ],
      torso: [
        { f: grow(b.torso, (x, y, z) => 0.006 + 0.004 * creases(x, y, z, 0.05)), cell: 0.0125, color: '#2b2f38', rough: 0.9 },
        neckRing(dark, 0.66, 0.822, 0.09, 0.0015),
        ...waistLayers(b, { pants: '#333842', belt: '#1b1d22', metal: ochre, pouches: [[0.75, 0.042, '#3f4550'], [-0.75, 0.042, '#3f4550'], [1.8, 0.045, '#3f4550'], [-1.8, 0.045, '#3f4550']] }),
        { f: patch(b.torso, 0.045, onChest((x, y, z) => max(box(0, 0.475, 0, 0.172, 0.135, 0.3, 0.05)(x, y, z), z > 0 ? -1 : 0.03 - abs(abs(x) - 0.0) - 0.027)), 0.014), cell: 0.0105, detail: 0.003, rough: 0.42, metal: 0.3, color: onChest((x, y) => (abs(y - 0.4) < 0.007 ? dark : x > 0.05 && x < 0.075 && y > 0.42 ? ochre : steel)) },
        { f: patch(b.torso, 0.034, onChest((x, y, z) => max(box(0, 0.26, 0, 0.13, 0.075, 0.3, 0.03)(x, y, z), z)), 0.01), cell: 0.0105, color: (_x, y) => (abs(y - 0.265) < 0.006 ? '#1b1d22' : '#59616d'), rough: 0.5, metal: 0.2 },
        { f: onChest(join(box(0, 0.47, 0.185, 0.115, 0.13, 0.045, 0.02), box(0, 0.6, 0.18, 0.09, 0.03, 0.035, 0.012))), cell: 0.0115, color: dark, rough: 0.6 },
        { f: onChest(mirror(box(0.06, 0.47, 0.232, 0.008, 0.07, 0.004, 0.003))), cell: 0.0055, color: amber, glow: 0.9 },
        { f: onChest(ball(-0.085, 0.53, -0.178, 0.019, 0.019, 0.01)), cell: 0.0055, color: amber, glow: 0.8 },
      ],
      arms: [b, {
        skin: '#2b2f38', gloves: '#1b1d22', cuff: dark,
        sleeve: [{ thickness: 0.02, color: '#2f343d' }],
        extras: (arm) => {
          const [x, y, z] = arm.shoulder
          const pad = grow(blend(0.03, ball(x + arm.side * 0.018, y + 0.005, z, 0.088, 0.085, 0.09), ball(...lerp3(arm.shoulder, arm.elbow, 0.3), 0.085)), 0.004)
          return [
            { f: only(pad, where((_x, py) => -0.125 - py), 0.01), cell: 0.0105, detail: 0.003, rough: 0.42, metal: 0.3, color: (px, py) => (abs(py + 0.06) < 0.009 ? ochre : steel) },
            plateOnArm(arm, 0.93, 1.1, 0.036, dark), plateOnArm(arm, 1.18, 1.78, 0.036, steel, { metal: 0.3 }), plateOnArm(arm, 1.3, 1.36, 0.04, amber, { glow: 0.7 }),
          ]
        },
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#333842', loose: 0.018, plate: true, plateColor: steel }),
      shin: (s) => shinLayers(b, s, { pants: '#333842', loose: 0.016, boots: '#262a31', laces: ochre, knee: true, kneeColor: dark, plate: true, plateColor: steel }),
    }
  },

  // Scout: beard, swept hair, olive plate carrier, sleeves rolled up
  koda() {
    const b = bodyOf(false)
    const h = headOf({ jaw: 1.06 })
    const [olive, tan, skin, hair] = ['#5d6b3f', '#b3946a', '#c08a63', '#2a1c16']
    return {
      head: [
        ...faceLayers(h, { skin, eyes: '#4d6b3a', brows: hair, covered: null }),
        hairLayer(join(
          scalp(h, 0.005, (x, y, z) => max(0.06 - y - max(0, z + 0.03) * 1.9, -0.075 - y), 0.001),
          locks([
            ...[-0.05, -0.028, -0.006, 0.016, 0.038, 0.056].map((x) => [[[x, 0.105, -0.082], [x * 1.05 + 0.004, 0.168, -0.055], [x + 0.008, 0.178, 0.02], [x * 0.9, 0.14, 0.1]], 0.02, 0.013]),
            [[[-0.045, 0.11, -0.08], [-0.05, 0.158, -0.09], [-0.012, 0.176, -0.075]], 0.014, 0.007],
          ]),
        ), hair),
        hairLayer(patch(h.skin, (x, y, z) => 0.0058 + 0.0016 * noise(x * 260, y * 120, z * 260), where((x, y, z) => {
          const cheeks = y + 0.052 - 0.055 * smooth(0.045, 0.085, abs(x))
          const mouthGap = 0.0135 - hypot(x * 0.55, (y + 0.093) * 1.05)
          return max(cheeks, z - 0.018, -0.155 - y, mouthGap)
        }), 0.003), mixed(hair, skin, 0.12)),
        ...headset(h, '#3b4030', '#9fe06a').slice(0, 1),
      ],
      torso: [
        { f: grow(b.torso, (x, y, z) => 0.009 + 0.004 * creases(x, y, z, 0.055)), cell: 0.0125, color: '#8b8f86', rough: 0.95 },
        ...waistLayers(b, { pants: '#6b5d47', belt: '#3a3228', pouches: [[1.0, 0.038, olive], [-1.0, 0.038, olive], [2.4, 0.045, olive]] }),
        // Plate carrier with magazine pouches
        { f: patch(b.torso, 0.036, onChest((x, y, z) => box(0, 0.41, 0, 0.148, 0.155, 0.3, 0.035)(x, y, z)), 0.012), cell: 0.011, rough: 0.92, color: onChest((x, y, z) => (z < 0 && abs(((y * 30) % 1) - 0.5) > 0.42 && y > 0.45 ? darker(olive, 0.75) : olive)) },
        { f: patch(b.torso, 0.03, onChest(where((x, y) => max(abs(abs(x) - 0.105) - 0.026, 0.5 - y))), 0.008), cell: 0.0105, color: darker(olive, 0.85), rough: 0.92 },
        ...[-1, 0, 1].map((i) => ({ f: onChest(join(box(i * 0.078, 0.335, -0.176 + abs(i) * 0.014, 0.033, 0.058, 0.02, 0.008), box(i * 0.078, 0.395, -0.17 + abs(i) * 0.014, 0.02, 0.022, 0.011, 0.004))), cell: 0.0085, color: (_x, y) => (y > 0.395 ? '#1f2126' : tan), rough: 0.85 })),
        { f: onChest(join(box(-0.115, 0.52, -0.148, 0.022, 0.038, 0.016, 0.006), limb([-0.125, 0.55, -0.148], [-0.13, 0.67, -0.12], 0.004))), cell: 0.0065, color: '#1f2126', rough: 0.5 },
        // Scarf
        { f: onChest(grow(blend(0.03, ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i / 8) * PI * 2; const c = ((i + 1) / 8) * PI * 2; return limb([sin(a) * 0.088, 0.725 - cos(a) * 0.028, 0.03 - cos(a) * 0.082], [sin(c) * 0.088, 0.725 - cos(c) * 0.028, 0.03 - cos(c) * 0.082], 0.034) }), limb([0.03, 0.66, -0.1], [0.05, 0.57, -0.15], 0.036, 0.022)), (x, y, z) => 0.006 * creases(x, y, z, 0.03))), cell: 0.0105, detail: 0.004, color: tan, rough: 0.95 },
        { f: onChest(box(0, 0.43, 0.175, 0.105, 0.13, 0.05, 0.03)), cell: 0.012, color: darker(olive, 0.8), rough: 0.92 },
        { f: onChest(limb([-0.115, 0.585, 0.175], [0.115, 0.585, 0.175], 0.04)), cell: 0.0115, color: tan, rough: 0.95 },
      ],
      arms: [b, {
        skin, gloves: '#4a4033', cuff: '#4a4033',
        sleeve: [{ to: 1.12, thickness: (t) => 0.018 + 0.012 * smooth(0.96, 1.02, t), color: (t) => (t > 0.98 ? '#7a7e75' : '#8b8f86'), rough: 0.95 }],
        extras: (arm) => (arm.side < 0 ? [plateOnArm(arm, 1.74, 1.86, 0.017, '#1f2126')] : []),
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#6b5d47', loose: 0.02, baggy: 0.03, pocket: '#5d513e', strap: s > 0 ? '#3a3228' : null }),
      shin: (s) => shinLayers(b, s, { pants: '#6b5d47', loose: 0.016, baggy: 0.044, boots: '#4a3626', laces: '#241a12', knee: true, kneeColor: olive }),
    }
  },

  // Hacker: yellow hood over a black face plate with lights for eyes
  volt() {
    const b = bodyOf(false)
    const h = headOf({})
    const [yellow, black, light] = ['#f0be25', '#1d1f26', '#39f0ff']
    const plate = blend(0.03, h.skull, ball(0, -0.05, -0.055, 0.07, 0.095, 0.065))
    const eyes = (x, y) => abs(y - 0.004 - (abs(x) - 0.04) * 0.45) - 0.0075 * smooth(0.068, 0.05, abs(x)) * smooth(0.008, 0.02, abs(x))
    return {
      head: [
        { f: h.neck, cell: 0.009, bounds: HEAD, color: black },
        { f: grow(plate, 0.008), cell: 0.0065, detail: 0.002, bounds: HEAD, rough: 0.22, metal: 0.1, color: (x, y, z) => (z < -0.02 && abs(y + 0.045 - abs(x) * 0.3) < 0.002 ? '#4a4f5c' : '#14161c') },
        { f: patch(plate, 0.0105, where((x, y, z) => max(eyes(x, y), z + 0.03)), 0.001), cell: 0.0034, bounds: [-0.09, -0.05, -0.16, 0.09, 0.05, -0.03], color: light, glow: 1 },
        { f: patch(plate, 0.0105, where((x, y, z) => max(min(...[0, 1, 2, 3, 4].map((i) => max(abs(x + 0.03 - i * 0.015) - 0.0032, abs(y + 0.088) - 0.004 - 0.004 * ((i * 7) % 3)))), z + 0.03)), 0.001), cell: 0.0032, bounds: [-0.06, -0.12, -0.16, 0.06, -0.05, -0.03], color: light, glow: 0.8 },
        ...hoodUp(h, { color: yellow, inside: '#9c7a12', peak: 0.02 }),
        { f: mirror(box(0.125, -0.02, 0.03, 0.022, 0.042, 0.036, 0.014)), cell: 0.0075, bounds: HEAD, color: black, rough: 0.4 },
        { f: mirror(box(0.1475, -0.02, 0.03, 0.003, 0.02, 0.02, 0.003)), cell: 0.0045, bounds: HEAD, color: light, glow: 0.8 },
      ],
      torso: [
        { f: grow(b.torso, (x, y, z) => 0.01 + 0.004 * creases(x, y, z, 0.055)), cell: 0.0125, color: black, rough: 0.85 },
        neckRing('#caa01c', 0.665, 0.77, 0.082, 0),
        ...waistLayers(b, { pants: '#262932', metal: light, pouches: [[1.3, 0.04, '#343845'], [-2.2, 0.05, '#343845']] }),
        ...jacketLayers(b, { color: yellow, yoke: black, accent: '#2a2d36', from: 0.17, open: (y) => 0.03 + 0.03 * smooth(0.45, 0.2, y), collar: 0.02, thickness: 0.032, puff: 0.006 }),
        { f: patch(b.torso, 0.046, onChest(where((x, y, z) => max(abs(x * 0.62 - y + 0.43) - 0.017, z - 0.16))), 0.004), cell: 0.009, color: '#2a2d36', rough: 0.6 },
        { f: onChest(join(box(-0.05, 0.4, -0.178, 0.042, 0.03, 0.016, 0.007))), cell: 0.0075, color: '#2a2d36', rough: 0.5 },
        { f: onChest(box(-0.05, 0.4, -0.194, 0.028, 0.017, 0.002, 0.001)), cell: 0.0042, color: light, glow: 0.7 },
        { f: onChest(join(box(0, 0.46, 0.18, 0.11, 0.14, 0.048, 0.022))), cell: 0.0115, color: '#2a2d36', rough: 0.6 },
        { f: onChest(join(box(0, 0.5, 0.229, 0.05, 0.004, 0.003, 0.002), box(0, 0.46, 0.229, 0.075, 0.004, 0.003, 0.002), box(0, 0.42, 0.229, 0.05, 0.004, 0.003, 0.002))), cell: 0.0042, color: light, glow: 0.9 },
      ],
      arms: [b, {
        skin: '#1d1f26', gloves: '#2a2d36', cuff: '#2a2d36',
        sleeve: [{ to: 1.8, thickness: (t) => 0.024 + 0.008 * smooth(1.4, 1.75, t), fold: 0.006, color: (t) => (t < 0.35 ? black : t > 1.7 ? '#2a2d36' : yellow) }],
        extras: (arm) => (arm.side < 0 ? [plateOnArm(arm, 1.2, 1.62, 0.046, '#2a2d36'), plateOnArm(arm, 1.3, 1.52, 0.05, light, { glow: 0.55, f: patch(arm.bare, 0.05, box(...lerp3(arm.elbow, arm.wrist, 0.42).map((v, i) => v + [0, 0.07, 0][i]), 0.02, 0.05, 0.035, 0.006), 0.003), cell: 0.0062 })] : [plateOnArm(arm, 0.36, 0.42, 0.034, light, { glow: 0.6 })]),
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#262932', loose: 0.02, baggy: 0.034, pocket: '#343845', strap: s < 0 ? yellow : null }),
      shin: (s) => shinLayers(b, s, { pants: '#262932', baggy: 0.05, sock: '#e9e6da', boots: yellow, sole: '#e9e6da', laces: '#17191f', top: -0.28 }),
    }
  },

  // Tracker from the desert: headscarf, amber goggles, long sand coat
  dune() {
    const b = bodyOf(false)
    const h = headOf({ jaw: 1, nose: 1.04 })
    const [sand, rust, skin, amber] = ['#cfb083', '#8e4a2c', '#8f5f41', '#ffb648']
    const wrapped = blend(0.03, grow(h.skull, 0.018), limb([0, -0.1, 0.02], [0, -0.24, 0.04], 0.085, 0.105), ball(0, 0.06, 0.05, 0.12, 0.118, 0.13))
    const window = ball(0, 0.0, -0.13, 0.082, 0.05, 0.09)
    return {
      head: [
        ...faceLayers(h, { skin, eyes: '#6b4a24', brows: '#1c1310', covered: 'all' }),
        { f: carve(grow(wrapped, (x, y, z) => 0.005 * creases(x, y * 1.6 + x * 0.5, z, 0.032) + 0.002 * sin((y + x * 0.4) * 160)), window, 0.01), cell: 0.0082, detail: 0.003, bounds: [-0.24, -0.34, -0.24, 0.24, 0.26, 0.28], rough: 0.95, color: (x, y, z) => (abs(y - 0.088 + z * 0.1) < 0.012 ? rust : sand) },
        { f: patch(h.skull, 0.024, where((x, y, z) => max(abs(y - 0.002) - 0.027 + 0.01 * smooth(0.02, 0, abs(x)), z + 0.03)), 0.008), cell: 0.0062, bounds: HEAD, color: '#3c342b', rough: 0.5, metal: 0.2 },
        { f: patch(h.skull, 0.029, mirror(ball(0.037, 0.002, -0.1, 0.029, 0.02, 0.05)), 0.003), cell: 0.0048, bounds: HEAD, color: amber, rough: 0.12, glow: 0.4 },
        { f: patch(wrapped, 0.012, where((_x, y, z) => max(abs(y - 0.002) - 0.011, -0.04 - z)), 0.004), cell: 0.0072, bounds: HEAD, color: '#3c342b', rough: 0.7 },
      ],
      torso: [
        { f: grow(b.torso, (x, y, z) => 0.008 + 0.004 * creases(x, y, z, 0.055)), cell: 0.0125, color: '#4b4238', rough: 0.95 },
        ...waistLayers(b, { pants: '#4f4538', belt: '#2d231b', metal: '#c79a4a', pouches: [[0.95, 0.036, '#6b4a30'], [-0.95, 0.036, '#6b4a30']] }),
        ...jacketLayers(b, { color: sand, yoke: '#b8976a', accent: rust, from: 0.12, open: (y) => 0.042 + 0.045 * smooth(0.4, 0.12, y) + 0.02 * smooth(0.5, 0.62, y), collar: 0.03, thickness: 0.028, puff: 0.006 }),
        { f: patch(b.torso, 0.044, onChest(where((x, y, z) => max(abs(x * 0.8 + y - 0.45) - 0.021, z - 0.2))), 0.005), cell: 0.009, color: '#6b4a30', rough: 0.7 },
        ...[0, 1, 2, 3, 4].map((i) => ({ f: onChest(limb([-0.1 + i * 0.042, 0.555 - i * 0.034, -0.158 - (i > 0 && i < 4 ? 0.014 : 0)], [-0.088 + i * 0.042, 0.515 - i * 0.034, -0.16 - (i > 0 && i < 4 ? 0.014 : 0)], 0.0105)), cell: 0.0058, color: '#c79a4a', rough: 0.35, metal: 0.4 })),
        { f: grow(blend(0.03, ball(0, 0.7, 0.03, 0.125, 0.05, 0.12), onChest(ball(0.02, 0.64, -0.09, 0.09, 0.055, 0.05))), (x, y, z) => 0.007 * creases(x, y, z, 0.035)), cell: 0.0105, detail: 0.004, color: sand, rough: 0.95 },
      ],
      arms: [b, {
        skin, gloves: '#3c342b', cuff: '#6b4a30',
        sleeve: [{ to: 1.72, thickness: (t) => 0.02 + 0.008 * smooth(1.3, 1.7, t), fold: 0.006, color: (t) => (t > 1.62 ? rust : sand) }],
        extras: (arm) => [plateOnArm(arm, 1.24, 1.56, 0.032, '#6b4a30', { metal: 0 }), ...(arm.side > 0 ? [plateOnArm(arm, 0.05, 0.4, 0.036, '#6b4a30', { metal: 0 })] : [])],
      }],
      thigh: (s) => thighLayers(b, s, { pants: '#4f4538', loose: 0.018, strap: '#6b4a30' }),
      shin: (s) => shinLayers(b, s, { pants: '#4f4538', loose: 0.014, boots: '#6b4a30', laces: '#2d231b', top: -0.12, sole: '#2d231b' }),
      flow: tails({ width: 0.15, length: 1.0, color: sand, edge: rust, split: 0.04, from: -0.42, flare: 0.15 }),
    }
  },
}

const [only1, file] = process.argv.slice(2)
const names = only1 && only1 !== 'all' ? only1.split(',') : Object.keys(AGENTS)
const [near, far] = [{}, {}]
for (const name of names) {
  const { thigh, shin, arms: [body, dressed], ...parts } = AGENTS[name]()
  parts.arms = armLayers(body, dressed, armsOf(body))
  // Your own arms, relative to the gun
  parts.viewRight = armLayers(body, dressed, { right: { shoulder: [0.4, -0.5, 0.75], elbow: [0.15, -0.27, 0.5], hand: [0.03, -0.105, 0.185] } })
  parts.viewLeft = armLayers(body, dressed, { left: { shoulder: [-0.42, -0.62, 0.55], elbow: [-0.24, -0.29, 0.26], hand: [-0.045, -0.06, -0.05] } })
  Object.assign(parts, { thighLeft: thigh(-1), thighRight: thigh(1), shinLeft: shin(-1), shinRight: shin(1) })
  const triangles = [0, 0]
  for (const [part, layers] of Object.entries(parts)) {
    if (process.env.PART && part !== process.env.PART) continue
    for (const [i, [meshes, coarseness]] of [[near, 1.75], [far, 3.6]].entries()) {
      const made = (meshes[`${name}-${part}`] = mesh(layers, coarseness))
      triangles[i] += made.index.length / 3
    }
  }
  console.log(name, triangles.join(' / '), 'triangles')
}
const save = (name, meshes) => writeFileSync(file ? file.replace('.glb', name === 'agents' ? '-far.glb' : '.glb') : new URL(`../public/${name}.glb`, import.meta.url), toGlb(meshes))
save('agents', far)
save('agents-near', near)
