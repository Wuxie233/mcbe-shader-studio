import type { BlockSelectionConfig } from '@studio/schema'
import {
  ColorField,
  DisabledModuleEmpty,
  PanelHeader,
  SegmentedControl,
  SliderField,
  ToggleLine,
} from '../Controls'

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

interface SelectionPanelProps {
  config: BlockSelectionConfig
  onChange: (patch: Partial<BlockSelectionConfig>) => void
}

export function SelectionPanel({ config, onChange }: SelectionPanelProps) {
  return (
    <div className="panel-stack">
      <PanelHeader
        title="方块选框 Pro"
        subtitle="自定义方块瞄准描边、半透明覆盖与像素图案"
        enabled={config.enabled}
        onToggle={enabled => onChange({ enabled })}
      />

      {!config.enabled ? (
        <DisabledModuleEmpty
          description="关闭后将保持游戏原版方块高亮效果。开启后可自定义描边粗细、渐变流光、树叶轮廓识别与 8×8 像素图案。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <>
          <div className="panel-card">
            <SegmentedControl
              ariaLabel="显示模式"
              value={config.mode}
              onChange={mode => onChange({ mode })}
              options={[
                { value: 'border', label: '仅描边' },
                { value: 'both', label: '描边 + 覆盖' },
                { value: 'cover', label: '仅覆盖' },
              ]}
            />

            <div className="field">
              <div className="field-row">
                <span>色彩模式</span>
              </div>
              <select
                className="select-input"
                value={config.palette}
                onChange={e =>
                  onChange({ palette: e.target.value as BlockSelectionConfig['palette'] })
                }
              >
                <option value="solid">纯色</option>
                <option value="gradient">空间渐变</option>
                <option value="rainbow">彩虹流光</option>
                <option value="breathe">呼吸脉冲</option>
                <option value="flow">双色流动</option>
              </select>
            </div>

            {config.palette !== 'rainbow' && (
              <div className="color-row">
                <ColorField
                  value={config.primaryColor}
                  onChange={primaryColor => onChange({ primaryColor })}
                />
                {config.palette !== 'solid' && (
                  <ColorField
                    value={config.secondaryColor}
                    onChange={secondaryColor => onChange({ secondaryColor })}
                  />
                )}
              </div>
            )}

            {(config.palette === 'rainbow' ||
              config.palette === 'breathe' ||
              config.palette === 'flow') && (
              <SliderField
                label="动画速度"
                valueText={`${config.speed.toFixed(2)}x`}
                min={0.1}
                max={4}
                step={0.05}
                value={config.speed}
                onChange={speed => onChange({ speed })}
              />
            )}
          </div>

          {config.mode !== 'cover' && (
            <div className="panel-card">
              <SliderField
                label="描边粗细"
                valueText={`${config.borderWidthPx.toFixed(1)} px`}
                min={1}
                max={16}
                step={0.5}
                value={config.borderWidthPx}
                onChange={borderWidthPx => onChange({ borderWidthPx })}
              />
              <SliderField
                label="边缘羽化"
                valueText={`${Math.round(config.borderSoftness * 100)}%`}
                min={0}
                max={1}
                step={0.05}
                value={config.borderSoftness}
                onChange={borderSoftness => onChange({ borderSoftness })}
              />
              <SliderField
                label="描边不透明度"
                valueText={`${Math.round(config.borderOpacity * 100)}%`}
                min={0.05}
                max={1}
                step={0.05}
                value={config.borderOpacity}
                onChange={borderOpacity => onChange({ borderOpacity })}
              />
            </div>
          )}

          {config.mode !== 'border' && (
            <div className="panel-card">
              <SliderField
                label="覆盖填充不透明度"
                valueText={`${Math.round(config.coverOpacity * 100)}%`}
                min={0}
                max={0.85}
                step={0.02}
                value={config.coverOpacity}
                onChange={coverOpacity => onChange({ coverOpacity })}
              />

              <div className="field">
                <div className="field-row">
                  <span>覆盖混合方式（保留原版裂纹）</span>
                </div>
                <SegmentedControl
                  ariaLabel="覆盖混合方式"
                  value={config.coverBlend}
                  onChange={coverBlend => onChange({ coverBlend })}
                  options={[
                    { value: 'alpha', label: '柔和混合' },
                    { value: 'additive', label: '发光叠加' },
                    { value: 'multiply', label: '正片叠底' },
                  ]}
                />
              </div>
            </div>
          )}

          <div className="panel-card">
            <ToggleLine
              label="花草与轮廓模式同步着色"
              checked={config.outlineBoxTint}
              onChange={outlineBoxTint => onChange({ outlineBoxTint })}
            />
            <ToggleLine
              label="树叶与异形方块透明轮廓检测"
              checked={config.irregularAlphaEdge}
              onChange={irregularAlphaEdge => onChange({ irregularAlphaEdge })}
            />

            <div className="field">
              <div className="field-row">
                <span>覆盖图案</span>
              </div>
              <select
                className="select-input"
                value={config.overlayPattern ?? 'none'}
                onChange={e => {
                  const next = e.target.value as NonNullable<BlockSelectionConfig['overlayPattern']>
                  onChange({
                    overlayPattern: next === 'none' ? undefined : next,
                    customPixelArt:
                      next === 'custom_pixel'
                        ? (config.customPixelArt ?? DEFAULT_PIXEL_ART)
                        : config.customPixelArt,
                  })
                }}
              >
                <option value="none">纯色或渐变填充</option>
                <option value="grid">网格</option>
                <option value="checker">棋盘格</option>
                <option value="corner_brackets">四角框</option>
                <option value="custom_pixel">自定义 8×8 像素画</option>
              </select>
            </div>

            {config.overlayPattern === 'custom_pixel' && config.customPixelArt && (
              <div className="pixel-grid-wrap">
                <div className="field-row">
                  <span>点击方格切换色块或透明</span>
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => onChange({ customPixelArt: DEFAULT_PIXEL_ART })}
                  >
                    重置图案
                  </button>
                </div>
                <div className="pixel-grid" role="grid" aria-label="8×8 像素画编辑器">
                  {[...config.customPixelArt.pixels].map((ch, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="pixel-cell"
                      onClick={() => {
                        const art = config.customPixelArt!
                        const nextCh = ch === '.' ? '0' : ch === '0' ? '1' : '.'
                        const chars = [...art.pixels]
                        chars[idx] = nextCh
                        onChange({ customPixelArt: { ...art, pixels: chars.join('') } })
                      }}
                      style={{
                        background:
                          ch === '.'
                            ? 'transparent'
                            : (config.customPixelArt!.palette[parseInt(ch, 16)] ?? '#00FFEC'),
                      }}
                      title={`像素 (${idx % 8}, ${Math.floor(idx / 8)})`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
