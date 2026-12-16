import * as THREE from 'three'
import { palette } from '@studio/glsl'
import type { BlockSelectionConfig } from '@studio/schema'

/**
 * 1:1 Vanilla Bedrock rendering shaders ported from mc-world-studio (r2-renderer):
 * - ray.glsl: mcFace directional shading (+Y 1.00, ±Z 0.80, ±X 0.60, -Y 0.50),
 *   mcLightCurve + vanillaLightmapColor (day/night sky light + ambient floor),
 *   baseSkyRadiance (RENDER_TIER==1: #6782AA zenith / #ABD2FF horizon, dusk scattering, void falloff)
 * - sky-celestial-layer.ts: square Sun (tan 16°), Moon (tan 12.5°), night stars, blocky clouds
 * - entity-materials.ts: dual-layer diagonal scrolling Enchant Glint UV math
 */

export type StageBackdropMode = 'world' | 'studio'

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export function daylightToSunDir(daylight: number): THREE.Vector3 {
  // daylight: 0 = midnight, 0.5 = dawn/dusk horizon, 1.0 = high noon
  const angle = (daylight - 0.5) * Math.PI
  const sy = Math.sin(angle)
  const sx = Math.cos(angle) * 0.82
  const sz = Math.cos(angle) * 0.57
  return new THREE.Vector3(sx, sy, sz).normalize()
}

/**
 * Exact MCWS horizon fog color: #ABD2FF at noon, warm dusk tint near 0.45,
 * deep night #0E1321 at midnight (converted to Three.js linear working space).
 */
export function daylightToFogColor(daylight: number): THREE.Color {
  const sun = daylightToSunDir(daylight)
  const day = smoothstep(-0.15, 0.30, sun.y)
  // sRGB horizon endpoints matching baseSkyRadiance: #0E1321 -> #ABD2FF
  let r = 0.0549 + (0.6706 - 0.0549) * day
  let g = 0.0745 + (0.8235 - 0.0745) * day
  let b = 0.1294 + (1.0 - 0.1294) * day
  // Warm dusk/dawn horizon glow peaking near daylight ~ 0.45..0.52
  const dusk = Math.exp(-Math.pow((daylight - 0.47) / 0.12, 2)) * 0.30
  r = Math.min(1, r + dusk * 0.55)
  g = Math.min(1, g + dusk * 0.26)
  b = Math.min(1, b + dusk * 0.12)
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)
}

export interface BedrockBlockMaterialOptions {
  alphaTest?: boolean
  doubleSide?: boolean
  daylight: number
  studioMode: boolean
  groundAo?: boolean
  chunkArrival?: number
  chunkMode?: number
  chunkTintColor?: THREE.Color | string
  fogColor?: THREE.Color | string
}

export function buildBedrockBlockMaterial(
  map: THREE.Texture,
  options: BedrockBlockMaterialOptions,
): THREE.ShaderMaterial {
  const {
    alphaTest = false,
    doubleSide = false,
    daylight,
    studioMode,
    groundAo = true,
    chunkArrival = 0,
    chunkMode = 0,
    chunkTintColor = '#22d3ee',
    fogColor = '#abd2ff',
  } = options

  const tintCol = chunkTintColor instanceof THREE.Color
    ? chunkTintColor.clone()
    : new THREE.Color(chunkTintColor)
  const fogCol = fogColor instanceof THREE.Color
    ? fogColor.clone()
    : new THREE.Color(fogColor)

  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uDaylight: { value: daylight },
      uStudioMode: { value: studioMode ? 1.0 : 0.0 },
      uGroundAo: { value: groundAo ? 1.0 : 0.0 },
      uChunkArrival: { value: chunkArrival },
      uChunkMode: { value: chunkMode },
      uChunkTintColor: { value: tintCol },
      uFogColor: { value: fogCol },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uDaylight;
      uniform float uStudioMode;
      uniform float uGroundAo;
      uniform float uChunkArrival;
      uniform float uChunkMode;
      uniform vec3 uChunkTintColor;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      float mcLightCurve(float v) {
        float c = clamp(v, 0.0, 1.0);
        float curved = c / ((1.0 - c) * 3.0 + 1.0);
        return mix(curved, c, 0.48);
      }

      vec3 vanillaLightmapColor(float skyLevel, float dayFactor) {
        vec3 daySky = vec3(0.96, 0.97, 1.00);
        vec3 nightSky = vec3(0.24, 0.29, 0.44);
        vec3 skyBase = mix(nightSky, daySky, dayFactor);
        float skyVal = mcLightCurve(skyLevel);
        vec3 floorAmb = vec3(0.045, 0.048, 0.058);
        return clamp(max(floorAmb, skyBase * skyVal), vec3(0.0), vec3(1.0));
      }

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        ${alphaTest ? 'if (texel.a < 0.5) discard;' : ''}

        vec3 n = normalize(vWorldNormal);
        // 1:1 Bedrock directional face shading (mc-world-studio ray.glsl)
        float mcFace = n.y > 0.5 ? 1.00 : (n.y < -0.5 ? 0.50 : (abs(n.z) > 0.5 ? 0.80 : 0.60));

        // Subtle BlockTessellator contact AO near ground plane (y = -0.5)
        float contactAo = 1.0;
        if (uGroundAo > 0.5 && abs(n.y) < 0.5) {
          float h = clamp(vWorldPos.y + 0.5, 0.0, 1.0);
          contactAo = mix(0.76, 1.0, smoothstep(0.0, 0.36, h));
        }

        // Studio mode stays brightly lit at noon-like exposure; World mode tracks real daylight
        float effDay = mix(smoothstep(0.12, 0.65, uDaylight), 0.92, uStudioMode);
        vec3 lm = vanillaLightmapColor(0.96, effDay);

        vec3 col = texel.rgb * mcFace * contactAo * lm;

        // Mirror packages/modules/chunk/src/shaders.ts: 2=fade -> fog, 3=tint -> tintColor
        float arrival = clamp(uChunkArrival, 0.0, 1.0);
        if (uChunkMode > 1.5 && uChunkMode < 2.5) {
          col = mix(col, uFogColor, arrival);
        } else if (uChunkMode > 2.5) {
          col = mix(col, uChunkTintColor, arrival * 0.72);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  })
}

export function buildBedrockVanillaSkyMaterial(daylight: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: daylightToSunDir(daylight) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // 1:1 Bedrock 1.21.50 sRGB sky gradient (mc-world-studio ray.glsl RENDER_TIER==1)
      vec3 baseSkyRadiance(vec3 d, vec3 sun) {
        float day = smoothstep(-0.15, 0.30, sun.y);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 zenithDay = vec3(0.404, 0.510, 0.667);   // #6782AA
        vec3 horizonDay = vec3(0.671, 0.824, 1.000);  // #ABD2FF
        vec3 zenithNight = vec3(0.022, 0.032, 0.070);
        vec3 horizonNight = vec3(0.055, 0.074, 0.130);
        vec3 zenith = mix(zenithNight, zenithDay, day);
        vec3 horizon = mix(horizonNight, horizonDay, day);

        float duskBase = day * (1.0 - smoothstep(0.0, 0.35, sun.y));
        float dusk = 0.0;
        if (duskBase > 0.0) {
          vec3 toward = normalize(vec3(sun.x, 0.0, sun.z) + vec3(1e-4));
          float dt = max(dot(d, toward), 0.0);
          dusk = duskBase * (dt * dt * dt) * (1.0 - up) * (1.0 - up);
        }

        float upCurve = up > 0.0 ? pow(up, 0.55) : 0.0;
        vec3 upperSky = clamp(mix(horizon, zenith, upCurve) + dusk * vec3(0.55, 0.26, 0.12), 0.0, 1.0);
        if (d.y < 0.0) {
          vec3 voidCol = mix(vec3(0.012, 0.016, 0.028), horizon * 0.28, day);
          return mix(upperSky, voidCol, smoothstep(0.0, -0.32, d.y));
        }
        return upperSky;
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 sun = normalize(uSunDir);
        float day = smoothstep(-0.15, 0.30, sun.y);
        vec3 col = baseSkyRadiance(d, sun);

        // Night starfield (mc-world-studio sky-celestial-layer.ts)
        float nightVis = (1.0 - day) * smoothstep(0.02, 0.22, d.y);
        if (nightVis > 0.01) {
          vec2 starUv = floor((d.xz / (d.y + 0.35)) * 42.0);
          float r = hash21(starUv);
          if (r > 0.992) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 1.6 + r * 90.0);
            col += vec3(0.82, 0.88, 1.0) * nightVis * twinkle * 0.78;
          }
        }

        // Square Bedrock Sun (half-angle tan ~ 0.14 for clean studio framing) & Moon
        vec3 refUp = abs(sun.y) > 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 sunRight = normalize(cross(refUp, sun));
        vec3 sunUp = cross(sun, sunRight);

        float sunDot = dot(d, sun);
        if (sunDot > 0.85 && d.y > -0.05) {
          vec2 p = vec2(dot(d, sunRight), dot(d, sunUp)) / max(sunDot, 0.001);
          float box = max(abs(p.x), abs(p.y));
          float sunDisc = 1.0 - smoothstep(0.085, 0.095, box);
          float sunGlow = exp(-box * 6.5) * 0.32 * day;
          col += vec3(1.0, 0.96, 0.84) * (sunDisc * 0.95 + sunGlow);
        }

        vec3 moon = -sun;
        float moonDot = dot(d, moon);
        if (moonDot > 0.88 && d.y > -0.05) {
          vec2 p = vec2(dot(d, sunRight), dot(d, sunUp)) / max(moonDot, 0.001);
          float box = max(abs(p.x), abs(p.y));
          float moonDisc = 1.0 - smoothstep(0.062, 0.070, box);
          col = mix(col, vec3(0.86, 0.90, 0.98), moonDisc * (1.0 - day * 0.7));
        }

        // Bedrock blocky cloud band near Y=192..196 (mc-world-studio sky-celestial-layer.ts)
        if (d.y > 0.06) {
          vec2 cloudPlane = d.xz / d.y;
          vec2 cell = floor(cloudPlane * 1.45 + vec2(uTime * 0.035, 0.0));
          float c1 = hash21(cell);
          float c2 = hash21(cell + vec2(1.0, 0.0));
          float isCloud = step(0.68, c1 * 0.75 + c2 * 0.25);
          float horizonFade = smoothstep(0.06, 0.30, d.y) * (1.0 - smoothstep(0.75, 0.98, d.y));
          vec3 cloudCol = mix(vec3(0.14, 0.17, 0.26), vec3(0.96, 0.98, 1.0), day);
          col = mix(col, cloudCol, isCloud * horizonFade * 0.58);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  })
}

export interface BedrockSkyFaceOptions {
  dualSky: boolean
  tintHex: string
  daylight: number
  horizonBlend: number
  fogColor: THREE.Color
  padUv: number
}

export function buildBedrockSkyFaceMaterial(
  texture: THREE.Texture,
  options: BedrockSkyFaceOptions,
): THREE.ShaderMaterial {
  const { dualSky, tintHex, daylight, horizonBlend, fogColor, padUv } = options
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uDual: { value: dualSky ? 1.0 : 0.0 },
      uDaylight: { value: daylight },
      uTint: { value: new THREE.Color(tintHex) },
      uHorizonBlend: { value: horizonBlend },
      uFogColor: { value: fogColor.clone() },
      uPad: { value: padUv },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uDual;
      uniform float uDaylight;
      uniform vec3 uTint;
      uniform float uHorizonBlend;
      uniform vec3 uFogColor;
      uniform float uPad;
      varying vec2 vUv;
      varying vec3 vWorldDir;

      void main() {
        float u = mix(uPad, 1.0 - uPad, clamp(vUv.x, 0.0, 1.0));
        vec3 col;
        if (uDual > 0.5) {
          float vDay = mix(0.5 + uPad, 1.0 - uPad, clamp(vUv.y, 0.0, 1.0));
          float vNight = mix(uPad, 0.5 - uPad, clamp(vUv.y, 0.0, 1.0));
          vec3 dayCol = texture2D(uMap, vec2(u, vDay)).rgb;
          vec3 nightCol = texture2D(uMap, vec2(u, vNight)).rgb;
          float dayMix = smoothstep(0.10, 0.48, uDaylight);
          col = mix(nightCol, dayCol, dayMix);
        } else {
          float v = mix(uPad, 1.0 - uPad, clamp(vUv.y, 0.0, 1.0));
          col = texture2D(uMap, vec2(u, v)).rgb;
        }

        col *= uTint;
        float horizonMask = (1.0 - smoothstep(0.0, 0.42, abs(normalize(vWorldDir).y))) * uHorizonBlend;
        col = mix(col, uFogColor, horizonMask);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  })
}

export function buildBedrockGlintMaterial(
  glintTexture: THREE.Texture,
  intensity = 1.0,
  daylight = 1.0,
  baseTexture?: THREE.Texture,
): THREE.ShaderMaterial {
  const hasBase = Boolean(baseTexture)
  return new THREE.ShaderMaterial({
    uniforms: {
      uGlintTex: { value: glintTexture },
      ...(hasBase ? { uBaseTex: { value: baseTexture } } : {}),
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uDaylight: { value: daylight },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uGlintTex;
      ${hasBase ? 'uniform sampler2D uBaseTex;' : ''}
      uniform float uTime;
      uniform float uIntensity;
      uniform float uDaylight;
      varying vec2 vUv;
      varying vec3 vNormal;

      void main() {
        float mcFace = vNormal.y > 0.5 ? 1.00 : (vNormal.y < -0.5 ? 0.50 : (abs(vNormal.z) > 0.5 ? 0.80 : 0.60));
        ${hasBase
          ? `vec4 baseTex = texture2D(uBaseTex, vUv);
        if (baseTex.a < 0.5) discard;
        vec3 baseMetal = baseTex.rgb * mcFace * mix(0.55, 1.0, uDaylight);`
          : `// Stylized diamond/netherite ingot base with Bedrock mcFace shading
        vec3 baseMetal = vec3(0.24, 0.30, 0.36) * mcFace * mix(0.55, 1.0, uDaylight);`}

        // 1:1 Bedrock dual-layer diagonal scrolling glint (mc-world-studio entity-materials.ts)
        // glintPng already bakes config.intensity into the PNG bytes, so do not multiply by uIntensity again.
        vec2 uv1 = vec2(vUv.x + vUv.y, vUv.y - vUv.x) * 1.4;
        vec2 uv2 = vec2(vUv.x - vUv.y, vUv.x + vUv.y) * 1.1;
        vec4 g1 = texture2D(uGlintTex, fract(uv1 + vec2(uTime * 0.14, 0.0)));
        vec4 g2 = texture2D(uGlintTex, fract(uv2 - vec2(uTime * 0.21, 0.0)));
        vec3 glintRgb = (g1.rgb * g1.a + g2.rgb * g2.a) * 0.65;

        vec3 col = clamp(baseMetal + glintRgb, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
}

export function buildSelectionBoxMaterial(config: BlockSelectionConfig): THREE.ShaderMaterial {
  const fragmentShader = config.outlineBoxTint
    ? `
      uniform float uTime;
      varying vec3 vWorldPos;
      ${palette(config)}
      void main() {
        vec3 col = studio_palette(vWorldPos, uTime);
        gl_FragColor = vec4(col, 0.88);
      }
    `
    : `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.42);
      }
    `

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  })
}
