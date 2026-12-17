import * as THREE from 'three'

type Rgba = readonly [number, number, number, number]

export interface BedrockBobberRig {
  readonly group: THREE.Group
  readonly bobberGroup: THREE.Group
  update(simTime: number): void
  dispose(): void
}

/**
 * Extrudes an RGBA pixel sprite into a 3D voxel mesh of thickness `scale / 16` (`±scale / 32`),
 * emitting front (`+Z`), back (`-Z`), and exposed boundary side walls (`±X`, `±Y`) for pixels
 * with `alpha >= 128`. Includes `position`, `normal`, and `uv` attributes matching default
 * Three.js `CanvasTexture` orientation (`flipY = true`).
 */
export function createExtrudedSpriteGeometry(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  scale = 1,
): THREE.BufferGeometry {
  const halfZ = (scale / 16) * 0.5
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  let vertexCount = 0

  const isOpaque = (x: number, y: number): boolean => {
    if (x < 0 || x >= width || y < 0 || y >= height) return false
    return rgba[(y * width + x) * 4 + 3] >= 128
  }

  const pushQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    n: readonly [number, number, number],
    uv0: readonly [number, number],
    uv1: readonly [number, number],
    uv2: readonly [number, number],
    uv3: readonly [number, number],
  ): void => {
    const base = vertexCount
    positions.push(
      p0[0], p0[1], p0[2],
      p1[0], p1[1], p1[2],
      p2[0], p2[1], p2[2],
      p3[0], p3[1], p3[2],
    )
    normals.push(
      n[0], n[1], n[2],
      n[0], n[1], n[2],
      n[0], n[1], n[2],
      n[0], n[1], n[2],
    )
    uvs.push(
      uv0[0], uv0[1],
      uv1[0], uv1[1],
      uv2[0], uv2[1],
      uv3[0], uv3[1],
    )
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    vertexCount += 4
  }

  for (let y = 0; y < height; y++) {
    const yTop = (0.5 - y / height) * scale
    const yBot = (0.5 - (y + 1) / height) * scale
    const vTop = 1 - y / height
    const vBot = 1 - (y + 1) / height
    const vMid = 1 - (y + 0.5) / height

    for (let x = 0; x < width; x++) {
      if (!isOpaque(x, y)) continue

      const x0 = (x / width - 0.5) * scale
      const x1 = ((x + 1) / width - 0.5) * scale
      const u0 = x / width
      const u1 = (x + 1) / width
      const uMid = (x + 0.5) / width
      const sideUv: readonly [number, number] = [uMid, vMid]

      // Front face (+Z)
      pushQuad(
        [x0, yBot, halfZ],
        [x1, yBot, halfZ],
        [x1, yTop, halfZ],
        [x0, yTop, halfZ],
        [0, 0, 1],
        [u0, vBot],
        [u1, vBot],
        [u1, vTop],
        [u0, vTop],
      )

      // Back face (-Z)
      pushQuad(
        [x1, yBot, -halfZ],
        [x0, yBot, -halfZ],
        [x0, yTop, -halfZ],
        [x1, yTop, -halfZ],
        [0, 0, -1],
        [u1, vBot],
        [u0, vBot],
        [u0, vTop],
        [u1, vTop],
      )

      // Exposed -X wall
      if (!isOpaque(x - 1, y)) {
        pushQuad(
          [x0, yBot, -halfZ],
          [x0, yBot, halfZ],
          [x0, yTop, halfZ],
          [x0, yTop, -halfZ],
          [-1, 0, 0],
          sideUv,
          sideUv,
          sideUv,
          sideUv,
        )
      }

      // Exposed +X wall
      if (!isOpaque(x + 1, y)) {
        pushQuad(
          [x1, yBot, halfZ],
          [x1, yBot, -halfZ],
          [x1, yTop, -halfZ],
          [x1, yTop, halfZ],
          [1, 0, 0],
          sideUv,
          sideUv,
          sideUv,
          sideUv,
        )
      }

      // Exposed +Y wall
      if (!isOpaque(x, y - 1)) {
        pushQuad(
          [x0, yTop, halfZ],
          [x1, yTop, halfZ],
          [x1, yTop, -halfZ],
          [x0, yTop, -halfZ],
          [0, 1, 0],
          sideUv,
          sideUv,
          sideUv,
          sideUv,
        )
      }

      // Exposed -Y wall
      if (!isOpaque(x, y + 1)) {
        pushQuad(
          [x0, yBot, -halfZ],
          [x1, yBot, -halfZ],
          [x1, yBot, halfZ],
          [x0, yBot, halfZ],
          [0, -1, 0],
          sideUv,
          sideUv,
          sideUv,
          sideUv,
        )
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

function rasterizePixelArt(
  rows: readonly string[],
  palette: Readonly<Record<string, Rgba>>,
): Uint8ClampedArray {
  const size = rows.length
  const rgba = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    const row = rows[y]
    for (let x = 0; x < size; x++) {
      const ch = row[x]
      const col = palette[ch]
      if (!col) continue
      const idx = (y * size + x) * 4
      rgba[idx] = col[0]
      rgba[idx + 1] = col[1]
      rgba[idx + 2] = col[2]
      rgba[idx + 3] = col[3]
    }
  }
  return rgba
}

function rgbaToCanvasTexture(rgba: Uint8ClampedArray, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const img = ctx.createImageData(size, size)
    img.data.set(rgba)
    ctx.putImageData(img, 0, 0)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

// 100% original procedural 16×16 diamond sword pixel art
const DIAMOND_SWORD_ROWS: readonly string[] = [
  '.............OO.',
  '............OHBO',
  '...........OHBCO',
  '..........OHBCO.',
  '.........OHBCO..',
  '........OHBCO...',
  '.......OHBCO....',
  '..GG..OHBCO.....',
  '...GgOHBCO......',
  '....gGBCO.......',
  '....WGgO........',
  '...wWGgG........',
  '..wW..gG........',
  '.pW.............',
  '.Pp.............',
  '................',
]

const DIAMOND_SWORD_PALETTE: Readonly<Record<string, Rgba>> = {
  O: [18, 89, 94, 255],    // dark teal outline
  H: [176, 255, 248, 255], // bright cyan edge highlight
  B: [68, 232, 220, 255],  // core diamond cyan
  C: [34, 178, 172, 255],  // blade shadow
  G: [242, 201, 76, 255],  // golden guard highlight
  g: [184, 134, 40, 255],  // golden guard shadow
  W: [128, 82, 42, 255],   // wooden hilt
  w: [86, 52, 26, 255],    // wooden hilt shade
  P: [242, 201, 76, 255],  // gold pommel
  p: [34, 178, 172, 255],  // diamond pommel inlay
}

let cachedSwordRgba: Uint8ClampedArray | null = null
function getDiamondSwordRgba(): Uint8ClampedArray {
  if (!cachedSwordRgba) {
    cachedSwordRgba = rasterizePixelArt(DIAMOND_SWORD_ROWS, DIAMOND_SWORD_PALETTE)
  }
  return cachedSwordRgba
}

/**
 * Crisp 16×16 procedural pixel-art diamond sword texture.
 */
export function createDiamondSwordTexture(): THREE.CanvasTexture {
  return rgbaToCanvasTexture(getDiamondSwordRgba(), 16)
}

/**
 * 3D extruded voxel geometry matching `createDiamondSwordTexture()`.
 */
export function createExtrudedSwordGeometry(scale = 1): THREE.BufferGeometry {
  return createExtrudedSpriteGeometry(getDiamondSwordRgba(), 16, 16, scale)
}

// 100% original procedural 16×16 fishing rod pixel art
const FISHING_ROD_ROWS: readonly string[] = [
  '.............w..',
  '............wW..',
  '...........wWs..',
  '..........wW.s..',
  '.........wW..s..',
  '........wW...s..',
  '.......wW....s..',
  '......wW.....s..',
  '.....wW......s..',
  '....wW.......s..',
  '...wW.......ss..',
  '..bW........h...',
  '.bB.............',
  '.B..............',
  '................',
  '................',
]

const FISHING_ROD_PALETTE: Readonly<Record<string, Rgba>> = {
  W: [148, 100, 56, 255],  // warm rod wood
  w: [94, 58, 28, 255],    // dark rod wood
  B: [122, 78, 40, 255],   // grip base
  b: [74, 44, 20, 255],    // grip shade
  s: [224, 228, 234, 255], // taut fishing string
  h: [172, 180, 190, 255], // metal hook glint
}

let cachedRodRgba: Uint8ClampedArray | null = null
function getFishingRodRgba(): Uint8ClampedArray {
  if (!cachedRodRgba) {
    cachedRodRgba = rasterizePixelArt(FISHING_ROD_ROWS, FISHING_ROD_PALETTE)
  }
  return cachedRodRgba
}

/**
 * Crisp 16×16 procedural pixel-art wooden fishing rod texture.
 */
export function createFishingRodTexture(): THREE.CanvasTexture {
  return rgbaToCanvasTexture(getFishingRodRgba(), 16)
}

/**
 * 3D extruded voxel geometry matching `createFishingRodTexture()`.
 */
export function createExtrudedFishingRodGeometry(scale = 1): THREE.BufferGeometry {
  return createExtrudedSpriteGeometry(getFishingRodRgba(), 16, 16, scale)
}

function createSolidColorTexture(r: number, g: number, b: number): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255])
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Builds a Bedrock-authentic fishing bobber rig (red top float, white bottom float,
 * dark metal hook stem below, and a translucent Bedrock Plains `#44AFF5` water patch).
 */
/**
 * Loads a real vanilla 16×16 item PNG into a CanvasTexture and rebuilds the
 * target mesh's extruded voxel BufferGeometry to match the real pixel silhouette.
 */
export function loadVanillaExtrudedItem(
  url: string,
  tex: THREE.CanvasTexture,
  mesh: THREE.Mesh,
  scale: number,
  isCancelled: () => boolean,
): void {
  if (typeof Image === 'undefined') return
  const img = new Image()
  img.onload = () => {
    if (isCancelled()) return
    const canvas = tex.image as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    tex.needsUpdate = true
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const nextGeom = createExtrudedSpriteGeometry(data, canvas.width, canvas.height, scale)
    mesh.geometry.dispose()
    mesh.geometry = nextGeom
  }
  img.src = url
}

export function createBedrockBobberRig(
  materialFactory?: (tex: THREE.Texture) => THREE.Material,
): BedrockBobberRig {
  const group = new THREE.Group()
  group.name = 'bedrock:bobberRig'

  const bobberGroup = new THREE.Group()
  bobberGroup.name = 'bedrock:bobberFloat'
  group.add(bobberGroup)

  const textures: THREE.Texture[] = []
  const materials: THREE.Material[] = []
  const geometries: THREE.BufferGeometry[] = []

  const makeMat = (r: number, g: number, b: number): THREE.Material => {
    if (materialFactory) {
      const tex = createSolidColorTexture(r, g, b)
      textures.push(tex)
      const mat = materialFactory(tex)
      materials.push(mat)
      return mat
    }
    const mat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(r / 255, g / 255, b / 255),
    })
    materials.push(mat)
    return mat
  }

  const redMat = makeMat(224, 46, 41)
  const whiteMat = makeMat(242, 242, 242)
  const hookMat = makeMat(41, 41, 46)

  // Red top float box: [-0.09, 0.05, -0.09] .. [0.09, 0.14, 0.09]
  const topGeom = new THREE.BoxGeometry(0.18, 0.09, 0.18)
  geometries.push(topGeom)
  const topMesh = new THREE.Mesh(topGeom, redMat)
  topMesh.position.set(0, 0.095, 0)
  bobberGroup.add(topMesh)

  // White bottom float box: [-0.09, -0.04, -0.09] .. [0.09, 0.05, 0.09]
  const bottomGeom = new THREE.BoxGeometry(0.18, 0.09, 0.18)
  geometries.push(bottomGeom)
  const bottomMesh = new THREE.Mesh(bottomGeom, whiteMat)
  bottomMesh.position.set(0, 0.005, 0)
  bobberGroup.add(bottomMesh)

  // Dark metal hook stem below: [-0.018, -0.16, -0.018] .. [0.018, -0.04, 0.018]
  const stemGeom = new THREE.BoxGeometry(0.036, 0.12, 0.036)
  geometries.push(stemGeom)
  const stemMesh = new THREE.Mesh(stemGeom, hookMat)
  stemMesh.position.set(0, -0.1, 0)
  bobberGroup.add(stemMesh)

  // Small hook barb at bottom of stem
  const barbGeom = new THREE.BoxGeometry(0.06, 0.028, 0.028)
  geometries.push(barbGeom)
  const barbMesh = new THREE.Mesh(barbGeom, hookMat)
  barbMesh.position.set(0.02, -0.155, 0)
  bobberGroup.add(barbMesh)

  // Translucent Bedrock Plains water patch (#44AFF5) underneath
  const waterGeom = new THREE.PlaneGeometry(1.1, 1.1)
  geometries.push(waterGeom)
  const waterMat = new THREE.MeshBasicMaterial({
    color: 0x3b9ee8,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  materials.push(waterMat)
  const waterMesh = new THREE.Mesh(waterGeom, waterMat)
  waterMesh.rotation.x = -Math.PI / 2
  waterMesh.position.set(0, 0, 0)
  group.add(waterMesh)

  const update = (simTime: number): void => {
    bobberGroup.position.y = 0.025 * Math.sin(simTime * 4.2)
  }

  const dispose = (): void => {
    for (const g of geometries) g.dispose()
    for (const m of materials) m.dispose()
    for (const t of textures) t.dispose()
  }

  return { group, bobberGroup, update, dispose }
}

class ParabolicLineCurve extends THREE.Curve<THREE.Vector3> {
  private readonly start: THREE.Vector3
  private readonly end: THREE.Vector3
  private readonly sagAmount: number

  constructor(start: THREE.Vector3, end: THREE.Vector3, sagAmount: number) {
    super()
    this.start = start.clone()
    this.end = end.clone()
    this.sagAmount = sagAmount
  }

  override getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    optionalTarget.lerpVectors(this.start, this.end, t)
    optionalTarget.y -= this.sagAmount * 4 * t * (1 - t)
    return optionalTarget
  }
}

/**
 * Builds a thin parabolic TubeGeometry connecting `startPt` (bobber) to `endPt` (rod tip)
 * with a custom `aDistance` float vertex attribute storing the pre-sag distance from `startPt`,
 * matching `packages/modules/fishing/src/shaders.ts` for `studio_palette(vec3(vDistance, 0.0, 0.0), uTime)`.
 */
export function createParabolicLineGeometry(
  startPt: THREE.Vector3,
  endPt: THREE.Vector3,
  sagAmount: number,
  radius = 0.012,
  tubularSegments = 48,
  radialSegments = 6,
): THREE.BufferGeometry {
  const curve = new ParabolicLineCurve(startPt, endPt, sagAmount)
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false)

  const totalDist = startPt.distanceTo(endPt)
  const uvAttr = geometry.attributes.uv as THREE.BufferAttribute
  const distances = new Float32Array(uvAttr.count)
  for (let i = 0; i < uvAttr.count; i++) {
    distances[i] = uvAttr.getX(i) * totalDist
  }
  geometry.setAttribute('aDistance', new THREE.BufferAttribute(distances, 1))
  return geometry
}
