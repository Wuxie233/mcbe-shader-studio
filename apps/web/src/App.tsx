import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Footprints, Pause, Play, ShieldCheck, SplitSquareHorizontal, Upload } from 'lucide-react'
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
import { PreviewCanvas, type TestBlockKind } from './PreviewCanvas'

const DEFAULT_PIXEL_ART = {
  size: 8 as const,
  palette: ['#00FFEC', '#3080FF'],
  pixels: [
    '00....00',
    '01....10',
    '..0110..',
    '..1001..',
    '..1001..',
    '..0110..',
    '01....10',
    '00....00',
  ].join(''),
}

const PRESET_ENTRIES = Object.entries(builtInPresets) as Array<[keyof typeof builtInPresets, StudioPreset]>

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
  const [blockKind, setBlockKind] = useState<TestBlockKind>('grass')
  const [crackStage, setCrackStage] = useState(0)
  const [paused, setPaused] = useState(false)
  const [walking, setWalking] = useState(true)
  const [daylight, setDaylight] = useState(0.85)
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [basePlayerEntity, setBasePlayerEntity] = useState<{
    name: string
    data: Record<string, unknown>
  } | null>(null)
  const [lastBuild, setLastBuild] = useState<{
    sha256: string
    fileCount: number
    sizeBytes: number
    warnings: string[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const selection = preset.modules.selection
  const trail = preset.modules.trail
  const skybox = preset.modules.skybox
  const fishing = preset.modules.fishing
  const chunkFade = preset.modules.chunkFade
  const lowFire = preset.modules.lowFire
  const glint = preset.modules.glint
  const crosshair = preset.modules.crosshair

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
        fishing: { ...(prev.modules.fishing ?? { ...defaultFishingLineConfig(), enabled: false }), ...patch },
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
        lowFire: { ...(prev.modules.lowFire ?? { ...defaultLowFireConfig(), enabled: false }), ...patch },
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
        crosshair: { ...(prev.modules.crosshair ?? { ...defaultCrosshairConfig(), enabled: false }), ...patch },
      },
    }))
  }

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const handleSkyboxFacesUpload = async (files: FileList | null) => {
    if (!files || files.length !== 6) {
      setError('请一次选择 6 张正方形 PNG 贴图（按文件名顺序对应 cubemap_0..5）。')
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

  const activePresetKey = useMemo(() => {
    for (const [key, item] of PRESET_ENTRIES) {
      if (
        item.modules.selection.mode === selection.mode &&
        item.modules.selection.palette === selection.palette &&
        item.modules.selection.primaryColor.toLowerCase() === selection.primaryColor.toLowerCase() &&
        item.modules.selection.borderWidthPx === selection.borderWidthPx
      ) {
        return key
      }
    }
    return null
  }, [selection])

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
      const blob = new Blob([result.zipBytes.slice().buffer], { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const safeName = preset.pack.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'mcbe-selection-pro'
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

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">MS</div>
          <span>MCBE Shader Studio</span>
          <span className="badge-verified">
            <ShieldCheck size={14} />
            网易 3.10 OpenGL 真机已验证
          </span>
        </div>

        <div className="topbar-actions">
          <button className="btn" onClick={handleCopyShareLink}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已复制预设链接' : '分享预设'}
          </button>
          <button className="btn btn-primary" onClick={handleExport} disabled={exporting}>
            <Download size={14} />
            {exporting ? '编译打包中…' : '导出 .mcpack'}
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="viewport-pane">
          <div className="viewport-hud-top">
            <div className="pill-group" role="tablist" aria-label="测试方块">
              {(
                [
                  ['grass', '草方块'],
                  ['stone', '石头'],
                  ['leaves', '树叶 (透明轮廓)'],
                  ['slab', '半砖'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`pill ${blockKind === id ? 'active' : ''}`}
                  onClick={() => setBlockKind(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="pill-group">
              {trail?.enabled && (
                <button
                  className={`pill ${walking ? 'active' : ''}`}
                  onClick={() => setWalking(v => !v)}
                  title="切换行走/停步以验证轨迹自然淡出"
                >
                  <Footprints size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                  {walking ? '行走中' : '已停步'}
                </button>
              )}
              <button
                className={`pill ${splitEnabled ? 'active' : ''}`}
                onClick={() => setSplitEnabled(v => !v)}
                title="原版/修改分屏对比"
              >
                <SplitSquareHorizontal size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                对比
              </button>
              <button
                className="pill"
                onClick={() => setPaused(v => !v)}
                title={paused ? '继续动画' : '暂停动画'}
              >
                {paused ? <Play size={13} /> : <Pause size={13} />}
              </button>
            </div>
          </div>

          <PreviewCanvas
            config={selection}
            trail={trail}
            skybox={skybox}
            fishing={fishing}
            chunkFade={chunkFade}
            lowFire={lowFire}
            glint={glint}
            crosshair={crosshair}
            daylight={daylight}
            walking={walking}
            blockKind={blockKind}
            crackStage={crackStage}
            paused={paused}
            splitEnabled={splitEnabled}
            splitRatio={splitRatio}
          />

          <div className="viewport-hud-bottom">
            <span>拖拽旋转视角 · 滚轮缩放 · 与导出包共享同一份 GLSL 着色算法</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              {skybox?.enabled && skybox.dualSky && (
                <label className="hud-slider">
                  <span>昼夜 ({daylight >= 0.5 ? '日间' : '夜间'})</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={daylight}
                    onChange={e => setDaylight(Number(e.target.value))}
                  />
                </label>
              )}
              {splitEnabled && (
                <label className="hud-slider">
                  <span>分屏线</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.85}
                    step={0.01}
                    value={splitRatio}
                    onChange={e => setSplitRatio(Number(e.target.value))}
                  />
                </label>
              )}
              <label className="hud-slider">
                <span>挖掘裂纹 ({crackStage}/9)</span>
                <input
                  type="range"
                  min={0}
                  max={9}
                  step={1}
                  value={crackStage}
                  onChange={e => setCrackStage(Number(e.target.value))}
                />
              </label>
            </div>
          </div>
        </section>

        <aside className="inspector">
          <nav className="mobile-nav-strip" aria-label="模块快速跳转">
            {(
              [
                ['sec-presets', '预设'],
                ['sec-selection', '选框'],
                ['sec-trail', '足迹'],
                ['sec-skybox', '天空'],
                ['sec-fishing', '鱼线'],
                ['sec-lowfire', '低火'],
                ['sec-glint', '附魔'],
                ['sec-crosshair', '准星'],
                ['sec-export', '导出'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" className="mobile-nav-pill" onClick={() => scrollToSection(id)}>
                {label}
              </button>
            ))}
          </nav>

          <div className="section" id="sec-presets">
            <div className="section-title">
              <span>快速预设</span>
              <span style={{ fontWeight: 400, textTransform: 'none' }}>GPL-3.0 开源</span>
            </div>
            <div className="preset-grid">
              {PRESET_ENTRIES.map(([key, item]) => (
                <button
                  key={key}
                  className={`preset-btn ${activePresetKey === key ? 'active' : ''}`}
                  onClick={() => setPreset(structuredClone(item))}
                >
                  <span className="preset-name">
                    <span
                      className="swatch"
                      style={{
                        background:
                          item.modules.selection.palette === 'rainbow'
                            ? 'conic-gradient(#ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)'
                            : `linear-gradient(135deg, ${item.modules.selection.primaryColor}, ${item.modules.selection.secondaryColor})`,
                      }}
                    />
                    {item.pack.name}
                  </span>
                  <span className="preset-desc">{item.pack.description}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="section" id="sec-selection">
            <div className="section-title">
              <span>方块选中 Pro</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={selection.enabled}
                  onChange={e => updateSelection({ enabled: e.target.checked })}
                />
              </label>
            </div>

            <div className="segmented">
              {(
                [
                  ['border', '仅描边'],
                  ['both', '描边 + 覆盖'],
                  ['cover', '仅覆盖'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  className={selection.mode === mode ? 'active' : ''}
                  onClick={() => updateSelection({ mode })}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="field">
              <div className="field-row">
                <span>色彩模式</span>
              </div>
              <select
                className="select-input"
                value={selection.palette}
                onChange={e => updateSelection({ palette: e.target.value as BlockSelectionConfig['palette'] })}
              >
                <option value="solid">纯色 (Solid)</option>
                <option value="gradient">空间渐变 (Gradient)</option>
                <option value="rainbow">彩虹流光 (Rainbow)</option>
                <option value="breathe">呼吸脉冲 (Breathe)</option>
                <option value="flow">双色流动 (Flow)</option>
              </select>
            </div>

            {selection.palette !== 'rainbow' && (
              <div className="color-row">
                <label className="color-input">
                  <input
                    type="color"
                    value={selection.primaryColor}
                    onChange={e => updateSelection({ primaryColor: e.target.value.toUpperCase() })}
                  />
                  <span>{selection.primaryColor}</span>
                </label>
                {selection.palette !== 'solid' && (
                  <label className="color-input">
                    <input
                      type="color"
                      value={selection.secondaryColor}
                      onChange={e => updateSelection({ secondaryColor: e.target.value.toUpperCase() })}
                    />
                    <span>{selection.secondaryColor}</span>
                  </label>
                )}
              </div>
            )}

            {(selection.palette === 'rainbow' || selection.palette === 'breathe' || selection.palette === 'flow') && (
              <label className="field">
                <div className="field-row">
                  <span>动画速度</span>
                  <span className="field-value">{selection.speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={4}
                  step={0.05}
                  value={selection.speed}
                  onChange={e => updateSelection({ speed: Number(e.target.value) })}
                />
              </label>
            )}

            {selection.mode !== 'cover' && (
              <>
                <label className="field">
                  <div className="field-row">
                    <span>描边粗细 (恒定像素)</span>
                    <span className="field-value">{selection.borderWidthPx.toFixed(1)} px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={0.5}
                    value={selection.borderWidthPx}
                    onChange={e => updateSelection({ borderWidthPx: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>边缘羽化</span>
                    <span className="field-value">{Math.round(selection.borderSoftness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selection.borderSoftness}
                    onChange={e => updateSelection({ borderSoftness: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>描边不透明度</span>
                    <span className="field-value">{Math.round(selection.borderOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={selection.borderOpacity}
                    onChange={e => updateSelection({ borderOpacity: Number(e.target.value) })}
                  />
                </label>
              </>
            )}

            {selection.mode !== 'border' && (
              <>
                <label className="field">
                  <div className="field-row">
                    <span>覆盖填充不透明度</span>
                    <span className="field-value">{Math.round(selection.coverOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.85}
                    step={0.02}
                    value={selection.coverOpacity}
                    onChange={e => updateSelection({ coverOpacity: Number(e.target.value) })}
                  />
                </label>

                <div className="field">
                  <div className="field-row">
                    <span>覆盖混合模式 (保留原版裂纹)</span>
                  </div>
                  <div className="segmented">
                    {(
                      [
                        ['alpha', '柔和混合'],
                        ['additive', '发光叠加'],
                        ['multiply', '正片叠底'],
                      ] as const
                    ).map(([blend, label]) => (
                      <button
                        key={blend}
                        className={selection.coverBlend === blend ? 'active' : ''}
                        onClick={() => updateSelection({ coverBlend: blend })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <label className="toggle-row">
              <span>花草/轮廓模式同步着色 (selection_box)</span>
              <input
                type="checkbox"
                checked={selection.outlineBoxTint}
                onChange={e => updateSelection({ outlineBoxTint: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>树叶/异形方块透明轮廓检测</span>
              <input
                type="checkbox"
                checked={selection.irregularAlphaEdge}
                onChange={e => updateSelection({ irregularAlphaEdge: e.target.checked })}
              />
            </label>

            <div className="field">
              <div className="field-row">
                <span>覆盖图案 (无额外采样器)</span>
              </div>
              <select
                className="select-input"
                value={selection.overlayPattern ?? 'none'}
                onChange={e => {
                  const next = e.target.value as NonNullable<BlockSelectionConfig['overlayPattern']>
                  updateSelection({
                    overlayPattern: next === 'none' ? undefined : next,
                    customPixelArt:
                      next === 'custom_pixel'
                        ? (selection.customPixelArt ?? DEFAULT_PIXEL_ART)
                        : selection.customPixelArt,
                  })
                }}
              >
                <option value="none">纯色/渐变填充</option>
                <option value="grid">网格 (Grid)</option>
                <option value="checker">棋盘格 (Checker)</option>
                <option value="corner_brackets">四角框 (Corner Brackets)</option>
                <option value="custom_pixel">自定义 8×8 像素画</option>
              </select>
            </div>

            {selection.overlayPattern === 'custom_pixel' && selection.customPixelArt && (
              <div className="field">
                <div className="field-row">
                  <span>点击绘制 8×8 图案 (左键切换色块/透明)</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(8, 1fr)',
                    gap: 2,
                    background: '#0f172a',
                    padding: 4,
                    borderRadius: 6,
                    width: 168,
                  }}
                >
                  {[...selection.customPixelArt.pixels].map((ch, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const art = selection.customPixelArt!
                        const nextCh = ch === '.' ? '0' : ch === '0' ? '1' : '.'
                        const chars = [...art.pixels]
                        chars[idx] = nextCh
                        updateSelection({ customPixelArt: { ...art, pixels: chars.join('') } })
                      }}
                      style={{
                        width: 18,
                        height: 18,
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: 2,
                        cursor: 'pointer',
                        background:
                          ch === '.'
                            ? 'transparent'
                            : (selection.customPixelArt!.palette[parseInt(ch, 16)] ?? '#00FFEC'),
                      }}
                      title={`像素 (${idx % 8}, ${Math.floor(idx / 8)})`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="section" id="sec-trail">
            <div className="section-title">
              <span>行走轨迹 Pro (纯资源包)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(trail?.enabled)}
                  onChange={e => updateTrail({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {trail?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>矿物预设</span>
                  </div>
                  <select
                    className="select-input"
                    value={trail.preset}
                    onChange={e => {
                      const val = e.target.value as WalkTrailConfig['preset']
                      if (val === 'custom' && !trail.customTextureDataUrl) return
                      updateTrail({ preset: val })
                    }}
                  >
                    <option value="diamond_ore">钻石矿 (Diamond Ore)</option>
                    <option value="emerald_ore">绿宝石矿 (Emerald Ore)</option>
                    <option value="gold_ore">金矿 (Gold Ore)</option>
                    <option value="redstone_ore">红石矿 (Redstone Ore)</option>
                    <option value="amethyst">紫水晶 (Amethyst)</option>
                    <option value="netherite">下界合金 (Netherite)</option>
                    {trail.customTextureDataUrl && <option value="custom">自定义 PNG 贴图</option>}
                  </select>
                </div>

                <div className="field">
                  <label className="btn" style={{ justifyContent: 'center', cursor: 'pointer', width: '100%' }}>
                    <Upload size={13} />
                    上传自定义 PNG 轨迹贴图
                    <input
                      type="file"
                      accept="image/png"
                      style={{ display: 'none' }}
                      onChange={e => handleTrailPngUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>

                <div className="segmented">
                  {(
                    [
                      ['isometric_cube', '等距立体方块'],
                      ['flat_tile', '地面贴片'],
                    ] as const
                  ).map(([style, label]) => (
                    <button
                      key={style}
                      className={trail.style === style ? 'active' : ''}
                      onClick={() => updateTrail({ style })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <label className="field">
                  <div className="field-row">
                    <span>触发步距</span>
                    <span className="field-value">{trail.stepDistance.toFixed(2)} 格</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.0}
                    step={0.05}
                    value={trail.stepDistance}
                    onChange={e => updateTrail({ stepDistance: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>残留时长</span>
                    <span className="field-value">{trail.lifetimeSec.toFixed(2)} 秒</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={3.0}
                    step={0.1}
                    value={trail.lifetimeSec}
                    onChange={e => updateTrail({ lifetimeSec: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>方块尺寸</span>
                    <span className="field-value">{trail.size.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.6}
                    step={0.02}
                    value={trail.size}
                    onChange={e => updateTrail({ size: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>开始淡出比例</span>
                    <span className="field-value">{Math.round(trail.fadeStart * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.05}
                    value={trail.fadeStart}
                    onChange={e => updateTrail({ fadeStart: Number(e.target.value) })}
                  />
                </label>

                <label className="toggle-row">
                  <span>仅本地玩家触发 (多人不暴露他人)</span>
                  <input
                    type="checkbox"
                    checked={trail.localPlayerOnly}
                    onChange={e => updateTrail({ localPlayerOnly: e.target.checked })}
                  />
                </label>
              </>
            )}
          </div>

          <div className="section" id="sec-skybox">
            <div className="section-title">
              <span>天空盒 Pro (Skybox Pro)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(skybox?.enabled)}
                  onChange={e => updateSkybox({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {skybox?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>天空主题</span>
                  </div>
                  <select
                    className="select-input"
                    value={skybox.preset}
                    onChange={e => {
                      const val = e.target.value as SkyboxConfig['preset']
                      if (val === 'custom' && !skybox.customFaces) return
                      updateSkybox({ preset: val })
                    }}
                  >
                    <option value="clear_day_starry_night">晴空日景 / 星空夜景</option>
                    <option value="sunset_nebula">晚霞落日 / 紫红星云</option>
                    <option value="cyber_aurora">赛博极光 (Cyber Aurora)</option>
                    <option value="pastel_clouds">粉彩云海 (Pastel Clouds)</option>
                    {skybox.customFaces && <option value="custom">自定义 6 面 PNG</option>}
                  </select>
                </div>

                <div className="field">
                  <label className="btn" style={{ justifyContent: 'center', cursor: 'pointer', width: '100%' }}>
                    <Upload size={13} />
                    导入自定义 6 面正方形 PNG
                    <input
                      type="file"
                      accept="image/png"
                      multiple
                      style={{ display: 'none' }}
                      onChange={e => void handleSkyboxFacesUpload(e.target.files)}
                    />
                  </label>
                </div>

                <label className="toggle-row">
                  <span>单采样器昼夜双天空 (依雾色自动平滑切换)</span>
                  <input
                    type="checkbox"
                    checked={skybox.dualSky}
                    onChange={e => updateSkybox({ dualSky: e.target.checked })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>天空旋转速度</span>
                    <span className="field-value">{skybox.rotationSpeed.toFixed(2)} rad/s</span>
                  </div>
                  <input
                    type="range"
                    min={-1.5}
                    max={1.5}
                    step={0.05}
                    value={skybox.rotationSpeed}
                    onChange={e => updateSkybox({ rotationSpeed: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>地平线融合度</span>
                    <span className="field-value">{Math.round(skybox.horizonBlend * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={skybox.horizonBlend}
                    onChange={e => updateSkybox({ horizonBlend: Number(e.target.value) })}
                  />
                </label>

                <label className="color-input" style={{ marginTop: 6 }}>
                  <input
                    type="color"
                    value={skybox.tintColor}
                    onChange={e => updateSkybox({ tintColor: e.target.value.toUpperCase() })}
                  />
                  <span>整体色调 {skybox.tintColor}</span>
                </label>
              </>
            )}
          </div>

          <div className="section" id="sec-fishing">
            <div className="section-title">
              <span>鱼线 Pro (Fishing Line Pro)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(fishing?.enabled)}
                  onChange={e => updateFishing({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {fishing?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>鱼线配色</span>
                  </div>
                  <select
                    className="select-input"
                    value={fishing.palette}
                    onChange={e => updateFishing({ palette: e.target.value as FishingLineConfig['palette'] })}
                  >
                    <option value="solid">纯色 (Solid)</option>
                    <option value="gradient">双色渐变 (Gradient)</option>
                    <option value="rainbow">流动彩虹 (Rainbow)</option>
                    <option value="breathe">脉冲呼吸 (Breathe)</option>
                    <option value="flow">双色流光 (Flow)</option>
                  </select>
                </div>

                {fishing.palette !== 'rainbow' && (
                  <div className="color-row">
                    <label className="color-input">
                      <input
                        type="color"
                        value={fishing.primaryColor}
                        onChange={e => updateFishing({ primaryColor: e.target.value.toUpperCase() })}
                      />
                      <span>{fishing.primaryColor}</span>
                    </label>
                    {fishing.palette !== 'solid' && (
                      <label className="color-input">
                        <input
                          type="color"
                          value={fishing.secondaryColor}
                          onChange={e => updateFishing({ secondaryColor: e.target.value.toUpperCase() })}
                        />
                        <span>{fishing.secondaryColor}</span>
                      </label>
                    )}
                  </div>
                )}

                <label className="field">
                  <div className="field-row">
                    <span>抛物线下垂幅度</span>
                    <span className="field-value">{fishing.sagAmount.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={fishing.sagAmount}
                    onChange={e => updateFishing({ sagAmount: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>流光速度</span>
                    <span className="field-value">{fishing.speed.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.1}
                    value={fishing.speed}
                    onChange={e => updateFishing({ speed: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>透明度</span>
                    <span className="field-value">{Math.round(fishing.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={fishing.opacity}
                    onChange={e => updateFishing({ opacity: Number(e.target.value) })}
                  />
                </label>
              </>
            )}
          </div>

          <div className="section">
            <div className="section-title">
              <span>区块加载动画 (实验)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(chunkFade?.enabled)}
                  onChange={e => updateChunkFade({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {chunkFade?.enabled && (
              <>
                <div className="segmented">
                  {(
                    [
                      ['rise', '上升浮现'],
                      ['fade', '雾化淡入'],
                      ['tint', '高光染色'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      className={chunkFade.mode === mode ? 'active' : ''}
                      onClick={() => updateChunkFade({ mode })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {chunkFade.mode === 'rise' && (
                  <label className="field">
                    <div className="field-row">
                      <span>初始下沉高度</span>
                      <span className="field-value">{chunkFade.height} 格</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={32}
                      step={1}
                      value={chunkFade.height}
                      onChange={e => updateChunkFade({ height: Number(e.target.value) })}
                    />
                  </label>
                )}

                {chunkFade.mode === 'tint' && (
                  <label className="color-input">
                    <input
                      type="color"
                      value={chunkFade.tintColor}
                      onChange={e => updateChunkFade({ tintColor: e.target.value.toUpperCase() })}
                    />
                    <span>加载高光色 {chunkFade.tintColor}</span>
                  </label>
                )}
              </>
            )}
          </div>

          <div className="section" id="sec-lowfire">
            <div className="section-title">
              <span>低火 & 彩火 PvP (Low Fire)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(lowFire?.enabled)}
                  onChange={e => updateLowFire({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {lowFire?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>火焰色系</span>
                  </div>
                  <select
                    className="select-input"
                    value={lowFire.theme}
                    onChange={e => updateLowFire({ theme: e.target.value as LowFireConfig['theme'] })}
                  >
                    <option value="classic_orange">经典低火橙</option>
                    <option value="soul_blue">灵魂蓝火</option>
                    <option value="neon_cyan">赛博霓虹青</option>
                    <option value="shadow_purple">暗影紫火</option>
                    <option value="emerald_green">翡翠绿火</option>
                    <option value="custom">自定义单色</option>
                  </select>
                </div>

                {lowFire.theme === 'custom' && (
                  <label className="color-input">
                    <input
                      type="color"
                      value={lowFire.primaryColor}
                      onChange={e => updateLowFire({ primaryColor: e.target.value.toUpperCase() })}
                    />
                    <span>自定义火色 {lowFire.primaryColor}</span>
                  </label>
                )}

                <label className="field">
                  <div className="field-row">
                    <span>火焰高度 (越低越不挡视野)</span>
                    <span className="field-value">{lowFire.heightPercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    step={2}
                    value={lowFire.heightPercent}
                    onChange={e => updateLowFire({ heightPercent: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>透明度</span>
                    <span className="field-value">{Math.round(lowFire.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1}
                    step={0.04}
                    value={lowFire.opacity}
                    onChange={e => updateLowFire({ opacity: Number(e.target.value) })}
                  />
                </label>
              </>
            )}
          </div>

          <div className="section" id="sec-glint">
            <div className="section-title">
              <span>附魔流光 (Enchant Glint)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(glint?.enabled)}
                  onChange={e => updateGlint({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {glint?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>流光样式</span>
                  </div>
                  <select
                    className="select-input"
                    value={glint.palette}
                    onChange={e => updateGlint({ palette: e.target.value as GlintConfig['palette'] })}
                  >
                    <option value="gradient">双色渐变</option>
                    <option value="solid">纯色流光</option>
                    <option value="rainbow">七彩虹光</option>
                    <option value="off">纯净去附魔光 (无光效)</option>
                  </select>
                </div>

                {glint.palette !== 'rainbow' && glint.palette !== 'off' && (
                  <div className="color-row">
                    <label className="color-input">
                      <input
                        type="color"
                        value={glint.primaryColor}
                        onChange={e => updateGlint({ primaryColor: e.target.value.toUpperCase() })}
                      />
                      <span>{glint.primaryColor}</span>
                    </label>
                    {glint.palette === 'gradient' && (
                      <label className="color-input">
                        <input
                          type="color"
                          value={glint.secondaryColor}
                          onChange={e => updateGlint({ secondaryColor: e.target.value.toUpperCase() })}
                        />
                        <span>{glint.secondaryColor}</span>
                      </label>
                    )}
                  </div>
                )}

                {glint.palette !== 'off' && (
                  <label className="field">
                    <div className="field-row">
                      <span>流光亮度</span>
                      <span className="field-value">{Math.round(glint.intensity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={glint.intensity}
                      onChange={e => updateGlint({ intensity: Number(e.target.value) })}
                    />
                  </label>
                )}
              </>
            )}
          </div>

          <div className="section" id="sec-crosshair">
            <div className="section-title">
              <span>自定义准星 (Crosshair Pro)</span>
              <label className="toggle-row" style={{ gap: 6 }}>
                <span>启用</span>
                <input
                  type="checkbox"
                  checked={Boolean(crosshair?.enabled)}
                  onChange={e => updateCrosshair({ enabled: e.target.checked })}
                />
              </label>
            </div>

            {crosshair?.enabled && (
              <>
                <div className="field">
                  <div className="field-row">
                    <span>准星形状</span>
                  </div>
                  <select
                    className="select-input"
                    value={crosshair.style}
                    onChange={e => updateCrosshair({ style: e.target.value as CrosshairConfig['style'] })}
                  >
                    <option value="cross">经典十字 (Cross)</option>
                    <option value="dot">极简中心点 (Dot)</option>
                    <option value="circle">空心圆环 (Circle)</option>
                    <option value="t_shape">T 型瞄准 (T-Shape)</option>
                    <option value="x_cross">斜十字 (X-Cross)</option>
                    <option value="brackets">左右括弧 (Brackets)</option>
                  </select>
                </div>

                <label className="color-input">
                  <input
                    type="color"
                    value={crosshair.color}
                    onChange={e => updateCrosshair({ color: e.target.value.toUpperCase() })}
                  />
                  <span>准星颜色 {crosshair.color}</span>
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>臂长</span>
                    <span className="field-value">{crosshair.length}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={7}
                    step={1}
                    value={crosshair.length}
                    onChange={e => updateCrosshair({ length: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <div className="field-row">
                    <span>中心间距</span>
                    <span className="field-value">{crosshair.gap}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={1}
                    value={crosshair.gap}
                    onChange={e => updateCrosshair({ gap: Number(e.target.value) })}
                  />
                </label>

                <label className="toggle-row">
                  <span>显示中心点</span>
                  <input
                    type="checkbox"
                    checked={crosshair.centerDot}
                    onChange={e => updateCrosshair({ centerDot: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <span>黑色高对比描边</span>
                  <input
                    type="checkbox"
                    checked={crosshair.outline}
                    onChange={e => updateCrosshair({ outline: e.target.checked })}
                  />
                </label>
              </>
            )}
          </div>

          <div className="section" id="sec-export">
            <div className="section-title">导出配置</div>

            <div className="field">
              <div className="field-row">
                <span>目标客户端</span>
              </div>
              <select
                className="select-input"
                value={preset.target}
                onChange={e =>
                  setPreset(prev => ({ ...prev, target: e.target.value as StudioPreset['target'] }))
                }
              >
                <option value="netease-3.10-gl">网易 MCBE 3.10 OpenGL（真机已验证）</option>
                <option value="intl-1.18.12-gl">国际版 MCBE 1.18.12 OpenGL（兼容导出）</option>
              </select>
            </div>

            <div className="field">
              <div className="field-row">
                <span>资源包名称</span>
              </div>
              <input
                className="text-input"
                value={preset.pack.name}
                onChange={e =>
                  setPreset(prev => ({ ...prev, pack: { ...prev.pack, name: e.target.value } }))
                }
              />
            </div>

            <div className="field">
              <div className="field-row">
                <span>资源包简介</span>
              </div>
              <input
                className="text-input"
                value={preset.pack.description}
                onChange={e =>
                  setPreset(prev => ({
                    ...prev,
                    pack: { ...prev.pack, description: e.target.value },
                  }))
                }
              />
            </div>

            {trail?.enabled && (
              <div className="field">
                <div className="field-row">
                  <span>网易 526 动画无损合并 (可选)</span>
                  {basePlayerEntity && (
                    <button
                      type="button"
                      className="pill"
                      onClick={() => setBasePlayerEntity(null)}
                      style={{ padding: '2px 8px', fontSize: 11 }}
                    >
                      清除
                    </button>
                  )}
                </div>
                <label className="btn" style={{ justifyContent: 'center', cursor: 'pointer', width: '100%' }}>
                  <Upload size={13} />
                  {basePlayerEntity
                    ? `已载入：${basePlayerEntity.name}`
                    : '导入本地 player.entity.json'}
                  <input
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={e => void handleBaseEntityUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
            )}

            {error && <div className="warning-box">{error}</div>}

            {lastBuild && (
              <>
                <div className="build-meta">
                  <div>文件数：{lastBuild.fileCount} · 大小：{(lastBuild.sizeBytes / 1024).toFixed(1)} KB</div>
                  <div>SHA-256：{lastBuild.sha256.slice(0, 24)}…</div>
                </div>
                {lastBuild.warnings.map((w, i) => (
                  <div className="warning-box" key={i}>
                    {w}
                  </div>
                ))}
              </>
            )}
          </div>
        </aside>
      </main>

      <div className="mobile-dock">
        <button className="btn" onClick={handleCopyShareLink}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? '已复制' : '分享预设'}
        </button>
        <button className="btn btn-primary" onClick={handleExport} disabled={exporting}>
          <Download size={15} />
          {exporting ? '打包中…' : '导出 .mcpack'}
        </button>
      </div>
    </div>
  )
}
