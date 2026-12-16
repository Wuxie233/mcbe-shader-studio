import type { LowFireConfig } from '@studio/schema'
import { ColorField, DisabledModuleEmpty, PanelHeader, SliderField } from '../Controls'

interface LowFirePanelProps {
  config?: LowFireConfig
  onChange: (patch: Partial<LowFireConfig>) => void
}

export function LowFirePanel({ config, onChange }: LowFirePanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="低火与彩火 PvP"
        subtitle="降低着火时屏幕底部火焰遮挡，支持 6 种火色主题"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="开启后可在 3D 舞台底部实时预览低火高度与火焰配色，减少 PvP 对战时的视野遮挡。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <div className="panel-card">
          <div className="field">
            <div className="field-row">
              <span>火焰色系</span>
            </div>
            <select
              className="select-input"
              value={config.theme}
              onChange={e => onChange({ theme: e.target.value as LowFireConfig['theme'] })}
            >
              <option value="classic_orange">经典低火橙</option>
              <option value="soul_blue">灵魂蓝火</option>
              <option value="neon_cyan">赛博霓虹青</option>
              <option value="shadow_purple">暗影紫火</option>
              <option value="emerald_green">翡翠绿火</option>
              <option value="custom">自定义单色</option>
            </select>
          </div>

          {config.theme === 'custom' && (
            <ColorField
              label="自定义火色"
              value={config.primaryColor}
              onChange={primaryColor => onChange({ primaryColor })}
            />
          )}

          <SliderField
            label="火焰高度（越低越不挡视野）"
            valueText={`${config.heightPercent}%`}
            min={20}
            max={100}
            step={2}
            value={config.heightPercent}
            onChange={heightPercent => onChange({ heightPercent })}
          />
          <SliderField
            label="透明度"
            valueText={`${Math.round(config.opacity * 100)}%`}
            min={0.3}
            max={1}
            step={0.04}
            value={config.opacity}
            onChange={opacity => onChange({ opacity })}
          />
        </div>
      )}
    </div>
  )
}
