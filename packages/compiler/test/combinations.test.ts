import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  builtInPresets,
  decodePreset,
  defaultChunkFadeConfig,
  defaultFishingLineConfig,
  defaultSkyboxConfig,
  defaultWalkTrailConfig,
  encodePreset,
  StudioPreset,
} from '@studio/schema'
import { compilePack } from '../src'

const baseSelection = builtInPresets['all-in-one-pvp'].modules.selection
const baseTrail = defaultWalkTrailConfig()
const baseSkybox = { ...defaultSkyboxConfig(), preset: 'cyber_aurora' as const }
const baseFishing = defaultFishingLineConfig()

const combos = Array.from({ length: 16 }, (_, mask) => ({
  mask,
  label: [
    mask & 1 ? 'sel' : '-',
    mask & 2 ? 'trail' : '-',
    mask & 4 ? 'sky' : '-',
    mask & 8 ? 'fish' : '-',
  ].join('/'),
  selection: Boolean(mask & 1),
  trail: Boolean(mask & 2),
  skybox: Boolean(mask & 4),
  fishing: Boolean(mask & 8),
}))

describe('2^4 = 16 core module toggle combinations', () => {
  it('produces 16 distinct deterministic, conflict-free .mcpack archives', async () => {
    const seenShas = new Set<string>()
    const seenUuids = new Set<string>()

    for (const c of combos) {
      const preset = StudioPreset.parse({
        version: 1,
        target: 'netease-3.10-gl',
        pack: { name: `Combo ${c.mask}`, description: `Matrix ${c.label}` },
        modules: {
          selection: { ...baseSelection, enabled: c.selection },
          trail: { ...baseTrail, enabled: c.trail },
          skybox: { ...baseSkybox, enabled: c.skybox },
          fishing: { ...baseFishing, enabled: c.fishing },
        },
      })

      const a = await compilePack(preset)
      const b = await compilePack(decodePreset(encodePreset(preset)))

      // Deterministic across repeat + URL share round-trip
      expect(a.sha256).toBe(b.sha256)
      expect(Buffer.from(a.zipBytes).equals(b.zipBytes)).toBe(true)
      expect(seenShas.has(a.sha256)).toBe(false)
      seenShas.add(a.sha256)

      // Unique pack UUID per combination
      expect(seenUuids.has(a.manifest.header.uuid)).toBe(false)
      seenUuids.add(a.manifest.header.uuid)

      // Valid ZIP with CRC-32 check
      const zip = await JSZip.loadAsync(a.zipBytes, { checkCRC32: true })
      expect(Object.keys(zip.files).sort()).toEqual([...a.files.keys()])

      // NetEase 3.10 material index invariants
      const expectedCommon = [
        ...(c.skybox ? [{ path: 'materials/sky.material' }] : []),
        ...(c.selection ? [{ path: 'materials/ui3D.material' }] : []),
      ]
      if (expectedCommon.length) {
        const common = JSON.parse(new TextDecoder().decode(a.files.get('materials/common.json')))
        expect(common).toEqual(expectedCommon)
      } else {
        expect(a.files.has('materials/common.json')).toBe(false)
      }

      if (c.fishing) {
        const rngl = JSON.parse(new TextDecoder().decode(a.files.get('materials/rngl.json')))
        expect(rngl).toEqual([{ path: 'materials/entity.material' }])
      } else {
        expect(a.files.has('materials/rngl.json')).toBe(false)
      }

      if (c.skybox) {
        const skyDoc = JSON.parse(new TextDecoder().decode(a.files.get('materials/sky.material')))
        expect(skyDoc.materials).toBeUndefined()
        expect(Object.keys(skyDoc)).toEqual(['cubemap', 'skyplane'])
      }

      // Security & safety invariant across every emitted text artifact
      for (const [path, bytes] of a.files) {
        if (path.endsWith('.png')) continue
        const text = new TextDecoder().decode(bytes)
        expect(text).not.toMatch(/DisableDepthTest|vrGeometryShader|uv_time_rotate/)
      }
    }

    expect(seenShas.size).toBe(16)
    expect(seenUuids.size).toBe(16)
  }, 30000)

  it('supports all 4 core modules + experimental chunkFade simultaneously', async () => {
    const preset = StudioPreset.parse({
      version: 1,
      target: 'netease-3.10-gl',
      pack: { name: 'Full 5-Module Experimental', description: 'All 4 core + chunkFade' },
      modules: {
        selection: { ...baseSelection, enabled: true },
        trail: { ...baseTrail, enabled: true },
        skybox: { ...baseSkybox, enabled: true },
        fishing: { ...baseFishing, enabled: true },
        chunkFade: { ...defaultChunkFadeConfig(), enabled: true, mode: 'rise', height: 12 },
      },
    })
    const pack = await compilePack(preset)
    expect(pack.files.has('materials/terrain.material')).toBe(true)
    expect(pack.files.has('shaders/glsl/studio_chunk_fade.vertex')).toBe(true)
    expect(pack.files.has('shaders/glsl/studio_chunk_fade.fragment')).toBe(true)
    const common = JSON.parse(new TextDecoder().decode(pack.files.get('materials/common.json')))
    expect(common).toEqual([
      { path: 'materials/sky.material' },
      { path: 'materials/ui3D.material' },
    ])
  })
})
