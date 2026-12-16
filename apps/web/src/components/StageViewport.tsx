import { Footprints, Pause, Play, RotateCcw, SplitSquareHorizontal } from 'lucide-react'
import type { StudioPreset } from '@studio/schema'
import { PreviewCanvas, type TestBlockKind } from '../PreviewCanvas'

interface StageViewportProps {
  preset: StudioPreset
  blockKind: TestBlockKind
  crackStage: number
  paused: boolean
  walking: boolean
  daylight: number
  splitEnabled: boolean
  splitRatio: number
  resetCameraTrigger: number
  onBlockKindChange: (kind: TestBlockKind) => void
  onCrackStageChange: (stage: number) => void
  onTogglePaused: () => void
  onToggleWalking: () => void
  onDaylightChange: (val: number) => void
  onToggleSplit: () => void
  onSplitRatioChange: (ratio: number) => void
  onResetCamera: () => void
}

const TEST_BLOCKS: readonly [TestBlockKind, string][] = [
  ['grass', '草方块'],
  ['stone', '石头'],
  ['leaves', '树叶'],
  ['slab', '半砖'],
]

export function StageViewport({
  preset,
  blockKind,
  crackStage,
  paused,
  walking,
  daylight,
  splitEnabled,
  splitRatio,
  resetCameraTrigger,
  onBlockKindChange,
  onCrackStageChange,
  onTogglePaused,
  onToggleWalking,
  onDaylightChange,
  onToggleSplit,
  onSplitRatioChange,
  onResetCamera,
}: StageViewportProps) {
  const { selection, trail, skybox, fishing, chunkFade, lowFire, glint, crosshair } = preset.modules

  return (
    <section className="viewport-pane" aria-label="实时 3D 预览舞台">
      <div className="viewport-hud-top">
        <div className="pill-group" role="tablist" aria-label="测试方块">
          {TEST_BLOCKS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={blockKind === id}
              className={`pill ${blockKind === id ? 'active' : ''}`}
              onClick={() => onBlockKindChange(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pill-group" role="toolbar" aria-label="预览控制">
          {trail?.enabled && (
            <button
              type="button"
              className={`pill ${walking ? 'active' : ''}`}
              onClick={onToggleWalking}
              title="切换行走或停步，查看轨迹自然淡出"
            >
              <Footprints size={13} aria-hidden="true" />
              <span>{walking ? '行走中' : '已停步'}</span>
            </button>
          )}
          <button
            type="button"
            className={`pill ${splitEnabled ? 'active' : ''}`}
            onClick={onToggleSplit}
            title="开启原版与自定义效果分屏对比"
          >
            <SplitSquareHorizontal size={13} aria-hidden="true" />
            <span>对比</span>
          </button>
          <button
            type="button"
            className="pill pill-icon-only"
            onClick={onTogglePaused}
            title={paused ? '继续动画' : '暂停动画'}
            aria-label={paused ? '继续动画' : '暂停动画'}
          >
            {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="pill pill-icon-only"
            onClick={onResetCamera}
            title="重置视角"
            aria-label="重置视角"
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <PreviewCanvas
        config={selection}
        trail={trail}
        skybox={skybox}
        fishing={fishing}
        chunkFade={chunkFade}
        lowFire={lowFire}
        glint={glint}
        crosshair={crosshair}
        daylight={daylight}
        walking={walking}
        blockKind={blockKind}
        crackStage={crackStage}
        paused={paused}
        splitEnabled={splitEnabled}
        splitRatio={splitRatio}
        resetCameraTrigger={resetCameraTrigger}
      />

      <div className="viewport-hud-bottom">
        <span className="viewport-hint">拖拽旋转视角 · 滚轮缩放 · 网页预览即真机效果</span>
        <div className="hud-controls">
          {skybox?.enabled && skybox.dualSky && (
            <label className="hud-slider">
              <span>昼夜 ({daylight >= 0.5 ? '日间' : '夜间'})</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={daylight}
                onChange={e => onDaylightChange(Number(e.target.value))}
              />
            </label>
          )}
          {splitEnabled && (
            <label className="hud-slider">
              <span>分屏</span>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.01}
                value={splitRatio}
                onChange={e => onSplitRatioChange(Number(e.target.value))}
              />
            </label>
          )}
          <label className="hud-slider">
            <span>挖掘裂纹 ({crackStage}/9)</span>
            <input
              type="range"
              min={0}
              max={9}
              step={1}
              value={crackStage}
              onChange={e => onCrackStageChange(Number(e.target.value))}
            />
          </label>
        </div>
      </div>
    </section>
  )
}
