import { z } from 'zod'

// Entity data is an additive client description patch. Animation and
// particle data are complete, namespaced resource documents.
type ResourcePatch<K> = { kind: K; path: string; data: Record<string, unknown> }
export type EntityPatch = ResourcePatch<'entity'>
export type AnimationPatch = ResourcePatch<'animation'>
export type ParticlePatch = ResourcePatch<'particle'>
export type TexturePatch = { kind: 'texture'; path: string; bytes: Uint8Array }

export const trailPaths = {
  entity: 'entity/player.entity.json',
  controller: 'animation_controllers/studio_walk_trail.animation_controllers.json',
  animation: 'animations/studio_walk_trail.animation.json',
  particle: 'particles/studio_walk_trail.particle.json',
  texture: 'textures/particle/studio_walk_trail.png',
}

export const trailIds = {
  alias: 'studio_walk_trail',
  step: 'studio_walk_trail_step',
  controller: 'controller.animation.studio_walk_trail',
  animation: 'animation.studio_walk_trail',
  effect: 'studio:walk_trail',
} as const

// Bedrock indexes definitions globally. Validate IDs and references as well
// as filenames. The compiler writes the complete animation/particle document.
const { alias, step, controller, animation, effect } = trailIds
export const trailDocuments = {
  entity: z.strictObject({
    particle_effects: z.strictObject({ [alias]: z.literal(effect) }),
    animations: z.strictObject({ [alias]: z.literal(controller), [step]: z.literal(animation) }),
    scripts: z.strictObject({ animate: z.tuple([z.literal(alias)]) }),
  }),
  controller: z.strictObject({
    format_version: z.string(),
    animation_controllers: z.strictObject({
      [controller]: z.object({
        initial_state: z.literal('idle'),
        states: z.object({
          idle: z.object({ transitions: z.tuple([z.object({ walking: z.string() })]) }),
          walking: z.object({ animations: z.tuple([z.literal(step)]) }),
        }),
      }),
    }),
  }),
  animation: z.strictObject({
    format_version: z.string(),
    animations: z.strictObject({
      [animation]: z.object({
        particle_effects: z.strictObject({ '0.05': z.object({ effect: z.literal(alias) }) }),
      }),
    }),
  }),
  particle: z.strictObject({
    format_version: z.string(),
    particle_effect: z.object({
      description: z.object({
        identifier: z.literal(effect),
        basic_render_parameters: z.object({
          material: z.literal('particles_blend'), texture: z.literal(trailPaths.texture.slice(0, -4)),
        }),
      }),
      components: z.object({}),
    }),
  }),
}
export type PlayerAdditions = z.infer<typeof trailDocuments.entity>
