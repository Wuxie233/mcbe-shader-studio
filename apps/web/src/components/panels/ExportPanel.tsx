import { Check, Copy, Download, Upload } from 'lucide-react'
import type { StudioPreset } from '@studio/schema'
import {
  getEnabledModuleKeys,
  MODULE_SHORT_LABELS,
  type BasePlayerEntity,
  type BuildSummary,
} from '../../types'
import { PanelHeader } from '../Controls'

interface ExportPanelProps {
  preset: StudioPreset
  basePlayerEntity: BasePlayerEntity | null
  exporting: boolean
  copied: boolean
  error: string | null
  lastBuild: BuildSummary | null
  onTargetChange: (target: StudioPreset['target']) => void
  onPackChange: (patch: Partial<StudioPreset['pack']>) => void
  onUploadBaseEntity: (file: File | undefined) => void
  onClearBaseEntity: () => void
  onCopyShareLink: () => void
  onExport: () => void
}

export function ExportPanel({
  preset,
  basePlayerEntity,
  exporting,
  copied,
  error,
  lastBuild,
  onTargetChange,
  onPackChange,
  onUploadBaseEntity,
  onClearBaseEntity,
  onCopyShareLink,
  onExport,
}: ExportPanelProps) {
  const enabledKeys = getEnabledModuleKeys(preset)
  const trailEnabled = Boolean(preset.modules.trail?.enabled)

  return (
    <div className="panel-stack">
      <PanelHeader
        title="打包与导出"
        subtitle="生成可直接导入 MCBE 的 .mcpack 资源包"
      />

      <div className="panel-card">
        <div className="field-row">
          <span>本次打包包含模块</span>
          <span className="field-value">{enabledKeys.length}/8</span>
        </div>
        <div className="preset-tags">
          {enabledKeys.length === 0 ? (
            <span className="panel-subtitle">尚未启用任何模块</span>
          ) : (
            enabledKeys.map(key => (
              <span key={key} className="preset-tag">
                {MODULE_SHORT_LABELS[key]}
              </span>
            ))
          )}
        </div>
      </div>

      <div className="panel-card">
        <div className="field">
          <div className="field-row">
            <span>目标客户端</span>
          </div>
          <select
            className="select-input"
            value={preset.target}
            onChange={e => onTargetChange(e.target.value as StudioPreset['target'])}
          >
            <option value="netease-3.10-gl">网易 MCBE 3.10 OpenGL（真机已验证）</option>
            <option value="intl-1.18.12-gl">国际版 MCBE 1.18.12 OpenGL（兼容导出）</option>
          </select>
        </div>

        <div className="field">
          <div className="field-row">
            <span>资源包名称</span>
          </div>
          <input
            className="text-input"
            value={preset.pack.name}
            onChange={e => onPackChange({ name: e.target.value })}
          />
        </div>

        <div className="field">
          <div className="field-row">
            <span>资源包简介</span>
          </div>
          <input
            className="text-input"
            value={preset.pack.description}
            onChange={e => onPackChange({ description: e.target.value })}
          />
        </div>

        {trailEnabled && (
          <div className="field">
            <div className="field-row">
              <span>网易动画无损合并（可选）</span>
              {basePlayerEntity && (
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={onClearBaseEntity}
                >
                  清除
                </button>
              )}
            </div>
            <label className="btn btn-full">
              <Upload size={14} aria-hidden="true" />
              <span>
                {basePlayerEntity
                  ? `已载入：${basePlayerEntity.name}`
                  : '导入本地 player.entity.json'}
              </span>
              <input
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={e => onUploadBaseEntity(e.target.files?.[0])}
              />
            </label>
          </div>
        )}
      </div>

      <div className="panel-card">
        <button
          type="button"
          className="btn btn-primary btn-full"
          onClick={onExport}
          disabled={exporting}
        >
          <Download size={15} aria-hidden="true" />
          {exporting ? '打包中…' : '导出 .mcpack 资源包'}
        </button>

        <button type="button" className="btn btn-full" onClick={onCopyShareLink}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? '已复制分享链接' : '复制当前预设分享链接'}
        </button>
      </div>

      {error && (
        <div className="warning-box" role="alert">
          {error}
        </div>
      )}

      {lastBuild && (
        <div className="panel-stack">
          <div className="build-meta">
            <div>
              文件数：{lastBuild.fileCount} · 体积：{(lastBuild.sizeBytes / 1024).toFixed(1)} KB
            </div>
            <div>SHA-256：{lastBuild.sha256.slice(0, 24)}…</div>
          </div>
          {lastBuild.warnings.map((w, i) => (
            <div className="warning-box" key={i}>
              {w}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
