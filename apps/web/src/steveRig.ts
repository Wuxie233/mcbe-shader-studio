import * as THREE from 'three'

const PX_TO_BLOCK = 1 / 16
const SKIN_SIZE = 64
const PLAYER_SCALE = 0.9375

type Rgba = readonly [number, number, number, number]

export interface SteveRig {
  readonly group: THREE.Group
  readonly bones: {
    readonly root: THREE.Group
    readonly waist: THREE.Group
    readonly body: THREE.Group
    readonly head: THREE.Group
    readonly leftArm: THREE.Group
    readonly rightArm: THREE.Group
    readonly leftLeg: THREE.Group
    readonly rightLeg: THREE.Group
  }
  update(dt: number, simTime: number, walking: boolean, speedBlocksPerSec?: number): void
  dispose(): void
}

function fillRectRgba(
  rgba: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: Rgba,
): void {
  const [r, g, b, a] = color
  for (let py = y; py < y + h; py++) {
    if (py < 0 || py >= SKIN_SIZE) continue
    for (let px = x; px < x + w; px++) {
      if (px < 0 || px >= width) continue
      const idx = (py * width + px) * 4
      rgba[idx] = r
      rgba[idx + 1] = g
      rgba[idx + 2] = b
      rgba[idx + 3] = a
    }
  }
}

/**
 * Procedural MIT-safe 64×64 Steve skin CanvasTexture laid out with Bedrock 64×64 UVs
 * (`flipY = false`, so v = 0 is the top edge of the texture).
 */
export function createSteveSkinTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = SKIN_SIZE
  canvas.height = SKIN_SIZE
  const ctx = canvas.getContext('2d')

  if (ctx) {
    const img = ctx.createImageData(SKIN_SIZE, SKIN_SIZE)
    const rgba = img.data

    const skin: Rgba = [208, 164, 130, 255]
    const skinShade: Rgba = [188, 142, 108, 255]
    const hair: Rgba = [74, 48, 30, 255]
    const hairHighlight: Rgba = [92, 61, 39, 255]
    const brow: Rgba = [64, 42, 26, 255]
    const eyeWhite: Rgba = [245, 245, 248, 255]
    const eyeIris: Rgba = [78, 62, 152, 255]
    const mouth: Rgba = [138, 86, 68, 255]
    const shirt: Rgba = [0, 166, 174, 255]
    const shirtShade: Rgba = [0, 140, 148, 255]
    const pants: Rgba = [52, 64, 146, 255]
    const boots: Rgba = [96, 96, 104, 255]

    // Head base UV (0..32, 0..16)
    fillRectRgba(rgba, SKIN_SIZE, 8, 0, 8, 8, hair) // top
    fillRectRgba(rgba, SKIN_SIZE, 16, 0, 8, 8, skinShade) // bottom
    fillRectRgba(rgba, SKIN_SIZE, 0, 8, 8, 8, skin) // right side (+X / west)
    fillRectRgba(rgba, SKIN_SIZE, 8, 8, 8, 8, skin) // front face (-Z / north)
    fillRectRgba(rgba, SKIN_SIZE, 16, 8, 8, 8, skin) // left side (-X / east)
    fillRectRgba(rgba, SKIN_SIZE, 24, 8, 8, 8, hair) // back (+Z / south)

    // Hair fringe & sideburns
    fillRectRgba(rgba, SKIN_SIZE, 0, 8, 8, 3, hair)
    fillRectRgba(rgba, SKIN_SIZE, 8, 8, 8, 2, hair)
    fillRectRgba(rgba, SKIN_SIZE, 16, 8, 8, 3, hair)
    fillRectRgba(rgba, SKIN_SIZE, 8, 10, 1, 1, hair)
    fillRectRgba(rgba, SKIN_SIZE, 15, 10, 1, 1, hair)

    // Brows, eyes, nose & mouth on front face (8..16, 8..16)
    fillRectRgba(rgba, SKIN_SIZE, 9, 10, 2, 1, brow)
    fillRectRgba(rgba, SKIN_SIZE, 13, 10, 2, 1, brow)
    fillRectRgba(rgba, SKIN_SIZE, 9, 11, 1, 1, eyeWhite)
    fillRectRgba(rgba, SKIN_SIZE, 10, 11, 1, 1, eyeIris)
    fillRectRgba(rgba, SKIN_SIZE, 13, 11, 1, 1, eyeIris)
    fillRectRgba(rgba, SKIN_SIZE, 14, 11, 1, 1, eyeWhite)
    fillRectRgba(rgba, SKIN_SIZE, 11, 12, 2, 1, skinShade)
    fillRectRgba(rgba, SKIN_SIZE, 10, 14, 4, 1, mouth)

    // Subtle hat/hair overlay layer UV (32..64, 0..16) — sparse hair tuft rim, face left transparent
    fillRectRgba(rgba, SKIN_SIZE, 40, 0, 8, 8, hairHighlight) // top hair texture
    fillRectRgba(rgba, SKIN_SIZE, 41, 1, 6, 6, hair)
    fillRectRgba(rgba, SKIN_SIZE, 40, 8, 8, 1, hairHighlight) // forehead rim
    fillRectRgba(rgba, SKIN_SIZE, 40, 9, 1, 1, hair)
    fillRectRgba(rgba, SKIN_SIZE, 47, 9, 1, 1, hair)
    fillRectRgba(rgba, SKIN_SIZE, 32, 8, 8, 2, hair) // side rim
    fillRectRgba(rgba, SKIN_SIZE, 48, 8, 8, 2, hair)
    fillRectRgba(rgba, SKIN_SIZE, 56, 8, 8, 3, hair) // back hair rim

    // Body UV (16..40, 16..32)
    fillRectRgba(rgba, SKIN_SIZE, 20, 16, 8, 4, shirtShade)
    fillRectRgba(rgba, SKIN_SIZE, 28, 16, 8, 4, pants)
    fillRectRgba(rgba, SKIN_SIZE, 16, 20, 24, 12, shirt)
    fillRectRgba(rgba, SKIN_SIZE, 22, 20, 4, 2, skin) // collar V

    // Right arm UV (40..56, 16..32)
    fillRectRgba(rgba, SKIN_SIZE, 44, 16, 4, 4, shirt)
    fillRectRgba(rgba, SKIN_SIZE, 48, 16, 4, 4, skinShade)
    fillRectRgba(rgba, SKIN_SIZE, 40, 20, 16, 5, shirt)
    fillRectRgba(rgba, SKIN_SIZE, 40, 25, 16, 7, skin)

    // Left arm UV (32..48, 48..64)
    fillRectRgba(rgba, SKIN_SIZE, 36, 48, 4, 4, shirt)
    fillRectRgba(rgba, SKIN_SIZE, 40, 48, 4, 4, skinShade)
    fillRectRgba(rgba, SKIN_SIZE, 32, 52, 16, 5, shirt)
    fillRectRgba(rgba, SKIN_SIZE, 32, 57, 16, 7, skin)

    // Right leg UV (0..16, 16..32)
    fillRectRgba(rgba, SKIN_SIZE, 4, 16, 4, 4, pants)
    fillRectRgba(rgba, SKIN_SIZE, 8, 16, 4, 4, boots)
    fillRectRgba(rgba, SKIN_SIZE, 0, 20, 16, 9, pants)
    fillRectRgba(rgba, SKIN_SIZE, 0, 29, 16, 3, boots)

    // Left leg UV (16..32, 48..64)
    fillRectRgba(rgba, SKIN_SIZE, 20, 48, 4, 4, pants)
    fillRectRgba(rgba, SKIN_SIZE, 24, 48, 4, 4, boots)
    fillRectRgba(rgba, SKIN_SIZE, 16, 52, 16, 9, pants)
    fillRectRgba(rgba, SKIN_SIZE, 16, 61, 16, 3, boots)

    ctx.putImageData(img, 0, 0)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = false
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.generateMipmaps = false
  tex.needsUpdate = true

  if (ctx && typeof Image !== 'undefined') {
    const img = new Image()
    img.onload = () => {
      ctx.clearRect(0, 0, SKIN_SIZE, SKIN_SIZE)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, SKIN_SIZE, SKIN_SIZE)
      tex.needsUpdate = true
    }
    img.src = '/vanilla/steve.png'
  }
  return tex
}

/**
 * Builds a Three.js BoxGeometry with exact Bedrock 64×64 box UV mapping across all 6 faces
 * (`+X, -X, +Y, -Y, +Z, -Z`), assuming `flipY = false` on the skin texture.
 */
export function createBedrockBoxGeometry(
  dx: number,
  dy: number,
  dz: number,
  u: number,
  v: number,
  inflate = 0,
  texW = SKIN_SIZE,
  texH = SKIN_SIZE,
): THREE.BoxGeometry {
  const geom = new THREE.BoxGeometry(
    (dx + inflate * 2) * PX_TO_BLOCK,
    (dy + inflate * 2) * PX_TO_BLOCK,
    (dz + inflate * 2) * PX_TO_BLOCK,
  )

  const uDx = Math.floor(dx)
  const uDy = Math.floor(dy)
  const uDz = Math.floor(dz)
  const uvAttr = geom.attributes.uv as THREE.BufferAttribute

  const setFaceRect = (
    faceIndex: number,
    pu0: number,
    pv0: number,
    pw: number,
    ph: number,
    invertTopBottom = false,
  ): void => {
    const uLeft = pu0 / texW
    const uRight = (pu0 + pw) / texW
    const vTop = pv0 / texH
    const vBottom = (pv0 + ph) / texH
    const base = faceIndex * 4

    if (invertTopBottom) {
      // Three.js +Y and -Y faces have vertices ordered [(-X, -Z/+Z), (+X, -Z/+Z), (-X, +Z/-Z), (+X, +Z/-Z)]
      // relative to Bedrock's north(-Z)-facing convention.
      uvAttr.setXY(base + 0, uRight, vBottom)
      uvAttr.setXY(base + 1, uLeft, vBottom)
      uvAttr.setXY(base + 2, uRight, vTop)
      uvAttr.setXY(base + 3, uLeft, vTop)
    } else {
      // Three.js side faces are ordered [TL, TR, BL, BR]
      uvAttr.setXY(base + 0, uLeft, vTop)
      uvAttr.setXY(base + 1, uRight, vTop)
      uvAttr.setXY(base + 2, uLeft, vBottom)
      uvAttr.setXY(base + 3, uRight, vBottom)
    }
  }

  // Face 0: +X (Bedrock west: right side of Steve when facing -Z)
  setFaceRect(0, u, v + uDz, uDz, uDy)
  // Face 1: -X (Bedrock east: left side of Steve when facing -Z)
  setFaceRect(1, u + uDz + uDx, v + uDz, uDz, uDy)
  // Face 2: +Y (Bedrock up)
  setFaceRect(2, u + uDz, v, uDx, uDz, true)
  // Face 3: -Y (Bedrock down)
  setFaceRect(3, u + uDz + uDx, v, uDx, uDz, true)
  // Face 4: +Z (Bedrock south: back of Steve)
  setFaceRect(4, u + uDz + uDx + uDz, v + uDz, uDx, uDy)
  // Face 5: -Z (Bedrock north: front face of Steve)
  setFaceRect(5, u + uDz, v + uDz, uDx, uDy)

  uvAttr.needsUpdate = true
  return geom
}

function createHatOverlayMaterial(baseMaterial: THREE.Material): THREE.Material {
  if (baseMaterial instanceof THREE.ShaderMaterial) {
    if (baseMaterial.fragmentShader.includes('discard')) {
      return baseMaterial
    }
    const cloned = baseMaterial.clone()
    // Keep uniform references shared so caller daylight/studio updates stay in sync.
    cloned.uniforms = baseMaterial.uniforms
    cloned.fragmentShader = cloned.fragmentShader.replace(
      'vec4 texel = texture2D(uMap, vUv);',
      'vec4 texel = texture2D(uMap, vUv);\n        if (texel.a < 0.5) discard;',
    )
    cloned.side = THREE.DoubleSide
    return cloned
  }

  const cloned = baseMaterial.clone()
  if ('alphaTest' in cloned) {
    ;(cloned as THREE.MeshLambertMaterial).alphaTest = 0.5
  }
  cloned.side = THREE.DoubleSide
  return cloned
}

/**
 * Builds an authentic Bedrock `geometry.humanoid.custom` Steve rig with exact joint pivots,
 * 0.9375 entity render scale (feet at y = 0), and Bedrock Molang walk + idle animation.
 */
export function createSteveRig(
  materialFactory: (tex: THREE.Texture) => THREE.Material,
): SteveRig {
  const skinTexture = createSteveSkinTexture()
  const baseMaterial = materialFactory(skinTexture)
  const hatMaterial = createHatOverlayMaterial(baseMaterial)

  const geometries: THREE.BufferGeometry[] = []
  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g)
    return g
  }

  const root = new THREE.Group()
  root.name = 'steve:root'
  root.scale.setScalar(PLAYER_SCALE)

  // Waist (pivot [0, 12, 0] relative to root [0, 0, 0])
  const waist = new THREE.Group()
  waist.name = 'steve:waist'
  waist.position.set(0, 12 * PX_TO_BLOCK, 0)
  root.add(waist)

  // Body (pivot [0, 24, 0] relative to waist [0, 12, 0] -> +12px)
  const body = new THREE.Group()
  body.name = 'steve:body'
  body.position.set(0, 12 * PX_TO_BLOCK, 0)
  waist.add(body)

  const bodyMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(8, 12, 4, 16, 16)),
    baseMaterial,
  )
  bodyMesh.position.set(0, -6 * PX_TO_BLOCK, 0)
  body.add(bodyMesh)

  // Head (pivot [0, 24, 0] relative to body [0, 24, 0] -> 0)
  const head = new THREE.Group()
  head.name = 'steve:head'
  body.add(head)

  const headMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(8, 8, 8, 0, 0)),
    baseMaterial,
  )
  headMesh.position.set(0, 4 * PX_TO_BLOCK, 0)
  head.add(headMesh)

  const hatMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(8, 8, 8, 32, 0, 0.5)),
    hatMaterial,
  )
  hatMesh.position.set(0, 4 * PX_TO_BLOCK, 0)
  head.add(hatMesh)

  // Left arm (pivot [5, 22, 0] relative to body [0, 24, 0] -> [5, -2, 0])
  // Cube origin [4, 12, -2], size [4, 12, 4] -> center [6, 18, 0] -> offset [1, -4, 0]
  const leftArm = new THREE.Group()
  leftArm.name = 'steve:leftArm'
  leftArm.position.set(5 * PX_TO_BLOCK, -2 * PX_TO_BLOCK, 0)
  body.add(leftArm)

  const leftArmMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(4, 12, 4, 32, 48)),
    baseMaterial,
  )
  leftArmMesh.position.set(1 * PX_TO_BLOCK, -4 * PX_TO_BLOCK, 0)
  leftArm.add(leftArmMesh)

  // Right arm (pivot [-5, 22, 0] relative to body [0, 24, 0] -> [-5, -2, 0])
  // Cube origin [-8, 12, -2], size [4, 12, 4] -> center [-6, 18, 0] -> offset [-1, -4, 0]
  const rightArm = new THREE.Group()
  rightArm.name = 'steve:rightArm'
  rightArm.position.set(-5 * PX_TO_BLOCK, -2 * PX_TO_BLOCK, 0)
  body.add(rightArm)

  const rightArmMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(4, 12, 4, 40, 16)),
    baseMaterial,
  )
  rightArmMesh.position.set(-1 * PX_TO_BLOCK, -4 * PX_TO_BLOCK, 0)
  rightArm.add(rightArmMesh)

  // Left leg (pivot [1.9, 12, 0] relative to root [0, 0, 0])
  // Cube origin [-0.1, 0, -2], size [4, 12, 4] -> center [1.9, 6, 0] -> offset [0, -6, 0]
  const leftLeg = new THREE.Group()
  leftLeg.name = 'steve:leftLeg'
  leftLeg.position.set(1.9 * PX_TO_BLOCK, 12 * PX_TO_BLOCK, 0)
  root.add(leftLeg)

  const leftLegMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(4, 12, 4, 16, 48)),
    baseMaterial,
  )
  leftLegMesh.position.set(0, -6 * PX_TO_BLOCK, 0)
  leftLeg.add(leftLegMesh)

  // Right leg (pivot [-1.9, 12, 0] relative to root [0, 0, 0])
  // Cube origin [-3.9, 0, -2], size [4, 12, 4] -> center [-1.9, 6, 0] -> offset [0, -6, 0]
  const rightLeg = new THREE.Group()
  rightLeg.name = 'steve:rightLeg'
  rightLeg.position.set(-1.9 * PX_TO_BLOCK, 12 * PX_TO_BLOCK, 0)
  root.add(rightLeg)

  const rightLegMesh = new THREE.Mesh(
    trackGeom(createBedrockBoxGeometry(4, 12, 4, 0, 16)),
    baseMaterial,
  )
  rightLegMesh.position.set(0, -6 * PX_TO_BLOCK, 0)
  rightLeg.add(rightLegMesh)

  let smoothSpeed = 0
  let distMoved = 0

  const update = (
    dt: number,
    simTime: number,
    walking: boolean,
    speedBlocksPerSec = 4.317,
  ): void => {
    const safeDt = Math.max(0, Math.min(dt, 0.1))
    // Bedrock modified_move_speed is ~0.45–0.60 at normal walk speed (4.317 b/s)
    const targetSpeed = walking ? Math.min(0.6, Math.max(0.35, (speedBlocksPerSec / 4.317) * 0.58)) : 0.0
    const damp = 1 - Math.exp(-safeDt * 10)
    smoothSpeed += (targetSpeed - smoothSpeed) * damp
    if (!walking && smoothSpeed < 0.001) {
      smoothSpeed = 0
    }

    distMoved += safeDt * speedBlocksPerSec * smoothSpeed

    // Exact Bedrock Molang humanoid walk swing
    const tcos0 = Math.cos(distMoved * 0.6662) * smoothSpeed * 1.0
    leftArm.rotation.x = tcos0
    rightArm.rotation.x = -tcos0
    leftLeg.rotation.x = -tcos0 * 1.4
    rightLeg.rotation.x = tcos0 * 1.4

    // Exact Bedrock idle breathing arm bob
    const armBob = Math.cos(simTime * 1.801) * 0.05 + 0.05
    leftArm.rotation.z = -armBob
    rightArm.rotation.z = armBob

    // Subtle idle head look
    head.rotation.y = Math.sin(simTime * 0.55) * 0.14
    head.rotation.x = Math.sin(simTime * 0.37) * 0.04
  }

  const dispose = (): void => {
    for (const g of geometries) g.dispose()
    if (hatMaterial !== baseMaterial) {
      hatMaterial.dispose()
    }
    baseMaterial.dispose()
    skinTexture.dispose()
  }

  return {
    group: root,
    bones: { root, waist, body, head, leftArm, rightArm, leftLeg, rightLeg },
    update,
    dispose,
  }
}
