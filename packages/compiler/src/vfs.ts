import { validateShaderPair } from '@studio/glsl'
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
// scripts, behavior JSON, textures or unreviewed variants can enter a P1 pack.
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

export function emitResources(fs: VirtualFileSystem, profile: ReturnType<typeof profileFor>, patches: readonly Patch[]) {
  const materials: MaterialPatch[] = []
  const shaders = new Map<string, string>()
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
      default:
        throw new Error('Unsupported P1 resource patch ' + patch.path)
    }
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
