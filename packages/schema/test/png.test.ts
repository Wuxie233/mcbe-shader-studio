import { crc32, deflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodeRgbaPng, encodeRgbaPng, validatePng, validateSkyboxPng } from '../src/png'

// Supply the exact filtered samples and use Node's zlib independently of the browser codec.
function chunk(name: string, data: Uint8Array) {
  const bytes = Buffer.alloc(data.length + 12)
  bytes.writeUInt32BE(data.length)
  bytes.write(name, 4)
  bytes.set(data, 8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
  return bytes
}

function png(width: number, height: number, depth: number, color: number, rows: number[],
  options: { adam7?: boolean; palette?: number[]; transparency?: number[] } = {}) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([depth, color, 0, 0, Number(!!options.adam7)], 8)
  const compressed = deflateSync(Buffer.from(rows))
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    ...(options.palette ? [chunk('PLTE', Buffer.from(options.palette))] : []),
    ...(options.transparency ? [chunk('tRNS', Buffer.from(options.transparency))] : []),
    chunk('IDAT', compressed.subarray(0, 5)), chunk('IDAT', compressed.subarray(5)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

it('round trips RGBA pixels from bytes and data URLs without changing the input', () => {
  const rgba = Uint8Array.from({ length: 5 * 7 * 4 }, (_, i) => i * 31)
  const image = encodeRgbaPng(5, 7, rgba)
  const copy = image.slice()
  for (const source of [image, 'data:image/png;base64,' + Buffer.from(image).toString('base64')]) {
    expect(decodeRgbaPng(source)).toEqual({ width: 5, height: 7, rgba })
  }
  expect(image).toEqual(copy)
})

it('reverses None, Sub, Up, Average and Paeth filters at RGB pixel boundaries', () => {
  const image = png(2, 5, 8, 2, [
    0, 10, 20, 30, 20, 30, 40,
    1, 10, 20, 30, 10, 10, 10,
    2, 0, 0, 0, 0, 0, 0,
    3, 5, 10, 15, 5, 5, 5,
    4, 0, 0, 0, 0, 0, 0,
  ], { transparency: [0, 20, 0, 30, 0, 40] })
  expect([...decodeRgbaPng(image).rgba]).toEqual(Array(5).fill([10, 20, 30, 255, 20, 30, 40, 0]).flat())
})

it('expands packed palette and grayscale samples with transparency', () => {
  const indexed = png(3, 1, 2, 3, [0, 0b00011000], {
    palette: [99, 98, 97, 1, 2, 3, 4, 5, 6], transparency: [0, 128],
  })
  expect([...decodeRgbaPng(indexed).rgba]).toEqual([99, 98, 97, 0, 1, 2, 3, 128, 4, 5, 6, 255])
  const gray = png(2, 1, 4, 0, [0, 0x8f], { transparency: [0, 8] })
  expect([...decodeRgbaPng(gray).rgba]).toEqual([136, 136, 136, 0, 255, 255, 255, 255])
  const grayAlpha = png(1, 1, 16, 4, [0, 0x55, 0x55, 0x80, 0x80])
  expect([...decodeRgbaPng(grayAlpha).rgba]).toEqual([85, 85, 85, 128])
})

it('scatters Adam7 samples and resets the previous row for each nonempty pass', () => {
  const image = png(3, 3, 8, 0, [0, 1, 2, 3, 0, 7, 9, 0, 2, 2, 6, 1, 4, 1, 1], { adam7: true })
  expect([...decodeRgbaPng(image).rgba]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(v => [v, v, v, 255]))
})

it('rejects missing palette entries, invalid transparency and truncated or oversized rows', () => {
  for (const image of [
    png(1, 1, 1, 3, [0, 128], { palette: [0, 0, 0] }),
    png(1, 1, 8, 0, [0, 0], { transparency: [0] }),
    png(1, 1, 8, 6, [0, 0, 0, 0, 0], { transparency: [0, 0] }),
    png(1, 1, 8, 0, [5, 0]),
    png(1, 1, 8, 0, [0]),
    png(1, 1, 8, 0, [0, 0, 0]),
  ]) expect(() => decodeRgbaPng(image)).toThrow(/PNG/)
})

it('admits tall stacked output only for generated skyboxes', () => {
  const image = (w: number, h: number) => encodeRgbaPng(w, h, new Uint8Array(w * h * 4))
  const stacked = image(512, 1024)
  validateSkyboxPng(image(5, 5))
  validateSkyboxPng(stacked)
  expect(() => validatePng(stacked)).toThrow(/PNG/)
  expect(() => decodeRgbaPng(stacked)).toThrow(/PNG/)
  for (const invalid of [image(4, 4), image(6, 7), image(513, 513), png(5, 5, 8, 2, Array(80).fill(0))]) {
    expect(() => validateSkyboxPng(invalid)).toThrow(/PNG/)
  }
})
