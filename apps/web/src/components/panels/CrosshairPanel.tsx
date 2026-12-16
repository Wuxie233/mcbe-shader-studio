import { useMemo } from 'react'
import { crosshairPng } from '@studio/pvp-textures'
import type { CrosshairConfig } from '@studio/schema'
import {
  ColorField,
  DisabledModuleEmpty,
  PanelHeader,
  SliderField,
  ToggleLine,
} from '../Controls'

function bytesToDataUrl(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return 'data:image/png;base64,' + btoa(bin)
}

interface CrosshairPanelProps {
  config?: CrosshairConfig
  onChange: (patch: Partial<CrosshairConfig>) => void
}

export function CrosshairPanel({ config, onChange }: CrosshairPanelProps) {
  const enabled = Boolean(config?.enabled)
  const previewUrl = useMemo(
    () => (enabled && config ? bytesToDataUrl(crosshairPng(config)) : null),
    [enabled, config],
  )

  return (
    <div className="panel-stack">
      <PanelHeader
        title="自定义准星 Pro"
        subtitle="6 种 PvP 准星形状，支持颜色、臂长、中心距与高对比描边"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后将同步在 3D 舞台正中显示自定义准星，方便结合方块选框预览实际瞄准手感。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <>
          {previewUrl && (
            <div className="crosshair-preview-box">
              <div className="panel-heading">
                <span style={{ fontSize: 13, fontWeight: 500 }}>像素放大预览</span>
                <span className="panel-subtitle">中心已同步叠加至 3D 舞台</span>
              </div>
              <div className="crosshair-preview-stage">
                <img src={previewUrl} alt="自定义准星预览" />
              </div>
            </div>
          )}

          <div className="panel-card">
            <div className="field">
              <div className="field-row">
                <span>准星形状</span>
              </div>
              <select
                className="select-input"
                value={config.style}
                onChange={e => onChange({ style: e.target.value as CrosshairConfig['style'] })}
              >
                <option value="cross">经典十字</option>
                <option value="dot">极简中心点</option>
                <option value="circle">空心圆环</option>
                <option value="t_shape">T 型瞄准</option>
                <option value="x_cross">斜十字</option>
                <option value="brackets">左右括弧</option>
              </select>
            </div>

            <ColorField
              label="准星颜色"
              value={config.color}
              onChange={color => onChange({ color })}
            />

            <SliderField
              label="臂长"
              valueText={`${config.length} px`}
              min={2}
              max={7}
              step={1}
              value={config.length}
              onChange={length => onChange({ length })}
            />
            <SliderField
              label="中心间距"
              valueText={`${config.gap} px`}
              min={0}
              max={4}
              step={1}
              value={config.gap}
              onChange={gap => onChange({ gap })}
            />

            <ToggleLine
              label="显示中心点"
              checked={config.centerDot}
              onChange={centerDot => onChange({ centerDot })}
            />
            <ToggleLine
              label="黑色高对比描边"
              checked={config.outline}
              onChange={outline => onChange({ outline })}
            />
          </div>
        </>
      )}
    </div>
  )
}
