import { z } from 'zod'

const opacity = z.number().min(0).max(1)
const color = z.string().regex(/^#[a-f\d]{6}$/i)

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
  palette: z.enum(['solid', 'gradient', 'rainbow', 'breathe', 'flow']),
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
  customTextureDataUrl: z.string().max(22 + 4 * Math.ceil(1024 * 1024 / 3))
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/).optional(),
}).refine(c => !c.enabled || c.preset !== 'custom' || !!c.customTextureDataUrl, {
  path: ['customTextureDataUrl'], message: '自定义足迹需要 PNG 贴图',
}).transform(omitUndefined)
export type WalkTrailConfig = z.infer<typeof WalkTrailConfig>

export function defaultWalkTrailConfig(): WalkTrailConfig {
  return WalkTrailConfig.parse({})
}

export const StudioPreset = z.strictObject({
  version: z.literal(1),
  target: z.enum(['netease-3.10-gl', 'intl-1.18.12-gl']),
  pack: z.strictObject({ name: z.string().regex(/\S/), description: z.string() }),
  modules: z.object({
    selection: BlockSelectionConfig,
    trail: WalkTrailConfig.optional(),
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
}
