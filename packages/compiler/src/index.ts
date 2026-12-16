import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import JSZip from 'jszip'
import { canonicalJson, StudioPreset } from '@studio/schema'
import { selectionModule } from '@studio/selection'
import { trailModule } from '@studio/trail'
import { skyboxModule } from '@studio/skybox'
import { fishingModule } from '@studio/fishing'
import { chunkFadeModule } from '@studio/chunk'
import { crosshairModule, glintModule, lowFireModule } from '@studio/pvp-textures'
import type { BaseEntities } from './entity'
import { version } from '../package.json'
import type { StudioModule } from './ir'
import { profileFor } from './profile'
import { VirtualFileSystem, emitResources } from './vfs'

export type * from './ir'
export { mergeMaterial } from './material'
export { VirtualFileSystem } from './vfs'

export interface CompileOptions {
  /** Trusted code registry. Presets can only select registered module IDs. */
  modules?: readonly StudioModule[]
  /** External resource path to parsed JSON or its UTF-8 text. Never shared in the preset URL. */
  baseEntities?: BaseEntities
}

function uuid(seed: string) {
  const bytes = sha256(seed).slice(0, 16)
  bytes[6] = (bytes[6] & 15) | 0x80 // UUIDv8, private SHA-256 layout
  bytes[8] = (bytes[8] & 63) | 0x80
  const hex = bytesToHex(bytes)
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

async function zipFiles(files: ReadonlyMap<string, Uint8Array>) {
  const zip = new JSZip()
  for (const [path, bytes] of files) {
    zip.file(path, bytes, { date: new Date('2000-01-01T00:00:00Z'), createFolders: false })
  }
  return zip.generateAsync({
    type: 'uint8array', platform: 'DOS', compression: 'DEFLATE', compressionOptions: { level: 9 },
  })
}

export async function compilePack(input: StudioPreset, options: CompileOptions = {}) {
  const preset = StudioPreset.parse(input)
  const profile = profileFor(preset.target)
  const registry = options.modules ?? [
    selectionModule, trailModule, skyboxModule, fishingModule, chunkFadeModule,
    lowFireModule, glintModule, crosshairModule,
  ]
  const modules = Object.keys(preset.modules).sort().map(id => {
    const matches = registry.filter(module => module.id === id)
    if (matches.length !== 1) throw new Error('Unknown or duplicate module ' + id)
    if (!matches[0].targets.includes(preset.target)) throw new Error('Unsupported target for ' + id)
    return matches[0]
  })

  const fs = new VirtualFileSystem()
  const patches = modules.flatMap(module => module.patches(preset))
  emitResources(fs, profile, preset, patches, options.baseEntities)
  if (preset.modules.chunkFade?.enabled) {
    profile.warnings.push('实验性区块过渡已启用，仅影响不透明地形。')
  }
  const trail = preset.modules.trail
  const localTrail = trail?.enabled && trail.localPlayerOnly
  const legacy = preset.target === 'intl-1.18.12-gl'
  if (localTrail && legacy) {
    profile.warnings.push('国际版 1.18.12 不支持本机玩家查询，仅在第一人称视角生成本机足迹。')
  }
  const seed = canonicalJson({
    preset, version, modules: modules.map(({ id, version }) => [id, version]),
    resources: [...fs.files()].map(([path, bytes]) => [path, bytesToHex(sha256(bytes))]),
  })
  const manifest = {
    format_version: 2,
    header: {
      ...preset.pack, uuid: uuid('pack/' + seed), version: [1, 0, 0],
      min_engine_version: localTrail && !legacy ? [1, 19, 60] : [1, 18, 0],
    },
    modules: [{ type: 'resources', uuid: uuid('resources/' + seed), version: [1, 0, 0] }],
  }
  fs.write('manifest.json', canonicalJson(manifest))
  const files = fs.files()
  const zipBytes = await zipFiles(files)
  const selection = preset.modules.selection
  if (selection.enabled && selection.mode !== 'cover') {
    profile.warnings.push('描边按方块网格计算，半砖、楼梯等模型的非整数边界可能漏描。')
  }
  return { zipBytes, files, manifest, warnings: profile.warnings, sha256: bytesToHex(sha256(zipBytes)) }
}
