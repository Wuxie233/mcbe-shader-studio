import type { StudioModule } from '@studio/compiler/ir'
import { fishingFragment, fishingVertex } from './shaders'

export { fishingFragment, fishingVertex }

export const fishingModule: StudioModule = {
  id: 'fishing',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.fishing
    if (!config?.enabled) return []
    return [
      { kind: 'shader', path: 'shaders/glsl/studio_fishing_line.vertex', source: fishingVertex(config) },
      { kind: 'shader', path: 'shaders/glsl/studio_fishing_line.fragment', source: fishingFragment(config) },
      {
        kind: 'material', path: 'materials/entity.material', node: 'entity_flat_color_line',
        changes: {
          vertexShader: 'shaders/studio_fishing_line.vertex',
          fragmentShader: 'shaders/studio_fishing_line.fragment',
        },
      },
    ]
  },
}
