import { useEffect, useMemo, useState } from 'react'
import { compilePack } from '@studio/compiler'
import {
  builtInPresets,
  decodePreset,
  defaultChunkFadeConfig,
  defaultCrosshairConfig,
  defaultFishingLineConfig,
  defaultGlintConfig,
  defaultLowFireConfig,
  defaultSkyboxConfig,
  defaultWalkTrailConfig,
  encodePreset,
  type BlockSelectionConfig,
  type ChunkFadeConfig,
  type CrosshairConfig,
  type FishingLineConfig,
  type GlintConfig,
  type LowFireConfig,
  type SkyboxConfig,
  type StudioPreset,
  type WalkTrailConfig,
} from '@studio/schema'
import { MobileDock } from './components/MobileDock'
import { ModuleRail } from './components/ModuleRail'
import { StageViewport } from './components/StageViewport'
import { TopBar } from './components/TopBar'
import { ChunkFadePanel } from './components/panels/ChunkFadePanel'
import { CrosshairPanel } from './components/panels/CrosshairPanel'
import { ExportPanel } from './components/panels/ExportPanel'
import { FishingPanel } from './components/panels/FishingPanel'
import { GlintPanel } from './components/panels/GlintPanel'
import { LowFirePanel } from './components/panels/LowFirePanel'
import { PresetsPanel } from './components/panels/PresetsPanel'
import { SelectionPanel } from './components/panels/SelectionPanel'
import { SkyboxPanel } from './components/panels/SkyboxPanel'
import { TrailPanel } from './components/panels/TrailPanel'
import type { StageBackdropMode } from './bedrockShader'
import type { TestBlockKind } from './PreviewCanvas'
import {
  getEnabledModuleKeys,
  type BasePlayerEntity,
  type BuildSummary,
  type StudioTab,
} from './types'

const PRESET_ENTRIES = Object.entries(builtInPresets) as Array<
  [keyof typeof builtInPresets, StudioPreset]
>

function loadInitialPreset(): StudioPreset {
  if (typeof window !== 'undefined' && window.location.hash.startsWith('#p=v1.')) {
    try {
      return decodePreset(window.location.hash)
    } catch {
      // Fall back to default showcase preset on malformed hash
    }
  }
  return structuredClone(builtInPresets['neon-cyan-pro'])
}

export function App() {
  const [preset, setPreset] = useState<StudioPreset>(loadInitialPreset)
  const [activeTab, setActiveTab] = useState<StudioTab>('presets')
  const [blockKind, setBlockKind] = useState<TestBlockKind>('grass')
  const [crackStage, setCrackStage] = useState(0)
  const [paused, setPaused] = useState(false)
  const [walking, setWalking] = useState(true)
  const [daylight, setDaylight] = useState(0.85)
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [backdropMode, setBackdropMode] = useState<StageBackdropMode>('world')
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [basePlayerEntity, setBasePlayerEntity] = useState<BasePlayerEntity | null>(null)
  const [lastBuild, setLastBuild] = useState<BuildSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const enabledCount = useMemo(() => getEnabledModuleKeys(preset).length, [preset])

  // Sync preset to URL hash for instant sharing (skip if large custom PNG exceeds URL comfort limit)
  useEffect(() => {
    try {
      const hash = encodePreset(preset)
      if (hash.length <= 8192 && window.location.hash !== hash) {
        window.history.replaceState(null, '', hash)
      }
    } catch {
      // Ignore invalid intermediate states
    }
  }, [preset])

  const activePresetKey = useMemo(() => {
    const currentModulesJson = JSON.stringify(preset.modules)
    for (const [key, item] of PRESET_ENTRIES) {
      if (JSON.stringify(item.modules) === currentModulesJson) {
        return key
      }
    }
    return null
  }, [preset.modules])

  const updateSelection = (patch: Partial<BlockSelectionConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        selection: { ...prev.modules.selection, ...patch },
      },
    }))
  }

  const updateTrail = (patch: Partial<WalkTrailConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        trail: { ...(prev.modules.trail ?? { ...defaultWalkTrailConfig(), enabled: false }), ...patch },
      },
    }))
  }

  const updateSkybox = (patch: Partial<SkyboxConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        skybox: { ...(prev.modules.skybox ?? { ...defaultSkyboxConfig(), enabled: false }), ...patch },
      },
    }))
  }

  const updateFishing = (patch: Partial<FishingLineConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        fishing: {
          ...(prev.modules.fishing ?? { ...defaultFishingLineConfig(), enabled: false }),
          ...patch,
        },
      },
    }))
  }

  const updateChunkFade = (patch: Partial<ChunkFadeConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        chunkFade: { ...(prev.modules.chunkFade ?? defaultChunkFadeConfig()), ...patch },
      },
    }))
  }

  const updateLowFire = (patch: Partial<LowFireConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        lowFire: {
          ...(prev.modules.lowFire ?? { ...defaultLowFireConfig(), enabled: false }),
          ...patch,
        },
      },
    }))
  }

  const updateGlint = (patch: Partial<GlintConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        glint: { ...(prev.modules.glint ?? { ...defaultGlintConfig(), enabled: false }), ...patch },
      },
    }))
  }

  const updateCrosshair = (patch: Partial<CrosshairConfig>) => {
    setPreset(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        crosshair: {
          ...(prev.modules.crosshair ?? { ...defaultCrosshairConfig(), enabled: false }),
          ...patch,
        },
      },
    }))
  }

  const handleSkyboxFacesUpload = async (files: FileList | null) => {
    if (!files || files.length !== 6) {
      setError('请一次选择 6 张正方形 PNG 贴图（按文件名顺序对应 6 个面）。')
      return
    }
    const sorted = Array.from(files).sort((a, b) => a.name.localeCompare(b.name))
    const urls: string[] = []
    for (const file of sorted) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
        reader.onerror = () => reject(new Error('读取 PNG 失败'))
        reader.readAsDataURL(file)
      })
      if (!dataUrl.startsWith('data:image/png;base64,')) {
        setError('所有天空盒贴图都必须是标准 PNG 格式。')
        return
      }
      urls.push(dataUrl)
    }
    setError(null)
    const tuple = urls as [string, string, string, string, string, string]
    updateSkybox({ enabled: true, preset: 'custom', customFaces: { day: tuple } })
  }

  const handleTrailPngUpload = (file: File | undefined) => {
    if (!file) return
    if (file.size > 1024 * 1024) {
      setError('自定义轨迹贴图不能超过 1 MiB。')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      if (!result.startsWith('data:image/png;base64,')) {
        setError('请上传标准 PNG 图片。')
        return
      }
      setError(null)
      updateTrail({ enabled: true, preset: 'custom', customTextureDataUrl: result })
    }
    reader.readAsDataURL(file)
  }

  const handleBaseEntityUpload = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as Record<string, unknown>
      setBasePlayerEntity({ name: file.name, data: parsed })
      setError(null)
    } catch {
      setError('导入的 player.entity.json 不是合法 JSON。')
    }
  }

  const handleCopyShareLink = async () => {
    try {
      const hash = encodePreset(preset)
      const url = `${window.location.origin}${window.location.pathname}${hash}`
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('剪贴板写入失败，可直接复制浏览器地址栏链接。')
    }
  }

  const handleExport = async () => {
    setExporting(true)
    setError(null)
    try {
      const result = await compilePack(
        preset,
        basePlayerEntity
          ? { baseEntities: { 'entity/player.entity.json': basePlayerEntity.data } }
          : {},
      )
      setLastBuild({
        sha256: result.sha256,
        fileCount: result.files.size,
        sizeBytes: result.zipBytes.byteLength,
        warnings: result.warnings,
      })
      const blob = new Blob([result.zipBytes.slice().buffer], {
        type: 'application/octet-stream',
      })
      const url = URL.createObjectURL(blob)
      const safeName =
        preset.pack.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'mcbe-selection-pro'
      const a = document.createElement('a')
      a.href = url
      a.download = `${safeName}.mcpack`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setExporting(false)
    }
  }

  const handleSelectTab = (tab: StudioTab) => {
    setActiveTab(tab)
    if (typeof window !== 'undefined' && window.innerWidth <= 767 && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }

  return (
    <div className="studio-shell">
      <TopBar
        enabledCount={enabledCount}
        copied={copied}
        exporting={exporting}
        onCopyShareLink={handleCopyShareLink}
        onExport={handleExport}
      />

      <main className="workspace">
        <StageViewport
          preset={preset}
          blockKind={blockKind}
          crackStage={crackStage}
          paused={paused}
          walking={walking}
          daylight={daylight}
          splitEnabled={splitEnabled}
          splitRatio={splitRatio}
          backdropMode={backdropMode}
          resetCameraTrigger={resetCameraTrigger}
          onBlockKindChange={setBlockKind}
          onCrackStageChange={setCrackStage}
          onTogglePaused={() => setPaused(v => !v)}
          onToggleWalking={() => setWalking(v => !v)}
          onDaylightChange={setDaylight}
          onToggleSplit={() => setSplitEnabled(v => !v)}
          onSplitRatioChange={setSplitRatio}
          onToggleBackdropMode={() => setBackdropMode(m => (m === 'world' ? 'studio' : 'world'))}
          onResetCamera={() => setResetCameraTrigger(v => v + 1)}
        />

        <aside className="workbench" aria-label="参数配置工作台">
          <ModuleRail activeTab={activeTab} preset={preset} onSelectTab={handleSelectTab} />

          <div className="inspector-body" role="tabpanel">
            {error && activeTab !== 'export' && (
              <div className="warning-box" role="alert">
                {error}
              </div>
            )}

            {activeTab === 'presets' && (
              <PresetsPanel activePresetKey={activePresetKey} onSelectPreset={setPreset} />
            )}

            {activeTab === 'selection' && (
              <SelectionPanel config={preset.modules.selection} onChange={updateSelection} />
            )}

            {activeTab === 'trail' && (
              <TrailPanel
                config={preset.modules.trail}
                onChange={updateTrail}
                onUploadPng={handleTrailPngUpload}
              />
            )}

            {activeTab === 'skybox' && (
              <SkyboxPanel
                config={preset.modules.skybox}
                onChange={updateSkybox}
                onUploadFaces={files => void handleSkyboxFacesUpload(files)}
              />
            )}

            {activeTab === 'fishing' && (
              <FishingPanel config={preset.modules.fishing} onChange={updateFishing} />
            )}

            {activeTab === 'lowFire' && (
              <LowFirePanel config={preset.modules.lowFire} onChange={updateLowFire} />
            )}

            {activeTab === 'glint' && (
              <GlintPanel config={preset.modules.glint} onChange={updateGlint} />
            )}

            {activeTab === 'crosshair' && (
              <CrosshairPanel config={preset.modules.crosshair} onChange={updateCrosshair} />
            )}

            {activeTab === 'chunkFade' && (
              <ChunkFadePanel config={preset.modules.chunkFade} onChange={updateChunkFade} />
            )}

            {activeTab === 'export' && (
              <ExportPanel
                preset={preset}
                basePlayerEntity={basePlayerEntity}
                exporting={exporting}
                copied={copied}
                error={error}
                lastBuild={lastBuild}
                onTargetChange={target => setPreset(prev => ({ ...prev, target }))}
                onPackChange={patch =>
                  setPreset(prev => ({ ...prev, pack: { ...prev.pack, ...patch } }))
                }
                onUploadBaseEntity={file => void handleBaseEntityUpload(file)}
                onClearBaseEntity={() => setBasePlayerEntity(null)}
                onCopyShareLink={handleCopyShareLink}
                onExport={handleExport}
              />
            )}
          </div>
        </aside>
      </main>

      <MobileDock
        copied={copied}
        exporting={exporting}
        onCopyShareLink={handleCopyShareLink}
        onExport={handleExport}
      />
    </div>
  )
}
