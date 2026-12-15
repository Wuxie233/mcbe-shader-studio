import { expect, it } from 'vitest'
import { validateShaderPair } from '@studio/glsl'
import { builtInPresets, decodeRgbaPng, defaultSkyboxConfig, encodeRgbaPng, SkyboxConfig } from '@studio/schema'
import { skyboxModule, skyboxShaders } from '../src'
import { skyboxTextures } from '../src/textures'

const base = builtInPresets['neon-cyan-pro']
const config = defaultSkyboxConfig()
const patches = (skybox: SkyboxConfig) => skyboxModule.patches({ ...base, modules: { ...base.modules, skybox } })

it('emits only the two sky nodes, their shader pairs and six overworld faces when enabled', () => {
  expect(skyboxModule.patches(base)).toEqual([])
  expect(patches({ ...config, enabled: false })).toEqual([])
  const all = patches(config)
  expect(all).toHaveLength(12)
  const materials = all.filter(p => p.kind === 'material')
  const shaders = all.filter(p => p.kind === 'shader')
  expect(materials.map(m => m.node)).toEqual(['cubemap', 'skyplane'])
  for (const { node, changes, path } of materials) {
    expect(path).toBe('materials/sky.material')
    expect(changes).toEqual({
      vertexShader: `shaders/studio_skybox_${node}.vertex`,
      fragmentShader: `shaders/studio_skybox_${node}.fragment`,
    })
    for (const stage of ['vertex', 'fragment']) {
      expect(shaders.some(p => p.path === `shaders/glsl/studio_skybox_${node}.${stage}`)).toBe(true)
    }
  }
  const textures = all.filter(p => p.kind === 'texture')
  expect(textures.map(t => t.path)).toEqual(Array.from({ length: 6 },
    (_, i) => `textures/environment/overworld_cubemap/cubemap_${i}.png`))
  const faces = textures.map(t => decodeRgbaPng(t.bytes))
  for (const face of faces) {
    expect([face.width, face.height]).toEqual([128, 256])
    const bytes = Buffer.from(face.rgba)
    expect(bytes.subarray(0, bytes.length / 2).equals(bytes.subarray(bytes.length / 2))).toBe(false)
  }
  // Each wall's right edge matches the next one's left edge, including both skies.
  for (let i = 0; i < 4; i++) {
    const right = faces[i].rgba
    const left = faces[(i + 1) % 4].rgba
    expect(Array.from({ length: 256 }, (_, y) => y).every(y => {
      const offset = y * 128 * 4
      return left.subarray(offset, offset + 4).every((v, c) => v === right[offset + 127 * 4 + c])
    })).toBe(true)
  }
})

it('uses the inter-frame clock, fog luminance and padded day/night samples', () => {
  const sky = { ...config, rotationSpeed: -0.42, tintColor: '#ff0080', horizonBlend: 0.72 }
  const { cubemap, skyplane } = skyboxShaders(sky, 128)
  validateShaderPair(cubemap.vertex, cubemap.fragment)
  validateShaderPair(skyplane.vertex, skyplane.fragment)
  expect(cubemap.vertex).toContain('#include "uniformInterFrameConstants.h"')
  expect(cubemap.vertex).toContain('TOTAL_REAL_WORLD_TIME * -0.4200000')
  expect(cubemap.vertex).toContain(' * POSITION.xz')
  expect(cubemap.fragment).toContain('smoothstep(0.10, 0.48, dot(FOG_COLOR.rgb, vec3(0.299, 0.587, 0.114)))')
  expect(cubemap.fragment).toContain('vec2(0.0195312500)')
  expect(cubemap.fragment).toContain('vec3(1.0000000, 0.0000000, 0.5019608)')
  expect(cubemap.fragment).toContain(' * 0.7200000')
  expect(cubemap.fragment.match(/texture2D\(/g)).toHaveLength(2)
  expect(cubemap.fragment).not.toMatch(/CURRENT_COLOR|DARKEN/)
  expect(skyplane.fragment).toContain('FOG_COLOR.rgb')
  const single = skyboxShaders({ ...sky, dualSky: false }, 8, 'intl-1.18.12-gl').cubemap
  validateShaderPair(single.vertex, single.fragment)
  expect(single.vertex).toContain('TIME * -0.4200000')
  expect(single.vertex).not.toContain('TOTAL_REAL_WORLD_TIME')
  expect(single.fragment).toContain('vec2(0.3125000000)')
  expect(single.fragment.match(/texture2D\(/g)).toHaveLength(1)
  expect(single.fragment).not.toContain('daylight')
})

it('draws four distinct single skies deterministically', () => {
  const render = (preset: SkyboxConfig['preset']) =>
    skyboxTextures({ ...config, dualSky: false, preset }).textures[0].bytes
  const samples = new Set<string>()
  for (const preset of ['clear_day_starry_night', 'cyber_aurora', 'sunset_nebula', 'pastel_clouds'] as const) {
    const bytes = render(preset)
    const { width, height } = decodeRgbaPng(bytes)
    expect([width, height]).toEqual([128, 128])
    samples.add(Buffer.from(bytes).toString('base64'))
  }
  expect(samples.size).toBe(4)
  expect(samples.has(Buffer.from(render('cyber_aurora')).toString('base64'))).toBe(true)
})

function faces(layer: number, width = 8, height = width) {
  return Array.from({ length: 6 }, (_, face) => {
    const pixels = new Uint8Array(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      pixels.set([layer, face, i % width, Math.floor(i / width)], 4 * i)
    }
    return 'data:image/png;base64,' + Buffer.from(encodeRgbaPng(width, height, pixels)).toString('base64')
  })
}

const custom = (day: string[], night?: string[]) => SkyboxConfig.parse({ preset: 'custom', customFaces: { day, night } })

it('pads each custom layer independently, retaining its corners and all four RGBA channels', () => {
  const { textures } = skyboxTextures(custom(faces(100), faces(200)))
  const source = [0, 0, 0, 2, 5, 7, 7, 7]
  textures.forEach(({ bytes }, face) => {
    const { width, height, rgba } = decodeRgbaPng(bytes)
    expect([width, height]).toEqual([8, 16])
    const expected = [100, 200].flatMap(layer => source.flatMap(y => source.flatMap(x => [layer, face, x, y])))
    expect([...rgba]).toEqual(expected)
  })
})

it('repeats a custom day if night is absent and rejects invalid or mismatched faces', () => {
  const { rgba } = decodeRgbaPng(skyboxTextures(custom(faces(42))).textures[0].bytes)
  expect(rgba.slice(0, rgba.length / 2)).toEqual(rgba.slice(rgba.length / 2))
  for (const invalid of [faces(1, 4), faces(1, 8, 7), faces(1, 6), Array(6).fill('data:image/png;base64,YWJj')]) {
    expect(() => skyboxTextures(custom(faces(42), invalid))).toThrow(/PNG|square/)
  }
})
