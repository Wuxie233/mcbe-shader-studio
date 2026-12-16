import { validateShaderPair } from '@studio/glsl'
import {
  canonicalJson, pngDimensions, trailDocuments, trailPaths, validatePng, validateSkyboxPng, type StudioPreset,
} from '@studio/schema'
import { skyboxShaders } from '@studio/skybox'
import { fishingFragment, fishingVertex } from '@studio/fishing'
import { chunkFragment, chunkVertex } from '@studio/chunk'
import { pvpTexturePaths } from '@studio/pvp-textures'
import { mergePlayer, minimalPlayer, type BaseEntities } from './entity'
import { boxVertex, overlayVertex } from '@studio/selection'
import type { MaterialPatch, Patch } from './ir'
import { mergeMaterial } from './material'
import type { MaterialPath, profileFor } from './profile'

export class VirtualFileSystem {
  private readonly paths = new Map<string, string>()
  private readonly content = new Map<string, Uint8Array>()

  write(path: string, value: string | Uint8Array) {
    if (!path.split('/').every(part => /^[a-z0-9_-][a-z0-9_.-]*$/i.test(part) && !part.endsWith('.'))) {
      throw new Error('Unsafe resource path ' + path)
    }
    const key = path.toLowerCase()
    const previous = this.paths.get(key)
    if (previous === path) throw new Error('Duplicate path ' + path)
    if (previous) throw new Error('Case collision between ' + previous + ' and ' + path)
    this.paths.set(key, path)
    this.content.set(path, typeof value === 'string' ? new TextEncoder().encode(value) : value)
  }

  files() {
    return new Map([...this.content.keys()].sort().map(path => [path, this.content.get(path)!]))
  }
}

const uiPath = 'materials/ui3D.material'
const cubemapPath = /^textures\/environment\/overworld_cubemap\/cubemap_[0-5]\.png$/

type Program = {
  path: MaterialPath
  name: string
  vertex: string
  fragment?: string
}

// Pin both stages of each new program. Syntax checks alone cannot rule out
// a modified view-space Z or a terrain fragment that discards opaque pixels.
function allowedPrograms({ modules, target }: StudioPreset, faceSize: number) {
  const programs = new Map<string, Program>()
  programs.set('selection_box', { path: uiPath, name: 'studio_selection_box', vertex: boxVertex })
  for (const suffix of ['alpha', 'opaque', 'level', 'double_sided', 'block_entity']) {
    programs.set('selection_overlay_' + suffix, { path: uiPath, name: 'studio_selection_overlay', vertex: overlayVertex })
  }
  const { skybox, fishing, chunkFade } = modules
  if (skybox?.enabled) {
    const sky = skyboxShaders(skybox, faceSize, target)
    for (const node of ['cubemap', 'skyplane'] as const) {
      programs.set(node, { path: 'materials/sky.material', name: 'studio_skybox_' + node, ...sky[node] })
    }
  }
  if (fishing?.enabled) {
    programs.set('entity_flat_color_line', {
      path: 'materials/entity.material', name: 'studio_fishing_line',
      vertex: fishingVertex(fishing), fragment: fishingFragment(fishing),
    })
  }
  if (chunkFade?.enabled) {
    programs.set('terrain_opaque', {
      path: 'materials/terrain.material', name: 'studio_chunk_fade',
      vertex: chunkVertex(chunkFade), fragment: chunkFragment(chunkFade),
    })
  }
  return programs
}

// Only selection overlays have editable blend factors. The profile owns all
// other state, including depth, variants and the inherited material names.
function checkMaterial({ path, node, changes }: MaterialPatch, programs: Map<string, Program>) {
  const program = programs.get(node)
  if (!program || path !== program.path) throw new Error('Forbidden material target ' + path + ':' + node)
  const overlay = program.name === 'studio_selection_overlay'
  const prefix = 'shaders/' + program.name
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'vertexShader' && value === prefix + '.vertex') continue
    if (key === 'fragmentShader' && value === prefix + '.fragment') continue
    if (overlay && key === 'blendSrc' && (value === 'SourceAlpha' || value === 'DestColor')) continue
    if (overlay && key === 'blendDst' && (value === 'OneMinusSrcAlpha' || value === 'One' || value === 'Zero')) continue
    if (node === 'selection_overlay_opaque' && key === '+defines' &&
        Array.isArray(value) && value.length === 1 && value[0] === 'STUDIO_OPAQUE') continue
    throw new Error('Forbidden material edit ' + node + '.' + key)
  }
  if (!Object.hasOwn(changes, 'vertexShader') || !Object.hasOwn(changes, 'fragmentShader')) {
    throw new Error('Missing shader reference')
  }
  return program
}

export function emitResources(
  fs: VirtualFileSystem, profile: ReturnType<typeof profileFor>, preset: StudioPreset,
  patches: readonly Patch[], bases: BaseEntities = {},
) {
  const materials: MaterialPatch[] = []
  const shaders = new Map<string, string>()
  let player = bases[trailPaths.entity]
  const resources = new Set<string>()
  let faceSize = 0, faceCount = 0
  for (const patch of patches) {
    switch (patch.kind) {
      case 'shader':
        if (/x[_-]?ray|(?:^|[^a-z0-9])esp(?:[^a-z0-9]|$)|DisableDepthTest/i.test(patch.source)) {
          throw new Error('Forbidden shader patch ' + patch.path)
        }
        if (shaders.has(patch.path)) throw new Error('Duplicate shader ' + patch.path)
        shaders.set(patch.path, patch.source)
        break
      case 'material':
        materials.push(patch)
        break
      case 'entity': {
        if (patch.path !== trailPaths.entity) throw new Error('Unsupported entity path ' + patch.path)
        if (player === undefined) {
          player = minimalPlayer
          profile.warnings.push('当前使用精简玩家实体。网易服务器如有自定义动画，请导入对应客户端的原版 player.entity.json 以无损合并。')
        }
        const changes = trailDocuments.entity.safeParse(patch.data)
        if (!changes.success) throw new Error('Forbidden player entity patch')
        player = mergePlayer(player, changes.data)
        resources.add(patch.path)
        break
      }
      case 'animation': {
        if (patch.path !== trailPaths.animation && patch.path !== trailPaths.controller) {
          throw new Error('Unsupported animation path ' + patch.path)
        }
        const schema = patch.path === trailPaths.controller ? trailDocuments.controller : trailDocuments.animation
        if (!schema.safeParse(patch.data).success) throw new Error('Forbidden animation definition ' + patch.path)
        resources.add(patch.path)
        fs.write(patch.path, canonicalJson(patch.data))
        break
      }
      case 'particle':
        if (patch.path !== trailPaths.particle) throw new Error('Unsupported particle path ' + patch.path)
        if (!trailDocuments.particle.safeParse(patch.data).success) throw new Error('Forbidden particle definition')
        resources.add(patch.path)
        fs.write(patch.path, canonicalJson(patch.data))
        break
      case 'texture':
        if (patch.path === trailPaths.texture) {
          validatePng(patch.bytes)
          resources.add(patch.path)
        } else if (preset.modules.skybox?.enabled && cubemapPath.test(patch.path)) {
          validateSkyboxPng(patch.bytes)
          const [width, height] = pngDimensions(patch.bytes)
          faceSize ||= width
          if (width !== faceSize || height !== width * (preset.modules.skybox.dualSky ? 2 : 1)) {
            throw new Error('Mismatched skybox dimensions')
          }
          faceCount++
        } else if (
          (preset.modules.lowFire?.enabled && (patch.path === pvpTexturePaths.fire0 || patch.path === pvpTexturePaths.fire1)) ||
          (preset.modules.glint?.enabled && patch.path === pvpTexturePaths.glint) ||
          (preset.modules.crosshair?.enabled && patch.path === pvpTexturePaths.crosshair)
        ) {
          validatePng(patch.bytes)
        } else {
          throw new Error('Unsupported texture path ' + patch.path)
        }
        fs.write(patch.path, patch.bytes)
        break
      default:
        throw new Error('Unsupported resource patch')
    }
  }
  if (resources.size) {
    for (const path of Object.values(trailPaths)) {
      if (!resources.has(path)) throw new Error('Missing resource ' + path)
    }
    fs.write(trailPaths.entity, JSON.stringify(player))
  }
  if (preset.modules.skybox?.enabled && faceCount !== 6) throw new Error('Missing skybox face')

  const programs = allowedPrograms(preset, faceSize)
  const groups = new Map<MaterialPath, MaterialPatch[]>()
  const used = new Set<string>()
  for (const patch of materials) {
    const program = checkMaterial(patch, programs)
    const group = groups.get(program.path) ?? []
    group.push(patch)
    groups.set(program.path, group)
    if (used.has(program.name)) continue
    const stem = 'shaders/glsl/' + program.name
    const vertex = shaders.get(stem + '.vertex')
    const fragment = shaders.get(stem + '.fragment')
    if (!vertex || !fragment) throw new Error('Missing shader for ' + stem)
    if (vertex !== program.vertex) throw new Error('Forbidden vertex program ' + stem)
    if (program.fragment !== undefined && fragment !== program.fragment) {
      throw new Error('Forbidden fragment program ' + stem)
    }
    validateShaderPair(vertex, fragment)
    fs.write(stem + '.vertex', vertex)
    fs.write(stem + '.fragment', fragment)
    used.add(program.name)
  }
  if (used.size * 2 !== shaders.size) throw new Error('Forbidden or unreferenced shader patch')
  for (const [node, program] of programs) {
    if (program.path !== uiPath && !used.has(program.name)) throw new Error('Missing material node ' + node)
  }

  // Sort files, but retain parent-before-child ordering inside each profile.
  const paths = [...groups.keys()].sort()
  const commonPaths: string[] = []
  for (const path of paths) {
    const document = mergeMaterial({ materials: profile.materials[path] }, groups.get(path)!)
    if (path === 'materials/sky.material') {
      // MCBE sky.material uses legacy flat root without {"materials":{"version":...}} wrapper.
      const { version: _version, ...flat } = document.materials as Record<string, unknown>
      fs.write(path, JSON.stringify(flat, null, 2))
      commonPaths.push(path)
    } else {
      fs.write(path, JSON.stringify(document, null, 2))
      if (path === uiPath) commonPaths.push(path)
    }
  }
  if (commonPaths.length) {
    fs.write('materials/common.json', JSON.stringify(commonPaths.map(path => ({ path }))))
  }
  if (groups.has('materials/entity.material')) {
    // NetEase registers entity materials separately in the RNGL pass, never inside common.json.
    fs.write('materials/rngl.json', JSON.stringify([{ path: 'materials/entity.material' }]))
  }
}
