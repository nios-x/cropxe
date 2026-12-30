import * as THREE from 'three'
import { SEA_LEVEL } from './shared/constants'
import { settings } from './settings'
import { NOISE, PULSE_COUNT, shared } from './shaders'

export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.62, 0.42).normalize()

const glslVec3 = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`

/** Sky colour in a direction. Shared, so haze and reflections always match the real sky. */
export const SKY = /* glsl */ `
  const vec3 SUN = ${glslVec3(SUN_DIRECTION)};
  vec3 skyColor(vec3 dir) {
    float height = max(dir.y, 0.0);
    vec3 color = mix(vec3(0.55, 0.78, 0.95), vec3(0.06, 0.24, 0.68), 1.0 - exp(-height * 2.8));
    float toSun = max(dot(dir, SUN), 0.0);
    return color + vec3(1.0, 0.66, 0.34) * (pow(toSun, 5.0) * 0.22 + pow(toSun, 48.0) * 0.4);
  }
  /** Distance haze that takes on the colour of the sky behind it. */
  vec3 addHaze(vec3 color, vec3 world) {
    vec3 toPoint = world - cameraPosition;
    float distance3d = length(toPoint);
    vec3 dir = toPoint / max(distance3d, 1e-3);
    float amount = 1.0 - exp(-max(distance3d - 25.0, 0.0) * 0.0024);
    return mix(color, skyColor(normalize(vec3(dir.x, max(dir.y, 0.03), dir.z))), amount * 0.85);
  }
`

type Surface = {
  /** Height attribute drives wind when set: how far it sways, and how far the player bends it. */
  wind?: { strength: number; bend: number }
  /** Sand and soil get wind ripples and glints. */
  sandy?: boolean
}

/**
 * The shader every object in the map goes through. On top of the original textures it adds
 * drifting cloud shadows, surface variation, a sky-lit rim, wet shores, underwater caustics,
 * energy waves from the guns, and distance haze.
 */
export function applyEnvironmentShader(material: THREE.Material, { wind, sandy }: Surface) {
  const detailed = settings.get().graphics === 'high' && !wind
  if (detailed) for (const map of Object.values(material)) if (map instanceof THREE.Texture) map.anisotropy = 8
  material.defines = { ...material.defines, ...(detailed && { DETAILED: 1 }), ...(wind && { WINDY: 1 }), ...(sandy && { SANDY: 1 }) }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime: shared.uTime,
      uPlayer: shared.uPlayer,
      uPulses: shared.uPulses,
      uPulseColors: shared.uPulseColors,
      uWind: { value: new THREE.Vector2(wind?.strength, wind?.bend) },
    })

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vWorld;
        #ifdef WINDY
          attribute float sway;
          uniform float uTime;
          uniform vec3 uPlayer;
          uniform vec2 uWind;
          varying float vSway;
        #endif
      `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        #ifdef WINDY
          float lift = sway * sway;
          float gust = sin(position.x * 0.12 + position.z * 0.09 + uTime * 1.1) * 0.6 + 0.6;
          float ripple = sin(position.x * 0.9 + position.z * 1.3 + uTime * 3.2);
          transformed.xz += vec2(0.8, 0.5) * (gust + ripple * 0.35) * uWind.x * lift;
          vec2 away = position.xz - uPlayer.xz;
          float distance2d = length(away);
          float press = smoothstep(2.4, 0.3, distance2d) * lift * uWind.y;
          transformed.xz += away / max(distance2d, 0.05) * press;
          transformed.y -= press * 0.9;
          vSway = sway;
        #endif
        vWorld = transformed; // scenery is merged in world space
      `,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec4 uPulses[${PULSE_COUNT}]; // position, age 0..1
        uniform vec3 uPulseColors[${PULSE_COUNT}];
        varying vec3 vWorld;
        #ifdef WINDY
          varying float vSway;
        #endif
        ${NOISE}
        ${SKY}
        float roughSurface(vec2 p) { return noise(p * 2.3) * 0.6 + noise(p * 6.1 + 4.7) * 0.4; }
        float caustics(vec2 p) {
          vec2 q = p + vec2(noise(p * 0.9 + uTime * 0.5), noise(p * 0.9 - uTime * 0.4)) * 1.6;
          return pow(1.0 - abs(noise(q * 1.1) * 2.0 - 1.0), 6.0);
        }
      `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        float patches = noise(vWorld.xz * 0.09 + vWorld.y * 0.2);
        float grain = noise((vWorld.xz + vWorld.y * 0.7) * 3.1);
        diffuseColor.rgb *= 0.86 + patches * 0.2 + grain * 0.08;
        #ifdef SANDY
          float dunes = sin(vWorld.x * 2.2 + vWorld.z * 3.4 + noise(vWorld.xz * 0.6) * 7.0);
          diffuseColor.rgb *= 1.0 + dunes * 0.045;
        #endif
        #ifdef WINDY
          // Dark roots, sunlit tips
          diffuseColor.rgb *= mix(vec3(0.5, 0.62, 0.55), vec3(1.2, 1.16, 0.85), vSway);
        #endif
        // Shoreline: surfaces near the water are dark and glossy
        float tide = ${SEA_LEVEL.toFixed(2)} + 0.35 + sin(uTime * 0.7 + vWorld.x * 0.08) * 0.12;
        float wet = 1.0 - smoothstep(tide, tide + 0.45, vWorld.y);
        diffuseColor.rgb *= 1.0 - wet * 0.35;
      `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        #ifdef DETAILED
          // Gentle bumps and worn patches, so that surfaces aren't perfectly smooth from close by.
          // They fade out before they get smaller than a pixel, where they would shimmer.
          vec3 upright = inverseTransformDirection(normal, viewMatrix);
          vec3 face = abs(upright);
          vec2 spot = face.y > 0.6 ? vWorld.xz : face.x > face.z ? vWorld.zy : vWorld.xy;
          float clear_ = 1.0 - smoothstep(0.02, 0.09, max(length(dFdx(spot)), length(dFdy(spot))));
          if (clear_ > 0.0) {
            float here = roughSurface(spot);
            vec2 slope = vec2(roughSurface(spot + vec2(0.03, 0.0)), roughSurface(spot + vec2(0.0, 0.03))) - here;
            vec3 tilt = face.y > 0.6 ? vec3(slope.x, 0.0, slope.y) : face.x > face.z ? vec3(0.0, slope.y, slope.x) : vec3(slope, 0.0);
            normal = normalize((viewMatrix * vec4(normalize(upright - tilt * 1.5 * clear_), 0.0)).xyz);
            diffuseColor.rgb *= 1.0 + (here - 0.5) * 0.16 * clear_;
          }
        #endif
      `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.18, wet);
      `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
        vec3 toEye = normalize(cameraPosition - vWorld);
        float rimLight = pow(1.0 - clamp(dot(worldNormal, toEye), 0.0, 1.0), 4.0);
        totalEmissiveRadiance += skyColor(reflect(-toEye, worldNormal)) * diffuseColor.rgb * rimLight * 0.3;
        #ifdef WINDY
          // Light shining through the blades when looking towards the sun
          float through = pow(max(dot(-toEye, SUN), 0.0), 3.0) * vSway;
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.9, 1.0, 0.3) * through * 0.7;
        #endif
        #ifdef SANDY
          float glint = step(0.992, hash(floor(vWorld.xz * 95.0)));
          float sparkle = pow(max(0.0, sin(hash(floor(vWorld.xz * 95.0) + 3.0) * 60.0 + dot(toEye, vec3(35.0)))), 12.0);
          float close = 1.0 - smoothstep(3.0, 13.0, distance(cameraPosition, vWorld));
          totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * glint * sparkle * close * 1.2 * step(0.7, worldNormal.y);
        #endif
        float depth = ${SEA_LEVEL.toFixed(2)} - vWorld.y;
        if (depth > 0.0) {
          totalEmissiveRadiance += vec3(0.5, 0.9, 0.85) * caustics(vWorld.xz) * 0.5 * exp(-depth * 0.35);
        }

        // Energy waves: a bright front sweeping over every surface, with a grid lit up behind it
        for (int i = 0; i < ${PULSE_COUNT}; i++) {
          float age = uPulses[i].w;
          if (age >= 1.0) continue;
          float radius = (1.0 - pow(1.0 - age, 2.5)) * 16.0;
          float behind = radius - distance(vWorld, uPulses[i].xyz);
          float front = exp(-behind * behind * 5.0);
          float trail = step(0.0, behind) * exp(-behind * 0.35);
          vec3 cell = abs(fract(vWorld * 0.8) - 0.5);
          vec3 facing = 1.0 - smoothstep(0.75, 0.95, abs(worldNormal));
          vec3 lines = smoothstep(0.45, 0.485, cell) * facing;
          float grid = max(lines.x, max(lines.y, lines.z));
          totalEmissiveRadiance += uPulseColors[i] * (front * 3.0 + grid * trail * 4.5 + trail * 0.15) * (1.0 - age);
        }
      `,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        float cloud = smoothstep(0.42, 0.68, fbm(vWorld.xz * 0.014 + vec2(uTime * 0.022, uTime * 0.012)));
        reflectedLight.directDiffuse *= 1.0 - cloud * 0.6;
        reflectedLight.directSpecular *= 1.0 - cloud * 0.8;
      `,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        outgoingLight = addHaze(outgoingLight, vWorld);
        #include <opaque_fragment>
      `,
      )
  }
}

/** Sky dome with a sun and slowly moving high cloud. */
export function createSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vDirection;
      ${NOISE}
      ${SKY}
      void main() {
        vec3 dir = normalize(vDirection);
        vec3 color = skyColor(dir);
        float toSun = max(dot(dir, SUN), 0.0);

        // Wispy high cloud, projected onto a flat layer and stretched by the wind
        vec2 layer = dir.xz / (max(dir.y, 0.0) + 0.12);
        vec2 drift = vec2(uTime * 0.008, uTime * 0.003);
        vec2 warp = vec2(fbm(layer * 1.3 + drift), fbm(layer * 1.3 - drift + 9.0));
        float wisps = fbm(layer * vec2(1.1, 2.6) + warp * 1.8 + drift * 2.0);
        float cover = smoothstep(0.48, 0.85, wisps) * smoothstep(0.02, 0.3, dir.y);
        vec3 lit = mix(vec3(0.85, 0.92, 1.0), vec3(1.3, 1.1, 0.85), pow(toSun, 6.0));
        color = mix(color, lit, cover * 0.6);

        float disc = smoothstep(0.99925, 0.9996, toSun);
        color += vec3(1.0, 0.85, 0.6) * (disc * 14.0 + pow(toSun, 700.0) * 1.5);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), material)
  sky.frustumCulled = false
  sky.renderOrder = -1
  return sky
}

/** The map's own low-poly clouds: lit from the sun's side, and circling slowly. */
export const createCloudMaterial = () =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalWorld;
      varying vec3 vWorld;
      void main() {
        float a = uTime * 0.0035;
        mat3 turn = mat3(cos(a), 0, -sin(a), 0, 1, 0, sin(a), 0, cos(a));
        vWorld = turn * position;
        vNormalWorld = turn * normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vWorld;
      ${SKY}
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        vec3 normal = normalize(vNormalWorld);
        if (dot(normal, dir) > 0.0) normal = -normal;
        float light = dot(normal, SUN) * 0.5 + 0.5;
        vec3 color = mix(vec3(0.62, 0.72, 0.88), vec3(1.05, 1.0, 0.94), light);
        color += vec3(1.0, 0.7, 0.4) * pow(max(dot(dir, SUN), 0.0), 8.0) * 0.6;
        gl_FragColor = vec4(mix(color, skyColor(dir), 0.25), 1.0);
      }
    `,
  })

const SEABED = { min: -205, size: 420, resolution: 192 }

/** Rasterises the terrain's height into a texture, so the water knows how deep it is. */
function createSeabed(ground: THREE.Mesh, toWorld: THREE.Matrix4) {
  const { min, size, resolution } = SEABED
  const heights = new Float32Array(resolution * resolution).fill(SEA_LEVEL - 12)
  const matrix = new THREE.Matrix4().multiplyMatrices(toWorld, ground.matrixWorld)
  const { position } = ground.geometry.attributes
  const index = ground.geometry.index
  const count = index ? index.count : position.count
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const texel = size / resolution
  const toTexel = (v: number) => (v - min) / texel - 0.5

  for (let i = 0; i < count; i += 3) {
    ;[a, b, c].forEach((v, k) =>
      v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(matrix),
    )
    const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)
    if (Math.abs(area) < 1e-9) continue
    const x0 = Math.max(0, Math.ceil(toTexel(Math.min(a.x, b.x, c.x))))
    const x1 = Math.min(resolution - 1, Math.floor(toTexel(Math.max(a.x, b.x, c.x))))
    const z0 = Math.max(0, Math.ceil(toTexel(Math.min(a.z, b.z, c.z))))
    const z1 = Math.min(resolution - 1, Math.floor(toTexel(Math.max(a.z, b.z, c.z))))
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const x = min + (tx + 0.5) * texel
        const z = min + (tz + 0.5) * texel
        const v = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area
        const w = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area
        if (v < 0 || w < 0 || v + w > 1) continue
        const y = a.y + v * (b.y - a.y) + w * (c.y - a.y)
        const cell = tz * resolution + tx
        heights[cell] = Math.max(heights[cell], y)
      }
    }
  }

  const texture = new THREE.DataTexture(
    Uint16Array.from(heights, (h) => THREE.DataUtils.toHalfFloat(h)),
    resolution,
    resolution,
    THREE.RedFormat,
    THREE.HalfFloatType,
  )
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Ocean around the island, with depth colouring, foam at the shore and sky reflections. */
export function createOcean(ground: THREE.Mesh, toWorld: THREE.Matrix4) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTime: shared.uTime, uSeabed: { value: createSeabed(ground, toWorld) } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uSeabed;
      varying vec3 vWorld;
      ${NOISE}
      ${SKY}
      float waves(vec2 p) {
        return noise(p * 0.22 + vec2(uTime * 0.35, uTime * 0.2)) * 1.1
          + noise(p * 0.6 - vec2(uTime * 0.5, -uTime * 0.3)) * 0.45
          + noise(p * 1.7 + vec2(-uTime * 0.8, uTime * 0.9)) * 0.16;
      }
      void main() {
        vec2 p = vWorld.xz;
        vec3 view = normalize(cameraPosition - vWorld);
        float far = distance(cameraPosition, vWorld);

        // Waves flatten out with distance, where they would only shimmer
        float e = 0.12;
        float h = waves(p);
        vec2 slope = vec2(waves(p + vec2(e, 0)) - h, waves(p + vec2(0, e)) - h) / e;
        vec3 normal = normalize(vec3(-slope * 0.55 / (1.0 + far * 0.012), 1.0).xzy);

        vec2 seabedUv = (p - ${SEABED.min.toFixed(1)}) / ${SEABED.size.toFixed(1)};
        vec2 inside = step(vec2(0.0), seabedUv) * step(seabedUv, vec2(1.0));
        float floorHeight = mix(${(SEA_LEVEL - 12).toFixed(1)}, texture2D(uSeabed, seabedUv).r, inside.x * inside.y);
        float depth = max(${SEA_LEVEL.toFixed(2)} - floorHeight, 0.0);

        vec3 shallow = vec3(0.10, 0.62, 0.60);
        vec3 deep = vec3(0.01, 0.13, 0.30);
        vec3 color = mix(deep, shallow, exp(-depth * 0.42));
        color += shallow * pow(max(h - 0.9, 0.0), 2.0) * 0.6; // light through the crests

        float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
        vec3 mirrored = reflect(-view, normal);
        mirrored.y = abs(mirrored.y);
        color = mix(color, skyColor(mirrored), fresnel * 0.85);
        color += vec3(1.0, 0.8, 0.55) * pow(max(dot(mirrored, SUN), 0.0), 420.0) * 9.0;

        // Foam: bands that roll up the beach, broken up by noise
        float breakup = fbm(p * 0.9 + uTime * 0.15);
        float roll = sin(depth * 5.0 + uTime * 1.3 + breakup * 5.0) * 0.5 + 0.5;
        float foam = smoothstep(0.55, 0.95, roll + breakup * 0.35) * (1.0 - smoothstep(0.1, 1.3, depth));
        foam = max(foam, (1.0 - smoothstep(0.0, 0.22, depth)) * smoothstep(0.3, 0.5, breakup));
        foam = max(foam, smoothstep(1.32, 1.5, h) * 0.35 * exp(-far * 0.01));
        color = mix(color, vec3(0.95, 1.0, 1.0), clamp(foam, 0.0, 1.0));

        float alpha = clamp(0.35 + depth * 0.32 + fresnel * 0.5 + foam, 0.0, 1.0);
        gl_FragColor = vec4(addHaze(color, vWorld), alpha);
      }
    `,
  })
  const ocean = new THREE.Mesh(new THREE.CircleGeometry(4800, 64), material)
  ocean.rotation.x = -Math.PI / 2
  ocean.position.y = SEA_LEVEL
  return ocean
}

/** The colour of the horizon where the sky has no shader of its own. */
export const SIMPLE_SKY = '#9fd0ee'

/** Flat water for slow devices. */
export function createSimpleSea() {
  const sea = new THREE.Mesh(new THREE.CircleGeometry(4800, 32), new THREE.MeshBasicMaterial({ color: '#1c86ad' }))
  sea.rotation.x = -Math.PI / 2
  sea.position.y = SEA_LEVEL
  return sea
}
