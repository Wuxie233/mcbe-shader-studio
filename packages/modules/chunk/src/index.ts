import type { StudioModule } from '@studio/compiler/ir'
import { chunkFragment, chunkVertex } from './shaders'

export { chunkFragment, chunkVertex }

export const chunkFadeModule: StudioModule = {
  id: 'chunkFade',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.chunkFade
    if (!config?.enabled) return []
    return [
      { kind: 'shader', path: 'shaders/glsl/studio_chunk_fade.vertex', source: chunkVertex(config) },
      { kind: 'shader', path: 'shaders/glsl/studio_chunk_fade.fragment', source: chunkFragment(config) },
      {
        kind: 'material', path: 'materials/terrain.material', node: 'terrain_opaque',
        changes: {
          vertexShader: 'shaders/studio_chunk_fade.vertex',
          fragmentShader: 'shaders/studio_chunk_fade.fragment',
        },
      },
    ]
  },
}
