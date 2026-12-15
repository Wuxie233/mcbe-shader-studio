import { rgb, synthesizeShader } from '@studio/glsl'
import type { ChunkFadeConfig } from '@studio/schema'

const namespace = 'chunk'

function varyings(config: ChunkFadeConfig) {
  return `#if __VERSION__ < 300
#define _centroid
#endif
_centroid varying highp vec4 $uv;
varying mediump vec3 $color;
#ifdef FOG
varying mediump float $fog;
#endif
${config.mode === 'rise' ? '' : `#ifndef AS_ENTITY_RENDERER
varying mediump float $arrival;
#endif`}`
}

export function chunkVertex(config: ChunkFadeConfig) {
  const effect = config.mode === 'rise'
    ? `worldPos.y -= ${config.height.toFixed(7)} * RENDER_CHUNK_FOG_ALPHA * RENDER_CHUNK_FOG_ALPHA;`
    : '$arrival = clamp(RENDER_CHUNK_FOG_ALPHA, 0.0, 1.0);'
  return synthesizeShader({
    namespace,
    stage: 'vertex',
    includes: ['vertexVersionCentroid.h', 'uniformPerFrameConstants.h'],
    declarations: `#ifndef MAT4
#define MAT4 highp mat4
#endif
#ifndef POS4
#define POS4 highp vec4
#endif
#include "uniformWorldConstants.h"
#ifndef AS_ENTITY_RENDERER
#include "uniformRenderChunkConstants.h"
#endif
attribute POS4 POSITION;
attribute vec4 COLOR;
attribute vec2 TEXCOORD_0;
attribute vec2 TEXCOORD_1;
${varyings(config)}`,
    hooks: {
      afterLocalPosition: `    vec4 worldPos = POSITION;
#ifndef AS_ENTITY_RENDERER
    worldPos = vec4(CHUNK_ORIGIN_AND_SCALE.xyz + POSITION.xyz * CHUNK_ORIGIN_AND_SCALE.w, 1.0);
    ${effect}
#endif`,
      beforeProjection: `    vec4 viewPos = WORLDVIEW * worldPos;
    gl_Position = PROJ * viewPos;
    $uv = vec4(TEXCOORD_0, TEXCOORD_1);
    $color = COLOR.rgb;
#ifdef FOG
    float normalizedDepth = length(viewPos.xyz) / max(RENDER_DISTANCE, 0.001);
    float fogRange = max(FOG_CONTROL.y - FOG_CONTROL.x, 0.0001);
    $fog = clamp((normalizedDepth - FOG_CONTROL.x) / fogRange, 0.0, 1.0);
#endif`,
    },
  })
}

export function chunkFragment(config: ChunkFadeConfig) {
  const target = config.mode === 'fade' ? 'FOG_COLOR.rgb' : rgb(config.tintColor)
  return synthesizeShader({
    namespace,
    stage: 'fragment',
    includes: ['fragmentVersionCentroid.h', 'uniformPerFrameConstants.h'],
    declarations: `LAYOUT_BINDING(0) uniform sampler2D TEXTURE_0;
LAYOUT_BINDING(1) uniform sampler2D TEXTURE_1;
${varyings(config)}`,
    hooks: {
      afterBaseSample: `    vec3 surface = texture2D(TEXTURE_0, $uv.xy).rgb * $color;
#ifndef ALWAYS_LIT
    surface *= texture2D(TEXTURE_1, $uv.zw).rgb;
#endif
${config.mode === 'rise' ? '' : `#ifndef AS_ENTITY_RENDERER
    surface = mix(surface, ${target}, $arrival);
#endif`}`,
      beforeOutput: `#ifdef FOG
    surface = mix(surface, FOG_COLOR.rgb, $fog);
#endif
    gl_FragColor = vec4(surface, 1.0);`,
    },
  })
}
