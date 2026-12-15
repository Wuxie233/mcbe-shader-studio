import type { Patch, StudioModule } from '@studio/compiler/ir'
import { boxFragment, boxVertex, overlayFragment, overlayVertex } from './shaders'

// The compiler pins projection code to these two audited vertex programs.
export { boxVertex, overlayVertex }
export { overlayPattern } from './pattern'

const overlays = [
  'selection_overlay_opaque',
  'selection_overlay_alpha',
  'selection_overlay_level',
  'selection_overlay_double_sided',
  'selection_overlay_block_entity',
]

const blendFactors = {
  alpha: { blendSrc: 'SourceAlpha', blendDst: 'OneMinusSrcAlpha' },
  additive: { blendSrc: 'SourceAlpha', blendDst: 'One' },
  multiply: { blendSrc: 'DestColor', blendDst: 'Zero' },
}

const materialPath = 'materials/ui3D.material'
const overlay = 'studio_selection_overlay'
const box = 'studio_selection_box'

function shaderReferences(name: string) {
  return {
    vertexShader: `shaders/${name}.vertex`,
    fragmentShader: `shaders/${name}.fragment`,
  }
}

export const selectionModule: StudioModule = {
  id: 'selection',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.selection
    if (!config.enabled) return []
    const blend = config.mode === 'border' ? 'alpha' : config.coverBlend
    const patches: Patch[] = [
      { kind: 'shader', path: `shaders/glsl/${overlay}.vertex`, source: overlayVertex },
      { kind: 'shader', path: `shaders/glsl/${overlay}.fragment`, source: overlayFragment(config, blend) },
      { kind: 'shader', path: `shaders/glsl/${box}.vertex`, source: boxVertex },
      { kind: 'shader', path: `shaders/glsl/${box}.fragment`, source: boxFragment(config) },
      { kind: 'material', path: materialPath, node: 'selection_box', changes: shaderReferences(box) },
    ]
    for (const node of overlays) {
      patches.push({
        kind: 'material',
        path: materialPath,
        node,
        changes: {
          ...shaderReferences(overlay),
          ...blendFactors[blend],
          ...(node === 'selection_overlay_opaque' ? { '+defines': ['STUDIO_OPAQUE'] } : {}),
        },
      })
    }
    return patches
  },
}
