import { Check, Copy, Download } from 'lucide-react'

interface MobileDockProps {
  copied: boolean
  exporting: boolean
  onCopyShareLink: () => void
  onExport: () => void
}

export function MobileDock({ copied, exporting, onCopyShareLink, onExport }: MobileDockProps) {
  return (
    <div className="mobile-dock" role="region" aria-label="快捷导出操作">
      <button type="button" className="btn" onClick={onCopyShareLink}>
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        {copied ? '已复制' : '分享预设'}
      </button>
      <button type="button" className="btn btn-primary" onClick={onExport} disabled={exporting}>
        <Download size={15} aria-hidden="true" />
        {exporting ? '打包中…' : '导出 .mcpack'}
      </button>
    </div>
  )
}
