import type { StudioPreset } from '@studio/schema'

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

type ResourcePatch<K> = { kind: K; path: string; data: Record<string, unknown> }
export type EntityPatch = ResourcePatch<'entity'>
export type AnimationPatch = ResourcePatch<'animation'>
export type ParticlePatch = ResourcePatch<'particle'>
export type TexturePatch = { kind: 'texture'; path: string; bytes: Uint8Array }
export type Patch = ShaderPatch | MaterialPatch | EntityPatch | AnimationPatch | ParticlePatch | TexturePatch

export interface StudioModule {
  readonly id: string
  readonly version: string
  readonly targets: readonly StudioPreset['target'][]
  patches(preset: StudioPreset): readonly Patch[]
}
