import { expect, it } from 'vitest'
import { builtInPresets, encodeRgbaPng, StudioPreset } from '@studio/schema'
import { chunkFadeModule } from '@studio/chunk'
import { fishingModule } from '@studio/fishing'
import { selectionModule } from '@studio/selection'
import { skyboxModule } from '@studio/skybox'
import { compilePack, type Patch, type StudioModule } from '../src'

const demo = builtInPresets['all-in-one-pvp']
const off = { ...demo.modules.selection, enabled: false }
const json = (files: Map<string, Uint8Array>, path: string) => JSON.parse(new TextDecoder().decode(files.get(path)))
const materials = (files: Map<string, Uint8Array>, name: string) => {
  const doc = json(files, 'materials/' + name + '.material')
  return name === 'sky' ? doc : doc.materials
}

it('registers four distinct material documents in order alongside the complete trail chain', async () => {
  const preset = StudioPreset.parse({ ...demo, modules: { ...demo.modules, chunkFade: { enabled: true } } })
  const { files, warnings } = await compilePack(preset)
  const paths = [...files.keys()].filter(p => p.endsWith('.material'))
  expect(paths).toEqual(['materials/entity.material', 'materials/sky.material', 'materials/terrain.material', 'materials/ui3D.material'])
  expect(json(files, 'materials/common.json')).toEqual([
    { path: 'materials/sky.material' },
    { path: 'materials/ui3D.material' },
  ])
  expect(json(files, 'materials/rngl.json')).toEqual([{ path: 'materials/entity.material' }])
  expect(files.has('entity/player.entity.json')).toBe(true)
  expect(warnings.join(' ')).toContain('实验')
  const sky = materials(files, 'sky')
  expect(Object.keys(sky)).toEqual(['cubemap', 'skyplane'])
  expect(sky.cubemap.vertexFields).toEqual([{ field: 'Position' }, { field: 'UV0' }])
  expect(sky.cubemap.samplerStates).toEqual([{ samplerIndex: 0, textureFilter: 'Bilinear' }])
  expect(sky.skyplane.vertexFields).toEqual([{ field: 'Position' }, { field: 'Color' }])
  const entity = materials(files, 'entity')
  expect(Object.keys(entity)).toEqual(['version', 'entity_flat_color_line'])
  expect(entity.entity_flat_color_line).toMatchObject({
    primitiveMode: 'Line', '+defines': ['LINE_STRIP'], vertexFields: [{ field: 'Position' }],
    '+states': ['Blending'], blendSrc: 'SourceAlpha', blendDst: 'OneMinusSrcAlpha', depthFunc: 'LessEqual',
  })
  const terrain = materials(files, 'terrain')
  expect(Object.keys(terrain)).toEqual(['version', 'terrain_base', 'terrain_opaque:terrain_base'])
  expect(terrain.terrain_base).toMatchObject({
    depthFunc: 'LessEqual', vertexShader: 'shaders/renderchunk.vertex', fragmentShader: 'shaders/renderchunk.fragment',
    '+defines': expect.arrayContaining(['FOG', 'ATLAS_TEXTURE']),
    vertexFields: ['Position', 'UV1', 'Color', 'UV0'].map(field => ({ field })),
  })
  expect(terrain['terrain_opaque:terrain_base']).toMatchObject({
    vertexShader: 'shaders/studio_chunk_fade.vertex', fragmentShader: 'shaders/studio_chunk_fade.fragment',
  })
  expect(JSON.stringify(terrain)).not.toMatch(/Blending|DisableDepthWrite/)
  for (const path of paths) {
    const document = json(files, path)
    expect(JSON.stringify(document)).not.toMatch(/DisableDepthTest|vrGeometryShader|uv_time_rotate/)
    const table = path === 'materials/sky.material' ? document : document.materials
    for (const node of Object.values(table) as Record<string, string>[]) {
      for (const ref of [node.vertexShader, node.fragmentShader]) {
        if (ref?.startsWith('shaders/studio_')) expect(files.has(ref.replace('shaders/', 'shaders/glsl/'))).toBe(true)
      }
    }
  }
})

it.each([
  ['skybox', 'sky', 13, 'materials/common.json'],
  ['fishing', 'entity', 5, 'materials/rngl.json'],
  ['chunkFade', 'terrain', 4, null],
] as const)('emits %s without selection or trail resources', async (id, name, count, indexPath) => {
  const preset = StudioPreset.parse({ ...demo, modules: { selection: off, [id]: { enabled: true } } })
  const { files } = await compilePack(preset)
  expect(files.size).toBe(count)
  if (indexPath) expect(json(files, indexPath)).toEqual([{ path: 'materials/' + name + '.material' }])
  else expect(files.has('materials/common.json')).toBe(false)
  expect(files.has('entity/player.entity.json')).toBe(false)
})

it('emits just the manifest with all modules off', async () => {
  const disabled = { enabled: false }
  const modules = { selection: off, trail: disabled, skybox: disabled, fishing: disabled, chunkFade: disabled }
  const { files, warnings } = await compilePack(StudioPreset.parse({ ...demo, modules }))
  expect([...files.keys()]).toEqual(['manifest.json'])
  expect(warnings).toEqual([])
})

function isolated(module: StudioModule, config: object = { enabled: true }) {
  const preset = StudioPreset.parse({ ...demo, modules: { selection: off, [module.id]: config } })
  const patches = module.patches(preset)
  const compile = (items: readonly Patch[]) => compilePack(preset, {
    modules: [selectionModule, { ...module, patches: () => items }],
  })
  return { compile, patches }
}

it('rejects missing, duplicated, mismatched and out-of-scope cubemap faces', async () => {
  const image = encodeRgbaPng(8, 8, new Uint8Array(8 * 8 * 4))
  const day = Array(6).fill('data:image/png;base64,' + Buffer.from(image).toString('base64'))
  const { compile, patches } = isolated(skyboxModule, { preset: 'custom', customFaces: { day } })
  const face = patches.find(p => p.kind === 'texture')!
  const rest = patches.filter(p => p !== face)
  await expect(compile(rest)).rejects.toThrow(/Missing/)
  await expect(compile([...patches, face])).rejects.toThrow(/Duplicate/)
  await expect(compile([...rest, { ...face, bytes: image }])).rejects.toThrow(/dimensions/)
  for (const path of [face.path.replace('_0.', '_6.'), face.path + '.bak', 'textures/environment/cubemap_0.png']) {
    await expect(compile([...rest, { ...face, path }])).rejects.toThrow(/Unsupported/)
  }
  const { files } = await compile([...patches].reverse())
  expect(files.get(face.path)).toEqual(expect.any(Uint8Array))
  expect((await compile(patches)).files).toEqual(files)
})

it.each([skyboxModule, fishingModule, chunkFadeModule])('pins $id to its paths, stages and material state', async module => {
  const { compile, patches } = isolated(module)
  const patch = patches.find(p => p.kind === 'material')!
  const replace = (replacement: Patch) => compile(patches.map(p => p === patch ? replacement : p))
  for (const path of ['materials/ui.material', 'materials/ui3D.material']) {
    await expect(replace({ ...patch, path })).rejects.toThrow(/Forbidden/)
  }
  for (const node of ['terrain_base', 'entity', 'end_sky']) {
    await expect(replace({ ...patch, node })).rejects.toThrow(/Forbidden/)
  }
  for (const changes of [
    { depthFunc: 'Always' }, { '+states': ['DisableDepthTest'] }, { blendDst: 'Zero' },
    { vertexShader: 'shaders/uv_time_rotate.vertex' }, { fragmentShader: 'shaders/studio_selection_overlay.fragment' },
  ]) {
    await expect(replace({ ...patch, changes: { ...patch.changes, ...changes } })).rejects.toThrow(/Forbidden/)
  }
  for (const stage of patches.filter(p => p.kind === 'shader')) {
    const code = stage.path.endsWith('.fragment') ? 'discard;' : 'gl_Position.z = 0.0;'
    const source = stage.source.replace(/}\s*$/, code + '}')
    await expect(compile(patches.map(p => p === stage ? { ...stage, source } : p))).rejects.toThrow(/Forbidden/)
  }
})
