import type { StudioModule } from '@studio/compiler/ir'
import {
  encodeRgbaPng,
  type CrosshairConfig,
  type GlintConfig,
  type LowFireConfig,
} from '@studio/schema'

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hsvRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1))
  const m = v - c
  let r = 0, g = 0, b = 0
  const k = Math.floor(((h % 1) + 1) % 1 * 6)
  if (k === 0) [r, g, b] = [c, x, 0]
  else if (k === 1) [r, g, b] = [x, c, 0]
  else if (k === 2) [r, g, b] = [0, c, x]
  else if (k === 3) [r, g, b] = [0, x, c]
  else if (k === 4) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

const fireThemes: Record<Exclude<LowFireConfig['theme'], 'custom'>, [[number, number, number], [number, number, number], [number, number, number]]> = {
  classic_orange: [[255, 245, 165], [255, 130, 20], [190, 35, 10]],
  soul_blue: [[220, 252, 255], [45, 205, 255], [16, 82, 200]],
  neon_cyan: [[235, 255, 255], [0, 245, 225], [18, 96, 175]],
  shadow_purple: [[250, 215, 255], [185, 72, 255], [75, 18, 145]],
  emerald_green: [[225, 255, 220], [52, 232, 128], [14, 118, 62]],
}

/** Generates a 16x512 (32-frame) animated low-fire flipbook strip. */
export function fireStripPng(config: LowFireConfig, layer: 0 | 1): Uint8Array {
  const frames = 32
  const w = 16
  const h = 16 * frames
  const rgba = new Uint8Array(w * h * 4)
  const [core, mid, outer] = config.theme === 'custom'
    ? (() => {
        const base = hexRgb(config.primaryColor)
        return [
          [Math.min(255, base[0] + 100), Math.min(255, base[1] + 100), Math.min(255, base[2] + 100)] as [number, number, number],
          base,
          [Math.round(base[0] * 0.45), Math.round(base[1] * 0.45), Math.round(base[2] * 0.45)] as [number, number, number],
        ]
      })()
    : fireThemes[config.theme]

  const maxRows = Math.max(3, Math.round((config.heightPercent / 100) * 16))
  const phaseShift = layer * 2.1

  for (let f = 0; f < frames; f++) {
    const t = (f / frames) * Math.PI * 2 + phaseShift
    for (let y = 0; y < 16; y++) {
      const fromBottom = 15 - y
      if (fromBottom >= maxRows) continue
      const normY = fromBottom / maxRows
      for (let x = 0; x < 16; x++) {
        const wave =
          0.5 +
          0.26 * Math.sin(x * 0.9 + t) +
          0.16 * Math.sin(x * 1.9 - t * 2 + layer) +
          0.08 * Math.cos((x + fromBottom) * 1.3 + t)
        const threshold = normY * 1.05
        if (wave < threshold) continue
        const heat = Math.max(0, Math.min(1, (wave - threshold) * 1.9 + (1 - normY) * 0.45))
        let r: number, g: number, b: number
        if (heat > 0.65) {
          const k = (heat - 0.65) / 0.35
          r = mid[0] + (core[0] - mid[0]) * k
          g = mid[1] + (core[1] - mid[1]) * k
          b = mid[2] + (core[2] - mid[2]) * k
        } else {
          const k = heat / 0.65
          r = outer[0] + (mid[0] - outer[0]) * k
          g = outer[1] + (mid[1] - outer[1]) * k
          b = outer[2] + (mid[2] - outer[2]) * k
        }
        const idx = ((f * 16 + y) * w + x) * 4
        rgba[idx] = Math.round(r)
        rgba[idx + 1] = Math.round(g)
        rgba[idx + 2] = Math.round(b)
        rgba[idx + 3] = Math.round(config.opacity * 255)
      }
    }
  }
  return encodeRgbaPng(w, h, rgba)
}

/** Generates a 128x128 seamless diagonal enchantment glint texture. */
export function glintPng(config: GlintConfig): Uint8Array {
  const size = 128
  const rgba = new Uint8Array(size * size * 4)
  if (config.palette === 'off' || config.intensity <= 0) {
    // Fully transparent / black disables glint cleanly
    return encodeRgbaPng(size, size, rgba)
  }
  const c1 = hexRgb(config.primaryColor)
  const c2 = hexRgb(config.secondaryColor)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      // Seamless periodic diagonal shimmer bands
      const d1 = Math.sin((u * 2 + v * 2) * Math.PI * 2)
      const d2 = Math.sin((u * 4 - v * 2) * Math.PI * 2) * 0.5
      const sparkle = Math.pow(Math.max(0, 0.52 + 0.36 * d1 + 0.22 * d2), 2.1)
      const strength = Math.min(1, sparkle * config.intensity * 1.15)
      let rgb: [number, number, number]
      if (config.palette === 'rainbow') {
        rgb = hsvRgb((u + v) % 1, 0.85, 1)
      } else if (config.palette === 'gradient') {
        const mixT = 0.5 + 0.5 * Math.sin((u + v) * Math.PI * 2)
        rgb = [
          Math.round(c1[0] + (c2[0] - c1[0]) * mixT),
          Math.round(c1[1] + (c2[1] - c1[1]) * mixT),
          Math.round(c1[2] + (c2[2] - c1[2]) * mixT),
        ]
      } else {
        rgb = c1
      }
      const idx = (y * size + x) * 4
      rgba[idx] = Math.round(rgb[0] * strength)
      rgba[idx + 1] = Math.round(rgb[1] * strength)
      rgba[idx + 2] = Math.round(rgb[2] * strength)
      rgba[idx + 3] = 255
    }
  }
  return encodeRgbaPng(size, size, rgba)
}

/** Generates a 16x16 crisp pixel-aligned HUD crosshair texture. */
export function crosshairPng(config: CrosshairConfig): Uint8Array {
  const size = 16
  const rgba = new Uint8Array(size * size * 4)
  const mask = new Uint8Array(size * size)
  const [cr, cg, cb] = hexRgb(config.color)
  const cx = 7.5
  const cy = 7.5
  const halfThick = config.thickness / 2

  const setMask = (x: number, y: number) => {
    if (x >= 0 && x < size && y >= 0 && y < size) mask[y * size + x] = 1
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx
      const dy = y + 0.5 - cy
      const adx = Math.abs(dx)
      const ady = Math.abs(dy)
      const dist = Math.hypot(dx, dy)

      if (config.style === 'cross' || config.style === 't_shape') {
        const onH = ady <= halfThick && adx >= config.gap && adx <= config.gap + config.length
        const onV = adx <= halfThick && ady >= config.gap && ady <= config.gap + config.length
        const allowTop = config.style !== 't_shape' || dy >= 0
        if (onH || (onV && allowTop)) setMask(x, y)
      } else if (config.style === 'dot') {
        if (dist <= Math.max(1, config.thickness * 0.9)) setMask(x, y)
      } else if (config.style === 'circle') {
        const radius = Math.max(2.5, Math.min(6.5, config.gap + config.length * 0.6))
        if (Math.abs(dist - radius) <= halfThick * 0.85) setMask(x, y)
      } else if (config.style === 'x_cross') {
        if (
          Math.abs(adx - ady) <= halfThick &&
          dist >= config.gap &&
          dist <= config.gap + config.length
        ) {
          setMask(x, y)
        }
      } else if (config.style === 'brackets') {
        const r = Math.max(3, Math.min(6, config.gap + 2))
        const onSide = Math.abs(adx - r) <= halfThick && ady <= config.length * 0.75
        const onCap = adx >= r - 1.5 && adx <= r + halfThick && Math.abs(ady - Math.floor(config.length * 0.75)) <= halfThick
        if (onSide || onCap) setMask(x, y)
      }

      if (config.centerDot && adx <= 0.75 && ady <= 0.75) {
        setMask(x, y)
      }
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      if (mask[y * size + x]) {
        rgba[idx] = cr
        rgba[idx + 1] = cg
        rgba[idx + 2] = cb
        rgba[idx + 3] = 255
      } else if (config.outline) {
        let neighbor = false
        for (let oy = -1; oy <= 1 && !neighbor; oy++) {
          for (let ox = -1; ox <= 1 && !neighbor; ox++) {
            const nx = x + ox
            const ny = y + oy
            if (nx >= 0 && nx < size && ny >= 0 && ny < size && mask[ny * size + nx]) {
              neighbor = true
            }
          }
        }
        if (neighbor) {
          rgba[idx] = 8
          rgba[idx + 1] = 12
          rgba[idx + 2] = 18
          rgba[idx + 3] = 210
        }
      }
    }
  }
  return encodeRgbaPng(size, size, rgba)
}

export const pvpTexturePaths = {
  fire0: 'textures/blocks/fire_0.png',
  fire1: 'textures/blocks/fire_1.png',
  glint: 'textures/misc/enchanted_item_glint.png',
  crosshair: 'textures/ui/cross_hair.png',
} as const

export const lowFireModule: StudioModule = {
  id: 'lowFire',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.lowFire
    if (!config?.enabled) return []
    return [
      { kind: 'texture', path: pvpTexturePaths.fire0, bytes: fireStripPng(config, 0) },
      { kind: 'texture', path: pvpTexturePaths.fire1, bytes: fireStripPng(config, 1) },
    ]
  },
}

export const glintModule: StudioModule = {
  id: 'glint',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.glint
    if (!config?.enabled) return []
    return [
      { kind: 'texture', path: pvpTexturePaths.glint, bytes: glintPng(config) },
    ]
  },
}

export const crosshairModule: StudioModule = {
  id: 'crosshair',
  version: '1.0.0',
  targets: ['netease-3.10-gl', 'intl-1.18.12-gl'],
  patches(preset) {
    const config = preset.modules.crosshair
    if (!config?.enabled) return []
    return [
      { kind: 'texture', path: pvpTexturePaths.crosshair, bytes: crosshairPng(config) },
    ]
  },
}
