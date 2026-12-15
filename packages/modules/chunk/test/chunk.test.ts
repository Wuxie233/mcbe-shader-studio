import { describe, expect, it } from 'vitest'
import { rgb, validateShaderPair } from '@studio/glsl'
import { builtInPresets, defaultChunkFadeConfig, type ChunkFadeConfig } from '@studio/schema'
import { chunkFadeModule } from '../src'

const base = builtInPresets['clean-white-border']

function generate(changes: Partial<ChunkFadeConfig>) {
  const chunkFade = { ...defaultChunkFadeConfig(), ...changes }
  return chunkFadeModule.patches({ ...base, modules: { ...base.modules, chunkFade } })
}

describe('Experimental chunk fade', () => {
  it('does not emit patches when absent or at defaults', () => {
    expect(chunkFadeModule.patches(base)).toEqual([])
    expect(generate({})).toEqual([])
  })

  it.each(['rise', 'fade', 'tint'] as const)('keeps %s on opaque terrain and preserves lighting', mode => {
    const tintColor = '#EF9834'
    const patches = generate({ enabled: true, mode, height: 12, tintColor })
    expect(patches).toHaveLength(3)
    expect(patches).toContainEqual({
      kind: 'material', path: 'materials/terrain.material', node: 'terrain_opaque',
      changes: {
        vertexShader: 'shaders/studio_chunk_fade.vertex',
        fragmentShader: 'shaders/studio_chunk_fade.fragment',
      },
    })
    const stages = patches.filter(p => p.kind === 'shader')
    const vertex = stages.find(p => p.path === 'shaders/glsl/studio_chunk_fade.vertex')!.source
    const fragment = stages.find(p => p.path === 'shaders/glsl/studio_chunk_fade.fragment')!.source
    validateShaderPair(vertex, fragment)
    expect(vertex).toContain('CHUNK_ORIGIN_AND_SCALE')
    expect(vertex).toContain('TEXCOORD_0')
    expect(vertex).toContain('TEXCOORD_1')
    expect(vertex).toContain('COLOR.rgb')
    expect(fragment).toContain('texture2D(TEXTURE_0,')
    expect(fragment).toMatch(/#ifndef ALWAYS_LIT[^#]*surface \*= texture2D\(TEXTURE_1,[^#]*#endif/)
    expect(fragment).toContain('gl_FragColor = vec4(surface, 1.0);')
    expect(fragment).not.toMatch(/discard|gl_FragDepth/)
    expect(vertex).toMatch(/#ifndef AS_ENTITY_RENDERER[^#]*RENDER_CHUNK_FOG_ALPHA/)
    if (mode === 'rise') {
      expect(vertex).toContain('worldPos.y -= 12.0000000 * RENDER_CHUNK_FOG_ALPHA * RENDER_CHUNK_FOG_ALPHA;')
      expect(fragment).not.toContain('studio_chunk_arrival')
    } else {
      expect(vertex).not.toContain('worldPos.y -=')
      const target = mode === 'tint' ? rgb(tintColor) : 'FOG_COLOR.rgb'
      expect(fragment).toContain('#ifndef AS_ENTITY_RENDERER\n    surface = mix(surface, ' + target + ', studio_chunk_arrival);')
    }
  })
})
