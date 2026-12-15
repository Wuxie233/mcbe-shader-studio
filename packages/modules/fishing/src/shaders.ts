import { palette, synthesizeShader } from '@studio/glsl'
import type { FishingLineConfig } from '@studio/schema'

const namespace = 'fishing'
const distance = 'varying highp float $distance;'

// LINE_STRIP provides only POSITION, relative to the bobber. Use its original
// distance for color so adjusting the sag doesn't move the palette along it.
export function fishingVertex(config: FishingLineConfig) {
  return synthesizeShader({
    namespace,
    stage: 'vertex',
    includes: ['vertexVersionSimple.h'],
    declarations: `#ifndef MAT4
#define MAT4 highp mat4
#endif
#include "uniformWorldConstants.h"
attribute mediump vec4 POSITION;
${distance}`,
    hooks: {
      afterLocalPosition: `    float d = length(POSITION.xyz);
    $distance = d;
    vec4 linePos = POSITION;
    linePos.y -= ${config.sagAmount.toFixed(7)} * smoothstep(0.0, 1.2, d) * exp(-d * 0.14);`,
      beforeProjection: `    vec4 viewPos = WORLDVIEW * linePos;
    gl_Position = PROJ * viewPos;`,
    },
  })
}

export function fishingFragment(config: FishingLineConfig) {
  return synthesizeShader({
    namespace,
    stage: 'fragment',
    includes: ['fragmentVersionSimple.h', 'uniformPerFrameConstants.h'],
    declarations: `${distance}
${palette(config)}`,
    hooks: {
      beforeOutput: `    vec3 color = studio_palette(vec3($distance, 0.0, 0.0), TIME);
    gl_FragColor = vec4(color, ${config.opacity.toFixed(7)});`,
    },
  })
}
