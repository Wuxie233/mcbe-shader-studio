import {
  borderMask, faceCoordFromPosition, orientedFaceCoordFromPosition, palette, synthesizeShader,
} from '@studio/glsl'
import type { BlockSelectionConfig } from '@studio/schema'
import { overlayPattern } from './pattern'

const namespace = 'selection'
const localPosition = 'varying highp vec3 $position;'
const matrixType = `#ifndef MAT4
#define MAT4 highp mat4
#endif`
const world = `${matrixType}
#include "uniformWorldConstants.h"`
const fragmentConstants = `${matrixType}
#include "uniformShaderConstants.h"
#include "uniformPerFrameConstants.h"`

// Keep selection_box.vertex's original projection and anti-z-fighting offset.
const boxProjection = `    gl_Position = WORLDVIEWPROJ * POSITION;
    gl_Position.z -= 0.0001;`

export const boxVertex = synthesizeShader({
  namespace,
  stage: 'vertex',
  includes: ['vertexVersionSimple.h'],
  declarations: `${world}
attribute mediump vec4 POSITION;
${localPosition}`,
  hooks: {
    afterLocalPosition: '    $position = POSITION.xyz;',
    beforeProjection: boxProjection,
  },
})

export function boxFragment(config: BlockSelectionConfig) {
  return synthesizeShader({
    namespace,
    stage: 'fragment',
    includes: ['fragmentVersionSimple.h'],
    declarations: `${fragmentConstants}
${localPosition}
${config.outlineBoxTint ? palette(config) : ''}`,
    hooks: {
      beforeOutput: config.outlineBoxTint
        ? '    gl_FragColor = vec4(studio_palette($position, TIME), CURRENT_COLOR.a);'
        : '    gl_FragColor = CURRENT_COLOR;',
    },
  })
}

// The NetEase animation header uses non-square matrices unavailable in ES 1.00.
// Only BONE or BONES is needed by the selection skinning variants.
export const overlayVertex = synthesizeShader({
  namespace,
  stage: 'vertex',
  declarations: `#ifdef STUDIO_OPAQUE
#include "vertexVersionSimple.h"
attribute mediump vec4 POSITION;
#else
#include "vertexVersionCentroidUV.h"
#ifndef POS4
#define POS4 highp vec4
#endif
attribute POS4 POSITION;
attribute vec2 TEXCOORD_0;
#endif
${world}
#if defined(USE_SKINNING) && !defined(STUDIO_OPAQUE)
#if __VERSION__ >= 300
#include "uniformAnimationConstants.h"
#elif defined(LARGE_VERTEX_SHADER_UNIFORMS)
uniform MAT4 BONES[8];
#else
uniform MAT4 BONE;
#endif
#if __VERSION__ >= 300 && defined(MCPE_PLATFORM_NX)
attribute uint BONEID_0;
#else
attribute float BONEID_0;
#endif
#endif
${localPosition}`,
  hooks: {
    // Verified live on NetEase 3.10.5: selection_overlay_opaque submits a unit
    // cube centered at origin [-0.5, +0.5]^3, whereas mesh-based overlay variants
    // submit integer-grid-aligned [0, 1] block coordinates.
    afterLocalPosition: `#ifdef STUDIO_OPAQUE
    $position = POSITION.xyz + vec3(0.5);
#else
    $position = POSITION.xyz;
#endif`,
    beforeProjection: `#ifdef STUDIO_OPAQUE
${boxProjection}
#else
    POS4 $local = POSITION;
#ifdef USE_SKINNING
#ifdef LARGE_VERTEX_SHADER_UNIFORMS
    $local = BONES[int(BONEID_0)] * POSITION;
#else
    $local = BONE * POSITION;
#endif
#endif
    POS4 $view = WORLDVIEW * $local;
    gl_Position = PROJ * $view;
    uv = TEXCOORD_0;
#endif`,
  },
})

// Limit the cutout contour to a single texel. With no dimensions available
// on ES 1.00, a zero step leaves just the geometric border and vanilla cutout.
const cutoutEdge = `#ifndef STUDIO_OPAQUE
#if __VERSION__ >= 300
    vec2 $size = vec2(textureSize(TEXTURE_0, 0));
#else
    vec2 $size = TEXTURE_DIMENSIONS.xy;
#endif
    vec3 $step = vec3(step(vec2(1.0), $size) / max($size, vec2(1.0)), 0.0);
    float $a = min(texture2D(TEXTURE_0, uv + $step.xz).a, texture2D(TEXTURE_0, uv - $step.xz).a);
    float $b = min(texture2D(TEXTURE_0, uv + $step.zy).a, texture2D(TEXTURE_0, uv - $step.zy).a);
    $edge = max($edge, 1.0 - step(0.5, min($a, $b)));
#endif`

export function overlayFragment(config: BlockSelectionConfig, blend: BlockSelectionConfig['coverBlend']) {
  const border = config.mode !== 'cover'
  const pattern = overlayPattern(config)
  const cover = config.mode === 'border' && !pattern ? 0 : config.coverOpacity
  const needsFace = border || !!pattern
  const projection = pattern ? orientedFaceCoordFromPosition : faceCoordFromPosition
  const effects = [needsFace && projection, border && borderMask, pattern]
    .filter(Boolean).join('\n')
  const face = needsFace ? '    vec2 $face = studio_faceCoordFromPosition($position);\n' : ''
  // Composite the border on top of the pattern before applying material blending.
  const composite = pattern ? `    vec4 $pixel = $pattern($face, $color);
    float $fill = (1.0 - $border) * ${cover.toFixed(7)} * $pixel.a;
    float $alpha = $border + $fill;
    if ($alpha > 0.0) $color = mix($color, $pixel.rgb, $fill / $alpha);`
    : `    float $alpha = $border + (1.0 - $border) * ${cover.toFixed(7)};`
  const width = config.borderWidthPx.toFixed(7)
  const softness = config.borderSoftness.toFixed(7)
  return synthesizeShader({
    namespace,
    stage: 'fragment',
    derivatives: needsFace,
    declarations: `#ifdef STUDIO_OPAQUE
#include "fragmentVersionSimple.h"
#else
#include "fragmentVersionCentroidUV.h"
#endif
${fragmentConstants}
#ifndef STUDIO_OPAQUE
LAYOUT_BINDING(0) uniform sampler2D TEXTURE_0;
#endif
${localPosition}
${palette(config)}
${effects}`,
    hooks: {
      // Compute derivatives before any non-uniform discard.
      afterBaseSample: face + (border ? `    float $edge = studio_borderMask($face, ${width}, ${softness});
${config.irregularAlphaEdge ? cutoutEdge : ''}
    float $border = $edge * ${config.borderOpacity.toFixed(7)};` : '    float $border = 0.0;'),
      beforeOutput: `#ifndef STUDIO_OPAQUE
    if (texture2D(TEXTURE_0, uv).a < 0.5) discard;
#endif
    vec3 $color = studio_palette($position, TIME);
${composite}
    gl_FragColor = ${blend === 'multiply' ? 'vec4(mix(vec3(1.0), $color, $alpha), 1.0)' : 'vec4($color, $alpha)'};`,
    },
  })
}
