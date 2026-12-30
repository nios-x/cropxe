import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import { DEPTH, fullScreenVertex as vertexShader } from './atmosphere'
import { SUN_DIRECTION } from './environment'
import { SEA_LEVEL } from './shared/constants'
import { shared } from './shaders'

/** Sixteen values spread over every block of 4 by 4 pixels, so that averaging a block hides them. */
const GRAIN = /* glsl */ `
  float grain2(vec2 p) { p = floor(p); return fract(p.x * 0.5 + p.y * p.y * 0.75); }
  float grain(vec2 p) { return grain2(p * 0.5) * 0.25 + grain2(p) + 0.03125; }
`

/** Light that bounces off nearby surfaces and takes on their colour (rgb), and how open a place is (a). */
const bounceFragment = /* glsl */ `
  ${DEPTH}
  ${GRAIN}
  uniform sampler2D tDiffuse;
  uniform vec2 uPixel, uScale;
  const float REACH = 3.2;
  const int SAMPLES = 20;
  void main() {
    vec3 at = seenAt(vUv);
    float fade = 1.0 - smoothstep(60.0, 130.0, -at.z);
    if (fade <= 0.0 || -at.z < 0.7) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    // Differences towards the nearer neighbour, so that edges stay clean
    vec3 r = seenAt(vUv + vec2(uPixel.x, 0.0)) - at, l = at - seenAt(vUv - vec2(uPixel.x, 0.0));
    vec3 u = seenAt(vUv + vec2(0.0, uPixel.y)) - at, d = at - seenAt(vUv - vec2(0.0, uPixel.y));
    vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    vec2 reach = min(uScale * REACH / -at.z, vec2(0.3));
    float noise = grain(gl_FragCoord.xy);
    vec3 light = vec3(0.0);
    float shade = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float away = (float(i) + noise) / float(SAMPLES);
      float angle = (float(i) + noise) * 2.39996;
      vec2 uv = vUv + vec2(cos(angle), sin(angle)) * reach * away * away;
      float depth = texture2D(tDepth, uv).r;
      if (depth >= 0.99999) continue;
      vec3 to = seenAt(uv, depth) - at;
      float far = length(to);
      float facing = max(0.0, dot(normal, to) / max(far, 1e-3) - 0.08);
      shade += facing * smoothstep(1.7, 0.3, far);
      light += min(texture2D(tDiffuse, uv).rgb, vec3(1.6)) * facing * smoothstep(REACH * 1.3, 0.2, far);
    }
    gl_FragColor = vec4(light / float(SAMPLES) * fade, 1.0 - clamp(shade / float(SAMPLES) * 2.3, 0.0, 0.85) * fade);
  }
`

/** Sunlight caught by the air. It follows the real shadows, so shafts come through every gap. */
const shaftFragment = /* glsl */ `
  ${DEPTH}
  ${GRAIN}
  uniform highp sampler2DShadow uShadow;
  uniform mat4 uShadowMatrix, uCameraWorld;
  uniform vec3 uSunward;
  const float FURTHEST = 62.0;
  const int STEPS = 22;
  void main() {
    vec3 seen = seenAt(vUv);
    vec3 direction = mat3(uCameraWorld) * normalize(seen);
    float reach = min(length(seen), FURTHEST);
    vec3 eye = uCameraWorld[3].xyz;
    float stride = reach / float(STEPS);
    float noise = grain(gl_FragCoord.xy);
    float sum = 0.0;
    for (int i = 0; i < STEPS; i++) {
      float along = (float(i) + noise) * stride;
      vec3 p = eye + direction * along;
      vec3 place = (uShadowMatrix * vec4(p, 1.0)).xyz;
      vec2 inside = step(vec2(0.0), place.xy) * step(place.xy, vec2(1.0));
      float lit = inside.x * inside.y > 0.0 ? texture(uShadow, place) : 1.0;
      sum += lit * exp(-max(p.y, 0.0) * 0.045) * (1.0 - along / FURTHEST * 0.6);
    }
    // Air scatters most of the light onwards, so it glows when you look towards the sun
    float toSun = dot(direction, uSunward);
    float phase = 0.014 + 0.17 * pow(max(toSun, 0.0), 3.0) + 0.24 * pow(max(toSun, 0.0), 16.0);
    // The sky is painted with its glow already
    if (texture2D(tDepth, vUv).r >= 0.99999) phase *= 0.3;
    gl_FragColor = vec4(sum * stride * 0.075 * phase, 0.0, 0.0, 1.0);
  }
`

const applyFragment = /* glsl */ `
  ${DEPTH}
  uniform vec2 uPixel;
  uniform float uTime;
  uniform mat4 uCameraWorld, uView, uProject;
  uniform sampler2D tDiffuse, tBounce, tShaft;

  /** What the sea mirrors: follows the reflected view until it goes behind something on the screen. */
  vec4 mirrored(vec3 from, vec3 direction) {
    float along = 0.4, stride = 0.5;
    for (int i = 0; i < 36; i++) {
      vec3 p = from + direction * along;
      vec4 clip = uProject * vec4(p, 1.0);
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
      if (p.z > -0.5 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float depth = texture2D(tDepth, uv).r;
      float behind = seenAt(uv, depth).z - p.z;
      if (depth < 0.99999 && behind > 0.0 && behind < stride * 1.6 + 0.4) {
        vec2 edge = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(1.0), vec2(0.88), uv);
        return vec4(texture2D(tDiffuse, uv).rgb, edge.x * edge.y);
      }
      along += stride;
      stride *= 1.11;
    }
    return vec4(0.0);
  }

  void main() {
    vec3 at = seenAt(vUv);
    // Smooths out the grain, but not across edges
    vec4 bounce = vec4(0.0);
    float weights = 0.0;
    for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) {
      vec2 uv = vUv + (vec2(x, y) - 0.5) * uPixel;
      float weight = exp(-abs(seenAt(uv).z - at.z) * 4.0 / max(1.0, -at.z * 0.12)) + 1e-4;
      bounce += texture2D(tBounce, uv) * weight;
      weights += weight;
    }
    bounce /= weights;
    // Halfway between pixels, so that four of these cover the same block of sixteen
    float shaft = 0.0;
    for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2) shaft += texture2D(tShaft, vUv + vec2(x, y) * uPixel).r * 0.25;

    vec4 color = texture2D(tDiffuse, vUv);
    vec3 world = (uCameraWorld * vec4(at, 1.0)).xyz;
    float away = length(at);
    if (abs(world.y - ${SEA_LEVEL.toFixed(2)}) < 0.02 + away * 0.0004 && away < 260.0) {
      vec2 p = world.xz;
      float calm = 0.022 / (1.0 + away * 0.03);
      vec3 normal = normalize(vec3(
        (sin(p.x * 1.7 + uTime * 1.3) + sin(p.x * 0.6 - p.y * 1.9 + uTime * 1.7)) * calm, 1.0,
        (sin(p.y * 1.5 - uTime * 1.1) + sin(p.y * 0.7 + p.x * 2.1 + uTime * 1.5)) * calm));
      vec3 view = normalize(world - uCameraWorld[3].xyz);
      float fresnel = 0.06 + 0.94 * pow(1.0 - clamp(-dot(view, normal), 0.0, 1.0), 5.0);
      vec3 direction = reflect(view, normal);
      direction.y = abs(direction.y) + 0.01;
      vec4 found = mirrored(at, mat3(uView) * normalize(direction));
      color.rgb = mix(color.rgb, found.rgb, found.a * clamp(fresnel * 1.15, 0.0, 0.85));
    } else {
      // The surface's own colour decides how much of the bounced light it gives back
      vec3 tint = color.rgb / (max(color.r, max(color.g, color.b)) + 0.15);
      color.rgb *= mix(vec3(0.08, 0.11, 0.18), vec3(1.0), bounce.a);
      color.rgb += bounce.rgb * mix(vec3(0.3), tint, 0.8) * 2.4;
    }
    color.rgb += vec3(1.0, 0.82, 0.56) * shaft;
    gl_FragColor = color;
  }
`

/**
 * The light of extreme graphics: bounced light, shafts of sunlight and reflections on the sea.
 * Has to come straight after the scene has been drawn, as it needs its depth.
 */
export class ExtremePass extends Pass {
  private camera: THREE.Camera
  private uniforms = {
    tDepth: { value: null as THREE.Texture | null },
    tDiffuse: { value: null as THREE.Texture | null },
    tBounce: { value: null as THREE.Texture | null },
    tShaft: { value: null as THREE.Texture | null },
    uUnproject: { value: new THREE.Matrix4() },
    uProject: { value: new THREE.Matrix4() },
    uView: { value: new THREE.Matrix4() },
    uCameraWorld: { value: new THREE.Matrix4() },
    uPixel: { value: new THREE.Vector2() },
    uScale: { value: new THREE.Vector2() },
    uShadow: { value: null as THREE.Texture | null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uSunward: { value: SUN_DIRECTION },
    uTime: shared.uTime,
  }
  private bounced = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
  private shafts = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false })
  private quads = [bounceFragment, shaftFragment, applyFragment].map(
    (fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms, depthTest: false, depthWrite: false })),
  )

  constructor(camera: THREE.Camera) {
    super()
    this.camera = camera
    this.uniforms.tBounce.value = this.bounced.texture
    this.uniforms.tShaft.value = this.shafts.texture
  }

  override setSize(width: number, height: number) {
    this.bounced.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
    this.shafts.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
    this.uniforms.uPixel.value.set(2 / width, 2 / height)
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const { uniforms, camera } = this
    const { projectionMatrix, projectionMatrixInverse, matrixWorldInverse, matrixWorld } = camera
    uniforms.tDepth.value = readBuffer.depthTexture
    uniforms.tDiffuse.value = readBuffer.texture
    uniforms.uUnproject.value.copy(projectionMatrixInverse)
    uniforms.uProject.value.copy(projectionMatrix)
    uniforms.uView.value.copy(matrixWorldInverse)
    uniforms.uCameraWorld.value.copy(matrixWorld)
    uniforms.uScale.value.set(projectionMatrix.elements[0] / 2, projectionMatrix.elements[5] / 2)
    const shadow = shared.sun?.shadow
    uniforms.uShadow.value = shadow?.map?.depthTexture ?? null
    if (shadow) uniforms.uShadowMatrix.value.copy(shadow.matrix)

    const [bounce, shaft, apply] = this.quads
    renderer.setRenderTarget(this.bounced)
    bounce.render(renderer)
    renderer.setRenderTarget(this.shafts)
    if (uniforms.uShadow.value) shaft.render(renderer)
    else renderer.clear()
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    apply.render(renderer)
  }

  override dispose() {
    this.bounced.dispose()
    this.shafts.dispose()
    for (const { material } of this.quads) (material as THREE.Material).dispose()
  }
}
