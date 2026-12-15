import { expect, it } from 'vitest'
import { BlockSelectionConfig, StudioPreset, WalkTrailConfig, builtInPresets, defaultWalkTrailConfig } from '../src'

const selection = builtInPresets['neon-cyan-pro'].modules.selection

it('preserves omitted P1 options and supplies local diamond defaults for the trail', () => {
  expect(selection).not.toHaveProperty('overlayPattern')
  expect(builtInPresets['neon-cyan-pro'].modules).not.toHaveProperty('trail')
  expect(defaultWalkTrailConfig()).toEqual({
    enabled: true, preset: 'diamond_ore', style: 'isometric_cube', stepDistance: 0.65,
    lifetimeSec: 1, size: 0.24, fadeStart: 0.35, localPlayerOnly: true,
  })
  expect(StudioPreset.parse(builtInPresets['diamond-trail-pro']).modules.trail).toEqual(defaultWalkTrailConfig())
})

it('bounds the trail settings and requires an uploaded PNG for active custom trails', () => {
  for (const invalid of [
    { stepDistance: 0.29 }, { stepDistance: 2.01 }, { lifetimeSec: 0.29 }, { lifetimeSec: 3.01 },
    { size: 0.09 }, { size: 0.61 }, { fadeStart: 0.09 }, { fadeStart: 0.91 }, { localPlayerOnly: 1 },
    { enabled: 1 }, { style: 'cube' }, { preset: 'ruby' }, { preset: 'custom' },
    { customTextureDataUrl: 'data:image/jpeg;base64,Zm9v' }, { scripts: [] },
  ]) expect(WalkTrailConfig.safeParse(invalid).success).toBe(false)
  expect(WalkTrailConfig.parse({ stepDistance: 2, lifetimeSec: 3, size: 0.6, fadeStart: 0.9 }).size).toBe(0.6)
})

it('validates every pixel against the bounded palette before generating code', () => {
  const pixel = { ...selection, overlayPattern: 'custom_pixel' }
  const art = { size: 8, pixels: '.0'.repeat(32), palette: ['#aBc123'] }
  expect(BlockSelectionConfig.parse({ ...pixel, customPixelArt: art }).customPixelArt).toEqual(art)
  expect(BlockSelectionConfig.safeParse(pixel).success).toBe(false)
  for (const invalid of [
    { size: 12 }, { pixels: '0'.repeat(63) }, { pixels: '1'.repeat(64) },
    { pixels: ';'.repeat(64) }, { palette: [] }, { palette: Array(17).fill('#ffffff') },
    { palette: ['#ffffff;'] },
  ]) expect(BlockSelectionConfig.safeParse({ ...pixel, customPixelArt: { ...art, ...invalid } }).success).toBe(false)
})

it('treats cleared optional editor fields as omitted JSON properties', () => {
  const demo = builtInPresets['diamond-trail-pro']
  const cleared = StudioPreset.parse({
    ...demo, modules: {
      selection: { ...selection, overlayPattern: undefined, customPixelArt: undefined }, trail: undefined,
    },
  })
  expect(cleared.modules).toStrictEqual({ selection })
  expect(WalkTrailConfig.parse({ customTextureDataUrl: undefined })).toStrictEqual(defaultWalkTrailConfig())
})
