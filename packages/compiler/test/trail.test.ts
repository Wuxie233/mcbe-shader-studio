import { expect, it } from 'vitest'
import { builtInPresets } from '@studio/schema'
import { selectionModule } from '@studio/selection'
import { compilePack, type Patch } from '../src'
import { trailModule } from '../../modules/trail/src'

const player = 'entity/player.entity.json'
const demo = builtInPresets['diamond-trail-pro']
const parse = (files: Map<string, Uint8Array>, path = player) => JSON.parse(new TextDecoder().decode(files.get(path)))

it('adds only Studio aliases and one script after all 526 imported player animations', async () => {
  const description = {
    identifier: 'minecraft:player',
    materials: { default: 'example', extra: 'example_custom' },
    animations: Object.fromEntries(Array.from({ length: 526 }, (_, i) => ['name' + i, 'animation.custom.' + i])),
    particle_effects: { trail: 'custom:trail' },
    scripts: {
      initialize: ['v.init = 1;'], pre_animation: ['v.time = 5;', 'v.time = v.time + 1;'],
      animate: ['name0', { name1: 'query.is_sneaking' }, 'name2'],
    },
    render_controllers: ['controller.render.test', { 'controller.render.alt': 'v.test' }],
    extension: { nested: ['x', 2, false] },
  }
  const base = { format_version: '1.10.0', 'minecraft:client_entity': { description }, custom: 42 }
  const original = structuredClone(base)
  const { files, warnings, sha256 } = await compilePack(demo, { baseEntities: { [player]: base } })
  expect(base).toEqual(original)
  expect(warnings).toEqual([])
  const merged = parse(files)
  const next = merged['minecraft:client_entity'].description
  expect(next.animations.studio_walk_trail).toBe('controller.animation.studio_walk_trail')
  expect(next.animations.studio_walk_trail_step).toBe('animation.studio_walk_trail')
  expect(next.particle_effects.studio_walk_trail).toBe('studio:walk_trail')
  const repeated = await compilePack(demo, { baseEntities: { [player]: JSON.stringify(merged) } })
  expect(repeated.sha256).toBe(sha256)
  delete next.animations.studio_walk_trail
  delete next.animations.studio_walk_trail_step
  delete next.particle_effects.studio_walk_trail
  expect(next.scripts.animate.pop()).toBe('studio_walk_trail')
  expect(merged).toEqual(original)
})

it('provides a minimal player without an import, with a single actionable warning', async () => {
  const { files, warnings } = await compilePack(demo)
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toMatch(/网易.*自定义动画.*原版.*player\.entity\.json.*无损/)
  expect(parse(files)).toMatchObject({
    format_version: '1.10.0',
    'minecraft:client_entity': { description: {
      identifier: 'minecraft:player', geometry: { default: 'geometry.humanoid.custom' },
      particle_effects: { studio_walk_trail: 'studio:walk_trail' },
      scripts: { animate: expect.arrayContaining(['studio_walk_trail']) },
    } },
  })
  expect(parse(files, 'manifest.json').header.min_engine_version).toEqual([1, 19, 60])
  const intl = await compilePack({ ...demo, target: 'intl-1.18.12-gl' })
  expect(intl.manifest.header.min_engine_version).toEqual([1, 18, 0])
  expect(intl.warnings.join(' ')).toContain('第一人称')
})

it('refuses malformed bases, conditional collisions and conflicting player aliases', async () => {
  const identifier = 'minecraft:player'
  for (const description of [
    { identifier: 'minecraft:zombie' },
    { identifier, scripts: { animate: 'invalid' } },
    { identifier, scripts: { animate: [{ studio_walk_trail: 'v.custom' }] } },
    { identifier, animations: { studio_walk_trail_step: 'animation.external' } },
    { identifier, particle_effects: { studio_walk_trail: 'other:particle' } },
  ]) {
    const base = { 'minecraft:client_entity': { description } }
    await expect(compilePack(demo, { baseEntities: { [player]: base } })).rejects.toThrow()
  }
  await expect(compilePack(demo, { baseEntities: { [player]: '{' } })).rejects.toThrow()
})

it('ignores external player data for disabled trails and emits no selection files for trail-only packs', async () => {
  const selection = { ...demo.modules.selection, enabled: false }
  const disabled = { ...demo.modules.trail!, enabled: false }
  const off = await compilePack({ ...demo, modules: { selection, trail: disabled } }, { baseEntities: { [player]: '{' } })
  expect([...off.files.keys()]).toEqual(['manifest.json'])
  expect(off.warnings).toEqual([])
  const on = await compilePack({ ...demo, modules: { ...demo.modules, selection } })
  expect([...on.files.keys()]).toHaveLength(6)
  expect(on.files.has(player)).toBe(true)
  expect(on.files.has('materials/ui3D.material')).toBe(false)
})

it('rejects missing links, global overrides and out-of-scope paths in the trail chain', async () => {
  const patches = trailModule.patches(demo)
  const compile = (changes: readonly Patch[]) => compilePack(demo, {
    modules: [selectionModule, { ...trailModule, patches: () => changes }],
  })
  for (const patch of patches) {
    await expect(compile(patches.filter(p => p !== patch))).rejects.toThrow(/Missing/)
    const replace = (value: Patch) => compile(patches.map(p => p === patch ? value : p))
    await expect(replace({ ...patch, path: 'materials/ui3D.material' })).rejects.toThrow(/Unsupported/)
    if (patch.kind === 'animation') {
      await expect(replace({ ...patch, data: { animations: { 'animation.player.move.legs': {} } } }))
        .rejects.toThrow(/Forbidden/)
      const broken = JSON.parse(JSON.stringify(patch.data).replace(
        patch.data.animations ? '"studio_walk_trail"' : '"studio_walk_trail_step"', '"unbound"',
      ))
      await expect(replace({ ...patch, data: broken })).rejects.toThrow(/Forbidden/)
    } else if (patch.kind === 'particle') {
      const data = { particle_effect: { description: { identifier: 'minecraft:critical_hit_emitter' } } }
      await expect(replace({ ...patch, data })).rejects.toThrow(/Forbidden/)
    } else if (patch.kind === 'entity') {
      await expect(replace({ ...patch, data: { ...patch.data, materials: {} } })).rejects.toThrow(/Forbidden/)
    } else if (patch.kind === 'texture') {
      await expect(replace({ ...patch, bytes: new Uint8Array() })).rejects.toThrow(/PNG/)
    }
  }
})
