import * as THREE from 'three'

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) * 1274126177
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function makePixelTexture(
  size: number,
  paint: (x: number, y: number) => [number, number, number, number],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = paint(x, y)
      const i = (y * size + x) * 4
      img.data[i] = r
      img.data[i + 1] = g
      img.data[i + 2] = b
      img.data[i + 3] = a
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export function createGrassTopTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const n = hash2d(x, y, 11)
    const shade = 0.78 + n * 0.3
    return [Math.round(88 * shade), Math.round(145 * shade), Math.round(62 * shade), 255]
  })
}

export function createGrassSideTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const lip = 3 + Math.floor(hash2d(x, 0, 23) * 3)
    const n = hash2d(x, y, 19)
    if (y < lip) {
      const shade = 0.8 + n * 0.25
      return [Math.round(86 * shade), Math.round(140 * shade), Math.round(60 * shade), 255]
    }
    const shade = 0.72 + n * 0.32
    return [Math.round(126 * shade), Math.round(92 * shade), Math.round(64 * shade), 255]
  })
}

export function createDirtTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const n = hash2d(x, y, 31)
    const shade = 0.72 + n * 0.34
    return [Math.round(126 * shade), Math.round(92 * shade), Math.round(64 * shade), 255]
  })
}

export function createStoneTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const n = hash2d(x, y, 47) * 0.7 + hash2d(Math.floor(x / 2), y, 53) * 0.3
    const v = Math.round(108 + n * 48)
    return [v, v, v + 3, 255]
  })
}

export function createOakLeavesTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const hole = hash2d(x, y, 71)
    const border = x === 0 || x === 15 || y === 0 || y === 15
    if (!border && hole < 0.28) return [0, 0, 0, 0]
    if (border && hole < 0.14) return [0, 0, 0, 0]
    const shade = 0.62 + hash2d(x, y, 79) * 0.45
    return [Math.round(52 * shade), Math.round(118 * shade), Math.round(38 * shade), 255]
  })
}

export function createPlankTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const seam = y % 4 === 0 || (x === (Math.floor(y / 4) % 2 === 0 ? 7 : 13))
    const n = hash2d(x, y, 97)
    const shade = (seam ? 0.68 : 0.85) + n * 0.18
    return [Math.round(176 * shade), Math.round(140 * shade), Math.round(90 * shade), 255]
  })
}

export function createCrackTexture(stage: number): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    if (stage <= 0) return [0, 0, 0, 0]
    const cx = x - 7.5
    const cy = y - 7.5
    const dist = Math.hypot(cx, cy)
    const angle = Math.atan2(cy, cx)
    const ray = Math.abs(Math.sin(angle * 3.5 + hash2d(x, y, 101) * 0.9))
    const radius = stage * 0.92
    const crack = dist < radius && (ray < 0.18 + stage * 0.035 || (dist < radius * 0.55 && hash2d(x, y, 107) < 0.22))
    if (!crack) return [0, 0, 0, 0]
    const alpha = Math.min(235, 110 + stage * 14)
    return [14, 16, 20, alpha]
  })
}
