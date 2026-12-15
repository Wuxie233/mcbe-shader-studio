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
  return Uint8Array.from([
    ...signature, ...chunk('IHDR', header), ...chunk('IDAT', zlibSync(rows)), ...chunk('IEND', new Uint8Array()),
  ])
}

export function pngDimensions(bytes: Uint8Array): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  return [view.getUint32(16), view.getUint32(20)]
}

const maxBytes = 1024 * 1024
const prefix = 'data:image/png;base64,'

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid PNG texture (static PNG, up to 512×512 and 1 MiB)')
}

export function decodePngDataUrl(url?: string) {
  check(url && url.startsWith(prefix) && url.length <= prefix.length + 4 * Math.ceil(maxBytes / 3))
  const payload = url.slice(prefix.length)
  let binary: string
  try {
    binary = atob(payload)
  } catch {
    throw new Error('Invalid PNG base64')
  }
  check(btoa(binary) === payload)
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
  validatePng(bytes)
  return bytes
}

// Adam7 subimages are independently filtered. Each non-empty row starts with a filter byte.
// https://www.w3.org/TR/png-3/#8Interlace
const adam7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
]

function checkRows(image: Uint8Array, stream: Uint8Array) {
  const [width, height] = pngDimensions(image)
  const bits = image[24] * [1, 0, 3, 1, 2, 0, 4][image[25]]
  const offsets: number[] = []
  let length = 0
  for (const [x, y, dx, dy] of image[28] ? adam7 : [[0, 0, 1, 1]]) {
    if (x >= width) continue
    const stride = 1 + Math.ceil(Math.ceil((width - x) / dx) * bits / 8)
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
}

export function validatePng(bytes: Uint8Array) {
  check(bytes.length >= 57 && bytes.length <= maxBytes && signature.every((v, i) => bytes[i] === v))
  const [width, height] = pngDimensions(bytes)
  check(width > 0 && height > 0 && width <= 512 && height <= 512)
  const depth = bytes[24], color = bytes[25]
  const depths = [[1, 2, 4, 8, 16], [], [8, 16], [1, 2, 4, 8], [8, 16], [], [8, 16]]
  check(depths[color]?.includes(depth) && bytes[26] === 0 && bytes[27] === 0 && bytes[28] <= 1)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const stream = new Uint8Array(bytes.length)
  let palette = false, used = 0, previous = ''
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset)
    const end = offset + 8 + size
    check(end + 4 <= bytes.length && crc32(bytes.subarray(offset + 4, end)) === view.getUint32(end))
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    if (offset === 8) {
      check(type === 'IHDR' && size === 13)
    } else if (type === 'PLTE') {
      check(!palette && !used && color !== 0 && color !== 4 && size > 0 && size <= 768 && size % 3 === 0)
      check(color !== 3 || size / 3 <= 2 ** depth)
      palette = true
    } else if (type === 'IDAT') {
      check((!used || previous === type) && (color !== 3 || palette))
      stream.set(bytes.subarray(offset + 8, end), used)
      used += size
    } else if (type === 'IEND') {
      check(size === 0 && end + 4 === bytes.length && used >= 6)
      checkRows(bytes, stream.subarray(0, used))
      return
    } else {
      // Reject unknown critical chunks and animations.
      check(/^[a-z][a-zA-Z][A-Z][a-zA-Z]$/.test(type) && !['acTL', 'fcTL', 'fdAT'].includes(type))
    }
    previous = type
    offset = end + 4
  }
  throw new Error('Missing PNG IEND')
}
