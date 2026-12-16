import { Upload } from 'lucide-react'
import type { WalkTrailConfig } from '@studio/schema'
import {
  DisabledModuleEmpty,
  PanelHeader,
  SegmentedControl,
  SliderField,
  ToggleLine,
} from '../Controls'

interface TrailPanelProps {
  config?: WalkTrailConfig
  onChange: (patch: Partial<WalkTrailConfig>) => void
  onUploadPng: (file: File | undefined) => void
}

export function TrailPanel({ config, onChange, onUploadPng }: TrailPanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="行走轨迹 Pro"
        subtitle="脚下生成随步距触发并自然淡出的矿物或自定义贴图足迹"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后可在 3D 预览中实时观看角色行走与停步淡出效果，内置 6 种矿物贴图并支持导入 PNG。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <>
          <div className="panel-card">
            <div className="field">
              <div className="field-row">
                <span>足迹贴图</span>
              </div>
              <select
                className="select-input"
                value={config.preset}
                onChange={e => {
                  const val = e.target.value as WalkTrailConfig['preset']
                  if (val === 'custom' && !config.customTextureDataUrl) return
                  onChange({ preset: val })
                }}
              >
                <option value="diamond_ore">钻石矿</option>
                <option value="emerald_ore">绿宝石矿</option>
                <option value="gold_ore">金矿</option>
                <option value="redstone_ore">红石矿</option>
                <option value="amethyst">紫水晶</option>
                <option value="netherite">下界合金</option>
                {config.customTextureDataUrl && <option value="custom">自定义 PNG 贴图</option>}
              </select>
            </div>

            <label className="btn btn-full">
              <Upload size={14} aria-hidden="true" />
              <span>上传自定义 PNG 足迹贴图</span>
              <input
                type="file"
                accept="image/png"
                style={{ display: 'none' }}
                onChange={e => onUploadPng(e.target.files?.[0])}
              />
            </label>

            <SegmentedControl
              ariaLabel="足迹样式"
              value={config.style}
              onChange={style => onChange({ style })}
              options={[
                { value: 'isometric_cube', label: '等距立体方块' },
                { value: 'flat_tile', label: '地面贴片' },
              ]}
            />
          </div>

          <div className="panel-card">
            <SliderField
              label="触发步距"
              valueText={`${config.stepDistance.toFixed(2)} 格`}
              min={0.3}
              max={2.0}
              step={0.05}
              value={config.stepDistance}
              onChange={stepDistance => onChange({ stepDistance })}
            />
            <SliderField
              label="残留时长"
              valueText={`${config.lifetimeSec.toFixed(2)} 秒`}
              min={0.3}
              max={3.0}
              step={0.1}
              value={config.lifetimeSec}
              onChange={lifetimeSec => onChange({ lifetimeSec })}
            />
            <SliderField
              label="方块尺寸"
              valueText={config.size.toFixed(2)}
              min={0.1}
              max={0.6}
              step={0.02}
              value={config.size}
              onChange={size => onChange({ size })}
            />
            <SliderField
              label="开始淡出时机"
              valueText={`${Math.round(config.fadeStart * 100)}%`}
              min={0.1}
              max={0.9}
              step={0.05}
              value={config.fadeStart}
              onChange={fadeStart => onChange({ fadeStart })}
            />
            <ToggleLine
              label="仅本地玩家触发（多人不显示他人）"
              checked={config.localPlayerOnly}
              onChange={localPlayerOnly => onChange({ localPlayerOnly })}
            />
          </div>
        </>
      )}
    </div>
  )
}
