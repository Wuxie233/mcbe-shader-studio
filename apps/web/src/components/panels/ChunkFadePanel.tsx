import type { ChunkFadeConfig } from '@studio/schema'
import {
  ColorField,
  DisabledModuleEmpty,
  PanelHeader,
  SegmentedControl,
  SliderField,
} from '../Controls'

interface ChunkFadePanelProps {
  config?: ChunkFadeConfig
  onChange: (patch: Partial<ChunkFadeConfig>) => void
}

export function ChunkFadePanel({ config, onChange }: ChunkFadePanelProps) {
  const enabled = Boolean(config?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="区块加载动画（实验）"
        subtitle="新区块进入视野时的浮现、雾化淡入或高光染色过渡"
        enabled={enabled}
        onToggle={next => onChange({ enabled: next })}
      />

      {!enabled || !config ? (
        <DisabledModuleEmpty
          description="默认关闭。开启后可为远方新加载的区块添加上升浮现、雾化淡入或高光染色动画。"
          onEnable={() => onChange({ enabled: true })}
        />
      ) : (
        <div className="panel-card">
          <SegmentedControl
            ariaLabel="区块加载模式"
            value={config.mode}
            onChange={mode => onChange({ mode })}
            options={[
              { value: 'rise', label: '上升浮现' },
              { value: 'fade', label: '雾化淡入' },
              { value: 'tint', label: '高光染色' },
            ]}
          />

          {config.mode === 'rise' && (
            <SliderField
              label="初始下沉高度"
              valueText={`${config.height} 格`}
              min={1}
              max={32}
              step={1}
              value={config.height}
              onChange={height => onChange({ height })}
            />
          )}

          {config.mode === 'tint' && (
            <ColorField
              label="加载高光色"
              value={config.tintColor}
              onChange={tintColor => onChange({ tintColor })}
            />
          )}
        </div>
      )}
    </div>
  )
}
