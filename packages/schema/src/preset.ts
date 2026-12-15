import { z } from 'zod'

const opacity = z.number().min(0).max(1)
const color = z.string().regex(/^#[a-f\d]{6}$/i)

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
})
export type BlockSelectionConfig = z.infer<typeof BlockSelectionConfig>

export const StudioPreset = z.strictObject({
  version: z.literal(1),
  target: z.enum(['netease-3.10-gl', 'intl-1.18.12-gl']),
  pack: z.strictObject({ name: z.string().regex(/\S/), description: z.string() }),
  modules: z.object({ selection: BlockSelectionConfig }).catchall(z.record(z.string(), z.json())),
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
}
