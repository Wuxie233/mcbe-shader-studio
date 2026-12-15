import { rgb, synthesizeShader } from '@studio/glsl'
import type { SkyboxConfig, StudioPreset } from '@studio/schema'
import { padding } from './textures'

const namespace = 'skybox'
const world = `#ifndef MAT4
#define MAT4 highp mat4
#endif
#include "uniformWorldConstants.h"`
const direction = 'varying highp vec3 $direction;'
const horizon = 'varying mediump float $horizon;'

function cubemapVertex(config: SkyboxConfig, target: StudioPreset['target']) {
  // NetEase declares the longer-running clock in the inter-frame header.
  const netease = target === 'netease-3.10-gl'
  const clock = netease ? 'TOTAL_REAL_WORLD_TIME' : 'TIME'
  return synthesizeShader({
    namespace, stage: 'vertex', includes: ['vertexVersionCentroidUV.h'],
    declarations: `${world}
#include "${netease ? 'uniformInterFrameConstants.h' : 'uniformPerFrameConstants.h'}"
attribute highp vec4 POSITION;
attribute vec2 TEXCOORD_0;
${direction}`,
    hooks: {
      afterLocalPosition: `    float $angle = ${clock} * ${config.rotationSpeed.toFixed(7)};
    float $c = cos($angle);
    float $s = sin($angle);
    vec4 $rotated = POSITION;
    $rotated.xz = mat2($c, $s, -$s, $c) * POSITION.xz;
    $direction = $rotated.xyz;
    uv = TEXCOORD_0;`,
      beforeProjection: `    vec4 $view = WORLDVIEW * $rotated;
    gl_Position = PROJ * $view;`,
    },
  })
}

function cubemapFragment(config: SkyboxConfig, width: number) {
  // Map both endpoints to texel centres, including at the day/night boundary.
  const inset = ((padding + 0.5) / width).toFixed(10)
  const sample = config.dualSky
    ? `    vec2 $dayUV = $face * vec2(1.0, 0.5);
    vec4 $day = texture2D(TEXTURE_0, $dayUV);
    vec4 $night = texture2D(TEXTURE_0, $dayUV + vec2(0.0, 0.5));
    float $daylight = smoothstep(0.10, 0.48, dot(FOG_COLOR.rgb, vec3(0.299, 0.587, 0.114)));
    vec4 $sky = mix($night, $day, $daylight);`
    : '    vec4 $sky = texture2D(TEXTURE_0, $face);'
  return synthesizeShader({
    namespace, stage: 'fragment', includes: ['fragmentVersionCentroidUV.h', 'uniformPerFrameConstants.h'],
    declarations: `LAYOUT_BINDING(0) uniform sampler2D TEXTURE_0;
${direction}`,
    hooks: {
      afterBaseSample: `    vec2 $face = mix(vec2(${inset}), vec2(1.0 - ${inset}), clamp(uv, 0.0, 1.0));
${sample}`,
      beforeOutput: `    float $horizon = 1.0 - smoothstep(0.0, 0.32, abs(normalize($direction).y));
    vec3 $tinted = $sky.rgb * ${rgb(config.tintColor)};
    gl_FragColor = vec4(mix($tinted, FOG_COLOR.rgb, $horizon * ${config.horizonBlend.toFixed(7)}), $sky.a);`,
    },
  })
}

const skyplaneVertex = synthesizeShader({
  namespace, stage: 'vertex', includes: ['vertexVersionSimple.h'],
  declarations: `${world}
attribute mediump vec4 POSITION;
attribute vec4 COLOR;
${horizon}`,
  hooks: {
    afterLocalPosition: '    $horizon = COLOR.r;',
    beforeProjection: '    gl_Position = WORLDVIEWPROJ * POSITION;',
  },
})

function skyplaneFragment(config: SkyboxConfig) {
  return synthesizeShader({
    namespace, stage: 'fragment', includes: ['fragmentVersionSimple.h', 'uniformPerFrameConstants.h'],
    declarations: horizon,
    hooks: {
      beforeOutput: `    vec3 $zenith = FOG_COLOR.rgb * vec3(0.55, 0.76, 1.0) * ${rgb(config.tintColor)};
    gl_FragColor = vec4(mix($zenith, FOG_COLOR.rgb, smoothstep(0.0, 1.0, $horizon)), 1.0);`,
    },
  })
}

export function skyboxShaders(config: SkyboxConfig, width: number, target: StudioPreset['target'] = 'netease-3.10-gl') {
  return {
    cubemap: { vertex: cubemapVertex(config, target), fragment: cubemapFragment(config, width) },
    skyplane: { vertex: skyplaneVertex, fragment: skyplaneFragment(config) },
  }
}
