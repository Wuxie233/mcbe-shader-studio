import type { Patch, StudioModule } from '@studio/compiler/ir'
import type { WalkTrailConfig } from '../../../schema/src'
import { trailIds, trailPaths } from '../../../schema/src/resources'
import { pngDimensions, trailTexture } from './png'

export { trailTexture, pngDimensions }

const { alias, step, controller, animation, effect } = trailIds

function motion(config: WalkTrailConfig, netease: boolean): Patch[] {
  // query.is_local_player requires Molang 1.19.60. On 1.18 emit only for
  // first-person rendering, never silently fall back to marking all players.
  const local = netease ? 'query.is_local_player' : 'query.is_first_person'
  const moving = 'query.is_on_ground && query.modified_move_speed > 0.05 && !query.is_riding && !query.is_swimming && !query.is_invisible' +
    (config.localPlayerOnly ? ' && ' + local : '')
  return [
    {
      kind: 'entity', path: trailPaths.entity,
      data: {
        particle_effects: { [alias]: effect },
        animations: { [alias]: controller, [step]: animation },
        scripts: { animate: [alias] },
      },
    },
    {
      kind: 'animation', path: trailPaths.controller,
      data: {
        format_version: '1.10.0',
        animation_controllers: {
          [controller]: {
            initial_state: 'idle',
            states: {
              idle: { transitions: [{ walking: moving }] },
              walking: { animations: [step], transitions: [{ idle: '!(' + moving + ')' }] },
            },
          },
        },
      },
    },
    {
      kind: 'animation', path: trailPaths.animation,
      data: {
        format_version: '1.8.0',
        animations: {
          [animation]: {
            loop: true,
            anim_time_update: 'query.anim_time + query.delta_time * math.max(query.modified_move_speed, 0.0) * 4.3',
            animation_length: config.stepDistance,
            // Non-zero keyframe avoids loop-wrap skip in Bedrock animation timeline.
            particle_effects: { '0.05': { effect: alias } },
          },
        },
      },
    },
  ]
}

function particle({ size, style, lifetimeSec, fadeStart }: WalkTrailConfig, texture: Uint8Array) {
  const [width, height] = pngDimensions(texture)
  const flat = style === 'flat_tile'
  // Single-expression alpha fade compatible with Bedrock 1.10.0 particle tinting.
  const span = Number((1 - fadeStart).toFixed(4))
  const alpha = `1.0 - math.clamp((variable.particle_age / variable.particle_lifetime - ${fadeStart}) / ${span}, 0.0, 1.0)`
  return {
    format_version: '1.10.0',
    particle_effect: {
      description: {
        identifier: effect,
        basic_render_parameters: { material: 'particles_blend', texture: trailPaths.texture.slice(0, -4) },
      },
      components: {
        'minecraft:emitter_local_space': { position: false, rotation: false, velocity: false },
        'minecraft:emitter_lifetime_once': { active_time: 0.05 },
        'minecraft:emitter_rate_instant': { num_particles: 1 },
        'minecraft:emitter_shape_point': { offset: [0, flat ? 0.015 : size, 0] },
        'minecraft:particle_initial_speed': 0,
        'minecraft:particle_lifetime_expression': { max_lifetime: lifetimeSec },
        'minecraft:particle_appearance_billboard': {
          size: [size, size],
          facing_camera_mode: flat ? 'emitter_transform_xz' : 'lookat_xyz',
          uv: { texture_width: width, texture_height: height, uv: [0, 0], uv_size: [width, height] },
        },
        'minecraft:particle_appearance_tinting': { color: [1, 1, 1, alpha] },
      },
    },
  }
}

export const trailModule: StudioModule = {
  id: 'trail',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches({ modules: { trail }, target }) {
    if (!trail?.enabled) return []
    const bytes = trailTexture(trail)
    return [
      ...motion(trail, target === 'netease-3.10-gl'),
      { kind: 'particle', path: trailPaths.particle, data: particle(trail, bytes) },
      { kind: 'texture', path: trailPaths.texture, bytes },
    ]
  },
}
