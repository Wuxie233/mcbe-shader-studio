import * as THREE from 'three'

type Rgba = [number, number, number, number]

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) * 1274126177
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)))
}

function makePixelTexture(
  size: number,
  paint: (x: number, y: number) => Rgba,
  vanillaUrl?: string,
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

  if (vanillaUrl && typeof Image !== 'undefined') {
    const vImg = new Image()
    vImg.onload = () => {
      ctx.clearRect(0, 0, size, size)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(vImg, 0, 0, size, size)
      tex.needsUpdate = true
      const listeners = tex.userData.onVanillaLoaded as Array<() => void> | undefined
      if (listeners) {
        for (const fn of listeners) fn()
      }
    }
    vImg.src = vanillaUrl
  }
  return tex
}

export function onTextureUpdated(tex: THREE.CanvasTexture, fn: () => void): void {
  const list = (tex.userData.onVanillaLoaded as Array<() => void> | undefined) ?? []
  list.push(fn)
  tex.userData.onVanillaLoaded = list
}

// Structured 2-3px dirt soil pixel used by both Dirt and Grass Side
function sampleDirtPixel(x: number, y: number): Rgba {
  // 2x2 and 3x2 organic soil clumps
  const clumpA = hash2d(Math.floor(x / 2), Math.floor(y / 2), 31)
  const clumpB = hash2d(Math.floor((x + 1) / 3), Math.floor((y + 1) / 2), 37)
  const fine = hash2d(x, y, 41)

  // Sparse gray and tan pebble specks (~7% of pixels)
  const pebble = hash2d(x, y, 43)
  if (pebble > 0.962) {
    // Cool gray pebble
    return [144, 139, 132, 255]
  }
  if (pebble > 0.930) {
    // Warm tan grit speck
    return [165, 134, 98, 255]
  }

  // Darker soil pockets vs warm earthy base vs sunlit loam
  const soil = clumpA * 0.55 + clumpB * 0.30 + fine * 0.15
  if (soil < 0.28) {
    // Deep soil pocket
    return [99, 69, 46, 255]
  }
  if (soil < 0.52) {
    // Rich dark earth
    return [119, 85, 58, 255]
  }
  if (soil < 0.78) {
    // Classic Bedrock dirt brown
    return [136, 98, 67, 255]
  }
  // Warm light loam
  return [154, 114, 79, 255]
}

// Plains biome grass (#92BC58 -> 146, 188, 88) with organic 2-3px grass blade clusters
export function createGrassTopTexture(): THREE.CanvasTexture {
  const palette: [number, number, number][] = [
    [114, 152, 64], // deep shadow tuft
    [131, 171, 76], // shaded grass blade
    [146, 188, 88], // Plains #92BC58 base
    [160, 200, 96], // warm sunlit blade tip
    [170, 208, 102], // bright yellow-green highlight
  ]

  return makePixelTexture(16, (x, y) => {
    // 2x3 and 3x2 overlapping blade clusters for crisp pixel-art tufts
    const tuft1 = hash2d(Math.floor(x / 2), Math.floor((y + (x & 1)) / 3), 11)
    const tuft2 = hash2d(Math.floor((x + 1) / 3), Math.floor(y / 2), 13)
    const blade = hash2d(x, y, 17)
    const v = tuft1 * 0.50 + tuft2 * 0.32 + blade * 0.18
    const idx = Math.min(palette.length - 1, Math.floor(v * palette.length))
    const [r, g, b] = palette[idx]
    // Subtle per-cluster hue variation
    const hueShift = (tuft2 - 0.5) * 8
    return [
      clampByte(r + hueShift),
      clampByte(g + hueShift * 0.3),
      clampByte(b - hueShift * 0.4),
      255,
    ]
  }, '/vanilla/grass_top.png')
}

export function createDirtTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => sampleDirtPixel(x, y), '/vanilla/dirt.png')
}

// Jagged 2-5px grass overhang profiles across the 16px width
const GRASS_OVERHANG = [3, 4, 3, 2, 4, 5, 4, 3, 2, 3, 5, 4, 3, 2, 4, 3]

export function createGrassSideTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const lip = GRASS_OVERHANG[x & 15]
    if (y < lip) {
      const blade = hash2d(Math.floor(x / 2), y, 23) * 0.55 + hash2d(x, y, 29) * 0.45
      if (y === 0) {
        // Bright top rim matching Plains #92BC58
        const s = 1.04 + blade * 0.08
        return [clampByte(146 * s), clampByte(188 * s), clampByte(88 * s), 255]
      }
      // Vertical blade shading: slightly deeper near the overhang bottom edge
      const edgeDarken = y === lip - 1 ? 0.84 : 0.94
      const s = (0.86 + blade * 0.22) * edgeDarken
      return [clampByte(146 * s), clampByte(188 * s), clampByte(88 * s), 255]
    }

    const [dr, dg, db] = sampleDirtPixel(x, y)
    if (y === lip) {
      // 1px dark drop-shadow directly beneath the grass overhang
      return [clampByte(dr * 0.62), clampByte(dg * 0.62), clampByte(db * 0.62), 255]
    }
    return [dr, dg, db, 255]
  }, '/vanilla/grass_side.png')
}

// Horizontal rocky strata bands with 2-4px crevice contrast (Minecraft stone feel)
const STONE_STRATA_GRID = [
  '2233322112233222',
  '1122210011222111',
  '3343322233343222',
  '2232211122232110',
  '1011122332111221',
  '2223334322223322',
  '3322211221122211',
  '1110011222233221',
  '2233222334332212',
  '3432211222211122',
  '2211011221101123',
  '1122233322223332',
  '2334332211233221',
  '2221122101122110',
  '1122332222334322',
  '2233221112223211',
]

export function createStoneTexture(): THREE.CanvasTexture {
  const tones: [number, number, number][] = [
    [94, 96, 100],  // 0: deep crevice
    [112, 114, 118], // 1: shadow band
    [129, 131, 135], // 2: mid stone
    [146, 148, 152], // 3: light strata
    [164, 166, 170], // 4: top-edge highlight
  ]

  return makePixelTexture(16, (x, y) => {
    const ch = STONE_STRATA_GRID[y & 15][x & 15]
    const idx = Math.max(0, Math.min(4, Number(ch)))
    const [r, g, b] = tones[idx]
    const micro = (hash2d(x, y, 53) - 0.5) * 6
    return [clampByte(r + micro), clampByte(g + micro), clampByte(b + micro), 255]
  }, '/vanilla/stone.png')
}

// Clustered 2x2 / 3x3 oak leaf tufts tinted with Plains foliage #77AB2F (119, 171, 47)
// '.' = cutout gap (~22% transparent), '1'=dark, '2'=deep, '3'=mid #77AB2F, '4'=highlight
const OAK_LEAVES_GRID = [
  '2332..2343..2332',
  '34321.33221.3432',
  '221..221..22321.',
  '..12332..12343..',
  '234321.233221.23',
  '33221..34321..34',
  '21..22221..12221',
  '..23321..23321..',
  '23432..234322.23',
  '33221.233221..34',
  '21..12221..23321',
  '..23321.233221..',
  '23432..234321.23',
  '33221.233221.234',
  '221..221..223221',
  '1..23321..3321..',
]

export function createOakLeavesTexture(): THREE.CanvasTexture {
  const tones: Record<string, [number, number, number]> = {
    '1': [56, 88, 22],   // deep canopy shadow
    '2': [84, 128, 32],  // shaded leaf cluster
    '3': [119, 171, 47], // Plains foliage #77AB2F
    '4': [148, 198, 66], // sunlit leaf tuft tip
  }

  return makePixelTexture(16, (x, y) => {
    const ch = OAK_LEAVES_GRID[y & 15][x & 15]
    if (ch === '.') return [0, 0, 0, 0]
    const [r, g, b] = tones[ch] ?? tones['3']
    const jitter = (hash2d(x, y, 79) - 0.5) * 8
    return [clampByte(r + jitter * 0.7), clampByte(g + jitter), clampByte(b + jitter * 0.4), 255]
  }, '/vanilla/leaves_oak.png')
}

// 4 horizontal oak plank rows with staggered seams, 1px dark groove, 1px lighter bevel highlight
const PLANK_SEAMS: [number, number][] = [
  [0, 10],
  [5, 14],
  [2, 11],
  [7, 15],
]

export function createPlankTexture(): THREE.CanvasTexture {
  return makePixelTexture(16, (x, y) => {
    const row = Math.floor(y / 4)
    const ry = y % 4
    const [s1, s2] = PLANK_SEAMS[row & 3]
    const isVertSeam = x === s1 || x === s2
    const isAfterVertSeam = x === ((s1 + 1) & 15) || x === ((s2 + 1) & 15)

    // Subtle horizontal wood grain correlated along x
    const grain = hash2d(Math.floor(x / 3), y, 97) * 0.65 + hash2d(x, y, 101) * 0.35

    if (ry === 0 || isVertSeam) {
      // 1px dark plank groove
      const s = 0.90 + grain * 0.16
      return [clampByte(106 * s), clampByte(80 * s), clampByte(45 * s), 255]
    }
    if (ry === 1 || isAfterVertSeam) {
      // 1px lighter bevel highlight right below horizontal seam / right of vertical seam
      const s = 0.95 + grain * 0.10
      return [clampByte(198 * s), clampByte(162 * s), clampByte(106 * s), 255]
    }
    // Plank body with subtle horizontal grain bands
    const rowTone = (row % 2 === 0 ? 1.0 : 0.96) * (0.90 + grain * 0.18)
    const r = ry === 3 ? 162 : 176
    const g = ry === 3 ? 128 : 140
    const b = ry === 3 ? 78 : 88
    return [clampByte(r * rowTone), clampByte(g * rowTone), clampByte(b * rowTone), 255]
  }, '/vanilla/planks_oak.png')
}

// Authentic jagged branching pixel cracks radiating from center across stages 1..9
// '0' = never cracked, '1'..'9' = first mining stage at which this pixel fractures
const CRACK_STAGE_GRID = [
  '0090000800009000',
  '0089000700089000',
  '9870006700780090',
  '0067056006700890',
  '0005650056007800',
  '0874500450567000',
  '9764303444500089',
  '0003212304567890',
  '0065211230006700',
  '0760322345056000',
  '8700430045650080',
  '9005400560678900',
  '0065006700078000',
  '0760078000089000',
  '8700890000009000',
  '9000900000000000',
]

export function createCrackTexture(stage: number): THREE.CanvasTexture {
  const clampedStage = Math.max(0, Math.min(9, Math.floor(stage)))
  return makePixelTexture(16, (x, y) => {
    if (clampedStage <= 0) return [0, 0, 0, 0]
    const req = Number(CRACK_STAGE_GRID[y & 15][x & 15])
    if (req === 0 || req > clampedStage) return [0, 0, 0, 0]

    // Older core cracks become deeper/darker; newly opened crack tips are crisper semi-transparent
    const age = clampedStage - req
    const coreDark = age >= 2 ? 12 : 24
    const alpha = Math.min(235, 135 + age * 22 + clampedStage * 6)
    return [coreDark, coreDark + 2, coreDark + 5, alpha]
  }, clampedStage > 0 ? `/vanilla/destroy_stage_${clampedStage}.png` : undefined)
}
