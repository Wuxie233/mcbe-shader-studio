import { expect, it } from 'vitest'
import { builtInPresets, defaultWalkTrailConfig, type StudioPreset } from '../../../schema/src'
import { trailModule } from '../src'

const demo = builtInPresets['diamond-trail-pro']

function resources(target: StudioPreset['target'], localPlayerOnly: boolean) {
  const trail = { ...defaultWalkTrailConfig(), localPlayerOnly, stepDistance: 0.86 }
  const patches = trailModule.patches({ ...demo, target, modules: { ...demo.modules, trail } })
  const get = (path: string) => {
    const patch = patches.find(p => p.path === path)
    if (!patch || !('data' in patch)) throw new Error('Missing ' + path)
    return JSON.parse(JSON.stringify(patch.data))
  }
  const player = get('entity/player.entity.json')
  const controllerId = player.animations[player.scripts.animate[0]]
  const states = get('animation_controllers/studio_walk_trail.animation_controllers.json')
    .animation_controllers[controllerId].states
  const animationId = player.animations[states.walking.animations[0]]
  const animation = get('animations/studio_walk_trail.animation.json').animations[animationId]
  return { states, animation, player }
}

it('cycles by distance only while moving on foot, with version-specific local guards', () => {
  expect(trailModule.patches(builtInPresets['neon-cyan-pro'])).toEqual([])
  for (const target of trailModule.targets) {
    for (const local of [true, false]) {
      const { states, animation, player } = resources(target, local)
      const walking = states.idle.transitions[0].walking
      expect(walking).toContain('query.is_on_ground && query.modified_move_speed > 0.05 && !query.is_riding && !query.is_swimming && !query.is_invisible')
      expect(walking.includes('query.is_local_player')).toBe(local && target === 'netease-3.10-gl')
      expect(walking.includes('query.is_first_person')).toBe(local && target === 'intl-1.18.12-gl')
      expect(states.walking.transitions).toEqual([{ idle: '!(' + walking + ')' }])
      expect(animation.loop).toBe(true)
      expect(animation.animation_length).toBe(0.86)
      expect(animation.anim_time_update).toBe('query.anim_time + query.delta_time * math.max(query.modified_move_speed, 0.0) * 4.3')
      expect(Object.keys(animation.particle_effects)).toEqual(['0.05'])
      expect(player.particle_effects[animation.particle_effects['0.05'].effect]).toBe('studio:walk_trail')
    }
  }
})

it('uses independent world-space bursts and fits both ground and upright textures', () => {
  for (const style of ['flat_tile', 'isometric_cube'] as const) {
    const trail = { ...defaultWalkTrailConfig(), style, fadeStart: 0.45, size: 0.35, lifetimeSec: 2.5 }
    const patches = trailModule.patches({ ...demo, modules: { ...demo.modules, trail } })
    const particle = patches.find(p => p.kind === 'particle')!
    const { description, components } = JSON.parse(JSON.stringify(particle.data)).particle_effect
    const flat = style === 'flat_tile'
    const width = flat ? 16 : 32
    expect(description.identifier).toBe('studio:walk_trail')
    expect(description.basic_render_parameters.material).toBe('particles_blend')
    expect(patches.find(p => p.kind === 'texture')!.path).toBe(description.basic_render_parameters.texture + '.png')
    expect(components).toMatchObject({
      'minecraft:emitter_local_space': { position: false, rotation: false, velocity: false },
      'minecraft:emitter_rate_instant': { num_particles: 1 },
      'minecraft:particle_initial_speed': 0,
      'minecraft:particle_lifetime_expression': { max_lifetime: 2.5 },
      'minecraft:particle_appearance_billboard': {
        size: [0.35, 0.35], facing_camera_mode: flat ? 'emitter_transform_xz' : 'lookat_xyz',
        uv: { texture_width: width, texture_height: width, uv_size: [width, width] },
      },
    })
    const alpha = components['minecraft:particle_appearance_tinting'].color[3]
    expect(alpha).toContain('variable.particle_age / variable.particle_lifetime')
    expect(alpha).toContain('0.45')
    expect(alpha).toContain('math.clamp')
    expect(alpha).not.toContain('return ')
  }
})
