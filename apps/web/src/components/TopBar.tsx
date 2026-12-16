import { Check, Copy, Download, ShieldCheck } from 'lucide-react'

interface TopBarProps {
  enabledCount: number
  copied: boolean
  exporting: boolean
  onCopyShareLink: () => void
  onExport: () => void
}

export function TopBar({
  enabledCount,
  copied,
  exporting,
  onCopyShareLink,
  onExport,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand-mark" aria-hidden="true">
          MS
        </div>
        <span className="brand-title">MCBE Shader Studio</span>
        <span className="badge-verified">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>网易 3.10</span>
          <span className="badge-verified-long">OpenGL 真机已验证</span>
        </span>
      </div>

      <div className="topbar-right">
        <span className="active-count-chip" title="当前已启用的模块数量">
          <span className="status-dot" aria-hidden="true" />
          已启用 {enabledCount}/8 模块
        </span>
        <button type="button" className="btn" onClick={onCopyShareLink}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? '已复制链接' : '分享预设'}
        </button>
        <button type="button" className="btn btn-primary" onClick={onExport} disabled={exporting}>
          <Download size={14} aria-hidden="true" />
          {exporting ? '打包中…' : '导出 .mcpack'}
        </button>
      </div>
    </header>
  )
}
