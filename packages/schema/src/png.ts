import { unzlibSync, zlibSync } from 'fflate'

const signature = [137, 80, 78, 71, 13, 10, 26, 10]

function crc32(data: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}

function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(12 + data.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, data.length)
  bytes.set(new TextEncoder().encode(type), 4)
  bytes.set(data, 8)
  view.setUint32(bytes.length - 4, crc32(bytes.subarray(4, -4)))
  return bytes
}

export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6], 8) // 8-bit RGBA
  const stride = width * 4
  const rows = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    // Filter byte 0, then a row of RGBA pixels.
    rows.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const parts = [signature, chunk('IHDR', header), chunk('IDAT', zlibSync(rows)), chunk('IEND', new Uint8Array())]
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

export function pngDimensions(bytes: Uint8Array): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  return [view.getUint32(16), view.getUint32(20)]
}

const maxBytes = 1024 * 1024
const prefix = 'data:image/png;base64,'
const uploadError = 'Invalid PNG texture (static PNG, up to 512×512 and 1 MiB)'

function check(valid: unknown, message = 'Invalid PNG texture'): asserts valid {
  if (!valid) throw new Error(message)
}

function dataUrlBytes(url?: string) {
  check(url && url.startsWith(prefix) && url.length <= prefix.length + 4 * Math.ceil(maxBytes / 3), uploadError)
  const payload = url.slice(prefix.length)
  let binary: string
  try {
    binary = atob(payload)
  } catch {
    throw new Error('Invalid PNG base64')
  }
  check(btoa(binary) === payload)
  return Uint8Array.from(binary, c => c.charCodeAt(0))
}

export function decodePngDataUrl(url?: string) {
  const bytes = dataUrlBytes(url)
  validatePng(bytes)
  return bytes
}

// Adam7 subimages are independently filtered. Each non-empty row starts with a filter byte.
// https://www.w3.org/TR/png-3/#8Interlace
const adam7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
]

function readRows(image: Uint8Array, stream: Uint8Array) {
  const [width, height] = pngDimensions(image)
  const bits = image[24] * [1, 0, 3, 1, 2, 0, 4][image[25]]
  const offsets: number[] = []
  const passes = []
  let length = 0
  for (const [x, y, dx, dy] of image[28] ? adam7 : [[0, 0, 1, 1]]) {
    if (x >= width || y >= height) continue
    const stride = 1 + Math.ceil(Math.ceil((width - x) / dx) * bits / 8)
    passes.push({ x, y, dx, dy, stride })
    for (let row = y; row < height; row += dy) {
      offsets.push(length)
      length += stride
    }
  }
  // fflate truncates at the output buffer length and doesn't verify the Adler-32 trailer.
  let rows: Uint8Array
  try {
    rows = unzlibSync(stream, { out: new Uint8Array(length + 1) })
  } catch {
    throw new Error('Invalid PNG compressed data')
  }
  check(rows.length === length && offsets.every(offset => rows[offset] <= 4))
  let a = 1, b = 0
  for (const byte of rows) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  check(new DataView(stream.buffer, stream.byteOffset).getUint32(stream.length - 4) === b * 65536 + a)
  return { passes, rows, bytesPerPixel: Math.ceil(bits / 8) }
}

function readPng(bytes: Uint8Array, skybox = false) {
  check(bytes.length >= 57 && signature.every((v, i) => bytes[i] === v))
  const [width, height] = pngDimensions(bytes)
  const depth = bytes[24], color = bytes[25]
  if (skybox) {
    check(bytes.length <= 3 * maxBytes && width >= 5 && width <= 512 && (height === width || height === 2 * width))
    check(depth === 8 && color === 6 && bytes[28] === 0)
  } else {
    check(bytes.length <= maxBytes && width > 0 && height > 0 && width <= 512 && height <= 512, uploadError)
  }
  const depths = [[1, 2, 4, 8, 16], [], [8, 16], [1, 2, 4, 8], [8, 16], [], [8, 16]]
  check(depths[color]?.includes(depth) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] <= 1)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const stream = new Uint8Array(bytes.length)
  let palette: Uint8Array | undefined, transparency: Uint8Array | undefined
  let used = 0, previous = ''
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset)
    const end = offset + 8 + size
    check(end + 4 <= bytes.length && crc32(bytes.subarray(offset + 4, end)) === view.getUint32(end))
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    if (offset === 8) {
      check(type === 'IHDR' && size === 13)
    } else if (type === 'PLTE') {
      check(!palette && !transparency && !used && color !== 0 && color !== 4 && size > 0 && size <= 768 && size % 3 === 0)
      check(color !== 3 || size / 3 <= 2 ** depth)
      palette = bytes.subarray(offset + 8, end)
    } else if (type === 'tRNS') {
      check(!transparency && !used)
      check((color === 0 && size === 2) || (color === 2 && size === 6) ||
        (color === 3 && palette && size <= palette.length / 3))
      transparency = bytes.subarray(offset + 8, end)
    } else if (type === 'IDAT') {
      check((!used || previous === type) && (color !== 3 || palette))
      stream.set(bytes.subarray(offset + 8, end), used)
      used += size
    } else if (type === 'IEND') {
      check(size === 0 && end + 4 === bytes.length && used >= 6)
      return { width, height, depth, color, palette, transparency, ...readRows(bytes, stream.subarray(0, used)) }
    } else {
      // Reject unknown critical chunks and animations.
      check(/^[a-z][a-zA-Z][A-Z][a-zA-Z]$/.test(type) && !['acTL', 'fcTL', 'fdAT'].includes(type))
    }
    previous = type
    offset = end + 4
  }
  throw new Error('Missing PNG IEND')
}

export function validatePng(bytes: Uint8Array) {
  readPng(bytes)
}

/** Only the generated cubemap atlas can be twice as tall as a single uploaded face. */
export function validateSkyboxPng(bytes: Uint8Array) {
  readPng(bytes, true)
}

function paeth(left: number, above: number, corner: number) {
  const dl = Math.abs(above - corner)
  const da = Math.abs(left - corner)
  const dc = Math.abs(left + above - 2 * corner)
  if (dl <= da && dl <= dc) return left
  return da <= dc ? above : corner
}

function unfilter(row: Uint8Array, prior: Uint8Array | undefined, filter: number, step: number) {
  if (filter === 0) return
  for (let i = 0; i < row.length; i++) {
    const left = row[i - step] ?? 0
    const above = prior?.[i] ?? 0
    switch (filter) {
      case 1: row[i] += left; break
      case 2: row[i] += above; break
      case 3: row[i] += (left + above) >> 1; break
      case 4: row[i] += paeth(left, above, prior?.[i - step] ?? 0); break
    }
  }
}

/** Decode static uploads to straight-alpha RGBA8, preserving PNG row order. */
export function decodeRgbaPng(input: Uint8Array | string) {
  const { width, height, depth, color, palette, transparency, passes, rows, bytesPerPixel } =
    readPng(typeof input === 'string' ? dataUrlBytes(input) : input)
  const rgba = new Uint8Array(width * height * 4)
  const mask = (1 << depth) - 1
  const scale = (value: number) => Math.round(value * 255 / mask)
  const gray = color === 0 || color === 4
  const key = transparency && color !== 3
    ? new DataView(transparency.buffer, transparency.byteOffset, transparency.length) : undefined
  let offset = 0
  for (const pass of passes) {
    let prior: Uint8Array | undefined
    for (let y = pass.y; y < height; y += pass.dy) {
      const row = rows.subarray(offset + 1, offset + pass.stride)
      unfilter(row, prior, rows[offset], bytesPerPixel)
      offset += pass.stride
      prior = row
      let index = 0
      function sample() {
        const bit = index++ * depth
        const byte = bit >> 3
        if (depth === 16) return (row[byte] << 8) | row[byte + 1]
        // Sub-byte samples are packed most significant first, restarting each row.
        return (row[byte] >> (8 - depth - (bit & 7))) & mask
      }
      for (let x = pass.x; x < width; x += pass.dx) {
        const i = (y * width + x) * 4
        const first = sample()
        if (color === 3) {
          check(palette && first * 3 < palette.length)
          rgba[i] = palette[first * 3]
          rgba[i + 1] = palette[first * 3 + 1]
          rgba[i + 2] = palette[first * 3 + 2]
          rgba[i + 3] = transparency?.[first] ?? 255
          continue
        }
        const green = gray ? first : sample()
        const blue = gray ? first : sample()
        // Compare tRNS at the original bit depth before rounding channels to 8 bits.
        const clear = key && key.getUint16(0) === first &&
          (gray || (key.getUint16(2) === green && key.getUint16(4) === blue))
        rgba[i] = scale(first)
        rgba[i + 1] = scale(green)
        rgba[i + 2] = scale(blue)
        rgba[i + 3] = color === 4 || color === 6 ? scale(sample()) : clear ? 0 : 255
      }
    }
  }
  return { width, height, rgba }
}
