// Puts the takes together: cuts, transitions, colour, interface, words.
import { B, CUTS, DURATION, FPS } from './timeline.mjs'
import { draw } from './titles.js'

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }
const [W, H] = [1920, 1080]

// How a shot comes in. whip: across, with a smear; zoom: through it; hit: a flash and a jolt on the beat
const INTO = {
  skydive: ['hit', 0.6], chutes: ['zoom', 0.8], pickup: ['whip', 1], stare: ['cut', 0], title: ['hit', 1.5],
  repeater: ['zoom', 1], rail: ['whip', -1], scatter: ['hit', 1], bubble: ['whip', 1], arc: ['hit', 0.7], tide: ['whip', -1], gloo: ['zoom', 0.7],
  agents: ['hit', 1], duel: ['hit', 0.7], pairs: ['hit', 0.7], squad: ['hit', 0.7], twenty: ['hit', 0.7], zip: ['zoom', 1.2], knife: ['whip', 1], zone: ['hit', 0.7], final: ['zoom', 1], end: ['hit', 1.4],
}
// Jolts inside a shot, on beats from its start
const JOLTS = { chutes: [1, 2, 3], title: [1, 2, 3], rail: [4], agents: [1, 2, 3, 4, 5, 6, 7], final: [7.4], end: [12] }
/** Per shot: brightness, contrast, colour. */
const GRADE = { stare: [0.97, 1.08, 1.0], title: [0.86, 1.14, 1.12], twenty: [0.9, 1.12, 1.12], skydive: [1, 1.1, 1.12], final: [0.92, 1.12, 1.08], duel: [0.9, 1.14, 1.12], end: [0.88, 1.08, 1.06], ocean: [0.96, 1.1, 1.1] }

const canvas = document.querySelector('canvas')
const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: false })
const program = gl.createProgram()
for (const [type, source] of [[gl.VERTEX_SHADER, `#version 300 es
out vec2 uv;void main(){vec2 p=vec2(gl_VertexID%2,gl_VertexID/2)*2.;uv=p;gl_Position=vec4(p*2.-1.,0,1);}`], [gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
in vec2 uv;out vec4 o;
uniform sampler2D shot,hud,words;
uniform float hasHud,zoom,whip,smear,rush,split,light,flash,black,seed,bars;
uniform vec2 shake;uniform vec3 grade;
vec2 mirror(vec2 p){return 1.-abs(1.-mod(p,2.));}
vec3 at(vec2 p){p=mirror(p);vec3 c=texture(shot,p).rgb;if(hasHud>.5){vec4 h=texture(hud,p);c=mix(c,h.rgb,h.a);}return c*c;}
float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
  vec2 p=(vec2(uv.x,1.-uv.y)-.5)/zoom+.5+shake+vec2(whip,0);
  vec2 away=p-.5;
  vec3 c=vec3(0);
  if(smear+rush>.0005){
    float k=noise(gl_FragCoord.xy+seed),sum=0.;
    for(int i=0;i<28;i++){float s=(float(i)+k)/28.-.5;vec2 q=p+vec2(smear*s,0)+away*rush*s;c+=at(q);sum+=1.;}
    c/=sum;
  }else c=at(p);
  if(split>.0002){vec2 d=away*split*2.;c.r=at(p+d).r;c.b=at(p-d).b;}
  c=sqrt(max(c,0.));
  // Colour: brightness, contrast around the middle, saturation; the light goes warm, the dark blue
  // Darker in the middle, but white stays white
  c=pow(c,vec3(1.+(1.-grade.x)*3.2))*light;
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,grade.z);
  c=clamp(c,0.,1.);
  vec3 curve=c*c*(3.-2.*c);
  c=mix(c,curve,(grade.y-1.)*2.6);
  c+=mix(vec3(-.006,.002,.02),vec3(.016,.006,-.014),l);
  vec2 v=uv-.5;c*=1.-dot(v,v)*.42;
  c=mix(c,vec3(1.,.985,.95),flash);
  c*=1.-black;
  float edge=step(bars,uv.y)*step(uv.y,1.-bars);c*=edge;
  vec4 w=texture(words,vec2(uv.x,1.-uv.y));
  c=c*(1.-w.a)+w.rgb;
  o=vec4(c+(noise(gl_FragCoord.yx+seed*1.7)-.5)*.012,1);
}`]]) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
  gl.attachShader(program, shader)
}
gl.linkProgram(program)
gl.useProgram(program)
const place = (name) => gl.getUniformLocation(program, name)
const U = Object.fromEntries(['hasHud', 'zoom', 'whip', 'smear', 'rush', 'split', 'light', 'flash', 'black', 'seed', 'bars'].map((name) => [name, place(name)]))
const texture = (unit, name) => {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const [key, value] of [['MIN_FILTER', gl.LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${key}`], value)
  gl.uniform1i(place(name), unit)
}
texture(0, 'shot'); texture(1, 'hud'); texture(2, 'words')
const words = new OffscreenCanvas(W, H).getContext('2d')
const pixels = new Uint8Array(W * H * 4)
await document.fonts.load("100px 'Dune Rise'")

const get = async (name, n) => { const response = await fetch(`/take/${name}/${n}`); return response.status === 200 ? new Uint8Array(await response.arrayBuffer()) : null }

/** What the camera and the light do at this moment of the cut. */
function look(time) {
  const index = CUTS.findLastIndex(({ start }) => time >= start - 1e-6), cut = CUTS[index], next = CUTS[index + 1]
  const t = time - cut.start, left = cut.end - time, k = { zoom: 1, whip: 0, smear: 0, rush: 0, split: 0, light: 1, flash: 0, black: 0, bars: 0, shake: [0, 0] }
  const jolt = (age, power) => {
    if (age < 0 || age > 0.5) return
    const f = Math.exp(-age / 0.085)
    k.zoom *= 1 + 0.05 * power * f
    k.split += 0.006 * power * f
    k.light += 0.16 * power * f
    k.shake[0] += Math.sin(age * 95) * 0.0045 * power * f
    k.shake[1] += Math.cos(age * 83) * 0.006 * power * f
  }
  const [kind, power] = INTO[cut.name] ?? ['cut', 0]
  if (kind === 'hit') { jolt(t, power); k.flash = Math.max(k.flash, 0.34 * Math.min(1, power) * Math.exp(-t / 0.05)) }
  if (kind === 'whip' && t < 0.2) { const f = (1 - t / 0.2) ** 3; k.whip = 0.55 * power * f; k.smear = 0.55 * f }
  if (kind === 'zoom' && t < 0.26) { const f = (1 - t / 0.26) ** 3; k.zoom *= 1 + 0.55 * power * f; k.rush = 0.55 * power * f }
  const [leave, much] = INTO[next?.name] ?? ['cut', 0]
  if (leave === 'whip' && left < 0.13) { const f = (1 - left / 0.13) ** 3; k.whip = -0.5 * much * f; k.smear = 0.5 * f }
  if (leave === 'zoom' && left < 0.15) { const f = (1 - left / 0.15) ** 3; k.zoom *= 1 + 0.35 * much * f; k.rush = 0.45 * much * f }
  for (const beat of JOLTS[cut.name] ?? []) jolt(t - beat * B, cut.name === 'rail' || cut.name === 'end' ? 1.2 : 0.7)
  // Letterboxed while the story is told; the bars leave with the name
  const title = CUTS.find(({ name }) => name === 'title').start, final = CUTS.find(({ name }) => name === 'final')
  if (time < title) k.bars = 0.093
  else k.bars = 0.093 * (1 - smooth((time - title) / 0.25))
  if (cut === final) k.bars = 0.093 * smooth((t - 0.9 * B) / 0.35)
  if (cut.name === 'ocean') k.black = 1 - smooth(t / 0.9)
  if (cut.name === 'pickup') k.black = smooth((0.2 - left) / 0.06)
  if (cut.name === 'stare') k.black = 1 - smooth(t / 0.4) + smooth((0.16 - left) / 0.04)
  if (cut === final) k.black = smooth((0.22 - left) / 0.05)
  if (!next) k.black = smooth((t - 14.4 * B) / (1.4 * B))
  k.black = clamp(k.black)
  return { cut, t, k }
}

window.compose = async (n) => {
  const time = n / FPS
  const { cut, t, k } = look(time)
  // The nearest frame of the take: a cut can fall between two frames of the film
  const frame = Math.round(t * FPS)
  const [shot, hud] = await Promise.all([get(cut.name, frame), get(`${cut.name}.hud`, frame)])
  const upload = (unit, data) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, data) }
  if (shot) upload(0, shot)
  if (hud) upload(1, hud)
  draw(words, time)
  words.globalAlpha = 1
  gl.activeTexture(gl.TEXTURE2)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, words.canvas)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  for (const name in U) if (name in k) gl.uniform1f(U[name], k[name])
  gl.uniform1f(U.hasHud, hud ? 1 : 0)
  gl.uniform1f(U.seed, (n * 5.588238) % 64)
  gl.uniform2f(place('shake'), ...k.shake)
  gl.uniform3f(place('grade'), ...(GRADE[cut.name] ?? [0.98, 1.1, 1.08]))
  gl.viewport(0, 0, W, H)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  if (cut.name === 'end' && time > DURATION) return
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  await fetch('/done', { method: 'POST', body: pixels })
}
window.ready = true
