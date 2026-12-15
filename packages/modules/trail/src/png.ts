import type { WalkTrailConfig } from '../../../schema/src/index'
import { decodePngDataUrl, encodeRgbaPng } from '../../../schema/src/png'

export { pngDimensions } from '../../../schema/src/png'

// Stone, shadow, crystal, glint. Original colours and pixel clusters.
const minerals = {
  diamond_ore: [0x777e8b, 0x197e94, 0x38eced, 0xcfffff],
  emerald_ore: [0x76817e, 0x136141, 0x25e972, 0xbaffb3],
  gold_ore: [0x867b78, 0xa55b23, 0xffb623, 0xfff6ab],
  redstone_ore: [0x766f78, 0x81183b, 0xff313c, 0xffaba1],
  amethyst: [0x7547ad, 0x432679, 0xc191ff, 0xffd9ff],
  netherite: [0x473e46, 0x292631, 0x99777a, 0xe4c6bb],
}

const clusters = [[2, 3], [7, 1], [12, 4], [6, 7], [2, 11], [12, 10], [8, 13]]

function texel(u: number, v: number, face: number, colors: number[]) {
  for (const [x, y] of clusters) {
    const dx = u - x, dy = v - y
    if (dx * dx + dy * dy <= 2 || (dx === 2 && dy === 0)) {
      return colors[dx + dy < -1 ? 3 : dx + dy < 1 ? 2 : 1]
    }
  }
  // Coarse, repeatable stone grain. Rotate the noise between adjacent faces.
  const hash = Math.imul((u >> 1) + (v >> 1) * 17 + face * 113, 0x68bc21eb) >>> 30
  return colors[0] + (hash - 1) * 0x0a0a0a
}

export function trailTexture(config: WalkTrailConfig): Uint8Array {
  if (config.preset === 'custom') return decodePngDataUrl(config.customTextureDataUrl)
  const colors = minerals[config.preset]
  const cube = config.style === 'isometric_cube'
  const size = cube ? 32 : 16
  const rgba = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Inverse 2:1 isometric projection at pixel centres, with no interpolation.
      const dx = x + 0.5 - 16
      const dy = y + 0.5
      const ridge = 16 - Math.abs(dx) / 2
      if (cube && (dy < 16 - ridge || dy >= ridge + 16)) continue
      const top = cube && dy < ridge
      const u = top ? Math.floor(dy + dx / 2) : x % 16
      const v = top ? Math.floor(dy - dx / 2) : cube ? Math.floor(dy - ridge) : y
      const face = !cube || top ? 0 : dx < 0 ? 1 : 2
      const rgb = texel(u, v, face, colors)
      const light = [1, 0.82, 0.63][face] * (u === 0 || v === 0 ? 1.12 : u === 15 || v === 15 ? 0.75 : 1)
      const offset = (y * size + x) * 4
      for (let c = 0; c < 3; c++) {
        rgba[offset + c] = Math.min(255, Math.round(((rgb >>> (16 - c * 8)) & 255) * light))
      }
      rgba[offset + 3] = 255
    }
  }
  return encodeRgbaPng(size, size, rgba)
}
