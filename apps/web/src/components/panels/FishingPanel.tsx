import type { FishingLineConfig } from '@studio/schema'
import { ColorField, DisabledModuleEmpty, PanelHeader, SliderField } from '../Controls'

interface FishingPanelProps {
  config?: FishingLineConfig
  onChange: (patch: Partial<FishingLineConfig>) => void
}

export function FishingPanel({ config, onChange }: FishingPanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="流光鱼线 Pro"
        subtitle="自定义鱼竿抛线配色、抛物线垂度与透明度"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后将在 3D 预览中显示鱼竿与抛物线鱼线，支持纯色、双色渐变、彩虹与呼吸流光。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <div className="panel-card">
          <div className="field">
            <div className="field-row">
              <span>鱼线配色</span>
            </div>
            <select
              className="select-input"
              value={config.palette}
              onChange={e =>
                onChange({ palette: e.target.value as FishingLineConfig['palette'] })
              }
            >
              <option value="solid">纯色</option>
              <option value="gradient">双色渐变</option>
              <option value="rainbow">流动彩虹</option>
              <option value="breathe">脉冲呼吸</option>
              <option value="flow">双色流光</option>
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

          <SliderField
            label="抛物线下垂幅度"
            valueText={config.sagAmount.toFixed(2)}
            min={0}
            max={1.5}
            step={0.05}
            value={config.sagAmount}
            onChange={sagAmount => onChange({ sagAmount })}
          />
          <SliderField
            label="流光速度"
            valueText={`${config.speed.toFixed(1)}x`}
            min={0}
            max={4}
            step={0.1}
            value={config.speed}
            onChange={speed => onChange({ speed })}
          />
          <SliderField
            label="透明度"
            valueText={`${Math.round(config.opacity * 100)}%`}
            min={0.1}
            max={1}
            step={0.05}
            value={config.opacity}
            onChange={opacity => onChange({ opacity })}
          />
        </div>
      )}
    </div>
  )
}
