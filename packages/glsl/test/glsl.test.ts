import { describe, expect, it } from 'vitest'
import { borderMask, faceCoordFromPosition, palette, synthesizeShader, validateShaderPair } from '../src'

const colors = { primaryColor: '#00ffFF', secondaryColor: '#FF0000', speed: 1.25 }
const vertex = synthesizeShader({
  stage: 'vertex',
  namespace: 'test',
  includes: ['vertexVersionSimple.h', 'uniformWorldConstants.h'],
  declarations: 'attribute vec4 POSITION;\nvarying highp vec3 $local;',
  hooks: {
    afterProjection: 'gl_Position.z -= 0.0001;',
    beforeProjection: 'gl_Position = WORLDVIEWPROJ * POSITION;',
    afterLocalPosition: '$local = POSITION.xyz;',
  },
})
const fragment = synthesizeShader({
  stage: 'fragment',
  namespace: 'test',
  derivatives: true,
  includes: ['fragmentVersionSimple.h'],
  declarations: [
    'varying highp vec3 $local;',
    palette({ ...colors, palette: 'rainbow' }),
    faceCoordFromPosition,
    borderMask,
  ].join('\n'),
  hooks: {
    beforeOutput: 'gl_FragColor = vec4(studio_palette($local, 1.0), studio_borderMask($face, 1.0, 0.3));',
    afterBaseSample: 'vec2 $face = studio_faceCoordFromPosition($local);',
  },
})

describe('shared effects', () => {
  it('specializes the palette without injecting CSS colors', () => {
    const choices = ['solid', 'gradient', 'rainbow', 'breathe', 'flow'] as const
    const programs = choices.map(choice => palette({ ...colors, palette: choice }))
    expect(new Set(programs).size).toBe(choices.length)
    expect(programs[0]).toContain('vec3(0.0000000, 1.0000000, 1.0000000)')
    expect(programs[0]).not.toContain('1.2500000')
    for (const program of programs.slice(2)) expect(program).toContain('t * 1.2500000')
    expect(() => palette({ ...colors, primaryColor: '#FF;{}', palette: 'solid' })).toThrow()
  })

  it('projects from geometry and differentiates unwrapped coordinates', () => {
    expect(faceCoordFromPosition).toContain('cross(dFdx(p), dFdy(p))')
    expect(faceCoordFromPosition).not.toContain('TEXCOORD')
    expect(borderMask).toContain('dFdx(p)')
    expect(borderMask).toContain('dFdy(p)')
    expect(borderMask).toContain('fract(p)')
    expect(borderMask).toContain('#else')
    expect(borderMask).toContain('#if __VERSION__ >= 300 || defined(GL_OES_standard_derivatives)')
  })
})

describe('template and static link checks', () => {
  it('emits a single namespaced program in hook order', () => {
    expect(vertex).toMatch(/^\/\/ __multiversion__/)
    expect(vertex).toContain('#include "uniformWorldConstants.h"')
    expect(vertex).toMatch(/studio_test_local = POSITION.xyz;\ngl_Position = .*;\ngl_Position.z -=/)
    expect(fragment).toMatch(/vec2 studio_test_face = .*;\ngl_FragColor =/)
    expect(fragment.indexOf('#extension')).toBeLessThan(fragment.indexOf('#include'))
    expect(() => validateShaderPair(vertex, fragment + '\n/* void main() { gl_FragDepth = 0.; } */')).not.toThrow()
  })

  it('rejects include and namespace injection', () => {
    const args = { stage: 'vertex', namespace: 'test', declarations: '', hooks: {} } as const
    expect(() => synthesizeShader({ ...args, includes: ['../evil.h'] })).toThrow(/include/)
    expect(() => synthesizeShader({ ...args, namespace: 'a b' })).toThrow(/namespace/)
  })

  it.each([
    ['void main() {}', /main/],
    ['void broken() {', /brace/],
    ['#define main skipped', /macro/],
    ['#if X', /endif/],
    ['#endif', /Unmatched/],
    ['#ifdef X\n#else\n#else\n#endif', /Unexpected/],
    ['#version 100', /version/],
    ['float bad = dFdy(2.0);', /derivatives/],
    ['uniform uint es3Only;', /ES 300 syntax/],
    ['out vec4 color;', /ES 300 syntax/],
    ['gl_FragDepthEXT = 0.0;', /depth/],
    ['#define FORCE_DEPTH_ZERO', /depth/],
    ['gl_FragStencilRefARB = 0;', /depth/],
    ['#include "../escape.h"', /include/],
  ] as const)('rejects %s', (extra, expected) => {
    expect(() => validateShaderPair(vertex, fragment + extra)).toThrow(expected)
  })

  it('rejects a missing or mismatched varying even if only one dialect fails', () => {
    for (const type of ['mediump vec3', 'highp vec4']) {
      expect(() => validateShaderPair(vertex, fragment.replace('highp vec3', type))).toThrow(/varying/)
    }
    const incompatible = '#if __VERSION__ >= 300\nout vec3 extra;\n#endif'
    expect(() => validateShaderPair(vertex + incompatible, fragment)).toThrow(/varying/)
    expect(() => validateShaderPair(vertex, fragment.replace('Simple.h', 'CentroidUV.h'))).toThrow(/uv/)
  })

  it('requires the version bridge and extension before using their features', () => {
    expect(() => validateShaderPair(vertex.replace('vertexVersionSimple', 'wrong'), fragment)).toThrow(/header/)
    expect(() => validateShaderPair(vertex, fragment.replace('#extension', '//'))).toThrow(/derivatives/)
    expect(() => validateShaderPair(vertex.slice(1), fragment)).toThrow(/multiversion/)
  })

  it('rejects changes to the stock z offset and clip space position', () => {
    for (const change of ['gl_Position.z = 0.0;', 'gl_Position[2] *= 0.0;', 'gl_Position = vec4(0.0);']) {
      expect(() => validateShaderPair(vertex.replace('gl_Position.z -= 0.0001;', change), fragment)).toThrow(/depth/)
    }
  })
})
