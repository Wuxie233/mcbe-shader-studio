import type { GlintConfig } from '@studio/schema'
import { ColorField, DisabledModuleEmpty, PanelHeader, SliderField } from '../Controls'

interface GlintPanelProps {
  config?: GlintConfig
  onChange: (patch: Partial<GlintConfig>) => void
}

export function GlintPanel({ config, onChange }: GlintPanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="附魔流光 Pro"
        subtitle="自定义装备与武器附魔光效，或一键纯净去附魔光"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后可替换原版紫色附魔光，支持双色渐变、纯色、七彩虹光以及无光效模式。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <div className="panel-card">
          <div className="field">
            <div className="field-row">
              <span>流光样式</span>
            </div>
            <select
              className="select-input"
              value={config.palette}
              onChange={e => onChange({ palette: e.target.value as GlintConfig['palette'] })}
            >
              <option value="gradient">双色渐变</option>
              <option value="solid">纯色流光</option>
              <option value="rainbow">七彩虹光</option>
              <option value="off">纯净去附魔光（无光效）</option>
            </select>
          </div>

          {config.palette !== 'rainbow' && config.palette !== 'off' && (
            <div className="color-row">
              <ColorField
                value={config.primaryColor}
                onChange={primaryColor => onChange({ primaryColor })}
              />
              {config.palette === 'gradient' && (
                <ColorField
                  value={config.secondaryColor}
                  onChange={secondaryColor => onChange({ secondaryColor })}
                />
              )}
            </div>
          )}

          {config.palette !== 'off' && (
            <SliderField
              label="流光亮度"
              valueText={`${Math.round(config.intensity * 100)}%`}
              min={0.1}
              max={1}
              step={0.05}
              value={config.intensity}
              onChange={intensity => onChange({ intensity })}
            />
          )}
        </div>
      )}
    </div>
  )
}
