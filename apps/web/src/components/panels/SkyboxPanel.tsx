import { Upload } from 'lucide-react'
import type { SkyboxConfig } from '@studio/schema'
import {
  ColorField,
  DisabledModuleEmpty,
  PanelHeader,
  SliderField,
  ToggleLine,
} from '../Controls'

interface SkyboxPanelProps {
  config?: SkyboxConfig
  onChange: (patch: Partial<SkyboxConfig>) => void
  onUploadFaces: (files: FileList | null) => void
}

export function SkyboxPanel({ config, onChange, onUploadFaces }: SkyboxPanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="天空盒 Pro"
        subtitle="内置 4 套昼夜天空主题，或导入 6 面自定义正方形贴图"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后可在 3D 舞台中直接旋转预览天空全景，并支持日间/夜间双天空平滑过渡。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <>
          <div className="panel-card">
            <div className="field">
              <div className="field-row">
                <span>天空主题</span>
              </div>
              <select
                className="select-input"
                value={config.preset}
                onChange={e => {
                  const val = e.target.value as SkyboxConfig['preset']
                  if (val === 'custom' && !config.customFaces) return
                  onChange({ preset: val })
                }}
              >
                <option value="clear_day_starry_night">晴空日景 / 星空夜景</option>
                <option value="sunset_nebula">晚霞落日 / 紫红星云</option>
                <option value="cyber_aurora">赛博极光</option>
                <option value="pastel_clouds">粉彩云海</option>
                {config.customFaces && <option value="custom">自定义 6 面 PNG</option>}
              </select>
            </div>

            <label className="btn btn-full">
              <Upload size={14} aria-hidden="true" />
              <span>导入自定义 6 面正方形 PNG</span>
              <input
                type="file"
                accept="image/png"
                multiple
                style={{ display: 'none' }}
                onChange={e => onUploadFaces(e.target.files)}
              />
            </label>

            <ToggleLine
              label="昼夜双天空（随游戏时间自动过渡）"
              checked={config.dualSky}
              onChange={dualSky => onChange({ dualSky })}
            />
          </div>

          <div className="panel-card">
            <SliderField
              label="天空旋转速度"
              valueText={`${config.rotationSpeed.toFixed(2)} rad/s`}
              min={-1.5}
              max={1.5}
              step={0.05}
              value={config.rotationSpeed}
              onChange={rotationSpeed => onChange({ rotationSpeed })}
            />
            <SliderField
              label="地平线融合度"
              valueText={`${Math.round(config.horizonBlend * 100)}%`}
              min={0}
              max={1}
              step={0.05}
              value={config.horizonBlend}
              onChange={horizonBlend => onChange({ horizonBlend })}
            />
            <ColorField
              label="整体色调"
              value={config.tintColor}
              onChange={tintColor => onChange({ tintColor })}
            />
          </div>
        </>
      )}
    </div>
  )
}
