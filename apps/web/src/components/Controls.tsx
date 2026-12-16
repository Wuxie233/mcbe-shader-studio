import type { ReactNode } from 'react'

interface ToggleSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  ariaLabel?: string
}

export function ToggleSwitch({ checked, onChange, label, ariaLabel }: ToggleSwitchProps) {
  return (
    <label className="switch-control">
      {label && <span className="switch-label">{label}</span>}
      <input
        type="checkbox"
        className="switch-native"
        checked={checked}
        aria-label={ariaLabel ?? label}
        onChange={e => onChange(e.target.checked)}
      />
      <span className={`switch-track ${checked ? 'checked' : ''}`} aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </label>
  )
}

interface ToggleLineProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export function ToggleLine({ label, checked, onChange }: ToggleLineProps) {
  return (
    <div className="toggle-line">
      <span>{label}</span>
      <ToggleSwitch checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  )
}

interface PanelHeaderProps {
  title: string
  subtitle?: string
  enabled?: boolean
  onToggle?: (enabled: boolean) => void
  right?: ReactNode
}

export function PanelHeader({ title, subtitle, enabled, onToggle, right }: PanelHeaderProps) {
  return (
    <div className="panel-header">
      <div className="panel-heading">
        <h2 className="panel-title">{title}</h2>
        {subtitle && <p className="panel-subtitle">{subtitle}</p>}
      </div>
      {onToggle !== undefined && enabled !== undefined ? (
        <ToggleSwitch
          checked={enabled}
          onChange={onToggle}
          label={enabled ? '已启用' : '未启用'}
          ariaLabel={`切换${title}`}
        />
      ) : (
        right
      )}
    </div>
  )
}

interface SliderFieldProps {
  label: string
  valueText: string
  min: number
  max: number
  step: number
  value: number
  onChange: (value: number) => void
}

export function SliderField({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
}: SliderFieldProps) {
  return (
    <label className="field">
      <div className="field-row">
        <span>{label}</span>
        <span className="field-value">{valueText}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(Number(e.target.value))}
      />
    </label>
  )
}

interface ColorFieldProps {
  value: string
  onChange: (hex: string) => void
  label?: string
}

export function ColorField({ value, onChange, label }: ColorFieldProps) {
  return (
    <label className="color-input">
      <input
        type="color"
        value={value}
        onChange={e => onChange(e.target.value.toUpperCase())}
      />
      <span className="color-input-text">{label ? `${label} ${value}` : value}</span>
    </label>
  )
}

interface SegmentedOption<T extends string> {
  value: T
  label: string
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel?: string
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div className="segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map(opt => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={value === opt.value ? 'active' : ''}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

interface DisabledModuleEmptyProps {
  description: string
  onEnable: () => void
}

export function DisabledModuleEmpty({ description, onEnable }: DisabledModuleEmptyProps) {
  return (
    <div className="disabled-empty">
      <p>{description}</p>
      <button type="button" className="btn" onClick={onEnable}>
        启用此模块
      </button>
    </div>
  )
}
