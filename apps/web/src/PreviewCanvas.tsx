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
  buildBedrockVanillaSkyMaterial,
  daylightToSunDir,
  type StageBackdropMode,
} from './bedrockShader'
import {
  createCrackTexture,
  createDirtTexture,
  createGrassSideTexture,
  createGrassTopTexture,
  createOakLeavesTexture,
  createPlankTexture,
  createStoneTexture,
} from './textures'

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

function pngBytesToDataUrl(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return 'data:image/png;base64,' + btoa(bin)
}

function buildFishingMaterial(config: FishingLineConfig): THREE.ShaderMaterial {
  const vertexShader = `
    varying vec3 vLinePos;
    uniform float uSag;
    void main() {
      vec3 p = position;
      float d = length(p);
      float sagWeight = smoothstep(0.0, 1.2, d) * exp(-d * 0.14);
      p.y -= uSag * sagWeight;
      vLinePos = p;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `
  const fragmentShader = `
    uniform float uTime;
    uniform float uOpacity;
    varying vec3 vLinePos;
    ${palette(config)}
    void main() {
      vec3 col = studio_palette(vLinePos * 0.45, uTime);
      gl_FragColor = vec4(col, uOpacity);
    }
  `
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uSag: { value: config.sagAmount },
      uOpacity: { value: config.opacity },
    },
    transparent: config.opacity < 1,
    depthWrite: config.opacity >= 1,
  })
}

function buildSkyFaceMaterial(texture: THREE.Texture, dualSky: boolean, tintHex: string, daylight: number) {
  const tint = new THREE.Color(tintHex)
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uDual: { value: dualSky ? 1 : 0 },
      uDaylight: { value: daylight },
      uTint: { value: new THREE.Vector3(tint.r, tint.g, tint.b) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uDual;
      uniform float uDaylight;
      uniform vec3 uTint;
      varying vec2 vUv;
      void main() {
        float pad = 2.5 / 128.0;
        float u = mix(pad, 1.0 - pad, clamp(vUv.x, 0.0, 1.0));
        vec3 col;
        if (uDual > 0.5) {
          float vDay = mix(0.5 + pad, 1.0 - pad, clamp(vUv.y, 0.0, 1.0));
          float vNight = mix(pad, 0.5 - pad, clamp(vUv.y, 0.0, 1.0));
          vec3 dayCol = texture2D(uMap, vec2(u, vDay)).rgb;
          vec3 nightCol = texture2D(uMap, vec2(u, vNight)).rgb;
          col = mix(nightCol, dayCol, clamp(uDaylight, 0.0, 1.0));
        } else {
          float v = mix(pad, 1.0 - pad, clamp(vUv.y, 0.0, 1.0));
          col = texture2D(uMap, vec2(u, v)).rgb;
        }
        gl_FragColor = vec4(col * uTint, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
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
  const blockGroupRef = useRef<THREE.Group | null>(null)
  const blockMeshRef = useRef<THREE.Mesh | null>(null)
  const overlayMeshRef = useRef<THREE.Mesh | null>(null)
  const vanillaOverlayMeshRef = useRef<THREE.Mesh | null>(null)
  const crackMeshRef = useRef<THREE.Mesh | null>(null)
  const trailTextureRef = useRef<THREE.Texture | null>(null)
  const trailGroupRef = useRef<THREE.Group | null>(null)
  const walkerGroupRef = useRef<THREE.Group | null>(null)
  const skyboxMeshRef = useRef<THREE.Mesh | null>(null)
  const skyboxMatsRef = useRef<THREE.ShaderMaterial[]>([])
  const skyboxTexsRef = useRef<THREE.Texture[]>([])
  const vanillaSkyMeshRef = useRef<THREE.Mesh | null>(null)
  const vanillaSkyMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const blockMatsRef = useRef<THREE.ShaderMaterial[]>([])
  const glintMeshRef = useRef<THREE.Mesh | null>(null)
  const glintMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const glintTexRef = useRef<THREE.Texture | null>(null)
  const gridRef = useRef<THREE.GridHelper | null>(null)
  const fishingGroupRef = useRef<THREE.Group | null>(null)
  const fishingLineRef = useRef<THREE.Line | null>(null)
  const fishingMatRef = useRef<THREE.ShaderMaterial | null>(null)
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
    const camera = new THREE.PerspectiveCamera(44, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 100)

    const ambient = new THREE.AmbientLight(0xffffff, 0.92)
    scene.add(ambient)
    const sun = new THREE.DirectionalLight(0xfff7ed, 0.72)
    sun.position.set(3.5, 6, 4.2)
    scene.add(sun)
    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.25)
    rim.position.set(-4, -2, -3)
    scene.add(rim)

    const grid = new THREE.GridHelper(10, 10, 0x243247, 0x162030)
    grid.position.y = -0.505
    scene.add(grid)
    gridRef.current = grid

    // 1:1 Bedrock Vanilla Sky Dome (ported from mc-world-studio ray.glsl + sky-celestial-layer)
    const vanillaSkyMat = buildBedrockVanillaSkyMaterial(stateRef.current.daylight)
    const vanillaSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(52, 24, 16), vanillaSkyMat)
    vanillaSkyMesh.visible = stateRef.current.backdropMode === 'world' && !stateRef.current.skybox?.enabled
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

    const group = new THREE.Group()
    scene.add(group)
    blockGroupRef.current = group

    // Skybox Pro dome (6-face cubemap with day/night blend & rotation)
    const skyGeom = new THREE.BoxGeometry(48, 48, 48)
    const skyMesh = new THREE.Mesh(skyGeom, new THREE.MeshBasicMaterial({ visible: false, side: THREE.BackSide }))
    skyMesh.visible = false
    scene.add(skyMesh)
    skyboxMeshRef.current = skyMesh

    // Fishing Line Pro rig (stylized rod + bobber + curved parabolic line)
    const fishingGroup = new THREE.Group()
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.032, 1.35, 8),
      new THREE.MeshLambertMaterial({ color: 0x8b5a2b }),
    )
    rod.position.set(-1.35, 0.35, 0.85)
    rod.rotation.z = -0.62
    rod.rotation.x = 0.25
    const bobber = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 12),
      new THREE.MeshLambertMaterial({ color: 0xef4444 }),
    )
    bobber.position.set(1.25, -0.42, -0.75)
    const linePts: THREE.Vector3[] = []
    const startPt = new THREE.Vector3(1.25, -0.42, -0.75) // anchored at bobber (d = 0)
    const endPt = new THREE.Vector3(-0.92, 0.86, 0.68) // rod tip
    const lineSpan = endPt.clone().sub(startPt)
    for (let i = 0; i <= 32; i++) {
      const t = i / 32
      linePts.push(lineSpan.clone().multiplyScalar(t))
    }
    const lineGeom = new THREE.BufferGeometry().setFromPoints(linePts)
    const lineMat = buildFishingMaterial(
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
    const fishingLine = new THREE.Line(lineGeom, lineMat)
    fishingLine.position.copy(startPt)
    fishingGroup.add(rod, bobber, fishingLine)
    fishingGroup.visible = Boolean(stateRef.current.fishing?.enabled)
    scene.add(fishingGroup)
    fishingGroupRef.current = fishingGroup
    fishingLineRef.current = fishingLine
    fishingMatRef.current = lineMat

    const baseGeom = new THREE.BoxGeometry(1, 1, 1)
    const blockMesh = new THREE.Mesh(baseGeom, new THREE.MeshLambertMaterial({ map: tex.stone }))
    group.add(blockMesh)
    blockMeshRef.current = blockMesh

    const overlayGeom = new THREE.BoxGeometry(1.003, 1.003, 1.003)
    const overlayMat = buildSelectionMaterial(stateRef.current.config, null)
    const overlayMesh = new THREE.Mesh(overlayGeom, overlayMat)
    group.add(overlayMesh)
    overlayMatRef.current = overlayMat
    overlayMeshRef.current = overlayMesh

    const vanillaOverlayMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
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

    // 3D Enchanted Ingot prop for live Bedrock dual-layer glint preview
    const glintMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.36, 0.36),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    glintMesh.position.set(-1.12, 0.08, 0.35)
    glintMesh.visible = false
    scene.add(glintMesh)
    glintMeshRef.current = glintMesh

    // Walk Trail Pro preview rig: stylized walker + world-space particle container
    const walkerGroup = new THREE.Group()
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x38bdf8 })
    const headMat = new THREE.MeshLambertMaterial({ color: 0xfde68a })
    const legMat = new THREE.MeshLambertMaterial({ color: 0x1e293b })
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.11), legMat)
    legL.position.set(-0.07, 0.17, 0)
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, 0.11), legMat)
    legR.position.set(0.07, 0.17, 0)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.12), bodyMat)
    torso.position.set(0, 0.51, 0)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), headMat)
    head.position.set(0, 0.79, 0)
    walkerGroup.add(legL, legR, torso, head)
    walkerGroup.position.set(1.65, -0.5, 0)
    walkerGroup.visible = false
    scene.add(walkerGroup)
    walkerGroupRef.current = walkerGroup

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
    let pitch = 0.44
    let distance = 2.65
    let dragging = false
    let lastX = 0
    let lastY = 0
    const activePointers = new Map<number, { x: number; y: number }>()
    let lastPinchDist = 0

    const updateCamera = () => {
      camera.position.set(
        distance * Math.cos(pitch) * Math.sin(yaw),
        distance * Math.sin(pitch),
        distance * Math.cos(pitch) * Math.cos(yaw),
      )
      camera.lookAt(0, 0, 0)
    }
    resetCameraFnRef.current = () => {
      yaw = 0.68
      pitch = 0.44
      distance = 2.65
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
          distance = Math.max(1.5, Math.min(5.2, distance - (dist - lastPinchDist) * 0.009))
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
      distance = Math.max(1.5, Math.min(5.2, distance + e.deltaY * 0.0022))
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
      if (overlayMatRef.current) {
        overlayMatRef.current.uniforms.uTime.value = simTime
      }
      if (fishingMatRef.current) {
        fishingMatRef.current.uniforms.uTime.value = simTime
      }
      if (fishingGroupRef.current) {
        fishingGroupRef.current.visible = Boolean(fishCfg?.enabled)
      }
      const isStudio = curBackdrop === 'studio'
      const skyActive = Boolean(skyCfg?.enabled)
      if (skyboxMeshRef.current) {
        skyboxMeshRef.current.visible = skyActive
        if (skyActive && skyCfg) {
          skyboxMeshRef.current.rotation.y = simTime * skyCfg.rotationSpeed
          for (const mat of skyboxMatsRef.current) {
            mat.uniforms.uDaylight.value = dayVal
          }
        }
      }
      if (vanillaSkyMeshRef.current && vanillaSkyMatRef.current) {
        vanillaSkyMeshRef.current.visible = !skyActive && !isStudio
        vanillaSkyMatRef.current.uniforms.uSunDir.value.copy(daylightToSunDir(dayVal))
        vanillaSkyMatRef.current.uniforms.uTime.value = simTime
      }
      if (gridRef.current) {
        gridRef.current.visible = isStudio || skyActive
      }
      for (const bMat of blockMatsRef.current) {
        bMat.uniforms.uDaylight.value = dayVal
        bMat.uniforms.uStudioMode.value = isStudio ? 1.0 : 0.0
      }
      if (glintMeshRef.current && glintMatRef.current && glintMeshRef.current.visible) {
        glintMatRef.current.uniforms.uTime.value = simTime
        glintMatRef.current.uniforms.uDaylight.value = isStudio ? 0.92 : dayVal
        glintMeshRef.current.rotation.y = simTime * 0.75
        glintMeshRef.current.position.y = 0.08 + Math.sin(simTime * 1.8) * 0.05
      }
      if (blockGroupRef.current) {
        if (chunkCfg?.enabled && chunkCfg.mode === 'rise') {
          const cycle = (simTime * 0.45) % 1.4
          const alpha = cycle < 0.75 ? Math.max(0, 1 - cycle / 0.75) : 0
          blockGroupRef.current.position.y = -Math.min(1.6, (chunkCfg.height / 10) * 0.9) * alpha * alpha
        } else {
          blockGroupRef.current.position.y = 0
        }
      }

      // Walk Trail Pro simulation (world-space particles + stop-to-fade)
      const trailActive = Boolean(trailCfg?.enabled)
      walkerGroup.visible = trailActive
      if (trailActive && trailCfg) {
        if (!isPaused && isWalking) {
          const stepDist = walkSpeed * dt
          walkAngle += stepDist / walkRadius
          walkDistAccum += stepDist
          const swing = Math.sin(walkAngle * 8) * 0.55
          legL.rotation.x = swing
          legR.rotation.x = -swing
          const wx = Math.cos(walkAngle) * walkRadius
          const wz = Math.sin(walkAngle) * walkRadius
          walkerGroup.position.set(wx, -0.5, wz)
          walkerGroup.rotation.y = -walkAngle

          if (walkDistAccum >= trailCfg.stepDistance && trailTextureRef.current) {
            walkDistAccum %= trailCfg.stepDistance
            const texMap = trailTextureRef.current
            const pSize = trailCfg.size * 1.45
            if (trailCfg.style === 'flat_tile') {
              const pMat = new THREE.MeshBasicMaterial({
                map: texMap,
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
              })
              const pMesh = new THREE.Mesh(new THREE.PlaneGeometry(pSize, pSize), pMat)
              pMesh.rotation.x = -Math.PI / 2
              pMesh.position.set(wx, -0.485, wz)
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
        } else if (!isWalking) {
          legL.rotation.x = 0
          legR.rotation.x = 0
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

        // Left: Vanilla highlight
        renderer.setScissor(0, 0, cut, h)
        overlayMesh.visible = false
        vanillaOverlayMesh.visible = true
        renderer.render(scene, camera)

        // Right: Block Selection Pro
        renderer.setScissor(cut, 0, w - cut, h)
        overlayMesh.visible = cfg.enabled
        vanillaOverlayMesh.visible = false
        renderer.render(scene, camera)

        renderer.setScissorTest(false)
      } else {
        overlayMesh.visible = cfg.enabled
        vanillaOverlayMesh.visible = false
        renderer.render(scene, camera)
      }
    }
    startLoop()

    return () => {
      stopLoop()
      resetCameraFnRef.current = null
      intersectionObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      resizeObserver.disconnect()
      host.removeEventListener('pointerdown', onPointerDown)
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerup', onPointerUp)
      host.removeEventListener('wheel', onWheel)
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
    const vanillaMesh = vanillaOverlayMeshRef.current
    const crackMesh = crackMeshRef.current
    if (!tex || !blockMesh || !overlayMesh || !vanillaMesh || !crackMesh) return

    const isSlab = blockKind === 'slab'
    const h = isSlab ? 0.5 : 1
    const yShift = isSlab ? -0.25 : 0

    blockMesh.geometry.dispose()
    blockMesh.geometry = new THREE.BoxGeometry(1, h, 1)
    blockMesh.position.y = yShift

    overlayMesh.geometry.dispose()
    overlayMesh.geometry = new THREE.BoxGeometry(1.003, h + 0.003, 1.003)
    overlayMesh.position.y = yShift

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

  // Rebuild selection shader when config or blockKind changes
  useEffect(() => {
    const tex = texturesRef.current
    const overlayMesh = overlayMeshRef.current
    if (!tex || !overlayMesh) return

    const nextMat = buildSelectionMaterial(config, blockKind === 'leaves' ? tex.leaves : null)
    nextMat.uniforms.uPosOffset.value.set(0.5, blockKind === 'slab' ? 0.25 : 0.5, 0.5)
    if (overlayMatRef.current) {
      nextMat.uniforms.uTime.value = overlayMatRef.current.uniforms.uTime.value
      overlayMatRef.current.dispose()
    }
    overlayMatRef.current = nextMat
    overlayMesh.material = nextMat
  }, [config, blockKind])

  // Sync Skybox Pro 6-face cubemap textures from real @studio/skybox PNGs
  useEffect(() => {
    const skyMesh = skyboxMeshRef.current
    if (!skyMesh || !skybox?.enabled) return
    let cancelled = false
    try {
      const { textures } = skyboxTextures(skybox)
      // Three.js BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z
      // MCBE cubemap face order: 0:+Z, 1:+X, 2:-Z, 3:-X, 4:+Y, 5:-Y
      const faceOrder = [1, 3, 4, 5, 0, 2]
      const loadedTexs: THREE.Texture[] = new Array(6)
      let done = 0
      faceOrder.forEach((mcFace, boxIdx) => {
        const bytes = textures[mcFace].bytes
        const blob = new Blob([bytes.slice().buffer], { type: 'image/png' })
        const url = URL.createObjectURL(blob)
        const img = new Image()
        img.onload = () => {
          URL.revokeObjectURL(url)
          if (cancelled) return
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
            const mats = loadedTexs.map(t =>
              buildSkyFaceMaterial(t, skybox.dualSky, skybox.tintColor, stateRef.current.daylight),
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
  }, [skybox?.enabled, skybox?.preset, skybox?.dualSky, skybox?.tintColor, skybox?.customFaces])

  // Sync Fishing Line Pro shader
  useEffect(() => {
    const line = fishingLineRef.current
    if (!line || !fishing?.enabled) return
    const nextMat = buildFishingMaterial(fishing)
    if (fishingMatRef.current) {
      nextMat.uniforms.uTime.value = fishingMatRef.current.uniforms.uTime.value
      fishingMatRef.current.dispose()
    }
    fishingMatRef.current = nextMat
    line.material = nextMat
  }, [fishing])

  // Sync 3D Bedrock dual-layer Enchant Glint prop
  useEffect(() => {
    const mesh = glintMeshRef.current
    if (!mesh) return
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
      const mat = buildBedrockGlintMaterial(tex, glint.intensity, stateRef.current.daylight)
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
