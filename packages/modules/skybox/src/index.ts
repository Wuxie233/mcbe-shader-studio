import type { Patch, StudioModule } from '@studio/compiler/ir'
import { skyboxShaders } from './shaders'
import { skyboxTextures } from './textures'

export { skyboxShaders, skyboxTextures }

export const skyboxModule: StudioModule = {
  id: 'skybox',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.skybox
    if (!config?.enabled) return []
    const { width, textures } = skyboxTextures(config)
    const shaders = skyboxShaders(config, width, preset.target)
    const patches: Patch[] = [...textures]
    for (const node of ['cubemap', 'skyplane'] as const) {
      const name = 'studio_skybox_' + node
      patches.push(
        { kind: 'shader', path: `shaders/glsl/${name}.vertex`, source: shaders[node].vertex },
        { kind: 'shader', path: `shaders/glsl/${name}.fragment`, source: shaders[node].fragment },
        {
          kind: 'material', path: 'materials/sky.material', node,
          changes: { vertexShader: `shaders/${name}.vertex`, fragmentShader: `shaders/${name}.fragment` },
        },
      )
    }
    return patches
  },
}
