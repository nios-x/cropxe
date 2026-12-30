// The upright films. A cut is [take, beats, the beat of the take it starts on, the beat of the trailer's music under it, how it comes in, words].
// Words are [text, height on the picture, size, from beat, to beat, colour, beats it is ahead by]; Instagram covers the top 250 and the bottom 340 pixels.
import { B, on } from '../edit/timeline.mjs'

const SUN = '#ffd23d'
const hook = (a, b, from = -0.6, to = 99, y = 350) => [[a, y, 104, from, to], [b, y + 128, 104, from + 0.35, to, SUN]]
const agent = (name, role, color, i) => [[name, 400, 150, i, i + 1, '#ffffff', 0.4], [role, 482, 54, i, i + 1, color, 0.4]]
const gun = (name, detail, color, from = 0) => [[name, 440, 104, from, 99], [detail, 530, 56, from + 0.4, 99, color]]
const end = (line, from = 0) => [
  ['CRoPXe', 440, 250, from - 0.25, 99, '#ffae00'], [line, 545, 62, from + 1, 99],
  ['button', 610, 0, from + 2, 99], ['credits', 1545, 0, from + 2, 99],
]

const FILMS = {
  // The reel
  reel: [
    ['skydive', 4, 0.3, on('title'), 'hit', hook('this game runs', 'in a browser tab')],
    ['repeater', 4, 0, on('repeater'), 'zoom', [['no download', 470, 118, 0.1, 99]]],
    ['arc', 4, 0, on('arc'), 'hit', [['no sign-up', 470, 118, 0.1, 99]]],
    ['bubble', 4, 0, on('gloo'), 'whip', [['just play', 470, 128, 0.1, 99, SUN]]],
    ['agents', 8, 0, on('agents'), 'hit', [
      ...agent('ig_sxoo', 'takes your bullets', '#cfe6f7', 0), ...agent('kido', 'breaks your walls', '#f2b134', 1), ...agent('atomic', 'nearly invisible', '#c9b8ff', 2), ...agent('aksh', 'outruns you', '#ffa08e', 3),
      ...agent('lynx', 'dashes', '#ff9dbd', 4), ...agent('monkey', 'jumps a whole floor', '#b9ec9c', 5), ...agent('abhi', 'heals at once', '#7be6f2', 6), ...agent('xalxo', 'sees through walls', '#f7cb88', 7)]],
    ['duel', 2, 0, on('duel'), 'hit', [['1v1', 520, 330, -0.2, 99]]],
    ['pairs', 2, 0, on('pairs'), 'hit', [['2v2', 520, 330, -0.2, 99]]],
    ['squad', 2, 0, on('squad'), 'hit', [['4v4', 520, 330, -0.2, 99]]],
    ['twenty', 2, 0, on('twenty'), 'hit', [['or 20', 480, 190, -0.2, 99], ['at once', 640, 150, -0.1, 99, SUN]]],
    ['zip', 4, 0.4, on('zip'), 'zoom', hook('on your phone', 'or your pc', 0.1)],
    ['final', 8, 0, on('final'), 'zoom', hook('be the last', 'one standing', 1.6, 7)],
    ['crew', 8, 0, on('end'), 'hit', end('free. in your browser.')],
  ],
  // Stories
  'story-last-one': [
    ['skydive', 8, 0, on('skydive'), 'cut', hook('20 people', 'drop in', -0.6, 7.4)],
    ['chutes', 4, 0, on('chutes'), 'zoom', []],
    ['zone', 4, 0, on('pickup'), 'whip', [['the zone closes', 470, 104, 0.3, 99]]],
    ['stare', 4, 0, on('stare'), 'hit', [['1 walks out', 400, 118, 0.6, 99, SUN]]],
    ['crew', 8, 0, on('title'), 'hit', end('is it you?')],
  ],
  'story-1v1': [
    ['final', 8, 0, on('final'), 'cut', [...hook('send this to', 'your best friend', -0.6, 3.6), ...hook('then settle it', '1v1', 3.8, 7.3)]],
    ['crew', 8, 0, on('end'), 'hit', end('free. in your browser.')],
  ],
  'story-guns': [
    ['repeater', 4, 0, on('scatter'), 'cut', gun('which gun', 'is yours?', SUN, -0.6)],
    ['bubble', 4, 0, on('bubble'), 'whip', gun('bubble blaster', 'it bursts', '#ffb27a')],
    ['arc', 4, 0, on('arc'), 'hit', gun('arc lance', 'hold it on them', '#9bd0ff')],
    ['tide', 4, 0, on('tide'), 'whip', gun('tide burst', 'three at a time', '#5ff3ee')],
    ['crew', 8, 0, on('end'), 'hit', end('six guns. all free.')],
  ],
}

export const films = Object.fromEntries(Object.entries(FILMS).map(([name, rows]) => {
  let beat = 0
  return [name, rows.map(([take, beats, from, music, into, words]) => {
    const cut = { take, from: from * B, music, into, words, beat, beats, start: beat * B, end: (beat + beats) * B }
    beat += beats
    return cut
  })]
}))
export const lengthOf = (name) => films[name].at(-1).end
