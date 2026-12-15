import { decodeRgbaPng, encodeRgbaPng, type SkyboxConfig, type TexturePatch } from '@studio/schema'

export const padding = 2
const proceduralSize = 128

// Near horizon, zenith and cloud / nebula light for each hemisphere of the atlas.
const skies = {
  clear_day_starry_night: [[0xc2f3ff, 0x146ad6, 0xffffff], [0x37508a, 0x080a22, 0x7778dc]],
  sunset_nebula: [[0xffa252, 0x4e247e, 0xffc28a], [0x8e3661, 0x0f083b, 0xea65fa]],
  cyber_aurora: [[0x38eaea, 0x282078, 0xcf7aff], [0x303778, 0x050720, 0x17ffc2]],
  pastel_clouds: [[0xffdfde, 0x9395ef, 0xfff8fa], [0x925f97, 0x211744, 0xf9bade]],
}

type Theme = keyof typeof skies

// The four walls share their left/right edges. Caps meet the walls at v = ±1.
// Evaluate rays in 3D so clouds, aurora ribbons and star fields cross face boundaries.
function direction(face: number, u: number, v: number) {
  switch (face) {
    case 0: return [u, v, 1]
    case 1: return [1, v, -u]
    case 2: return [-u, v, -1]
    case 3: return [-1, v, u]
    case 4: return [u, 1, -v]
    default: return [u, -1, v]
  }
}

function paint(preset: Theme, face: number, night: boolean) {
  const width = proceduralSize
  const image = new Uint8Array(width * width * 4)
  const [low, high, light] = skies[preset][night ? 1 : 0]
  for (let row = 0; row < width; row++) {
    for (let col = 0; col < width; col++) {
      const [a, b, c] = direction(face, 2 * col / (width - 1) - 1, 1 - 2 * row / (width - 1))
      const length = Math.sqrt(a * a + b * b + c * c)
      const x = a / length, y = b / length, z = c / length
      const altitude = Math.sqrt(Math.abs(y))
      const waves = Math.sin(x * 8 + z * 5) + Math.sin(z * 14 - x * 6 + y * 21)
      const folds = Math.sin(x * 25 + 3 * waves) * Math.cos(35 * y + 15 * z)
      let glow = 0
      if (preset === 'cyber_aurora') {
        const band = y - 0.4 - 0.13 * waves
        glow = Math.exp(-18 * Math.abs(band)) * (0.8 + 0.2 * Math.sin(x * 78 + z * 59))
      } else if (night && preset !== 'pastel_clouds') {
        const band = y - 0.7 * z + 0.1 * waves
        glow = Math.exp(-9 * band * band) * (0.35 + 0.18 * folds)
      } else {
        const cloud = Math.max(0, waves + 0.5 * folds - 0.35)
        glow = Math.min(0.85, cloud * 0.55) * (preset === 'pastel_clouds' ? 1 : 0.7)
      }

      const hash = Math.imul(Math.round(x * 85), 73856093) ^ Math.imul(Math.round(y * 85), 19349663)
        ^ Math.imul(Math.round(z * 85), 83492791)
      const star = night && (hash >>> 0) % 173 === 0 ? 0.7 + (hash & 31) / 105 : 0
      const index = (row * width + col) * 4
      for (let channel = 0; channel < 3; channel++) {
        const shift = (2 - channel) * 8
        const base = ((low >> shift) & 255) * (1 - altitude) + ((high >> shift) & 255) * altitude
        const lit = base + (((light >> shift) & 255) - base) * glow
        image[index + channel] = Math.round(lit + (255 - lit) * star)
      }
      image[index + 3] = 255
    }
  }
  return image
}

// Remap the full source into the interior. Clamping independently in each
// square replicates both edge rows and both edge columns, including corners.
function paddedSquare(source: Uint8Array, width: number, output: Uint8Array) {
  const last = width - 1
  const span = last - 2 * padding
  const sample = Array.from({ length: width }, (_, i) => span === 0 ? last / 2
    : Math.round(Math.min(span, Math.max(0, i - padding)) * last / span))
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const src = (sample[y] * width + sample[x]) * 4
      output.set(source.subarray(src, src + 4), (y * width + x) * 4)
    }
  }
}

export function skyboxTextures(config: SkyboxConfig) {
  const { customFaces, dualSky, preset } = config
  let width = 0
  function square(face: number, night: boolean) {
    if (preset !== 'custom') {
      width = proceduralSize
      return paint(preset, face, night)
    }
    const url = (night ? customFaces?.night : customFaces?.day)?.[face]
    if (!url) throw new Error('Missing skybox PNG face ' + face)
    const image = decodeRgbaPng(url)
    width ||= image.width
    if (width <= 2 * padding || image.width !== width || image.height !== width) {
      throw new Error('Skybox faces must be equally sized squares at least 5 pixels wide')
    }
    return image.rgba
  }
  const textures: TexturePatch[] = []
  for (let face = 0; face < 6; face++) {
    const day = square(face, false)
    const height = dualSky ? width * 2 : width
    const rgba = new Uint8Array(width * height * 4)
    paddedSquare(day, width, rgba)
    if (dualSky) {
      if (preset === 'custom' && !customFaces?.night) rgba.copyWithin(day.length, 0, day.length)
      else paddedSquare(square(face, true), width, rgba.subarray(day.length))
    }
    textures.push({
      kind: 'texture',
      path: `textures/environment/overworld_cubemap/cubemap_${face}.png`,
      bytes: encodeRgbaPng(width, height, rgba),
    })
  }
  return { width, textures }
}
