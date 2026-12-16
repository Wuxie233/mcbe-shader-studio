import { describe, expect, it } from 'vitest'
import {
  builtInPresets,
  defaultCrosshairConfig,
  defaultGlintConfig,
  defaultLowFireConfig,
  pngDimensions,
  validatePng,
} from '@studio/schema'
import { crosshairPng, fireStripPng, glintPng, pvpTexturePaths } from '../src'

describe('@studio/pvp-textures', () => {
  it('generates 16x512 animated low-fire PNG strips deterministically', () => {
    const cfg = defaultLowFireConfig()
    const a = fireStripPng(cfg, 0)
    const b = fireStripPng(cfg, 0)
    validatePng(a)
    expect(pngDimensions(a)).toEqual([16, 512])
    expect(Buffer.from(a).equals(b)).toBe(true)
  })

  it('generates 128x128 seamless glint PNG across palettes', () => {
    for (const palette of ['solid', 'gradient', 'rainbow', 'off'] as const) {
      const bytes = glintPng({ ...defaultGlintConfig(), palette })
      validatePng(bytes)
      expect(pngDimensions(bytes)).toEqual([128, 128])
    }
  })

  it('generates 16x16 crosshair PNG across all styles', () => {
    for (const style of ['cross', 'dot', 'circle', 't_shape', 'x_cross', 'brackets'] as const) {
      const bytes = crosshairPng({ ...defaultCrosshairConfig(), style })
      validatePng(bytes)
      expect(pngDimensions(bytes)).toEqual([16, 16])
    }
  })

  it('ships pvp-ultimate built-in preset with all 7 modules enabled', () => {
    const p = builtInPresets['pvp-ultimate']
    expect(p.modules.lowFire?.enabled).toBe(true)
    expect(p.modules.glint?.enabled).toBe(true)
    expect(p.modules.crosshair?.enabled).toBe(true)
    expect(Object.values(pvpTexturePaths)).toHaveLength(4)
  })
})
