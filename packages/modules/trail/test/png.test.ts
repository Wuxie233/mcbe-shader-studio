import { crc32, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { defaultWalkTrailConfig } from '../../../schema/src/index'
import { pngDimensions, trailTexture } from '../src/png'

const defaults = defaultWalkTrailConfig()

// Check the PNG with Node's zlib, independent of the worker encoder.
function decode(image: Uint8Array, size: number) {
  const bytes = Buffer.from(image)
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  let offset = 8
  function chunk(type: string) {
    const end = offset + 8 + bytes.readUInt32BE(offset)
    expect(bytes.toString('ascii', offset + 4, offset + 8)).toBe(type)
    expect(crc32(bytes.subarray(offset + 4, end))).toBe(bytes.readUInt32BE(end))
    const data = bytes.subarray(offset + 8, end)
    offset = end + 4
    return data
  }
  const header = chunk('IHDR')
  expect(header.readUInt32BE(0)).toBe(size)
  expect(header.readUInt32BE(4)).toBe(size)
  expect([...header.subarray(8)]).toEqual([8, 6, 0, 0, 0])
  const pixels = inflateSync(chunk('IDAT'))
  const stride = size * 4 + 1
  expect(pixels.length).toBe(size * stride)
  for (let y = 0; y < size; y++) expect(pixels[y * stride]).toBe(0)
  expect(chunk('IEND')).toHaveLength(0)
  expect(offset).toBe(bytes.length)
  return (x: number, y: number) => pixels.readUInt32BE(y * stride + 1 + x * 4)
}

describe('mineral textures', () => {
  it.each(['isometric_cube', 'flat_tile'] as const)('renders six distinct, deterministic %s PNGs', style => {
    const cube = style === 'isometric_cube'
    const size = cube ? 32 : 16
    const images = new Set<string>()
    for (const preset of ['diamond_ore', 'emerald_ore', 'gold_ore', 'redstone_ore', 'amethyst', 'netherite'] as const) {
      const bytes = trailTexture({ ...defaults, preset, style })
      expect(pngDimensions(bytes)).toEqual([size, size])
      expect(bytes).toEqual(trailTexture({ ...defaults, preset, style }))
      const pixel = decode(bytes, size)
      expect(pixel(0, 0) & 255).toBe(cube ? 0 : 255)
      expect(pixel(size / 2, size / 2) & 255).toBe(255)
      const colors = new Set<number>()
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) colors.add(pixel(x, y))
      expect(colors.size).toBeGreaterThan(6)
      images.add(Buffer.from(bytes).toString('base64'))
    }
    expect(images.size).toBe(6)
  })
})

describe('custom trail PNG', () => {
  const prefix = 'data:image/png;base64,'
  const upload = (customTextureDataUrl?: string) =>
    trailTexture({ ...defaults, preset: 'custom', customTextureDataUrl })
  const url = (data: Buffer) => prefix + data.toString('base64')
  // Independent 1×1 greyscale + alpha image.
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

  it('keeps custom PNG bytes and dimensions unchanged', () => {
    expect(upload(url(original))).toEqual(new Uint8Array(original))
    expect(pngDimensions(upload(url(original)))).toEqual([1, 1])
  })

  it('rejects wrong MIME, invalid base64, truncation, CRC damage and appended bytes', () => {
    const damaged = Buffer.from(original)
    damaged[41] ^= 1
    for (const data of [undefined, '', 'data:text/plain;base64,YQ==', prefix + '***', prefix + 'YQ==',
      url(original.subarray(0, -1)), url(damaged), url(Buffer.concat([original, Buffer.alloc(1)]))]) {
      expect(() => upload(data)).toThrow(/PNG/)
    }
  })

  it('checks dimensions and inflated size even if the IHDR CRC is correct', () => {
    for (const width of [0, 513, 2]) {
      const changed = Buffer.from(original)
      changed.writeUInt32BE(width, 16)
      changed.writeUInt32BE(crc32(changed.subarray(12, 29)), 29)
      expect(() => upload(url(changed))).toThrow(/PNG/)
    }
    expect(() => upload(url(Buffer.alloc(1024 * 1024 + 1)))).toThrow(/PNG/)
  })

  it('rejects an invalid zlib checksum even if the IDAT CRC was recomputed', () => {
    const changed = Buffer.from(original)
    changed[51] ^= 1
    changed.writeUInt32BE(crc32(changed.subarray(37, 52)), 52)
    expect(() => upload(url(changed))).toThrow(/PNG/)
  })

  it('rejects decompressed data longer than the declared rows', () => {
    const changed = Buffer.from(trailTexture(defaults))
    changed.writeUInt32BE(1, 20)
    changed.writeUInt32BE(crc32(changed.subarray(12, 29)), 29)
    expect(() => upload(url(changed))).toThrow(/PNG/)
  })
})
