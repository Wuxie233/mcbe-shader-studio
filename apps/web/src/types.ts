import type { StudioPreset } from '@studio/schema'

export type StudioTab =
  | 'presets'
  | 'selection'
  | 'trail'
  | 'skybox'
  | 'fishing'
  | 'lowFire'
  | 'glint'
  | 'crosshair'
  | 'chunkFade'
  | 'export'

export type ModuleKey =
  | 'selection'
  | 'trail'
  | 'skybox'
  | 'fishing'
  | 'lowFire'
  | 'glint'
  | 'crosshair'
  | 'chunkFade'

export interface BasePlayerEntity {
  name: string
  data: Record<string, unknown>
}

export interface BuildSummary {
  sha256: string
  fileCount: number
  sizeBytes: number
  warnings: string[]
}

export interface TabDefinition {
  id: StudioTab
  label: string
  shortLabel: string
  moduleKey?: ModuleKey
}

export const STUDIO_TABS: readonly TabDefinition[] = [
  { id: 'presets', label: '快速预设', shortLabel: '预设' },
  { id: 'selection', label: '方块选框', shortLabel: '选框', moduleKey: 'selection' },
  { id: 'trail', label: '行走轨迹', shortLabel: '足迹', moduleKey: 'trail' },
  { id: 'skybox', label: '天空盒', shortLabel: '天空', moduleKey: 'skybox' },
  { id: 'fishing', label: '流光鱼线', shortLabel: '鱼线', moduleKey: 'fishing' },
  { id: 'lowFire', label: '低火彩火', shortLabel: '低火', moduleKey: 'lowFire' },
  { id: 'glint', label: '附魔流光', shortLabel: '附魔', moduleKey: 'glint' },
  { id: 'crosshair', label: '自定义准星', shortLabel: '准星', moduleKey: 'crosshair' },
  { id: 'chunkFade', label: '区块加载', shortLabel: '区块', moduleKey: 'chunkFade' },
  { id: 'export', label: '打包导出', shortLabel: '导出' },
] as const

export function isModuleEnabled(preset: StudioPreset, key: ModuleKey): boolean {
  return Boolean(preset.modules[key]?.enabled)
}

export function getEnabledModuleKeys(preset: StudioPreset): ModuleKey[] {
  const keys: ModuleKey[] = [
    'selection',
    'trail',
    'skybox',
    'fishing',
    'lowFire',
    'glint',
    'crosshair',
    'chunkFade',
  ]
  return keys.filter(k => isModuleEnabled(preset, k))
}

export const MODULE_SHORT_LABELS: Record<ModuleKey, string> = {
  selection: '选框',
  trail: '足迹',
  skybox: '天空',
  fishing: '鱼线',
  lowFire: '低火',
  glint: '附魔',
  crosshair: '准星',
  chunkFade: '区块',
}
