import type { StudioPreset } from '@studio/schema'

const fields = (...names: string[]) => names.map(field => ({ field }))
const skinned = (...attributes: string[]) => ({
  '+defines': ['USE_SKINNING'],
  vertexFields: fields('Position', 'BoneId0', ...attributes, 'UV0'),
})

const stencil = {
  stencilFunc: 'NotEqual', stencilFailOp: 'Keep',
  stencilDepthFailOp: 'Keep', stencilPassOp: 'Replace',
}

// GLES metadata from vanilla/ui3D.material, NetEase 3.10.5.301327.
// As in Probe-01, flatten block_overlay ONLY into the local root. Publishing
// the shared parent would also affect mining cracks. Omit VR geometry stages.
const selection = {
  version: '1.0.0',
  selection_overlay: {
    '+states': ['Blending', 'DisableDepthWrite', 'DisableAlphaWrite', 'StencilWrite', 'EnableStencilTest'],
    depthBias: 100, slopeScaledDepthBias: 15, depthBiasOGL: 100, slopeScaledDepthBiasOGL: 20,
    depthFunc: 'LessEqual', msaaSupport: 'Both',
    frontFace: stencil, backFace: stencil, stencilRef: 2, stencilReadMask: 2, stencilWriteMask: 2,
    vertexFields: fields('Position', 'UV1', 'UV0'),
    variants: [{ skinning: skinned('UV1') }],
    vertexShader: 'shaders/uv_selection_overlay.vertex',
    fragmentShader: 'shaders/texture_cutout.fragment',
    blendSrc: 'DestColor', blendDst: 'SourceColor',
  },
  'selection_overlay_level:selection_overlay': {
    vertexFields: fields('Position', 'Normal', 'UV0'), msaaSupport: 'Both',
  },
  'selection_overlay_alpha:selection_overlay_level': {
    vertexFields: fields('Position', 'UV1', 'UV0'),
  },
  'selection_overlay_opaque:selection_overlay': {
    vertexShader: 'shaders/selection_box.vertex',
    fragmentShader: 'shaders/current_color.fragment', msaaSupport: 'Both',
  },
  'selection_overlay_double_sided:selection_overlay': { '+states': ['DisableCulling'] },
  'selection_overlay_block_entity:selection_overlay': {
    vertexFields: fields('Position', 'Normal', 'UV0'),
    variants: [{ skinning: skinned('Normal'), skinning_color: skinned('Color', 'Normal') }],
  },
  selection_box: {
    '+defines': ['LINE_STRIP'], primitiveMode: 'Line', depthFunc: 'LessEqual', msaaSupport: 'Both',
    vertexFields: fields('Position'),
    vertexShader: 'shaders/selection_box.vertex', fragmentShader: 'shaders/current_color.fragment',
  },
}

const alphaBlend = { blendSrc: 'SourceAlpha', blendDst: 'OneMinusSrcAlpha' }
const sky = {
  version: '1.0.0',
  cubemap: {
    states: ['Blending'], ...alphaBlend, msaaSupport: 'Both',
    vertexFields: fields('Position', 'UV0'),
    samplerStates: [{ samplerIndex: 0, textureFilter: 'Bilinear' }],
    vertexShader: 'shaders/uv.vertex', fragmentShader: 'shaders/texture_ccolor.fragment',
  },
  skyplane: {
    states: ['DisableDepthWrite', 'DisableAlphaWrite'], msaaSupport: 'Both',
    vertexFields: fields('Position', 'Color'),
    vertexShader: 'shaders/sky.vertex', fragmentShader: 'shaders/color.fragment',
  },
}

const entity = {
  version: '1.0.0',
  entity_flat_color_line: {
    '+defines': ['LINE_STRIP'], primitiveMode: 'Line', msaaSupport: 'Both',
    vertexFields: fields('Position'),
    vertexShader: 'shaders/position.vertex', fragmentShader: 'shaders/current_color.fragment',
    // The stock line is opaque. Blend the configured opacity, retaining depth testing and writes.
    '+states': ['Blending'], ...alphaBlend, depthFunc: 'LessEqual',
  },
}

// Keep the shared parent on the engine programs. NetEase adds FOG to the
// vanilla base and inherits the vanilla depth comparison and opaque child.
const terrain = {
  version: '1.0.0',
  terrain_base: {
    vertexShader: 'shaders/renderchunk.vertex', fragmentShader: 'shaders/renderchunk.fragment',
    '+defines': ['FOG', 'LOW_PRECISION', 'TEXEL_AA', 'ATLAS_TEXTURE'],
    '+states': ['DisableAlphaWrite'], depthFunc: 'LessEqual', msaaSupport: 'Both',
    vertexFields: fields('Position', 'UV1', 'Color', 'UV0'),
    '+samplerStates': [
      { samplerIndex: 0, textureFilter: 'TexelAA' }, { samplerIndex: 1, textureFilter: 'Bilinear' },
      { samplerIndex: 3, textureFilter: 'Point' }, { samplerIndex: 4, textureFilter: 'Point' },
    ],
    variants: [
      { fog: { '+defines': ['FOG'] } }, { lit: { '+defines': ['ALWAYS_LIT'] } },
      { underwater: { '+defines': ['FOG'] } }, { 'fog.underwater': {} },
      { fading: { '+defines': ['FOG', 'ALLOW_FADE'] } },
    ],
  },
  'terrain_opaque:terrain_base': {
    '+variants': [{ underlava: { '+states': ['DisableCulling'] } }],
  },
}

const materials = {
  'materials/ui3D.material': selection,
  'materials/sky.material': sky,
  'materials/entity.material': entity,
  'materials/terrain.material': terrain,
}
export type MaterialPath = keyof typeof materials

export function profileFor(target: StudioPreset['target']) {
  // No independent International snapshot in profiles/ yet.
  return {
    materials,
    warnings: target === 'intl-1.18.12-gl'
      ? ['国际版 1.18.12 暂用网易 OpenGL 兼容布局，未核验国际版基线与真机。']
      : [],
  }
}
