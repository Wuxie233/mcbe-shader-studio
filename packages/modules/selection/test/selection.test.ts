import { describe, expect, it } from 'vitest'
import { validateShaderPair } from '@studio/glsl'
import { builtInPresets, type BlockSelectionConfig, type StudioPreset } from '@studio/schema'
import { selectionModule } from '../src'

const base = builtInPresets['neon-cyan-pro']

function generate(changes: Partial<BlockSelectionConfig> = {}, target: StudioPreset['target'] = base.target) {
  const patches = selectionModule.patches({
    ...base,
    target,
    modules: { selection: { ...base.modules.selection, ...changes } },
  })
  const shader = (name: string) => {
    const entry = patches.find(p => p.path === 'shaders/glsl/studio_selection_' + name)
    if (entry?.kind !== 'shader') throw new Error('Missing shader ' + name)
    return entry.source
  }
  const materials = patches.filter(p => p.kind === 'material')
  return { patches, materials, shader }
}

describe('Block Selection Pro', () => {
  it('emits no files or material overrides when disabled', () => {
    expect(generate({ enabled: false }).patches).toEqual([])
  })

  it.each(selectionModule.targets)('writes only the selection materials and two shader pairs on %s', target => {
    const { patches, materials, shader } = generate({}, target)
    expect(patches).toHaveLength(10)
    expect(materials.map(p => p.node).sort()).toEqual([
      'selection_box', 'selection_overlay_alpha', 'selection_overlay_block_entity',
      'selection_overlay_double_sided', 'selection_overlay_level', 'selection_overlay_opaque',
    ])
    for (const { path, node, changes } of materials) {
      const pair = node === 'selection_box' ? 'box' : 'overlay'
      expect(path).toBe('materials/ui3D.material')
      expect(changes.vertexShader).toBe(`shaders/studio_selection_${pair}.vertex`)
      expect(changes.fragmentShader).toBe(`shaders/studio_selection_${pair}.fragment`)
      expect(changes['+defines']).toEqual(node === 'selection_overlay_opaque' ? ['STUDIO_OPAQUE'] : undefined)
    }
    for (const pair of ['box', 'overlay']) validateShaderPair(shader(pair + '.vertex'), shader(pair + '.fragment'))
  })

  it('projects local geometry, uses atlas UV only for cutout, and preserves both skinning paths', () => {
    const { shader } = generate()
    const vertex = shader('overlay.vertex')
    const fragment = shader('overlay.fragment')
    expect(vertex).toMatch(/#ifdef STUDIO_OPAQUE\s+studio_selection_position = POSITION\.xyz \+ vec3\(0\.5\);/)
    expect(vertex).toContain('studio_selection_position = POSITION.xyz;')
    expect(vertex).toContain('uv = TEXCOORD_0')
    expect(vertex).toContain('BONES[int(BONEID_0)] * POSITION')
    expect(vertex).toContain('BONE * POSITION')
    expect(vertex).toContain('PROJ * studio_selection_view')
    expect(vertex).toMatch(/#ifdef STUDIO_OPAQUE\s+gl_Position = WORLDVIEWPROJ \* POSITION;\s+gl_Position.z -= 0.0001;/)
    expect(fragment).toContain('studio_faceCoordFromPosition(studio_selection_position)')
    expect(fragment).toContain('studio_borderMask(studio_selection_face, 4.0000000, 0.5000000)')
    expect(fragment).toMatch(/#ifndef STUDIO_OPAQUE\s+LAYOUT_BINDING\(0\) uniform sampler2D TEXTURE_0;/)
    expect(fragment).toMatch(/#ifndef STUDIO_OPAQUE\s+if \(texture2D\(TEXTURE_0, uv\).a < 0.5\) discard;/)
    expect(fragment.indexOf('studio_borderMask(')).toBeLessThan(fragment.indexOf('discard;'))
  })

  it('can disable the four extra cutout samples without disabling alpha rejection', () => {
    const contour = generate({ irregularAlphaEdge: true }).shader('overlay.fragment')
    const plain = generate({ irregularAlphaEdge: false }).shader('overlay.fragment')
    expect(contour.match(/texture2D\(/g)).toHaveLength(5)
    expect(plain.match(/texture2D\(/g)).toHaveLength(1)
    expect(plain).toContain('discard;')
  })

  it('keeps plant/outline lines position-only with optional palette tint', () => {
    const { shader } = generate({ mode: 'cover', outlineBoxTint: true })
    expect(shader('box.vertex')).not.toContain('TEXCOORD')
    expect(shader('box.vertex')).toContain('gl_Position.z -= 0.0001;')
    expect(shader('box.fragment')).toContain('studio_palette(studio_selection_position, TIME)')
    expect(generate({ outlineBoxTint: false }).shader('box.fragment')).toContain('gl_FragColor = CURRENT_COLOR;')
  })

  it.each([
    ['alpha', 'SourceAlpha', 'OneMinusSrcAlpha'],
    ['additive', 'SourceAlpha', 'One'],
    ['multiply', 'DestColor', 'Zero'],
  ] as const)('uses %s blending with zero opacity as the identity', (coverBlend, blendSrc, blendDst) => {
    const { shader, materials } = generate({ mode: 'cover', coverBlend, coverOpacity: 0 })
    for (const material of materials.filter(m => m.node !== 'selection_box')) {
      expect(material.changes).toMatchObject({ blendSrc, blendDst })
    }
    const fragment = shader('overlay.fragment')
    expect(fragment).not.toContain('studio_borderMask')
    expect(fragment).toContain('studio_selection_border = 0.0;')
    expect(fragment).toContain('(1.0 - studio_selection_border) * 0.0000000')
    expect(fragment.includes('mix(vec3(1.0),')).toBe(coverBlend === 'multiply')
  })

  it('excludes cover settings from border-only output', () => {
    expect(generate({ mode: 'border', coverOpacity: 1, coverBlend: 'multiply' }).patches)
      .toEqual(generate({ mode: 'border', coverOpacity: 0, coverBlend: 'alpha' }).patches)
  })

  it('keeps none byte-identical and projects distinct patterns with the existing cutout sampler', () => {
    expect(generate({ overlayPattern: 'none' }).patches).toEqual(generate().patches)
    const patterns = ['checker', 'grid', 'corner_brackets'] as const
    for (const mode of ['both', 'cover', 'border'] as const) {
      const fragments = patterns.map(overlayPattern => {
        const { shader } = generate({ overlayPattern, mode, coverOpacity: 0.625 })
        const fragment = shader('overlay.fragment')
        validateShaderPair(shader('overlay.vertex'), fragment)
        expect(fragment).toContain('0.6250000')
        expect(fragment).toContain('studio_faceCoordFromPosition(studio_selection_position)')
        expect(fragment.match(/sampler2D/g)).toHaveLength(1)
        expect(fragment).toContain('if (texture2D(TEXTURE_0, uv).a < 0.5) discard;')
        expect(fragment.includes('studio_borderMask')).toBe(mode !== 'cover')
        return fragment
      })
      expect(new Set(fragments).size).toBe(patterns.length)
    }
  })

  it.each([8, 16] as const)('bakes %dx art and transparency into constants without changing other programs', size => {
    const customPixelArt = { size, palette: ['#FF0000', '#0000FF'], pixels: '01.'.padEnd(size * size, '.') }
    const config = { overlayPattern: 'custom_pixel', customPixelArt, coverBlend: 'multiply' } as const
    const { shader } = generate(config)
    const fragment = shader('overlay.fragment')
    validateShaderPair(shader('overlay.vertex'), fragment)
    expect(fragment).toContain('vec3(1.0000000, 0.0000000, 0.0000000)')
    expect(fragment).toContain('vec3(0.0000000, 0.0000000, 1.0000000)')
    expect(fragment).toContain('vec4(0.0)')
    expect(fragment).toContain('mix(vec3(1.0),')
    expect(fragment.match(/sampler2D/g)).toHaveLength(1)
    expect(fragment).not.toContain(customPixelArt.pixels)
    const swapped = { ...customPixelArt, pixels: customPixelArt.pixels.replace('01', '10') }
    expect(generate({ ...config, customPixelArt: swapped }).shader('overlay.fragment')).not.toBe(fragment)
    for (const stage of ['overlay.vertex', 'box.fragment', 'box.vertex']) {
      expect(shader(stage)).toBe(generate().shader(stage))
    }
  })
})
