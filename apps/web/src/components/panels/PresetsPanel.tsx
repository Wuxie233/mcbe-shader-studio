import { builtInPresets, type StudioPreset } from '@studio/schema'
import { getEnabledModuleKeys, MODULE_SHORT_LABELS } from '../../types'
import { PanelHeader } from '../Controls'

const PRESET_ENTRIES = Object.entries(builtInPresets) as Array<
  [keyof typeof builtInPresets, StudioPreset]
>

interface PresetsPanelProps {
  activePresetKey: keyof typeof builtInPresets | null
  onSelectPreset: (preset: StudioPreset) => void
}

export function PresetsPanel({ activePresetKey, onSelectPreset }: PresetsPanelProps) {
  return (
    <div className="panel-stack">
      <PanelHeader
        title="快速预设"
        subtitle="一键套用实测配方，套用后可切换各模块继续微调"
      />

      <div className="preset-list">
        {PRESET_ENTRIES.map(([key, item]) => {
          const isActive = activePresetKey === key
          const enabledKeys = getEnabledModuleKeys(item)
          return (
            <button
              key={key}
              type="button"
              className={`preset-card ${isActive ? 'active' : ''}`}
              onClick={() => onSelectPreset(structuredClone(item))}
            >
              <div className="preset-card-top">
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
                  <span>{item.pack.name}</span>
                </span>
                {isActive && <span className="preset-active-pill">当前</span>}
              </div>

              <span className="preset-desc">{item.pack.description}</span>

              <div className="preset-tags">
                {enabledKeys.map(modKey => (
                  <span key={modKey} className="preset-tag">
                    {MODULE_SHORT_LABELS[modKey]}
                  </span>
                ))}
              </div>
            </button>
          )
        })}
      </div>

      <div className="footer-note">
        <span>GPL-3.0 开源免费</span>
        <span>支持网易 3.10 与国际版 1.18.12</span>
      </div>
    </div>
  )
}
