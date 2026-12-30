import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import { SUN_DIRECTION } from './environment'

export const fullScreenVertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
/** Where the things on the screen are, as seen from the camera. */
export const DEPTH = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uUnproject;
  varying vec2 vUv;
  vec3 seenAt(vec2 uv, float depth) {
    vec4 at = uUnproject * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
    return at.xyz / at.w;
  }
  vec3 seenAt(vec2 uv) { return seenAt(uv, texture2D(tDepth, uv).r); }
`

/**
 * Soft shadows in corners and under things (red), and beams of sunlight past whatever is in front
 * of the sun (green). Both are worked out from the depth of the picture, at half its size.
 */
const gatherShader = {
  vertexShader: fullScreenVertex,
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uUnproject: { value: new THREE.Matrix4() },
    uPixel: { value: new THREE.Vector2() },
    uScale: { value: new THREE.Vector2() },
    uSun: { value: new THREE.Vector3() },
  },
  fragmentShader: /* glsl */ `
    ${DEPTH}
    uniform vec2 uPixel, uScale;
    uniform vec3 uSun; // where it is on the screen, and how far it is in view
    const float REACH = 1.1;
    void main() {
      float depth = texture2D(tDepth, vUv).r;
      vec3 at = seenAt(vUv, depth);
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

      float open = 1.0;
      float fade = 1.0 - smoothstep(45.0, 110.0, -at.z);
      if (fade > 0.0 && -at.z > 0.7) {
        // Differences towards the nearer neighbour, so that edges stay clean
        vec3 r = seenAt(vUv + vec2(uPixel.x, 0.0)) - at, l = at - seenAt(vUv - vec2(uPixel.x, 0.0));
        vec3 u = seenAt(vUv + vec2(0.0, uPixel.y)) - at, d = at - seenAt(vUv - vec2(0.0, uPixel.y));
        vec3 normal = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        vec2 reach = min(uScale * REACH / -at.z, vec2(0.16));
        float shade = 0.0;
        for (int i = 0; i < 12; i++) {
          float away = (float(i) + grain) / 12.0;
          float angle = (float(i) + grain) * 2.39996;
          vec3 to = seenAt(vUv + vec2(cos(angle), sin(angle)) * reach * away) - at;
          float far = length(to);
          shade += max(0.0, dot(normal, to) / max(far, 1e-3) - 0.12) * smoothstep(REACH * 1.6, REACH * 0.4, far);
        }
        open = 1.0 - clamp(shade / 12.0 * 1.9, 0.0, 0.8) * fade;
      }

      float beam = 0.0;
      if (uSun.z > 0.0) {
        vec2 step_ = (uSun.xy - vUv) / 20.0;
        vec2 uv = vUv + step_ * grain;
        for (int i = 0; i < 20; i++) {
          vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
          vec2 off = (uv - uSun.xy) * vec2(uScale.y / uScale.x, 1.0);
          beam += step(0.99999, texture2D(tDepth, uv).r) * inside.x * inside.y * exp(-dot(off, off) * 9.0);
          uv += step_;
        }
        beam *= uSun.z / 20.0;
      }
      gl_FragColor = vec4(open, beam, 0.0, 1.0);
    }
  `,
}

const applyShader = {
  vertexShader: fullScreenVertex,
  uniforms: {
    tDepth: gatherShader.uniforms.tDepth,
    uUnproject: gatherShader.uniforms.uUnproject,
    uPixel: gatherShader.uniforms.uPixel,
    tDiffuse: { value: null as THREE.Texture | null },
    tGathered: { value: null as THREE.Texture | null },
  },
  fragmentShader: /* glsl */ `
    ${DEPTH}
    uniform vec2 uPixel;
    uniform sampler2D tDiffuse, tGathered;
    void main() {
      // Smooths out the grain, but not across edges
      float here = seenAt(vUv).z;
      vec2 sum = vec2(0.0);
      float weights = 0.0;
      for (int x = -1; x <= 2; x++) for (int y = -1; y <= 2; y++) {
        vec2 uv = vUv + (vec2(x, y) - 0.5) * uPixel;
        float weight = exp(-abs(seenAt(uv).z - here) * 4.0 / max(1.0, -here * 0.12)) + 1e-4;
        sum += texture2D(tGathered, uv).rg * weight;
        weights += weight;
      }
      sum /= weights;
      vec4 color = texture2D(tDiffuse, vUv);
      // What little light there is in corners comes from the sky
      color.rgb *= mix(vec3(0.1, 0.13, 0.2), vec3(1.0), sum.r);
      color.rgb += vec3(1.0, 0.8, 0.52) * sum.g * 0.55;
      gl_FragColor = color;
    }
  `,
}

/** Has to come straight after the scene has been drawn, as it needs its depth. */
export class AtmospherePass extends Pass {
  private camera: THREE.Camera
  private gathered = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
  private gather = new FullScreenQuad(new THREE.ShaderMaterial(gatherShader))
  private apply = new FullScreenQuad(new THREE.ShaderMaterial(applyShader))

  constructor(camera: THREE.Camera) {
    super()
    this.camera = camera
  }

  override setSize(width: number, height: number) {
    this.gathered.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
    gatherShader.uniforms.uPixel.value.set(2 / width, 2 / height)
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const { tDepth, uUnproject, uScale, uSun } = gatherShader.uniforms
    const { projectionMatrix, projectionMatrixInverse, matrixWorldInverse } = this.camera
    tDepth.value = readBuffer.depthTexture
    uUnproject.value.copy(projectionMatrixInverse)
    uScale.value.set(projectionMatrix.elements[0] / 2, projectionMatrix.elements[5] / 2)
    const sun = SUN_DIRECTION.clone().transformDirection(matrixWorldInverse)
    const facing = -sun.z
    sun.applyMatrix4(projectionMatrix)
    uSun.value.set(sun.x / 2 + 0.5, sun.y / 2 + 0.5, THREE.MathUtils.smoothstep(facing, 0.25, 0.7))

    renderer.setRenderTarget(this.gathered)
    this.gather.render(renderer)
    applyShader.uniforms.tDiffuse.value = readBuffer.texture
    applyShader.uniforms.tGathered.value = this.gathered.texture
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.apply.render(renderer)
  }

  override dispose() {
    this.gathered.dispose()
    for (const { material } of [this.gather, this.apply]) (material as THREE.Material).dispose()
  }
}
