// The cut. Everything is counted in beats of the music, so picture and sound can't drift apart.
export const BPM = 140
export const B = 60 / BPM
export const FPS = 60

const order = [
  ['ocean', 8], ['skydive', 8], ['chutes', 4], ['pickup', 4], ['stare', 4], ['title', 4],
  ['repeater', 8], ['rail', 8], ['scatter', 4], ['bubble', 4], ['arc', 4], ['tide', 4], ['gloo', 4],
  ['agents', 8], ['duel', 2], ['pairs', 2], ['squad', 2], ['twenty', 2],
  ['zip', 8], ['knife', 4], ['zone', 4], ['final', 8], ['end', 16],
]
let beat = 0
export const CUTS = order.map(([name, beats]) => {
  const cut = { name, beat, beats, start: beat * B, end: (beat + beats) * B }
  beat += beats
  return cut
})
export const BEATS = beat
export const DURATION = beat * B
/** The beat a shot starts on. */
export const on = (name) => CUTS.find((cut) => cut.name === name).beat
