import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { builtInPresets, decodePreset, encodePreset } from '@studio/schema'
import { selectionModule } from '@studio/selection'
import { compilePack, VirtualFileSystem, type Patch } from '../src'
import profile from '../../../profiles/netease-3.10-gl/profile.json'

const neon = builtInPresets['neon-cyan-pro']
const paths = [
  'manifest.json', 'materials/common.json', 'materials/ui3D.material',
  'shaders/glsl/studio_selection_box.fragment', 'shaders/glsl/studio_selection_box.vertex',
  'shaders/glsl/studio_selection_overlay.fragment', 'shaders/glsl/studio_selection_overlay.vertex',
]
const trailPaths = [
  'animation_controllers/studio_walk_trail.animation_controllers.json',
  'animations/studio_walk_trail.animation.json', 'entity/player.entity.json',
  'particles/studio_walk_trail.particle.json', 'textures/particle/studio_walk_trail.png',
]
const skyPaths = [
  'materials/sky.material',
  'shaders/glsl/studio_skybox_cubemap.fragment', 'shaders/glsl/studio_skybox_cubemap.vertex',
  'shaders/glsl/studio_skybox_skyplane.fragment', 'shaders/glsl/studio_skybox_skyplane.vertex',
  ...Array.from({ length: 6 }, (_, face) => `textures/environment/overworld_cubemap/cubemap_${face}.png`),
]
const fishingPaths = [
  'materials/entity.material', 'materials/rngl.json',
  'shaders/glsl/studio_fishing_line.fragment', 'shaders/glsl/studio_fishing_line.vertex',
]

describe('resource pack', () => {
  it.each(Object.entries(builtInPresets))('rebuilds %s byte-for-byte after URL sharing', async (_, preset) => {
    const pack = await compilePack(preset)
    const repeat = await compilePack(decodePreset(encodePreset(preset)))
    expect(Buffer.from(pack.zipBytes).equals(repeat.zipBytes)).toBe(true)
    expect(pack.sha256).toBe(createHash('sha256').update(pack.zipBytes).digest('hex'))
    const zip = await JSZip.loadAsync(pack.zipBytes, { checkCRC32: true })
    const hasTrail = preset.modules.trail?.enabled
    const expected = [
      ...paths, ...(hasTrail ? trailPaths : []),
      ...(preset.modules.skybox?.enabled ? skyPaths : []),
      ...(preset.modules.fishing?.enabled ? fishingPaths : []),
      ...(preset.modules.lowFire?.enabled ? ['textures/blocks/fire_0.png', 'textures/blocks/fire_1.png'] : []),
      ...(preset.modules.glint?.enabled ? ['textures/misc/enchanted_item_glint.png'] : []),
      ...(preset.modules.crosshair?.enabled ? ['textures/ui/cross_hair.png'] : []),
    ].sort()
    expect(Object.keys(zip.files)).toEqual(expected)
    expect([...pack.files.keys()]).toEqual(expected)
    for (const path of expected) {
      const entry = zip.file(path)!
      expect(entry.date.toISOString()).toBe('2000-01-01T00:00:00.000Z')
      expect((await entry.async('nodebuffer')).equals(pack.files.get(path)!)).toBe(true)
    }
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
    expect(manifest).toEqual(pack.manifest)
    expect(manifest).toMatchObject({
      format_version: 2, header: { ...preset.pack, min_engine_version: hasTrail ? [1, 19, 60] : [1, 18, 0] },
      modules: [{ type: 'resources' }],
    })
    expect(manifest.header.uuid).not.toBe(manifest.modules[0].uuid)
    for (const entry of [manifest.header, ...manifest.modules]) {
      expect(entry.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    }
  })

  it('emits only the registered selection subtree with the indexed layout', async () => {
    const { files } = await compilePack(neon)
    const json = (path: string) => JSON.parse(new TextDecoder().decode(files.get(path)))
    expect(json('materials/common.json')).toEqual([{ path: 'materials/ui3D.material' }])
    const table = json('materials/ui3D.material').materials
    const index = profile.materials['resource_packs/vanilla/materials/ui3D.material']
    expect(Object.keys(table)).toHaveLength(8)
    for (const [key, node] of Object.entries(table)) {
      if (key === 'version') continue
      const [id, parent] = key.split(':')
      expect(id).toMatch(/^selection_(box|overlay)/)
      const source: { parent: string | null; vertex_fields?: string[]; variants?: string[] } = id === 'selection_overlay' ? index.block_overlay : index[id as keyof typeof index]
      expect(parent ?? null).toBe(source.parent)
      if (source.vertex_fields) {
        expect(node).toMatchObject({ vertexFields: source.vertex_fields.map(field => ({ field })) })
      }
      if (source.variants) expect(Object.keys(table[key].variants[0])).toEqual(source.variants)
    }
    expect(table.selection_overlay).toMatchObject({
      depthFunc: 'LessEqual', depthBiasOGL: 100, slopeScaledDepthBiasOGL: 20, stencilRef: 2,
      '+states': ['Blending', 'DisableDepthWrite', 'DisableAlphaWrite', 'StencilWrite', 'EnableStencilTest'],
    })
    expect(table.selection_box).toMatchObject({ '+defines': ['LINE_STRIP'], primitiveMode: 'Line' })
    expect(table['selection_overlay_double_sided:selection_overlay']['+states']).toEqual(['DisableCulling'])
    expect(JSON.stringify(table)).not.toMatch(/cracks_overlay|block_overlay|DisableDepthTest/)
  })

  it('uses distinct target identities and flags the unverified international profile', async () => {
    const intl = await compilePack({ ...neon, target: 'intl-1.18.12-gl' })
    expect(intl.warnings.join(' ')).toContain('国际版')
    expect(intl.warnings.join(' ')).toContain('半砖')
    expect(intl.manifest.header.uuid).not.toBe((await compilePack(neon)).manifest.header.uuid)
    expect([...intl.files.keys()]).toEqual(paths)
  })

  it('does not override any resources when selection is disabled', async () => {
    const selection = { ...neon.modules.selection, enabled: false }
    expect([...(await compilePack({ ...neon, modules: { selection } })).files.keys()]).toEqual(['manifest.json'])
  })
})

describe('compiler boundaries', () => {
  it('detects duplicates, case collisions and unsafe POSIX paths', () => {
    const fs = new VirtualFileSystem()
    fs.write('materials/ui3D.material', '')
    expect(() => fs.write('materials/ui3D.material', '')).toThrow(/Duplicate/)
    expect(() => fs.write('materials/ui3d.material', '')).toThrow(/Case/)
    for (const path of ['../a', '/a', 'a//b', 'a/./b', 'a\\b', 'a\0b', 'C:/foo']) {
      expect(() => fs.write(path, '')).toThrow(/Unsafe/)
    }
  })

  function withPatches(patches: readonly Patch[]) {
    return compilePack(neon, { modules: [{ ...selectionModule, patches: () => patches }] })
  }

  it.each([
    'materials/ui3D.material.bin', 'behavior_packs/rules.json', 'scripts/main.js',
    'manifest.json', 'shaders/glsl/esp.vertex', 'shaders/glsl/x-ray.fragment',
  ])('blocks out-of-scope patch %s', async path => {
    await expect(withPatches([{ kind: 'shader', path, source: '' }])).rejects.toThrow(/Forbidden/)
  })

  it.each([
    { '+states': ['DisableDepthTest'] }, { depthFunc: 'Always' }, { stencilRef: 0 },
    { variants: [{ skinning: { '+states': ['DisableDepthTest'] } }] },
    { fragmentShader: 'shaders/esp.fragment' }, { vertexShader: 'shaders/xray.vertex' },
    { '+defines': ['ESP'] }, { scripts: { animate: [] } },
  ])('blocks material changes %j', async changes => {
    await expect(withPatches([{
      kind: 'material', path: paths[2], node: 'selection_overlay_opaque', changes,
    }])).rejects.toThrow(/Forbidden/)
  })

  it('rejects unregistered modules and unsupported resources', async () => {
    await expect(compilePack({ ...neon, modules: { ...neon.modules, esp: {} } })).rejects.toThrow(/Unknown/)
    await expect(withPatches([{ kind: 'entity', path: 'entity/player.json', data: { scripts: {} } }]))
      .rejects.toThrow(/Unsupported/)
    await expect(withPatches([{ kind: 'material', path: paths[2], node: 'cracks_overlay', changes: {} }]))
      .rejects.toThrow(/Forbidden/)
  })

  it('checks conflicts, shader linkage and depth before packaging', async () => {
    const all = selectionModule.patches(neon)
    await expect(withPatches([...all, all.find(p => p.kind === 'material')!])).rejects.toThrow(/Conflicting/)
    await expect(withPatches(all.filter(p => p.path !== paths[3]))).rejects.toThrow(/Missing/)
    await expect(withPatches(all.map(p => p.kind === 'shader' && p.path === paths[3]
      ? { ...p, source: p.source + 'gl_FragDepth = 0.0;' } : p))).rejects.toThrow(/depth/)
    await expect(withPatches(all.map(p => p.kind === 'shader' && p.path === paths[3]
      ? { ...p, source: p.source + '#define STUDIO_ESP' } : p))).rejects.toThrow(/Forbidden/)
    await expect(withPatches(all.map(p => p.kind === 'shader' && p.path === paths[6]
      ? { ...p, source: p.source.replace('gl_Position = PROJ', 'studio_selection_view.z = 0.; gl_Position = PROJ') }
      : p))).rejects.toThrow(/vertex program/)
  })
})

// Recorded before adding optional P2 fields or registering the trail module.
it.each([
  ['neon-cyan-pro', 'b780a5de5fc56dd650f88f9e14020ec458975f075bb4034c449272161c1e8321'],
  ['rainbow-flow-pvp', 'd6129dc10bba4fa2fd69044d0bd5b5668a255a84f4296afa300c50bdd9d8e695'],
  ['clean-white-border', '890b72f26611ba671c42d9d25630b72b8fcb571a52da4cc7de59d614bbe88a4a'],
  ['crimson-cover', '68a903aaa2feaa20fb80d3b8d4fb7d9d1435b4d5ee18f76c363f53e452b31851'],
] as const)('keeps the P1 ZIP hash for %s', async (name, hash) => {
  expect((await compilePack(builtInPresets[name])).sha256).toBe(hash)
})
