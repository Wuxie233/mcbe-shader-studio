import { validateShaderPair } from '@studio/glsl'
import { canonicalJson, trailDocuments, trailPaths, validatePng } from '@studio/schema'
import { mergePlayer, minimalPlayer, type BaseEntities } from './entity'
import { boxVertex, overlayVertex } from '@studio/selection'
import type { MaterialPatch, Patch } from './ir'
import { mergeMaterial } from './material'
import type { profileFor } from './profile'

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
const shaderPath = /^shaders\/glsl\/studio_selection_(box|overlay)\.(vertex|fragment)$/

// Explicit write surface. No raw states, depth/stencil settings, custom parents,
// scripts, behavior JSON or unreviewed variants can enter the material table.
function checkMaterial({ path, node, changes }: MaterialPatch) {
  const box = node === 'selection_box'
  if (path !== uiPath || (!box && !/^selection_overlay_(?:alpha|opaque|level|double_sided|block_entity)$/.test(node))) {
    throw new Error('Forbidden material target ' + path + ':' + node)
  }
  const prefix = 'shaders/studio_selection_' + (box ? 'box' : 'overlay')
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'vertexShader' && value === prefix + '.vertex') continue
    if (key === 'fragmentShader' && value === prefix + '.fragment') continue
    if (!box && key === 'blendSrc' && (value === 'SourceAlpha' || value === 'DestColor')) continue
    if (!box && key === 'blendDst' && (value === 'OneMinusSrcAlpha' || value === 'One' || value === 'Zero')) continue
    if (node === 'selection_overlay_opaque' && key === '+defines' &&
        Array.isArray(value) && value.length === 1 && value[0] === 'STUDIO_OPAQUE') continue
    throw new Error('Forbidden material edit ' + node + '.' + key)
  }
}

export function emitResources(
  fs: VirtualFileSystem, profile: ReturnType<typeof profileFor>, patches: readonly Patch[], bases: BaseEntities = {},
) {
  const materials: MaterialPatch[] = []
  const shaders = new Map<string, string>()
  let player = bases[trailPaths.entity]
  const resources = new Set<string>()
  for (const patch of patches) {
    switch (patch.kind) {
      case 'shader': {
        const match = shaderPath.exec(patch.path)
        if (!match || /x[_-]?ray|(?:^|[^a-z0-9])esp(?:[^a-z0-9]|$)|DisableDepthTest/i.test(patch.source)) {
          throw new Error('Forbidden shader patch ' + patch.path)
        }
        // A syntactically valid projection could still use a modified view-space Z.
        if (match[2] === 'vertex' && patch.source !== (match[1] === 'box' ? boxVertex : overlayVertex)) {
          throw new Error('Forbidden selection vertex program')
        }
        fs.write(patch.path, patch.source)
        shaders.set(patch.path, patch.source)
        break
      }
      case 'material':
        checkMaterial(patch)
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
        if (patch.path !== trailPaths.texture) throw new Error('Unsupported texture path ' + patch.path)
        validatePng(patch.bytes)
        resources.add(patch.path)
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
  const used = new Set<string>()
  const document = mergeMaterial({ materials: profile.materials }, materials)
  const stage = (ref: string) => {
    const path = ref.replace(/^shaders\//, 'shaders/glsl/')
    const source = shaders.get(path)
    if (!source) throw new Error('Missing shader ' + path)
    used.add(ref)
    return source
  }
  for (const { changes: { vertexShader, fragmentShader } } of materials) {
    if (typeof vertexShader !== 'string' || typeof fragmentShader !== 'string') {
      throw new Error('Missing shader reference')
    }
    if (used.has(vertexShader) && used.has(fragmentShader)) continue
    validateShaderPair(stage(vertexShader), stage(fragmentShader))
  }
  if (used.size !== shaders.size) throw new Error('Unreferenced shader patch')
  if (materials.length) {
    // Preserve profile order (parents first), including the variant array order.
    fs.write(uiPath, JSON.stringify(document, null, 2))
    fs.write('materials/common.json', JSON.stringify([{ path: uiPath }]))
  }
}
