import { expect, it } from 'vitest'
import {
  builtInPresets, ChunkFadeConfig, defaultChunkFadeConfig, defaultFishingLineConfig,
  defaultSkyboxConfig, FishingLineConfig, SkyboxConfig, StudioPreset,
} from '../src'

it('keeps P3 opt-in by module, including the experimental terrain switch', () => {
  const demo = builtInPresets['all-in-one-pvp']
  expect(Object.entries(demo.modules).filter(([, config]) => config.enabled).map(([key]) => key))
    .toEqual(['selection', 'trail', 'skybox', 'fishing'])
  expect(demo.modules.chunkFade).toEqual(defaultChunkFadeConfig())
  expect(defaultChunkFadeConfig()).toMatchObject({ enabled: false, mode: 'rise', height: 10 })
  expect(defaultSkyboxConfig()).toMatchObject({ enabled: true, dualSky: true, rotationSpeed: 0.15 })
  expect(defaultFishingLineConfig()).toMatchObject({ enabled: true, sagAmount: 0.35, opacity: 1 })
  const old = builtInPresets['neon-cyan-pro']
  const modules = { ...old.modules, skybox: undefined, fishing: undefined, chunkFade: undefined }
  expect(StudioPreset.parse({ ...old, modules })).toStrictEqual(old)
})

it('accepts bounded controls and rejects unsupported shader options', () => {
  for (const rotationSpeed of [-2, 2]) expect(SkyboxConfig.parse({ rotationSpeed }).rotationSpeed).toBe(rotationSpeed)
  for (const invalid of [
    { rotationSpeed: -2.01 }, { rotationSpeed: 2.01 }, { horizonBlend: -0.1 }, { horizonBlend: 1.01 },
    { dualSky: 1 }, { tintColor: '#fbb' }, { brightness: true }, { preset: 'sunrise' }, { preset: 'custom' },
  ]) expect(SkyboxConfig.safeParse(invalid).success).toBe(false)
  expect(FishingLineConfig.parse({ sagAmount: 1.5, opacity: 0 }).sagAmount).toBe(1.5)
  for (const invalid of [
    { sagAmount: 1.51 }, { sagAmount: -0.1 }, { opacity: -0.1 }, { opacity: 1.01 }, { speed: -1 },
    { thickness: 0.1 }, { palette: 'custom' }, { secondaryColor: 'red' },
  ]) expect(FishingLineConfig.safeParse(invalid).success).toBe(false)
  expect(ChunkFadeConfig.parse({ height: 32 }).height).toBe(32)
  for (const invalid of [{ height: -1 }, { height: 32.01 }, { mode: 'hide' }, { tintColor: 'red' }]) {
    expect(ChunkFadeConfig.safeParse(invalid).success).toBe(false)
  }
})

it('requires six PNG URLs per custom layer and omits a cleared night layer', () => {
  const day = Array(6).fill('data:image/png;base64,YWJj')
  const config = (customFaces: unknown) => SkyboxConfig.safeParse({ preset: 'custom', customFaces })
  for (const custom of [
    { day: day.slice(1) }, { day, night: [...day, day[0]] }, { night: day },
    { day: Array(6).fill('https://example.org/x.png') }, { day, night: Array(6).fill('data:image/jpeg;base64,AAAA') },
  ]) expect(config(custom).success).toBe(false)
  expect(config({ day, night: undefined }).data?.customFaces).toStrictEqual({ day })
  expect(config({ day, night: day }).success).toBe(true)
})
