import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Pause, Play, ShieldCheck, SplitSquareHorizontal } from 'lucide-react'
import { compilePack } from '@studio/compiler'
import {
  builtInPresets,
  decodePreset,
  encodePreset,
  type BlockSelectionConfig,
  type StudioPreset,
} from '@studio/schema'
import { PreviewCanvas, type TestBlockKind } from './PreviewCanvas'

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
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [lastBuild, setLastBuild] = useState<{
    sha256: string
    fileCount: number
    sizeBytes: number
    warnings: string[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const selection = preset.modules.selection

  // Sync preset to URL hash for instant sharing
  useEffect(() => {
    try {
      const hash = encodePreset(preset)
      if (window.location.hash !== hash) {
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
      const result = await compilePack(preset)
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
            blockKind={blockKind}
            crackStage={crackStage}
            paused={paused}
            splitEnabled={splitEnabled}
            splitRatio={splitRatio}
          />

          <div className="viewport-hud-bottom">
            <span>拖拽旋转视角 · 滚轮缩放 · 与导出包共享同一份 GLSL 着色算法</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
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
          <div className="section">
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

          <div className="section">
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
          </div>

          <div className="section">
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
    </div>
  )
}
