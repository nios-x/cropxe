// The still stories and the pictures for the feed. Every one is drawn 1080 by 1920; the feed gets the
// middle 1080 by 1350, so everything that matters stays between 285 and 1635.
import { line, button, credits, W, H } from './words.js'

const SUN = '#ffd23d', INK = '8,20,44'
await document.fonts.load("100px 'Dune Rise'")
const x = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d')

const shade = (from, to, dark) => {
  const g = x.createLinearGradient(0, from, 0, to)
  g.addColorStop(0, `rgba(${INK},0)`); g.addColorStop(1, `rgba(${INK},${dark})`)
  x.fillStyle = g
  x.fillRect(0, Math.min(from, to), W, Math.abs(to - from))
}
const agent = (name, role, color, power, ...text) => () => {
  shade(620, 0, 0.45)
  shade(1000, 1420, 0.88)
  x.fillStyle = `rgba(${INK},.88)`; x.fillRect(0, 1420, W, H - 1420)
  line(x, role, { y: 1145, size: 46, color, spacing: 0.14 })
  line(x, power, { y: 1275, size: 112, widest: 0.8 })
  text.forEach((t, i) => line(x, t, { y: 1340 + i * 50, size: 38, spacing: 0.05, color: '#e8f0ff' }))
  button(x, 1430)
  credits(x, 1583)
}
/** Words above, the address below. */
const poster = (words, small) => () => {
  shade(900, 0, 0.6)
  shade(1150, 1920, 0.85)
  words.forEach(([text, y, size, color]) => line(x, text, { y, size, color }))
  if (small) line(x, small, { y: 1390, size: 44, spacing: 0.07 })
  button(x, 1430)
  credits(x, 1583)
}

export const POSTERS = {
  'story-main': ['crew', poster([["who's your", 400, 130], ['main?', 595, 190, SUN]], 'reply with a name')],
  'story-bored': ['zip', poster([['bored?', 410, 190], ['open a tab.', 545, 130, SUN]], 'free shooter in your browser')],
  'story-1v1-me': ['final', poster([['1v1', 470, 330], ['me.', 685, 190, SUN]], 'share it with somebody')],
  'story-squad': ['squad', poster([['tag your', 390, 130], ['squad', 595, 215, SUN]], '4v4. no download.')],
  'story-battleground': ['twenty', poster([['20 land', 400, 160], ['1 leaves', 555, 160, SUN]], 'battleground is open')],
  'story-phone': ['skydive', poster([['your phone', 400, 130], ['can run this', 535, 130, SUN]], 'turn it sideways and play')],
  'agent-1-ig_sxoo': ['portrait-slate', agent('ig_sxoo', 'bulwark', '#cfe6f7', 'shield', 'armour that takes', '50 damage for you')],
  'agent-2-kido': ['portrait-wren', agent('kido', 'demolition', '#f2b134', 'shockwave', 'hurts enemies around you', 'and breaks gloo walls')],
  'agent-3-atomic': ['portrait-nyra', agent('atomic', 'shadow', '#c9b8ff', 'cloak', 'almost invisible for 5 seconds,', 'until you attack')],
  'agent-4-aksh': ['portrait-kite', agent('aksh', 'runner', '#ffa08e', 'sprint', 'run much faster', 'for 4 seconds')],
  'agent-5-lynx': ['portrait-lynx', agent('lynx', 'duellist', '#ff9dbd', 'dash', 'shoot forward', 'the way you walk')],
  'agent-6-monkey': ['portrait-koda', agent('monkey', 'scout', '#b9ec9c', 'leap', 'jump as high', 'as a first floor')],
  'agent-7-abhi': ['portrait-volt', agent('abhi', 'hacker', '#7be6f2', 'repair', 'get 50 health back', 'at once')],
  'agent-8-xalxo': ['portrait-dune', agent('xalxo', 'tracker', '#f7cb88', 'reveal', 'your team sees enemies', 'through walls')],
  'reel-cover': ['zip', () => { shade(1000, 0, 0.6); line(x, 'this game runs', { y: 480, size: 104 }); line(x, 'in a browser tab', { y: 610, size: 104, color: SUN }) }],
  'feed-cover': ['crew', poster([["who's your", 440, 130], ['main?', 635, 190, SUN]], 'swipe')],
  // The stories again as single posts, with the words low enough for the feed.
  'feed-11-bored': ['zip', poster([['bored?', 520, 180], ['open a tab.', 655, 130, SUN]], 'free shooter in your browser')],
  'feed-12-1v1-me': ['final', poster([['1v1', 570, 250], ['me.', 765, 170, SUN]], 'share it with somebody')],
  'feed-13-squad': ['squad', poster([['tag your', 480, 130], ['squad', 675, 205, SUN]], '4v4. no download.')],
  'feed-14-battleground': ['twenty', poster([['20 land', 495, 160], ['1 leaves', 650, 160, SUN]], 'battleground is open')],
  'feed-15-phone': ['skydive', poster([['your phone', 470, 130], ['can run this', 605, 130, SUN]], 'turn it sideways and play')],
  'feed-last': ['final', poster([['pick one.', 440, 130], ['play free.', 590, 150, SUN]], 'no download. no sign-up.')],
}
window.names = Object.entries(POSTERS).map(([name, [picture]]) => [name, picture])
window.poster = async (name) => {
  const [picture, draw] = POSTERS[name]
  const image = new Image()
  image.src = `/picture/${picture}.png`
  await image.decode()
  x.filter = 'contrast(1.05) saturate(1.08)'
  x.drawImage(image, 0, 0, W, H)
  x.filter = 'none'
  draw()
  return x.canvas.toDataURL('image/png').split(',')[1]
}
window.ready = true
