import type { PlayerAdditions } from '@studio/schema'

type JsonObject = Record<string, unknown>
export type BaseEntities = Readonly<Record<string, string | JsonObject>>

// Standalone preview with basic movement. These are references to installed
// resources, not a redistribution of the client's player or root controller.
export const minimalPlayer = {
  format_version: '1.10.0',
  'minecraft:client_entity': {
    description: {
      identifier: 'minecraft:player',
      materials: { default: 'entity_alphatest' },
      textures: { default: 'textures/entity/steve' },
      geometry: { default: 'geometry.humanoid.custom' },
      enable_attachables: true,
      render_controllers: [
        { 'controller.render.player.first_person': 'query.is_first_person' },
        { 'controller.render.player.third_person': '!query.is_first_person' },
      ],
      animations: {
        hands: 'animation.player.first_person.base_pose',
        stride: 'animation.player.move.legs',
        swing: 'animation.player.move.arms',
      },
      scripts: {
        initialize: [
          'variable.helmet_layer_visible = 1; variable.chest_layer_visible = 1;',
          'variable.leg_layer_visible = 1; variable.boot_layer_visible = 1;',
          'variable.item_use_normalized = 0;',
        ],
        pre_animation: ['variable.tcos0 = 45.0 * query.modified_move_speed * math.cos(40.0 * query.modified_distance_moved);'],
        animate: [
          { hands: 'query.is_first_person' }, { stride: '!query.is_first_person' }, { swing: '!query.is_first_person' },
        ],
      },
    },
  },
}

function object(value: unknown, field: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid player entity ' + field)
  }
  return value as JsonObject
}

function aliases(base: unknown, additions: Record<string, string>, field: string) {
  const result = base === undefined ? {} : { ...object(base, field) }
  for (const [name, ref] of Object.entries(additions)) {
    if (Object.hasOwn(result, name) && result[name] !== ref) {
      throw new Error('Conflicting ' + field + ' alias ' + name)
    }
    result[name] = ref
  }
  return result
}

// Clone only the edited branches. In particular, never sort or rewrite the
// caller's animation list, conditional entries, or pre_animation expressions.
export function mergePlayer(base: string | JsonObject, data: PlayerAdditions) {
  const doc = object(typeof base === 'string' ? JSON.parse(base.replace(/^\uFEFF/, '')) : base, 'document')
  const entity = object(doc['minecraft:client_entity'], 'minecraft:client_entity')
  const desc = object(entity.description, 'description')
  if (desc.identifier !== 'minecraft:player') throw new Error('Expected minecraft:player entity')
  const scripts = desc.scripts === undefined ? {} : object(desc.scripts, 'scripts')
  const current = scripts.animate === undefined ? [] : scripts.animate
  if (!Array.isArray(current)) throw new Error('Invalid player entity scripts.animate')
  const animate = [...current]
  const animations = aliases(desc.animations, data.animations, 'animations')
  const particle_effects = aliases(desc.particle_effects, data.particle_effects, 'particle_effects')
  for (const name of data.scripts.animate) {
    if (animate.some(item => item && typeof item === 'object' && Object.hasOwn(item, name))) {
      throw new Error('Conflicting conditional animation ' + name)
    }
    if (!animate.includes(name)) animate.push(name)
  }
  const description = { ...desc, animations, particle_effects, scripts: { ...scripts, animate } }
  return { ...doc, 'minecraft:client_entity': { ...entity, description } }
}
