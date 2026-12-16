import {
  Box,
  CloudSun,
  Crosshair,
  Download,
  Flame,
  Footprints,
  Layers,
  Sparkles,
  Wand2,
  Waves,
} from 'lucide-react'
import type { StudioPreset } from '@studio/schema'
import { isModuleEnabled, STUDIO_TABS, type StudioTab } from '../types'

interface ModuleRailProps {
  activeTab: StudioTab
  preset: StudioPreset
  onSelectTab: (tab: StudioTab) => void
}

function TabIcon({ id }: { id: StudioTab }) {
  const size = 16
  switch (id) {
    case 'presets':
      return <Wand2 size={size} aria-hidden="true" />
    case 'selection':
      return <Box size={size} aria-hidden="true" />
    case 'trail':
      return <Footprints size={size} aria-hidden="true" />
    case 'skybox':
      return <CloudSun size={size} aria-hidden="true" />
    case 'fishing':
      return <Waves size={size} aria-hidden="true" />
    case 'lowFire':
      return <Flame size={size} aria-hidden="true" />
    case 'glint':
      return <Sparkles size={size} aria-hidden="true" />
    case 'crosshair':
      return <Crosshair size={size} aria-hidden="true" />
    case 'chunkFade':
      return <Layers size={size} aria-hidden="true" />
    case 'export':
      return <Download size={size} aria-hidden="true" />
  }
}

export function ModuleRail({ activeTab, preset, onSelectTab }: ModuleRailProps) {
  return (
    <nav className="module-rail" role="tablist" aria-label="功能模块导航">
      {STUDIO_TABS.map((tab, idx) => {
        const enabled = tab.moduleKey ? isModuleEnabled(preset, tab.moduleKey) : false
        const isActive = activeTab === tab.id
        const showDividerAfter = idx === 0 || idx === STUDIO_TABS.length - 2
        return (
          <div key={tab.id} style={{ display: 'contents' }}>
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={tab.label}
              title={tab.label}
              className={`rail-tab ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(tab.id)}
            >
              <TabIcon id={tab.id} />
              <span>{tab.shortLabel}</span>
              {enabled && <span className="rail-tab-dot" aria-label="已启用" />}
            </button>
            {showDividerAfter && <div className="rail-divider" aria-hidden="true" />}
          </div>
        )
      })}
    </nav>
  )
}
