import type { StudioPreset, EntityPatch, AnimationPatch, ParticlePatch, TexturePatch } from '@studio/schema'
export type { EntityPatch, AnimationPatch, ParticlePatch, TexturePatch } from '@studio/schema'

export interface ShaderPatch {
  kind: 'shader'
  path: string
  source: string
}

export interface MaterialPatch {
  kind: 'material'
  path: string
  /** Unqualified material ID. The profile owns the parent. */
  node: string
  changes: Record<string, unknown>
}

export type Patch = ShaderPatch | MaterialPatch | EntityPatch | AnimationPatch | ParticlePatch | TexturePatch

export interface StudioModule {
  readonly id: string
  readonly version: string
  readonly targets: readonly StudioPreset['target'][]
  patches(preset: StudioPreset): readonly Patch[]
}
