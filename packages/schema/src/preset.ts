import { z } from 'zod'

const opacity = z.number().min(0).max(1)
const color = z.string().regex(/^#[a-f\d]{6}$/i)
const palette = z.enum(['solid', 'gradient', 'rainbow', 'breathe', 'flow'])
const pngUrl = z.string().max(22 + 4 * Math.ceil(1024 * 1024 / 3))
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/)

// zod preserves explicit undefined on optional properties. Clearing an editor
// field should produce the same JSON and pack identity as omitting it.
function omitUndefined<T extends object>(parsed: T): T {
  for (const key in parsed) if (parsed[key] === undefined) delete parsed[key]
  return parsed
}

// Row-major hexadecimal palette indices. A dot leaves the face transparent.
const pixelArt = z.strictObject({
  size: z.union([z.literal(8), z.literal(16)]),
  palette: z.array(color).min(1).max(16),
  pixels: z.string().max(256).regex(/^[.a-f\d]+$/i),
}).refine(({ size, palette, pixels }) => pixels.length === size * size &&
  [...pixels].every(pixel => pixel === '.' || parseInt(pixel, 16) < palette.length), {
  path: ['pixels'], message: '像素数量或调色板索引无效',
})

export const BlockSelectionConfig = z.strictObject({
  enabled: z.boolean(),
  mode: z.enum(['border', 'cover', 'both']),
  borderWidthPx: z.number().min(1).max(24),
  borderSoftness: z.number().min(0).max(1),
  palette,
  primaryColor: color,
  secondaryColor: color,
  speed: z.number().nonnegative(),
  borderOpacity: opacity,
  coverOpacity: opacity,
  coverBlend: z.enum(['alpha', 'additive', 'multiply']),
  outlineBoxTint: z.boolean(),
  irregularAlphaEdge: z.boolean(),
  overlayPattern: z.enum(['none', 'checker', 'corner_brackets', 'grid', 'custom_pixel']).optional(),
  customPixelArt: pixelArt.optional(),
}).refine(c => c.overlayPattern !== 'custom_pixel' || !!c.customPixelArt, {
  path: ['customPixelArt'], message: '请提供自定义像素画',
}).transform(omitUndefined)
export type BlockSelectionConfig = z.infer<typeof BlockSelectionConfig>

export const WalkTrailConfig = z.strictObject({
  enabled: z.boolean().default(true),
  preset: z.enum(['diamond_ore', 'emerald_ore', 'gold_ore', 'redstone_ore', 'amethyst', 'netherite', 'custom']).default('diamond_ore'),
  style: z.enum(['isometric_cube', 'flat_tile']).default('isometric_cube'),
  stepDistance: z.number().min(0.3).max(2).default(0.65),
  lifetimeSec: z.number().min(0.3).max(3).default(1),
  size: z.number().min(0.1).max(0.6).default(0.24),
  fadeStart: z.number().min(0.1).max(0.9).default(0.35),
  localPlayerOnly: z.boolean().default(true),
  customTextureDataUrl: pngUrl.optional(),
}).refine(c => !c.enabled || c.preset !== 'custom' || !!c.customTextureDataUrl, {
  path: ['customTextureDataUrl'], message: '自定义足迹需要 PNG 贴图',
}).transform(omitUndefined)
export type WalkTrailConfig = z.infer<typeof WalkTrailConfig>

export function defaultWalkTrailConfig(): WalkTrailConfig {
  return WalkTrailConfig.parse({})
}

// Face order follows the engine's cubemap_0 through cubemap_5 slots.
const faces = z.tuple([pngUrl, pngUrl, pngUrl, pngUrl, pngUrl, pngUrl])
export const SkyboxConfig = z.strictObject({
  enabled: z.boolean().default(true),
  preset: z.enum(['clear_day_starry_night', 'sunset_nebula', 'cyber_aurora', 'pastel_clouds', 'custom'])
    .default('clear_day_starry_night'),
  dualSky: z.boolean().default(true),
  rotationSpeed: z.number().min(-2).max(2).default(0.15),
  tintColor: color.default('#FFFFFF'),
  horizonBlend: opacity.default(0.35),
  customFaces: z.strictObject({ day: faces, night: faces.optional() }).transform(omitUndefined).optional(),
}).refine(c => !c.enabled || c.preset !== 'custom' || !!c.customFaces, {
  path: ['customFaces'], message: '自定义天空需要六张日间 PNG 贴图',
}).transform(omitUndefined)
export type SkyboxConfig = z.infer<typeof SkyboxConfig>

export function defaultSkyboxConfig(): SkyboxConfig {
  return SkyboxConfig.parse({})
}

export const FishingLineConfig = z.strictObject({
  enabled: z.boolean().default(true),
  palette: palette.default('flow'),
  primaryColor: color.default('#00FFEC'),
  secondaryColor: color.default('#C465FF'),
  speed: z.number().nonnegative().default(1),
  sagAmount: z.number().min(0).max(1.5).default(0.35),
  opacity: opacity.default(1),
})
export type FishingLineConfig = z.infer<typeof FishingLineConfig>

export function defaultFishingLineConfig(): FishingLineConfig {
  return FishingLineConfig.parse({})
}

export const ChunkFadeConfig = z.strictObject({
  enabled: z.boolean().default(false),
  mode: z.enum(['rise', 'fade', 'tint']).default('rise'),
  height: z.number().min(0).max(32).default(10),
  tintColor: color.default('#57DFFF'),
})
export type ChunkFadeConfig = z.infer<typeof ChunkFadeConfig>

export function defaultChunkFadeConfig(): ChunkFadeConfig {
  return ChunkFadeConfig.parse({})
}

export const LowFireConfig = z.strictObject({
  enabled: z.boolean().default(true),
  heightPercent: z.number().min(20).max(100).default(35),
  theme: z.enum(['classic_orange', 'soul_blue', 'neon_cyan', 'shadow_purple', 'emerald_green', 'custom'])
    .default('classic_orange'),
  primaryColor: color.default('#FF6A00'),
  opacity: z.number().min(0.3).max(1).default(0.92),
})
export type LowFireConfig = z.infer<typeof LowFireConfig>

export function defaultLowFireConfig(): LowFireConfig {
  return LowFireConfig.parse({})
}

export const GlintConfig = z.strictObject({
  enabled: z.boolean().default(true),
  palette: z.enum(['solid', 'gradient', 'rainbow', 'off']).default('gradient'),
  primaryColor: color.default('#00FFEC'),
  secondaryColor: color.default('#C465FF'),
  intensity: opacity.default(0.85),
})
export type GlintConfig = z.infer<typeof GlintConfig>

export function defaultGlintConfig(): GlintConfig {
  return GlintConfig.parse({})
}

export const CrosshairConfig = z.strictObject({
  enabled: z.boolean().default(true),
  style: z.enum(['cross', 'dot', 'circle', 't_shape', 'x_cross', 'brackets']).default('cross'),
  color: color.default('#00FFEC'),
  thickness: z.number().int().min(1).max(3).default(1),
  length: z.number().int().min(2).max(7).default(5),
  gap: z.number().int().min(0).max(4).default(2),
  centerDot: z.boolean().default(true),
  outline: z.boolean().default(true),
})
export type CrosshairConfig = z.infer<typeof CrosshairConfig>

export function defaultCrosshairConfig(): CrosshairConfig {
  return CrosshairConfig.parse({})
}

export const StudioPreset = z.strictObject({
  version: z.literal(1),
  target: z.enum(['netease-3.10-gl', 'intl-1.18.12-gl']),
  pack: z.strictObject({ name: z.string().regex(/\S/), description: z.string() }),
  modules: z.object({
    selection: BlockSelectionConfig,
    trail: WalkTrailConfig.optional(),
    skybox: SkyboxConfig.optional(),
    fishing: FishingLineConfig.optional(),
    chunkFade: ChunkFadeConfig.optional(),
    lowFire: LowFireConfig.optional(),
    glint: GlintConfig.optional(),
    crosshair: CrosshairConfig.optional(),
  }).catchall(z.record(z.string(), z.json())).transform(omitUndefined),
})
export type StudioPreset = z.infer<typeof StudioPreset>

const base: BlockSelectionConfig = {
  enabled: true,
  mode: 'border',
  borderWidthPx: 3,
  borderSoftness: 0.5,
  palette: 'solid',
  primaryColor: '#FFFFFF',
  secondaryColor: '#FFFFFF',
  speed: 1,
  borderOpacity: 1,
  coverOpacity: 0.18,
  coverBlend: 'alpha',
  outlineBoxTint: true,
  irregularAlphaEdge: true,
}

function showcase(name: string, description: string, options: Partial<BlockSelectionConfig>): StudioPreset {
  return StudioPreset.parse({
    version: 1,
    target: 'netease-3.10-gl',
    pack: { name, description },
    modules: { selection: { ...base, ...options } },
  })
}

export const builtInPresets = {
  'neon-cyan-pro': showcase('Neon Cyan Pro', '青蓝渐变描边与半透明高亮', {
    mode: 'both', palette: 'gradient', primaryColor: '#00FFEC', secondaryColor: '#3080FF',
    borderWidthPx: 4,
  }),
  'rainbow-flow-pvp': showcase('Rainbow Flow PvP', '沿方块边缘流动的彩虹色', {
    palette: 'rainbow', speed: 1.5, borderWidthPx: 3.5,
  }),
  'clean-white-border': showcase('Clean White Border', '简洁的白色细描边', {
    borderWidthPx: 2, borderSoftness: 0.25,
  }),
  'crimson-cover': showcase('Crimson Cover', '深红色半透明覆盖', {
    mode: 'cover', primaryColor: '#E41438', secondaryColor: '#FF4260', coverOpacity: 0.32,
  }),
  'diamond-trail-pro': StudioPreset.parse({
    version: 1, target: 'netease-3.10-gl',
    pack: { name: 'Diamond Trail Pro', description: '青色网格选中高亮与钻石矿足迹' },
    modules: {
      selection: { ...base, mode: 'cover', primaryColor: '#00FFEC', coverOpacity: 0.45, overlayPattern: 'grid' },
      trail: defaultWalkTrailConfig(),
    },
  }),
  'all-in-one-pvp': StudioPreset.parse({
    version: 1, target: 'netease-3.10-gl',
    pack: { name: 'All-in-One PvP', description: '青紫流光选框与鱼线、紫晶足迹和昼夜极光天空' },
    modules: {
      selection: {
        ...base, mode: 'both', palette: 'flow', primaryColor: '#00FFEC', secondaryColor: '#C465FF',
        borderWidthPx: 4, overlayPattern: 'corner_brackets',
      },
      trail: { preset: 'amethyst' },
      skybox: { preset: 'cyber_aurora' },
      fishing: defaultFishingLineConfig(),
      chunkFade: defaultChunkFadeConfig(),
    },
  }),
  'pvp-ultimate': StudioPreset.parse({
    version: 1, target: 'netease-3.10-gl',
    pack: { name: 'PvP 7合1 全家桶', description: '选框+足迹+天空+鱼线+低火+附魔流光+自定义准星' },
    modules: {
      selection: {
        ...base, mode: 'both', palette: 'flow', primaryColor: '#00FFEC', secondaryColor: '#C465FF',
        borderWidthPx: 4, overlayPattern: 'corner_brackets',
      },
      trail: { preset: 'diamond_ore' },
      skybox: { preset: 'cyber_aurora' },
      fishing: defaultFishingLineConfig(),
      chunkFade: defaultChunkFadeConfig(),
      lowFire: { ...defaultLowFireConfig(), heightPercent: 32, theme: 'neon_cyan' },
      glint: defaultGlintConfig(),
      crosshair: defaultCrosshairConfig(),
    },
  }),
}
