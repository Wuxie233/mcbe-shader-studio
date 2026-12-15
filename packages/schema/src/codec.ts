import { deflateSync, inflateSync } from 'fflate'
import { StudioPreset } from './preset'

// Build the object text directly: JSON.stringify reorders integer-like keys.
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))) {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return '[' + Array.from(value, canonicalJson).join(',') + ']'
  if (typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const record = value as Record<string, unknown>
    return '{' + Object.keys(record).sort().map(
      key => JSON.stringify(key) + ':' + canonicalJson(record[key]),
    ).join(',') + '}'
  }
  throw new TypeError('Expected JSON data')
}

const prefix = '#p=v1.'
const maxBytes = 64 * 1024
const maxHashLength = 2 * maxBytes

function base64url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join('')
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function encodePreset(preset: StudioPreset): string {
  const bytes = new TextEncoder().encode(canonicalJson(StudioPreset.parse(preset)))
  if (bytes.length > maxBytes) throw new RangeError('Preset exceeds sharing size limit')
  return prefix + base64url(deflateSync(bytes))
}

export function decodePreset(hash: string): StudioPreset {
  if (hash.length > maxHashLength) throw new RangeError('Hash exceeds sharing size limit')
  const payload = hash.slice(prefix.length)
  if (!hash.startsWith(prefix) || !/^[\w-]+$/.test(payload)) {
    throw new Error('Expected #p=v1.<base64url>')
  }
  const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'))
  const compressed = Uint8Array.from(binary, char => char.charCodeAt(0))
  if (base64url(compressed) !== payload) throw new Error('Invalid base64url padding bits')
  // fflate truncates oversized output in a caller-supplied buffer. Reserve a sentinel byte.
  const bytes = inflateSync(compressed, { out: new Uint8Array(maxBytes + 1) })
  if (bytes.length > maxBytes) throw new RangeError('Preset exceeds sharing size limit')
  return StudioPreset.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
}
