import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { borderMask, faceCoordFromPosition, orientedFaceCoordFromPosition, palette } from '@studio/glsl'
import { crosshairPng, fireStripPng, glintPng } from '@studio/pvp-textures'
import { overlayPattern } from '@studio/selection'
import { skyboxTextures } from '@studio/skybox'
import { trailTexture } from '@studio/trail'
import type {
  BlockSelectionConfig,
  ChunkFadeConfig,
  CrosshairConfig,
  FishingLineConfig,
  GlintConfig,
  LowFireConfig,
  SkyboxConfig,
  WalkTrailConfig,
} from '@studio/schema'
import {
  buildBedrockBlockMaterial,
  buildBedrockGlintMaterial,
  buildBedrockSkyFaceMaterial,
  buildBedrockVanillaSkyMaterial,
  buildSelectionBoxMaterial,
  daylightToFogColor,
  daylightToSunDir,
  type StageBackdropMode,
} from './bedrockShader'
import { createSteveRig, type SteveRig } from './steveRig'
import {
  createCrackTexture,
  createDirtTexture,
  createGrassSideTexture,
  createGrassTopTexture,
  createOakLeavesTexture,
  createPlankTexture,
  createStoneTexture,
  onTextureUpdated,
} from './textures'
import {
  createBedrockBobberRig,
  createDiamondSwordTexture,
  createExtrudedFishingRodGeometry,
  createExtrudedSwordGeometry,
  createFishingRodTexture,
  createParabolicLineGeometry,
  loadVanillaExtrudedItem,
  type BedrockBobberRig,
} from './voxelProps'

export type TestBlockKind = 'grass' | 'stone' | 'leaves' | 'slab'

interface PreviewCanvasProps {
  config: BlockSelectionConfig
  trail?: WalkTrailConfig
  skybox?: SkyboxConfig
  fishing?: FishingLineConfig
  chunkFade?: ChunkFadeConfig
  lowFire?: LowFireConfig
  glint?: GlintConfig
  crosshair?: CrosshairConfig
  daylight: number
  walking: boolean
  blockKind: TestBlockKind
  crackStage: number
  paused: boolean
  splitEnabled: boolean
  splitRatio: number
  backdropMode?: StageBackdropMode
  resetCameraTrigger?: number
}

const FISHING_BOBBER_POS = new THREE.Vector3(1.22, -0.44, -0.78)
const FISHING_ROD_POS = new THREE.Vector3(-1.26, 0.36, 0.88)
const FISHING_ROD_ROT = new THREE.Euler(0.18, -0.52, -0.18)
// Exact top-right tip pixel (14.5/16 - 0.5, 0.5 - 1.5/16) * 0.92 transformed by rod world matrix
const FISHING_ROD_TIP_POS = new THREE.Vector3(0.37375, 0.37375, 0)
  .applyEuler(FISHING_ROD_ROT)
  .add(FISHING_ROD_POS)

function pngBytesToDataUrl(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return 'data:image/png;base64,' + btoa(bin)
}

function buildFishingTubeMaterial(config: FishingLineConfig): THREE.ShaderMaterial {
  const vertexShader = `
    attribute float aDistance;
    varying float vDistance;
    void main() {
      vDistance = aDistance;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `
  const fragmentShader = `
    uniform float uTime;
    uniform float uOpacity;
    varying float vDistance;
    ${palette(config)}
    void main() {
      vec3 col = studio_palette(vec3(vDistance, 0.0, 0.0), uTime);
      gl_FragColor = vec4(col, uOpacity);
    }
  `
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: config.opacity },
    },
    transparent: config.opacity < 1,
    depthWrite: config.opacity >= 1,
  })
}

function buildSelectionMaterial(
  config: BlockSelectionConfig,
  cutoutTexture: THREE.Texture | null,
): THREE.ShaderMaterial {
  const border = config.mode !== 'cover'
  const rawPattern = overlayPattern(config)
  const pattern = rawPattern ? rawPattern.replace(/\$(\w+)/g, 'studio_selection_$1') : ''
  const cover = config.mode === 'border' && !pattern ? 0 : config.coverOpacity
  const blend = config.mode === 'border' ? 'alpha' : config.coverBlend
  const useCutout = cutoutTexture !== null
  const needsFace = border || !!pattern

  const vertexShader = `
    varying vec3 vPos;
    varying vec2 vUv;
    uniform vec3 uPosOffset;
    void main() {
      vPos = position + uPosOffset;
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `

  const cutoutBlock = useCutout && config.irregularAlphaEdge
    ? `
      vec2 texStep = vec2(1.0 / 16.0);
      float aH = min(texture2D(uCutoutTex, vUv + vec2(texStep.x, 0.0)).a, texture2D(uCutoutTex, vUv - vec2(texStep.x, 0.0)).a);
      float aV = min(texture2D(uCutoutTex, vUv + vec2(0.0, texStep.y)).a, texture2D(uCutoutTex, vUv - vec2(0.0, texStep.y)).a);
      edge = max(edge, 1.0 - step(0.5, min(aH, aV)));
    `
    : ''

  const composite = pattern
    ? `
      vec4 pixel = studio_selection_pattern(face, col);
      float fill = (1.0 - borderVal) * ${cover.toFixed(4)} * pixel.a;
      float alpha = borderVal + fill;
      if (alpha > 0.0) col = mix(col, pixel.rgb, fill / alpha);
    `
    : `float alpha = borderVal + (1.0 - borderVal) * ${cover.toFixed(4)};`

  const fragmentShader = `
    uniform float uTime;
    ${useCutout ? 'uniform sampler2D uCutoutTex;' : ''}
    varying vec3 vPos;
    varying vec2 vUv;
    ${palette(config)}
    ${needsFace ? (pattern ? orientedFaceCoordFromPosition : faceCoordFromPosition) : ''}
    ${border ? borderMask : ''}
    ${pattern}
    void main() {
      ${needsFace ? 'vec2 face = studio_faceCoordFromPosition(vPos);' : ''}
      ${border
        ? `float edge = studio_borderMask(face, ${config.borderWidthPx.toFixed(4)}, ${config.borderSoftness.toFixed(4)});
      ${cutoutBlock}
      float borderVal = edge * ${config.borderOpacity.toFixed(4)};`
        : 'float borderVal = 0.0;'}
      ${useCutout ? 'if (texture2D(uCutoutTex, vUv).a < 0.5) discard;' : ''}
      vec3 col = studio_palette(vPos, uTime);
      ${composite}
      ${blend === 'multiply'
        ? 'gl_FragColor = vec4(mix(vec3(1.0), col, alpha), 1.0);'
        : 'gl_FragColor = vec4(col, alpha);'}
    }
  `

  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uPosOffset: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      ...(useCutout ? { uCutoutTex: { value: cutoutTexture } } : {}),
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    side: useCutout ? THREE.DoubleSide : THREE.FrontSide,
  })

  if (blend === 'additive') {
    mat.blending = THREE.AdditiveBlending
  } else if (blend === 'multiply') {
    mat.blending = THREE.MultiplyBlending
  } else {
    mat.blending = THREE.NormalBlending
  }
  return mat
}

export function PreviewCanvas({
  config,
  trail,
  skybox,
  fishing,
  chunkFade,
  lowFire,
  glint,
  crosshair,
  daylight,
  walking,
  blockKind,
  crackStage,
  paused,
  splitEnabled,
  splitRatio,
  backdropMode = 'world',
  resetCameraTrigger = 0,
}: PreviewCanvasProps) {
  const crosshairUrl = useMemo(
    () => (crosshair?.enabled ? pngBytesToDataUrl(crosshairPng(crosshair)) : null),
    [crosshair],
  )
  const fireUrl = useMemo(
    () => (lowFire?.enabled ? pngBytesToDataUrl(fireStripPng(lowFire, 0)) : null),
    [lowFire],
  )
  const glintUrl = useMemo(
    () => (glint?.enabled && glint.palette !== 'off' ? pngBytesToDataUrl(glintPng(glint)) : null),
    [glint],
  )

  const hostRef = useRef<HTMLDivElement | null>(null)
  const fireElRef = useRef<HTMLDivElement | null>(null)
  const resetCameraFnRef = useRef<(() => void) | null>(null)

  const stateRef = useRef({
    config,
    trail,
    skybox,
    fishing,
    chunkFade,
    daylight,
    walking,
    blockKind,
    crackStage,
    paused,
    splitEnabled,
    splitRatio,
    backdropMode,
  })
  stateRef.current = {
    config,
    trail,
    skybox,
    fishing,
    chunkFade,
    daylight,
    walking,
    blockKind,
    crackStage,
    paused,
    splitEnabled,
    splitRatio,
    backdropMode,
  }

  const overlayMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const selectionBoxMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const blockGroupRef = useRef<THREE.Group | null>(null)
  const blockMeshRef = useRef<THREE.Mesh | null>(null)
  const overlayMeshRef = useRef<THREE.Mesh | null>(null)
  const selectionBoxMeshRef = useRef<THREE.LineSegments | null>(null)
  const vanillaOutlineMeshRef = useRef<THREE.LineSegments | null>(null)
  const vanillaOverlayMeshRef = useRef<THREE.Mesh | null>(null)
  const crackMeshRef = useRef<THREE.Mesh | null>(null)

  const trailTextureRef = useRef<THREE.Texture | null>(null)
  const trailGroupRef = useRef<THREE.Group | null>(null)
  const steveRigRef = useRef<SteveRig | null>(null)

  const skyboxMeshRef = useRef<THREE.Mesh | null>(null)
  const skyboxMatsRef = useRef<THREE.ShaderMaterial[]>([])
  const skyboxTexsRef = useRef<THREE.Texture[]>([])
  const vanillaSkyMeshRef = useRef<THREE.Mesh | null>(null)
  const vanillaSkyMatRef = useRef<THREE.ShaderMaterial | null>(null)

  const blockMatsRef = useRef<THREE.ShaderMaterial[]>([])
  const envMatsRef = useRef<THREE.ShaderMaterial[]>([])
  const plinthGroupRef = useRef<THREE.Group | null>(null)

  const glintMeshRef = useRef<THREE.Mesh | null>(null)
  const glintMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const glintTexRef = useRef<THREE.Texture | null>(null)
  const swordTexRef = useRef<THREE.CanvasTexture | null>(null)

  const gridRef = useRef<THREE.GridHelper | null>(null)
  const fishingGroupRef = useRef<THREE.Group | null>(null)
  const fishingLineMeshRef = useRef<THREE.Mesh | null>(null)
  const fishingMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const bobberRigRef = useRef<BedrockBobberRig | null>(null)

  const texturesRef = useRef<{
    grassTop: THREE.CanvasTexture
    grassSide: THREE.CanvasTexture
    dirt: THREE.CanvasTexture
    stone: THREE.CanvasTexture
    leaves: THREE.CanvasTexture
    plank: THREE.CanvasTexture
    cracks: THREE.CanvasTexture[]
  } | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    const computeDpr = (width: number) =>
      Math.min(window.devicePixelRatio || 1, width < 768 ? 1.5 : 2)
    renderer.setPixelRatio(computeDpr(host.clientWidth))
    renderer.setSize(host.clientWidth, host.clientHeight)
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(
      44,
      host.clientWidth / Math.max(1, host.clientHeight),
      0.1,
      100,
    )

    const envMats: THREE.ShaderMaterial[] = []
    envMatsRef.current = envMats

    const makeBedrockEnvMaterial = (tex: THREE.Texture, groundAo = false) => {
      const mat = buildBedrockBlockMaterial(tex, {
        daylight: stateRef.current.daylight,
        studioMode: stateRef.current.backdropMode === 'studio',
        groundAo,
      })
      envMats.push(mat)
      return mat
    }

    const grid = new THREE.GridHelper(10, 10, 0x243247, 0x162030)
    grid.position.y = -0.505
    scene.add(grid)
    gridRef.current = grid

    // 1:1 Bedrock Vanilla Sky Dome (MCWS ray.glsl + sky-celestial-layer.ts)
    const vanillaSkyMat = buildBedrockVanillaSkyMaterial(stateRef.current.daylight)
    const vanillaSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(52, 24, 16), vanillaSkyMat)
    vanillaSkyMesh.visible =
      stateRef.current.backdropMode === 'world' && !stateRef.current.skybox?.enabled
    scene.add(vanillaSkyMesh)
    vanillaSkyMeshRef.current = vanillaSkyMesh
    vanillaSkyMatRef.current = vanillaSkyMat

    const tex = {
      grassTop: createGrassTopTexture(),
      grassSide: createGrassSideTexture(),
      dirt: createDirtTexture(),
      stone: createStoneTexture(),
      leaves: createOakLeavesTexture(),
      plank: createPlankTexture(),
      cracks: Array.from({ length: 10 }, (_, i) => createCrackTexture(i)),
    }
    texturesRef.current = tex

    // Grounded Bedrock grass terrain plinth (5×5 tiled platform at y = -0.5)
    const plinthGroup = new THREE.Group()
    const plinthTopTex = tex.grassTop.clone()
    plinthTopTex.wrapS = THREE.RepeatWrapping
    plinthTopTex.wrapT = THREE.RepeatWrapping
    plinthTopTex.repeat.set(5, 5)
    plinthTopTex.needsUpdate = true
    onTextureUpdated(tex.grassTop, () => {
      plinthTopTex.needsUpdate = true
    })
    const plinthSideTex = tex.grassSide.clone()
    plinthSideTex.wrapS = THREE.RepeatWrapping
    plinthSideTex.wrapT = THREE.ClampToEdgeWrapping
    plinthSideTex.repeat.set(5, 1)
    plinthSideTex.needsUpdate = true
    onTextureUpdated(tex.grassSide, () => {
      plinthSideTex.needsUpdate = true
    })
    const plinthDirtTex = tex.dirt.clone()
    plinthDirtTex.wrapS = THREE.RepeatWrapping
    plinthDirtTex.wrapT = THREE.RepeatWrapping
    plinthDirtTex.repeat.set(5, 5)
    plinthDirtTex.needsUpdate = true
    onTextureUpdated(tex.dirt, () => {
      plinthDirtTex.needsUpdate = true
    })

    const plinthMats = [
      makeBedrockEnvMaterial(plinthSideTex),
      makeBedrockEnvMaterial(plinthSideTex),
      makeBedrockEnvMaterial(plinthTopTex),
      makeBedrockEnvMaterial(plinthDirtTex),
      makeBedrockEnvMaterial(plinthSideTex),
      makeBedrockEnvMaterial(plinthSideTex),
    ]
    const plinthMesh = new THREE.Mesh(new THREE.BoxGeometry(5, 0.48, 5), plinthMats)
    plinthMesh.position.y = -0.745
    plinthGroup.add(plinthMesh)
    scene.add(plinthGroup)
    plinthGroupRef.current = plinthGroup

    const group = new THREE.Group()
    scene.add(group)
    blockGroupRef.current = group

    // Skybox Pro dome (6-face cubemap)
    const skyGeom = new THREE.BoxGeometry(48, 48, 48)
    const skyMesh = new THREE.Mesh(
      skyGeom,
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.BackSide }),
    )
    skyMesh.visible = false
    scene.add(skyMesh)
    skyboxMeshRef.current = skyMesh

    let unmounted = false

    // Fishing Line Pro rig: 3D extruded vanilla cast fishing rod + Bedrock red/white bobber + water + parabolic tube
    const fishingGroup = new THREE.Group()
    const rodTex = createFishingRodTexture()
    const rodGeom = createExtrudedFishingRodGeometry(0.92)
    const rodMesh = new THREE.Mesh(rodGeom, makeBedrockEnvMaterial(rodTex))
    rodMesh.position.copy(FISHING_ROD_POS)
    rodMesh.rotation.copy(FISHING_ROD_ROT)
    loadVanillaExtrudedItem('/vanilla/fishing_rod_cast.png', rodTex, rodMesh, 0.92, () => unmounted)

    const bobberRig = createBedrockBobberRig(t => makeBedrockEnvMaterial(t))
    bobberRig.group.position.copy(FISHING_BOBBER_POS)
    bobberRigRef.current = bobberRig

    const initialSag = stateRef.current.fishing?.sagAmount ?? 0.35
    const lineGeom = createParabolicLineGeometry(FISHING_BOBBER_POS, FISHING_ROD_TIP_POS, initialSag, 0.011)
    const lineMat = buildFishingTubeMaterial(
      stateRef.current.fishing ?? {
        enabled: true,
        palette: 'flow',
        primaryColor: '#00FFEC',
        secondaryColor: '#C465FF',
        speed: 1,
        sagAmount: 0.35,
        opacity: 1,
      },
    )
    const fishingLineMesh = new THREE.Mesh(lineGeom, lineMat)
    fishingGroup.add(rodMesh, bobberRig.group, fishingLineMesh)
    fishingGroup.visible = Boolean(stateRef.current.fishing?.enabled)
    scene.add(fishingGroup)
    fishingGroupRef.current = fishingGroup
    fishingLineMeshRef.current = fishingLineMesh
    fishingMatRef.current = lineMat

    const baseGeom = new THREE.BoxGeometry(1, 1, 1)
    const blockMesh = new THREE.Mesh(baseGeom, makeBedrockEnvMaterial(tex.stone, true))
    group.add(blockMesh)
    blockMeshRef.current = blockMesh

    const overlayGeom = new THREE.BoxGeometry(1.003, 1.003, 1.003)
    const overlayMat = buildSelectionMaterial(stateRef.current.config, null)
    const overlayMesh = new THREE.Mesh(overlayGeom, overlayMat)
    group.add(overlayMesh)
    overlayMatRef.current = overlayMat
    overlayMeshRef.current = overlayMesh

    // Bedrock selection_box wireframe (custom outlineBoxTint + vanilla dark outline)
    const edgesGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, 1.005, 1.005))
    const selectionBoxMat = buildSelectionBoxMaterial(stateRef.current.config)
    const selectionBoxMesh = new THREE.LineSegments(edgesGeom, selectionBoxMat)
    group.add(selectionBoxMesh)
    selectionBoxMatRef.current = selectionBoxMat
    selectionBoxMeshRef.current = selectionBoxMesh

    const vanillaOutlineMesh = new THREE.LineSegments(
      edgesGeom.clone(),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.48 }),
    )
    vanillaOutlineMesh.visible = false
    group.add(vanillaOutlineMesh)
    vanillaOutlineMeshRef.current = vanillaOutlineMesh

    const vanillaOverlayMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
    const vanillaOverlayMesh = new THREE.Mesh(overlayGeom.clone(), vanillaOverlayMat)
    vanillaOverlayMesh.visible = false
    group.add(vanillaOverlayMesh)
    vanillaOverlayMeshRef.current = vanillaOverlayMesh

    const crackMat = new THREE.MeshBasicMaterial({
      map: tex.cracks[0],
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    })
    const crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.006, 1.006, 1.006), crackMat)
    crackMesh.visible = false
    group.add(crackMesh)
    crackMeshRef.current = crackMesh

    // 3D Extruded Enchanted Vanilla Diamond Sword prop (MCWS fmbe-item-extrude + entity_glint)
    const swordTex = createDiamondSwordTexture()
    swordTexRef.current = swordTex
    const swordGeom = createExtrudedSwordGeometry(0.95)
    const glintMesh = new THREE.Mesh(swordGeom, new THREE.MeshBasicMaterial({ visible: false }))
    glintMesh.position.set(-1.18, 0.14, 0.25)
    glintMesh.visible = false
    scene.add(glintMesh)
    glintMeshRef.current = glintMesh
    loadVanillaExtrudedItem('/vanilla/diamond_sword.png', swordTex, glintMesh, 0.95, () => unmounted)

    // Real Bedrock Steve Rig (MCWS geometry.humanoid.custom + 64x64 UV + Molang walk/idle)
    const steveRig = createSteveRig(skinTex => makeBedrockEnvMaterial(skinTex))
    steveRig.group.position.set(1.65, -0.5, 0)
    steveRig.group.visible = false
    scene.add(steveRig.group)
    steveRigRef.current = steveRig

    const trailGroup = new THREE.Group()
    scene.add(trailGroup)
    trailGroupRef.current = trailGroup

    type ActiveParticle = {
      mesh: THREE.Object3D
      material: THREE.SpriteMaterial | THREE.MeshBasicMaterial
      age: number
      lifetime: number
      fadeStart: number
    }
    const activeParticles: ActiveParticle[] = []
    let walkAngle = 0
    let walkDistAccum = 0
    const walkRadius = 1.65
    const walkSpeed = 2.6

    let yaw = 0.68
    let pitch = 0.38
    let distance = 3.65
    let dragging = false
    let lastX = 0
    let lastY = 0
    const activePointers = new Map<number, { x: number; y: number }>()
    let lastPinchDist = 0

    const updateCamera = () => {
      camera.position.set(
        distance * Math.cos(pitch) * Math.sin(yaw),
        0.18 + distance * Math.sin(pitch),
        distance * Math.cos(pitch) * Math.cos(yaw),
      )
      camera.lookAt(0, 0.18, 0)
    }
    resetCameraFnRef.current = () => {
      yaw = 0.68
      pitch = 0.38
      distance = 3.65
      updateCamera()
    }
    updateCamera()

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (activePointers.size === 1) {
        dragging = true
        lastX = e.clientX
        lastY = e.clientY
      } else if (activePointers.size === 2) {
        dragging = false
        const pts = [...activePointers.values()]
        lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
      }
      host.setPointerCapture(e.pointerId)
    }
    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      }
      if (activePointers.size === 2) {
        const pts = [...activePointers.values()]
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
        if (lastPinchDist > 0) {
          distance = Math.max(1.5, Math.min(5.6, distance - (dist - lastPinchDist) * 0.009))
          updateCamera()
        }
        lastPinchDist = dist
        return
      }
      if (!dragging) return
      yaw -= (e.clientX - lastX) * 0.0085
      pitch = Math.max(-1.25, Math.min(1.25, pitch + (e.clientY - lastY) * 0.0085))
      lastX = e.clientX
      lastY = e.clientY
      updateCamera()
    }
    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId)
      if (activePointers.size < 2) lastPinchDist = 0
      if (activePointers.size === 1) {
        const [pt] = activePointers.values()
        dragging = true
        lastX = pt.x
        lastY = pt.y
      } else {
        dragging = false
      }
      if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      distance = Math.max(1.5, Math.min(5.6, distance + e.deltaY * 0.0022))
      updateCamera()
    }

    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('wheel', onWheel, { passive: false })

    const resizeObserver = new ResizeObserver(() => {
      const w = host.clientWidth
      const h = Math.max(1, host.clientHeight)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(computeDpr(w))
      renderer.setSize(w, h)
    })
    resizeObserver.observe(host)

    let simTime = 0
    let prev = performance.now()
    let raf = 0
    let isInViewport = true
    let isPageVisible = !document.hidden
    const tmpTintColor = new THREE.Color()

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    }

    const startLoop = () => {
      if (!raf && isInViewport && isPageVisible) {
        prev = performance.now()
        raf = requestAnimationFrame(renderFrame)
      }
    }

    const intersectionObserver = new IntersectionObserver(
      entries => {
        isInViewport = entries.some(entry => entry.isIntersecting)
        if (isInViewport && isPageVisible) startLoop()
        else stopLoop()
      },
      { threshold: 0.01 },
    )
    intersectionObserver.observe(host)

    const onVisibilityChange = () => {
      isPageVisible = !document.hidden
      if (isInViewport && isPageVisible) startLoop()
      else stopLoop()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const renderFrame = (now: number) => {
      if (!isInViewport || !isPageVisible) {
        raf = 0
        return
      }
      raf = requestAnimationFrame(renderFrame)
      const dt = Math.min(0.1, (now - prev) / 1000)
      prev = now
      const {
        paused: isPaused,
        splitEnabled: isSplit,
        splitRatio: ratio,
        config: cfg,
        trail: trailCfg,
        skybox: skyCfg,
        fishing: fishCfg,
        chunkFade: chunkCfg,
        daylight: dayVal,
        walking: isWalking,
        backdropMode: curBackdrop,
      } = stateRef.current

      if (!isPaused) simTime += dt

      // Sync low-fire 32-frame flipbook directly to simTime (zero frame bleed, honors paused)
      if (fireElRef.current) {
        const frameIdx = Math.floor(simTime * 16) % 32
        fireElRef.current.style.backgroundPositionY = `${(frameIdx / 31) * 100}%`
      }

      if (overlayMatRef.current) {
        overlayMatRef.current.uniforms.uTime.value = simTime
      }
      if (selectionBoxMatRef.current && selectionBoxMatRef.current.uniforms.uTime) {
        selectionBoxMatRef.current.uniforms.uTime.value = simTime
      }
      if (fishingMatRef.current) {
        fishingMatRef.current.uniforms.uTime.value = simTime
      }
      if (fishingGroupRef.current) {
        const fishActive = Boolean(fishCfg?.enabled)
        fishingGroupRef.current.visible = fishActive
        if (fishActive && bobberRigRef.current) {
          bobberRigRef.current.update(simTime)
        }
      }

      const isStudio = curBackdrop === 'studio'
      const skyActive = Boolean(skyCfg?.enabled)
      const fogCol = daylightToFogColor(dayVal)

      if (skyboxMeshRef.current) {
        skyboxMeshRef.current.visible = skyActive
        if (skyActive && skyCfg) {
          skyboxMeshRef.current.rotation.y = simTime * skyCfg.rotationSpeed
          for (const mat of skyboxMatsRef.current) {
            mat.uniforms.uDaylight.value = dayVal
            if (mat.uniforms.uHorizonBlend) {
              mat.uniforms.uHorizonBlend.value = skyCfg.horizonBlend
            }
            if (mat.uniforms.uFogColor) {
              mat.uniforms.uFogColor.value.copy(fogCol)
            }
          }
        }
      }
      if (vanillaSkyMeshRef.current && vanillaSkyMatRef.current) {
        vanillaSkyMeshRef.current.visible = !skyActive && !isStudio
        vanillaSkyMatRef.current.uniforms.uSunDir.value.copy(daylightToSunDir(dayVal))
        vanillaSkyMatRef.current.uniforms.uTime.value = simTime
      }
      if (gridRef.current) {
        gridRef.current.visible = isStudio
      }
      if (plinthGroupRef.current) {
        plinthGroupRef.current.visible = !isStudio
      }

      // Chunk fade animation across all 3 modes (rise / fade / tint)
      let chunkArrival = 0
      let chunkModeNum = 0
      if (chunkCfg?.enabled) {
        const cycle = (simTime * 0.45) % 1.4
        const alpha = cycle < 0.78 ? Math.max(0, 1 - cycle / 0.78) : 0
        chunkArrival = alpha * alpha
        chunkModeNum = chunkCfg.mode === 'rise' ? 1 : chunkCfg.mode === 'fade' ? 2 : 3
        if (chunkCfg.mode === 'tint') {
          tmpTintColor.set(chunkCfg.tintColor)
        }
      }

      if (blockGroupRef.current) {
        if (chunkCfg?.enabled && chunkCfg.mode === 'rise') {
          blockGroupRef.current.position.y =
            -Math.min(1.6, (chunkCfg.height / 10) * 0.9) * chunkArrival
        } else {
          blockGroupRef.current.position.y = 0
        }
      }

      for (const bMat of blockMatsRef.current) {
        bMat.uniforms.uDaylight.value = dayVal
        bMat.uniforms.uStudioMode.value = isStudio ? 1.0 : 0.0
        bMat.uniforms.uChunkArrival.value = chunkArrival
        bMat.uniforms.uChunkMode.value = chunkModeNum
        bMat.uniforms.uFogColor.value.copy(fogCol)
        if (chunkModeNum === 3) {
          bMat.uniforms.uChunkTintColor.value.copy(tmpTintColor)
        }
      }

      for (const eMat of envMatsRef.current) {
        eMat.uniforms.uDaylight.value = dayVal
        eMat.uniforms.uStudioMode.value = isStudio ? 1.0 : 0.0
      }

      if (glintMeshRef.current && glintMatRef.current && glintMeshRef.current.visible) {
        glintMatRef.current.uniforms.uTime.value = simTime
        glintMatRef.current.uniforms.uDaylight.value = isStudio ? 0.92 : dayVal
        glintMeshRef.current.rotation.y = simTime * 0.7
        glintMeshRef.current.position.y = 0.14 + Math.sin(simTime * 1.8) * 0.05
      }

      // Real Bedrock Steve walk + Walk Trail Pro particles
      const trailActive = Boolean(trailCfg?.enabled)
      steveRig.group.visible = trailActive
      if (trailActive && trailCfg) {
        if (!isPaused) {
          if (isWalking) {
            const stepDist = walkSpeed * dt
            walkAngle += stepDist / walkRadius
            walkDistAccum += stepDist
            const wx = Math.cos(walkAngle) * walkRadius
            const wz = Math.sin(walkAngle) * walkRadius
            // Tangent direction of circular motion: (-sin(a), cos(a)); Steve's face is -Z so yaw = atan2(-dx, -dz)
            const dx = -Math.sin(walkAngle)
            const dz = Math.cos(walkAngle)
            steveRig.group.position.set(wx, -0.5, wz)
            steveRig.group.rotation.y = Math.atan2(-dx, -dz)

            if (walkDistAccum >= trailCfg.stepDistance && trailTextureRef.current) {
              walkDistAccum %= trailCfg.stepDistance
              const texMap = trailTextureRef.current
              const pSize = trailCfg.size
              if (trailCfg.style === 'flat_tile') {
                const pMat = new THREE.MeshBasicMaterial({
                  map: texMap,
                  transparent: true,
                  depthWrite: false,
                  side: THREE.DoubleSide,
                })
                const pMesh = new THREE.Mesh(new THREE.PlaneGeometry(pSize, pSize), pMat)
                pMesh.rotation.x = -Math.PI / 2
                pMesh.position.set(wx, -0.492, wz)
                trailGroup.add(pMesh)
                activeParticles.push({
                  mesh: pMesh,
                  material: pMat,
                  age: 0,
                  lifetime: trailCfg.lifetimeSec,
                  fadeStart: trailCfg.fadeStart,
                })
              } else {
                const pMat = new THREE.SpriteMaterial({
                  map: texMap,
                  transparent: true,
                  depthWrite: false,
                })
                const sprite = new THREE.Sprite(pMat)
                sprite.scale.set(pSize, pSize, 1)
                sprite.position.set(wx, -0.5 + pSize * 0.52, wz)
                trailGroup.add(sprite)
                activeParticles.push({
                  mesh: sprite,
                  material: pMat,
                  age: 0,
                  lifetime: trailCfg.lifetimeSec,
                  fadeStart: trailCfg.fadeStart,
                })
              }
            }
          }
          steveRig.update(dt, simTime, isWalking, walkSpeed)
        }
      }

      if (!isPaused) {
        for (let i = activeParticles.length - 1; i >= 0; i--) {
          const p = activeParticles[i]
          p.age += dt
          if (p.age >= p.lifetime || !trailActive) {
            trailGroup.remove(p.mesh)
            if (p.mesh instanceof THREE.Mesh) p.mesh.geometry.dispose()
            p.material.dispose()
            activeParticles.splice(i, 1)
            continue
          }
          const norm = p.age / p.lifetime
          const span = Math.max(0.001, 1 - p.fadeStart)
          const t = Math.max(0, Math.min(1, (norm - p.fadeStart) / span))
          p.material.opacity = 1 - t
        }
      }

      const w = host.clientWidth
      const h = Math.max(1, host.clientHeight)

      if (isSplit) {
        const cut = Math.round(w * ratio)
        renderer.setScissorTest(true)

        // Left: Vanilla highlight + vanilla dark outline
        renderer.setScissor(0, 0, cut, h)
        overlayMesh.visible = false
        selectionBoxMesh.visible = false
        vanillaOverlayMesh.visible = true
        vanillaOutlineMesh.visible = true
        renderer.render(scene, camera)

        // Right: Custom Block Selection Pro + custom selection_box
        renderer.setScissor(cut, 0, w - cut, h)
        overlayMesh.visible = cfg.enabled
        selectionBoxMesh.visible = cfg.enabled && cfg.outlineBoxTint
        vanillaOverlayMesh.visible = false
        vanillaOutlineMesh.visible = cfg.enabled && !cfg.outlineBoxTint
        renderer.render(scene, camera)

        renderer.setScissorTest(false)
      } else {
        overlayMesh.visible = cfg.enabled
        selectionBoxMesh.visible = cfg.enabled && cfg.outlineBoxTint
        vanillaOverlayMesh.visible = false
        vanillaOutlineMesh.visible = false
        renderer.render(scene, camera)
      }
    }

    startLoop()

    return () => {
      unmounted = true
      stopLoop()
      resetCameraFnRef.current = null
      intersectionObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      resizeObserver.disconnect()
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('wheel', onWheel)
      steveRig.dispose()
      bobberRig.dispose()
      for (const p of activeParticles) {
        trailGroup.remove(p.mesh)
        if (p.mesh instanceof THREE.Mesh) p.mesh.geometry.dispose()
        p.material.dispose()
      }
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [])

  // Sync Walk Trail texture from real @studio/trail PNG bytes
  useEffect(() => {
    if (!trail?.enabled) return
    let revoked = false
    try {
      const bytes = trailTexture(trail)
      const blob = new Blob([bytes.slice().buffer], { type: 'image/png' })
      const url = URL.createObjectURL(blob)
      const img = new Image()
      img.onload = () => {
        URL.revokeObjectURL(url)
        if (revoked) return
        const nextTex = new THREE.Texture(img)
        nextTex.magFilter = THREE.NearestFilter
        nextTex.minFilter = THREE.NearestFilter
        nextTex.colorSpace = THREE.SRGBColorSpace
        nextTex.needsUpdate = true
        if (trailTextureRef.current) trailTextureRef.current.dispose()
        trailTextureRef.current = nextTex
      }
      img.onerror = () => URL.revokeObjectURL(url)
      img.src = url
    } catch {
      // Ignore malformed custom PNG during intermediate state
    }
    return () => {
      revoked = true
    }
  }, [trail?.enabled, trail?.preset, trail?.style, trail?.customTextureDataUrl])

  // Sync block geometry & textures
  useEffect(() => {
    const tex = texturesRef.current
    const blockMesh = blockMeshRef.current
    const overlayMesh = overlayMeshRef.current
    const selectionBoxMesh = selectionBoxMeshRef.current
    const vanillaOutlineMesh = vanillaOutlineMeshRef.current
    const vanillaMesh = vanillaOverlayMeshRef.current
    const crackMesh = crackMeshRef.current
    if (
      !tex ||
      !blockMesh ||
      !overlayMesh ||
      !selectionBoxMesh ||
      !vanillaOutlineMesh ||
      !vanillaMesh ||
      !crackMesh
    ) {
      return
    }

    const isSlab = blockKind === 'slab'
    const h = isSlab ? 0.5 : 1
    const yShift = isSlab ? -0.25 : 0

    blockMesh.geometry.dispose()
    blockMesh.geometry = new THREE.BoxGeometry(1, h, 1)
    blockMesh.position.y = yShift

    overlayMesh.geometry.dispose()
    overlayMesh.geometry = new THREE.BoxGeometry(1.003, h + 0.003, 1.003)
    overlayMesh.position.y = yShift

    const nextEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, h + 0.005, 1.005))
    selectionBoxMesh.geometry.dispose()
    selectionBoxMesh.geometry = nextEdges
    selectionBoxMesh.position.y = yShift

    vanillaOutlineMesh.geometry.dispose()
    vanillaOutlineMesh.geometry = nextEdges.clone()
    vanillaOutlineMesh.position.y = yShift

    vanillaMesh.geometry.dispose()
    vanillaMesh.geometry = new THREE.BoxGeometry(1.003, h + 0.003, 1.003)
    vanillaMesh.position.y = yShift

    crackMesh.geometry.dispose()
    crackMesh.geometry = new THREE.BoxGeometry(1.006, h + 0.006, 1.006)
    crackMesh.position.y = yShift

    for (const oldMat of blockMatsRef.current) oldMat.dispose()
    const isStudio = stateRef.current.backdropMode === 'studio'
    const dayVal = stateRef.current.daylight

    if (blockKind === 'grass') {
      const mats = [
        buildBedrockBlockMaterial(tex.grassSide, { daylight: dayVal, studioMode: isStudio }),
        buildBedrockBlockMaterial(tex.grassSide, { daylight: dayVal, studioMode: isStudio }),
        buildBedrockBlockMaterial(tex.grassTop, { daylight: dayVal, studioMode: isStudio }),
        buildBedrockBlockMaterial(tex.dirt, { daylight: dayVal, studioMode: isStudio }),
        buildBedrockBlockMaterial(tex.grassSide, { daylight: dayVal, studioMode: isStudio }),
        buildBedrockBlockMaterial(tex.grassSide, { daylight: dayVal, studioMode: isStudio }),
      ]
      blockMatsRef.current = mats
      blockMesh.material = mats
    } else if (blockKind === 'stone') {
      const mat = buildBedrockBlockMaterial(tex.stone, { daylight: dayVal, studioMode: isStudio })
      blockMatsRef.current = [mat]
      blockMesh.material = mat
    } else if (blockKind === 'leaves') {
      const mat = buildBedrockBlockMaterial(tex.leaves, {
        alphaTest: true,
        doubleSide: true,
        daylight: dayVal,
        studioMode: isStudio,
        groundAo: false,
      })
      blockMatsRef.current = [mat]
      blockMesh.material = mat
    } else {
      const mat = buildBedrockBlockMaterial(tex.plank, { daylight: dayVal, studioMode: isStudio })
      blockMatsRef.current = [mat]
      blockMesh.material = mat
    }
  }, [blockKind])

  // Rebuild selection shader & selection_box wireframe shader when config or blockKind changes
  useEffect(() => {
    const tex = texturesRef.current
    const overlayMesh = overlayMeshRef.current
    const selectionBoxMesh = selectionBoxMeshRef.current
    if (!tex || !overlayMesh || !selectionBoxMesh) return

    const nextMat = buildSelectionMaterial(config, blockKind === 'leaves' ? tex.leaves : null)
    nextMat.uniforms.uPosOffset.value.set(0.5, blockKind === 'slab' ? 0.25 : 0.5, 0.5)
    if (overlayMatRef.current) {
      nextMat.uniforms.uTime.value = overlayMatRef.current.uniforms.uTime.value
      overlayMatRef.current.dispose()
    }
    overlayMatRef.current = nextMat
    overlayMesh.material = nextMat

    const nextBoxMat = buildSelectionBoxMaterial(config)
    if (selectionBoxMatRef.current) {
      if (nextBoxMat.uniforms.uTime && selectionBoxMatRef.current.uniforms.uTime) {
        nextBoxMat.uniforms.uTime.value = selectionBoxMatRef.current.uniforms.uTime.value
      }
      selectionBoxMatRef.current.dispose()
    }
    selectionBoxMatRef.current = nextBoxMat
    selectionBoxMesh.material = nextBoxMat
  }, [config, blockKind])

  // Sync Skybox Pro 6-face cubemap textures with dynamic padding, horizonBlend & sRGB output
  useEffect(() => {
    const skyMesh = skyboxMeshRef.current
    if (!skyMesh || !skybox?.enabled) return
    let cancelled = false
    try {
      const { textures } = skyboxTextures(skybox)
      const faceOrder = [1, 3, 4, 5, 0, 2]
      const loadedTexs: THREE.Texture[] = new Array(6)
      let faceWidth = 128
      let done = 0
      faceOrder.forEach((mcFace, boxIdx) => {
        const bytes = textures[mcFace].bytes
        const blob = new Blob([bytes.slice().buffer], { type: 'image/png' })
        const url = URL.createObjectURL(blob)
        const img = new Image()
        img.onload = () => {
          URL.revokeObjectURL(url)
          if (cancelled) return
          if (img.naturalWidth > 0) faceWidth = img.naturalWidth
          const tex = new THREE.Texture(img)
          tex.minFilter = THREE.LinearFilter
          tex.magFilter = THREE.LinearFilter
          tex.colorSpace = THREE.SRGBColorSpace
          tex.needsUpdate = true
          loadedTexs[boxIdx] = tex
          done++
          if (done === 6 && !cancelled) {
            for (const oldMat of skyboxMatsRef.current) oldMat.dispose()
            for (const oldTex of skyboxTexsRef.current) oldTex.dispose()
            const fogCol = daylightToFogColor(stateRef.current.daylight)
            const padUv = 2.5 / Math.max(32, faceWidth)
            const mats = loadedTexs.map(t =>
              buildBedrockSkyFaceMaterial(t, {
                dualSky: skybox.dualSky,
                tintHex: skybox.tintColor,
                daylight: stateRef.current.daylight,
                horizonBlend: skybox.horizonBlend,
                fogColor: fogCol,
                padUv,
              }),
            )
            skyboxTexsRef.current = loadedTexs
            skyboxMatsRef.current = mats
            skyMesh.material = mats
          }
        }
        img.onerror = () => URL.revokeObjectURL(url)
        img.src = url
      })
    } catch {
      // Ignore incomplete custom 6-face upload
    }
    return () => {
      cancelled = true
    }
  }, [
    skybox?.enabled,
    skybox?.preset,
    skybox?.dualSky,
    skybox?.tintColor,
    skybox?.horizonBlend,
    skybox?.customFaces,
  ])

  // Sync Fishing Line Pro parabolic tube geometry & shader
  useEffect(() => {
    const mesh = fishingLineMeshRef.current
    if (!mesh || !fishing?.enabled) return
    mesh.geometry.dispose()
    mesh.geometry = createParabolicLineGeometry(
      FISHING_BOBBER_POS,
      FISHING_ROD_TIP_POS,
      fishing.sagAmount,
      0.011,
    )
    const nextMat = buildFishingTubeMaterial(fishing)
    if (fishingMatRef.current) {
      nextMat.uniforms.uTime.value = fishingMatRef.current.uniforms.uTime.value
      fishingMatRef.current.dispose()
    }
    fishingMatRef.current = nextMat
    mesh.material = nextMat
  }, [fishing])

  // Sync 3D Extruded Enchanted Diamond Sword glint prop
  useEffect(() => {
    const mesh = glintMeshRef.current
    const swordTex = swordTexRef.current
    if (!mesh || !swordTex) return
    if (!glint?.enabled || glint.palette === 'off' || !glintUrl) {
      mesh.visible = false
      return
    }
    let cancelled = false
    const img = new Image()
    img.onload = () => {
      if (cancelled) return
      const tex = new THREE.Texture(img)
      tex.wrapS = THREE.RepeatWrapping
      tex.wrapT = THREE.RepeatWrapping
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.colorSpace = THREE.SRGBColorSpace
      tex.needsUpdate = true
      if (glintTexRef.current) glintTexRef.current.dispose()
      if (glintMatRef.current) glintMatRef.current.dispose()
      const mat = buildBedrockGlintMaterial(
        tex,
        glint.intensity,
        stateRef.current.daylight,
        swordTex,
      )
      glintTexRef.current = tex
      glintMatRef.current = mat
      mesh.material = mat
      mesh.visible = true
    }
    img.src = glintUrl
    return () => {
      cancelled = true
    }
  }, [glint?.enabled, glint?.palette, glint?.intensity, glintUrl])

  // Reset camera when requested by HUD button
  useEffect(() => {
    if (resetCameraTrigger > 0) {
      resetCameraFnRef.current?.()
    }
  }, [resetCameraTrigger])

  // Sync mining crack stage
  useEffect(() => {
    const tex = texturesRef.current
    const crackMesh = crackMeshRef.current
    if (!tex || !crackMesh) return
    crackMesh.visible = crackStage > 0
    const mat = crackMesh.material as THREE.MeshBasicMaterial
    mat.map = tex.cracks[Math.max(0, Math.min(9, crackStage))]
    mat.needsUpdate = true
  }, [crackStage])

  return (
    <div className="canvas-host" ref={hostRef}>
      {crosshairUrl && (
        <img
          src={crosshairUrl}
          alt=""
          aria-hidden="true"
          className="preview-crosshair"
        />
      )}
      {fireUrl && lowFire?.enabled && (
        <div
          ref={fireElRef}
          aria-hidden="true"
          className="preview-lowfire"
          style={{
            height: `${Math.round(lowFire.heightPercent * 0.34)}%`,
            backgroundImage: `url(${fireUrl})`,
            opacity: lowFire.opacity * 0.85,
          }}
        />
      )}
      {glintUrl && (
        <div className="preview-glint-badge" title="自定义附魔流光预览">
          <div className="preview-glint-swatch" style={{ backgroundImage: `url(${glintUrl})` }} />
          <span>附魔流光</span>
        </div>
      )}
      {splitEnabled && (
        <>
          <div className="split-line" style={{ left: `${splitRatio * 100}%` }} />
          <div className="split-label" style={{ left: 16 }}>原版高亮</div>
          <div className="split-label" style={{ right: 16 }}>自定义效果</div>
        </>
      )}
    </div>
  )
}
