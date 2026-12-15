import { describe, expect, it } from 'vitest'
import { palette, validateShaderPair } from '@studio/glsl'
import { builtInPresets, defaultFishingLineConfig, type FishingLineConfig } from '@studio/schema'
import { fishingModule } from '../src'

const base = builtInPresets['clean-white-border']

function generate(changes: Partial<FishingLineConfig>) {
  const fishing = { ...defaultFishingLineConfig(), enabled: true, ...changes }
  return fishingModule.patches({ ...base, modules: { ...base.modules, fishing } })
}

describe('Fishing line', () => {
  it('leaves the line material alone when absent or disabled', () => {
    expect(fishingModule.patches(base)).toEqual([])
    expect(generate({ enabled: false })).toEqual([])
  })

  it('patches only the flat line and anchors the sag at zero distance', () => {
    const patches = generate({ sagAmount: 1.25 })
    expect(patches).toHaveLength(3)
    expect(patches).toContainEqual({
      kind: 'material', path: 'materials/entity.material', node: 'entity_flat_color_line',
      changes: {
        vertexShader: 'shaders/studio_fishing_line.vertex',
        fragmentShader: 'shaders/studio_fishing_line.fragment',
      },
    })
    const vertex = patches.find(p => p.path === 'shaders/glsl/studio_fishing_line.vertex')
    if (vertex?.kind !== 'shader') throw new Error('Missing line vertex shader')
    expect(vertex.source).toContain('float d = length(POSITION.xyz);')
    expect(vertex.source).toContain('.y -= 1.2500000 * smoothstep(0.0, 1.2, d) * exp(-d * 0.14);')
    expect(vertex.source).not.toMatch(/TEXCOORD|thickness|width/i)
  })

  it.each(['solid', 'gradient', 'rainbow', 'breathe', 'flow'] as const)(
    'shades by line distance using the shared %s palette and configured opacity', name => {
      const config = { ...defaultFishingLineConfig(), palette: name, speed: 1.75, opacity: 0.625 }
      const stages = generate({ ...config, enabled: true }).filter(p => p.kind === 'shader')
      const vertex = stages.find(p => p.path.endsWith('.vertex'))!
      const fragment = stages.find(p => p.path === 'shaders/glsl/studio_fishing_line.fragment')!
      validateShaderPair(vertex.source, fragment.source)
      expect(fragment.source).toContain(palette(config))
      expect(fragment.source).toContain('studio_palette(vec3(studio_fishing_distance, 0.0, 0.0), TIME)')
      expect(fragment.source).toContain('0.6250000')
    })
})
