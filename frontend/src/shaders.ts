import * as THREE from 'three'

export const PULSE_COUNT = 4

/** Uniforms shared by every shader; updated once per frame. */
export const shared = {
  uTime: { value: 0 },
  uPlayer: { value: new THREE.Vector3() },
  /** 0..1, jumps up with each shot and fades out. */
  uKick: { value: 0 },
  uAspect: { value: 1 },
  /** 0..1, how far the view has moved into a scope's lens. */
  uScope: { value: 0 },
  uScopeColor: { value: new THREE.Color() },
  /** The light that casts the shadows. */
  sun: null as THREE.DirectionalLight | null,
  /** Set when something that casts a shadow has changed. */
  shadowsDirty: false,
  /** Energy waves crossing the map: position, and age from 0 to 1 (1 = finished). */
  uPulses: { value: Array.from({ length: PULSE_COUNT }, () => new THREE.Vector4(0, 0, 0, 1)) },
  uPulseColors: { value: Array.from({ length: PULSE_COUNT }, () => new THREE.Color()) },
}

export const NOISE = /* glsl */ `
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1, 0)), f.x),
      mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 3.1) * 0.15;
  }
`

export const RIBBON = { bolt: 0, rail: 1, lightning: 2 } as const
export const SPRITE = { shockwave: 0, flash: 1, orb: 2 } as const

// Bright parts cover what is behind them and faint parts add to it. Purely additive glows
// turn white against this map's bright sky.
const glowing = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  side: THREE.DoubleSide,
}
const GLOW_OUTPUT = /* glsl */ `
  void outputGlow(vec3 color) {
    float cover = clamp(max(color.r, max(color.g, color.b)) * 0.85, 0.0, 1.0);
    gl_FragColor = vec4(color, cover);
  }
`

/** Camera-facing strips from iStart to iEnd: bolts, sparks, rail beams and lightning. */
export const createRibbonMaterial = () =>
  new THREE.ShaderMaterial({
    ...glowing,
    uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `
      attribute vec3 iStart;
      attribute vec3 iEnd;
      attribute vec3 iColor;
      attribute vec4 iParams; // width, age 0..1, seed, kind
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vParams;
      varying float vLength;
      void main() {
        vec3 axis = iEnd - iStart;
        vLength = max(length(axis), 1e-4);
        vec3 dir = axis / vLength;
        vec3 p = mix(iStart, iEnd, uv.y);
        vec3 side = normalize(cross(dir, cameraPosition - p) + 1e-5);
        p += side * (uv.x - 0.5) * iParams.x;
        vUv = uv;
        vColor = iColor;
        vParams = iParams;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vParams;
      varying float vLength;
      ${NOISE}
      ${GLOW_OUTPUT}
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float along = vUv.y * vLength;
        float age = vParams.y;
        float seed = vParams.z;
        float fade = 1.0 - age;
        float edge = 1.0 - smoothstep(0.6, 1.0, abs(x));
        vec3 color;

        if (vParams.w < 0.5) {
          // Plasma bolt: hot head, flickering tail
          float taper = mix(0.15, 1.0, vUv.y);
          float d = abs(x) / taper;
          float flicker = 0.7 + 0.6 * noise(vec2(along * 5.0 - uTime * 30.0, seed));
          float ends = smoothstep(0.0, 0.5, vUv.y) * (1.0 - smoothstep(0.9, 1.0, vUv.y));
          float glow = exp(-d * d * 5.0) * flicker;
          float core = exp(-d * d * 40.0);
          color = (vColor * glow * 2.0 + vec3(core) * 2.5) * ends * fade;
        } else if (vParams.w < 1.5) {
          // Rail beam: thin core wrapped in two energy helices that unwind as it fades
          float spread = 0.25 + age * 0.55;
          float phase = along * 2.2 - uTime * 6.0 + seed;
          float a = abs(x - sin(phase) * spread);
          float b = abs(x + sin(phase) * spread);
          float core = exp(-x * x * mix(120.0, 900.0, age));
          float helix = exp(-a * a * 160.0) + exp(-b * b * 160.0);
          float mist = exp(-x * x * 5.0) * fbm(vec2(along * 0.8, x * 2.0 + uTime)) * 0.35;
          color = vec3(core) * 4.0 * fade * fade + vColor * (helix * 1.4 + mist) * fade;
        } else {
          // Lightning: two noise-displaced arcs pinned at both ends
          float pin = smoothstep(0.0, 1.2, along) * smoothstep(0.0, 1.0, vLength - along);
          float tick = floor(uTime * 28.0) + seed;
          float main = (fbm(vec2(along * 0.9, tick * 3.7)) - 0.5) * 1.5 * pin;
          float side = (fbm(vec2(along * 1.7 + 40.0, tick * 5.1)) - 0.5) * 1.9 * pin;
          float arc = 0.022 / (abs(x - main) + 0.012);
          float branch = 0.009 / (abs(x - side) + 0.012);
          color = (vColor * (arc + branch) + vec3(arc * arc * 0.5)) * fade;
        }
        outputGlow(color * edge);
      }
    `,
  })

/** Quads: impact shockwaves (flat on the surface), muzzle flashes and plasma orbs. */
export const createSpriteMaterial = () =>
  new THREE.ShaderMaterial({
    ...glowing,
    uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `
      attribute vec3 iPosition;
      attribute vec3 iNormal;
      attribute vec3 iColor;
      attribute vec4 iParams; // size, age 0..1, seed, kind
      varying vec2 vPoint;
      varying vec3 vColor;
      varying vec4 vParams;
      void main() {
        vec2 corner = uv * 2.0 - 1.0;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 p = iPosition;
        if (iParams.w < 0.5) {
          vec3 helper = abs(iNormal.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
          right = normalize(cross(helper, iNormal));
          up = cross(iNormal, right);
          p += iNormal * 0.04;
        }
        p += (right * corner.x + up * corner.y) * iParams.x;
        vPoint = corner;
        vColor = iColor;
        vParams = iParams;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vPoint;
      varying vec3 vColor;
      varying vec4 vParams;
      ${NOISE}
      ${GLOW_OUTPUT}
      // Distance to the nearest edge of a hexagonal cell
      float hexEdge(vec2 p) {
        const vec2 s = vec2(1.0, 1.7320508);
        vec4 c = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
        vec4 h = vec4(p - c.xy * s, p - (c.zw + 0.5) * s);
        vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
        return 0.5 - max(q.x, dot(q, s * 0.5));
      }
      void main() {
        float r = length(vPoint);
        if (r > 1.0) discard;
        float age = vParams.y;
        float fade = 1.0 - age;
        float seed = vParams.z;
        float angle = atan(vPoint.y, vPoint.x);
        vec3 color;

        if (vParams.w < 0.5) {
          // Shockwave: expanding ring that lights up a hex shield pattern behind it
          float front = 1.0 - pow(fade, 3.0);
          float ring = exp(-pow(abs(r - front * 0.9) * 14.0, 2.0));
          float wake = smoothstep(front, front - 0.6, r) * step(r, front);
          float hex = 1.0 - smoothstep(0.02, 0.09, hexEdge(vPoint * 6.0 + seed));
          float ember = exp(-r * r * 45.0) * (0.6 + 0.4 * noise(vPoint * 20.0));
          color = vColor * (ring * 1.6 + hex * wake * 1.1) * fade * fade;
          color += (vColor + 0.5) * ember * 3.0 * fade;
        } else if (vParams.w < 1.5) {
          // Muzzle flash: jagged star
          float spikes = pow(noise(vec2(angle * 2.5 + seed, seed)), 2.0);
          float star = smoothstep(0.25 + spikes * 0.75, 0.0, r);
          color = (vColor * star * 2.5 + vec3(exp(-r * r * 40.0)) * 4.0) * fade;
        } else {
          // Plasma orb: swirling surface with a bright rim
          vec2 swirl = vPoint * 2.5 + vec2(cos(uTime * 3.0 + seed), sin(uTime * 2.6 + seed));
          float plasma = fbm(swirl + fbm(swirl * 1.5 - uTime * 1.5) * 2.0);
          float body = 1.0 - smoothstep(0.6, 0.68, r);
          float rim = exp(-pow(abs(r - 0.6) * 11.0, 2.0));
          float halo = exp(-r * r * 4.0) * (1.0 - smoothstep(0.8, 1.0, r)) * 0.6;
          color = vColor * (body * plasma * 2.2 + rim * 1.8 + halo);
          color += vec3(pow(plasma, 4.0) * body * 3.0);
        }
        outputGlow(color);
      }
    `,
  })

export type GunUniforms = {
  uReveal: { value: number }
  uHeat: { value: number }
  uGlow: { value: THREE.Color }
  /** Gun extent along its barrel, in gun space (muzzle, stock). */
  uSpan: { value: THREE.Vector2 }
}

/**
 * Adds to a gun's own material: a hologram-style build-up when it is drawn, energy pulses that
 * run down the barrel while firing, and a rim light. Also squeezes the gun's depth so that it
 * never pokes into walls.
 */
export function applyGunShader(material: THREE.Material, uniforms: GunUniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uTime: shared.uTime })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGun;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        vGun = position;
        gl_Position.z = (gl_Position.z + gl_Position.w) * 0.02 - gl_Position.w;
      `,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime, uReveal, uHeat;
        uniform vec3 uGlow;
        uniform vec2 uSpan;
        varying vec3 vGun;
        ${NOISE}
      `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        // 0 at the stock, 1 at the muzzle
        float along = (uSpan.y - vGun.z) / (uSpan.y - uSpan.x);
        if (uReveal < 1.0) {
          float cut = uReveal * 1.35 - along - noise(vGun.xy * 60.0 + vGun.z * 40.0) * 0.25;
          if (cut < 0.0) discard;
          float scan = 0.6 + 0.4 * sin(vGun.y * 400.0 + uTime * 40.0);
          totalEmissiveRadiance += uGlow * (exp(-cut * 30.0) * 5.0 + exp(-cut * 6.0) * scan);
        }
        float rim = pow(max(1.0 - abs(dot(normalize(vViewPosition), normal)), 0.0), 3.0);
        float pulse = pow(0.5 + 0.5 * sin(along * 16.0 - uTime * 24.0), 8.0);
        totalEmissiveRadiance += uGlow * (rim * (0.1 + uHeat * 0.6) + pulse * uHeat * 0.25);
      `,
      )
  }
}

/** Only squeezes the depth, for devices that get none of the effects. */
export function keepInFront(material: THREE.Material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\ngl_Position.z = (gl_Position.z + gl_Position.w) * 0.02 - gl_Position.w;',
    )
  }
}

/** Final screen pass: vignette, colour fringing that spikes with each shot, and the scope lens. */
export const gradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRich: { value: 0 },
    uPixel: { value: new THREE.Vector2() },
    uKick: { value: 0 },
    uAspect: { value: 1 },
    uScope: { value: 0 },
    uScopeColor: { value: new THREE.Color() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uKick, uAspect, uScope, uRich;
    uniform vec2 uPixel;
    uniform vec3 uScopeColor;
    varying vec2 vUv;
    float stroke(float distance, float width) {
      return 1.0 - smoothstep(width, width + 0.0025, abs(distance));
    }
    void main() {
      vec2 offset = vUv - 0.5;
      float r2 = dot(offset, offset);
      vec2 lens = offset * vec2(uAspect, 1.0) / 0.43; // 1 at the rim of the scope
      float r = length(lens);
      float bulge = smoothstep(0.55, 1.0, r) * uScope;
      vec2 uv = vUv - offset * bulge * 0.12;
      vec2 shift = offset * (r2 * uKick * 0.035 + bulge * 0.02);
      vec3 color = vec3(
        texture2D(tDiffuse, uv + shift).r,
        texture2D(tDiffuse, uv).g,
        texture2D(tDiffuse, uv - shift).b
      );
      if (uRich > 0.0) {
        // Crisper, with more contrast, cool shadows and warm light
        vec3 around = texture2D(tDiffuse, uv + vec2(uPixel.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(uPixel.x, 0.0)).rgb
          + texture2D(tDiffuse, uv + vec2(0.0, uPixel.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, uPixel.y)).rgb;
        color = max(color + clamp((color - around * 0.25) * 0.3, -0.05, 0.05), 0.0);
        color = 0.2 * pow(color / 0.2, vec3(1.07));
        float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        color = max(mix(vec3(luma), color, 1.08), 0.0);
        color *= mix(vec3(0.93, 0.99, 1.1), vec3(1.05, 1.0, 0.94), smoothstep(0.02, 0.7, luma));
      }
      color *= 1.0 - r2 * 0.55;

      if (uScope > 0.0) {
        // Cross with a gap in the middle, range ticks below it, and an inner ring
        float cross_ = max(stroke(lens.x, 0.0015), stroke(lens.y, 0.0015)) * step(0.07, r);
        float ticks = stroke(fract(-lens.y * 8.0) / 8.0 - 0.0625, 0.0015)
          * step(abs(lens.x), 0.035) * step(lens.y, -0.07) * step(-0.7, lens.y);
        float ring = stroke(r - 0.5, 0.0015) * 0.5 + stroke(r - 0.985, 0.006);
        color = mix(color, uScopeColor * 1.6, max(max(cross_ * 0.75, ticks), ring) * uScope);
        color *= 1.0 - smoothstep(0.985, 1.0, r) * uScope;
        color *= 1.0 - smoothstep(0.7, 1.0, r) * 0.6 * uScope;
      }
      gl_FragColor = vec4(color, 1.0);
    }
  `,
}
