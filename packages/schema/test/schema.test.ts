import { deflateSync, inflateSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  BlockSelectionConfig, StudioPreset, builtInPresets, canonicalJson, decodePreset, encodePreset,
} from '../src/index'

const neon = builtInPresets['neon-cyan-pro']
const config = neon.modules.selection

describe('StudioPreset v1', () => {
  it.each([
    { borderWidthPx: 0.99 }, { borderWidthPx: 24.01 }, { borderWidthPx: Infinity },
    { borderSoftness: -1 }, { borderSoftness: 1.01 }, { speed: -0.01 },
    { coverOpacity: -1 }, { borderOpacity: 1.3 }, { borderOpacity: NaN },
    { primaryColor: '#123' }, { secondaryColor: '#00ff00\n#define BAD' },
    { mode: 'outline' }, { palette: 'uv' }, { coverBlend: 'subtract' },
    { outlineBoxTint: 1 }, { irregularAlphaEdge: 'on' }, { enabled: null },
    { disableDepthTest: true },
  ])('rejects invalid selection options %j', (invalid) => {
    expect(BlockSelectionConfig.safeParse({ ...config, ...invalid }).success).toBe(false)
  })

  it('accepts boundaries and every supported palette', () => {
    for (const palette of ['solid', 'rainbow', 'breathe', 'flow', 'gradient']) {
      for (const borderWidthPx of [1, 1.5, 24]) {
        const selection = {
          ...config, palette, borderWidthPx, speed: 0,
          borderOpacity: 0, coverOpacity: 1, enabled: false,
        }
        expect(BlockSelectionConfig.parse(selection)).toEqual(selection)
      }
    }
  })

  it.each([
    { version: 2 }, { target: 'unknown' }, { modules: {} }, { pack: { name: ' ', description: '' } },
    { modules: { selection: config, extra: { exec: () => {} } } },
  ])('rejects invalid preset fields %j', (fields) => {
    expect(StudioPreset.safeParse({ ...neon, ...fields }).success).toBe(false)
  })
})

describe('sharing', () => {
  it('sorts nested keys lexically without sorting arrays or mutating input', () => {
    const data = { z: { 2: 2, 10: 10 }, a: [{ z: true, a: null }, '中', 3, 1] }
    expect(canonicalJson(data)).toBe('{"a":[{"a":null,"z":true},"中",3,1],"z":{"10":10,"2":2}}')
    expect(Object.keys(data)).toEqual(['z', 'a'])
  })

  it('rejects unsupported types instead of silently losing data', () => {
    for (const item of [undefined, NaN, new Map(), new Date(), Symbol('key')]) {
      expect(() => canonicalJson({ item })).toThrow()
    }
  })

  for (const [name, preset] of Object.entries(builtInPresets)) {
    it(`round-trips ${name} as raw DEFLATE with canonical UTF-8 JSON`, () => {
      const hash = encodePreset(preset)
      expect(hash).toMatch(/^#p=v1\.[\w-]+$/)
      const bytes = Uint8Array.from(atob(hash.slice(6).replaceAll('-', '+').replaceAll('_', '/')),
        char => char.charCodeAt(0))
      expect(new TextDecoder().decode(inflateSync(bytes))).toBe(canonicalJson(preset))
      expect(decodePreset(hash)).toEqual(preset)
    })
  }

  it('preserves Unicode, both targets and JSON module extensions regardless of insertion order', () => {
    const pack = { description: '💎\n红色', name: '极光' }
    const preset: StudioPreset = {
      ...neon, target: 'intl-1.18.12-gl', pack,
      modules: { ...neon.modules, sky: { colors: ['blue', 'gold'], tint: { strength: 0.1 } } },
    }
    const hash = encodePreset(preset)
    expect(decodePreset(hash)).toEqual(preset)
    expect(encodePreset({ ...preset, pack: { name: pack.name, description: pack.description } })).toBe(hash)
  })

  it.each(['', '#p=v1.', '#p=v1.!!!!', '#p=v1.AAAA=', '#p=v2.AAAA', '#p=v1.AA'])(
    'rejects malformed or incompatible hash %s', hash => {
      expect(() => decodePreset(hash)).toThrow()
    },
  )

  it('validates decompressed data and limits both input and output sizes', () => {
    function compress(value: unknown) {
      const bytes = deflateSync(new TextEncoder().encode(JSON.stringify(value)))
      return '#p=v1.' + btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    }
    const large = { ...neon, pack: { ...neon.pack, description: 'x'.repeat(120_000) } }
    expect(() => decodePreset(compress({ ...neon, version: 2 }))).toThrow()
    expect(() => decodePreset(compress(large))).toThrow(/size/i)
    expect(() => encodePreset(large)).toThrow(/size/i)
    expect(() => decodePreset('#p=v1.' + 'A'.repeat(150_000))).toThrow(/size/i)
  })
})
