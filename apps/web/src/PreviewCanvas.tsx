import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { borderMask, faceCoordFromPosition, orientedFaceCoordFromPosition, palette } from '@studio/glsl'
import { overlayPattern } from '@studio/selection'
import { trailTexture } from '@studio/trail'
import type { BlockSelectionConfig, WalkTrailConfig } from '@studio/schema'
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
  walking: boolean
  blockKind: TestBlockKind
  crackStage: number
  paused: boolean
  splitEnabled: boolean
  splitRatio: number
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
  walking,
  blockKind,
  crackStage,
  paused,
  splitEnabled,
  splitRatio,
}: PreviewCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const stateRef = useRef({ config, trail, walking, blockKind, crackStage, paused, splitEnabled, splitRatio })
  stateRef.current = { config, trail, walking, blockKind, crackStage, paused, splitEnabled, splitRatio }

  const overlayMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const blockMeshRef = useRef<THREE.Mesh | null>(null)
  const overlayMeshRef = useRef<THREE.Mesh | null>(null)
  const vanillaOverlayMeshRef = useRef<THREE.Mesh | null>(null)
  const crackMeshRef = useRef<THREE.Mesh | null>(null)
  const trailTextureRef = useRef<THREE.Texture | null>(null)
  const trailGroupRef = useRef<THREE.Group | null>(null)
  const walkerGroupRef = useRef<THREE.Group | null>(null)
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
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

    const updateCamera = () => {
      camera.position.set(
        distance * Math.cos(pitch) * Math.sin(yaw),
        distance * Math.sin(pitch),
        distance * Math.cos(pitch) * Math.cos(yaw),
      )
      camera.lookAt(0, 0, 0)
    }
    updateCamera()

    const onPointerDown = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      host.setPointerCapture(e.pointerId)
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return
      yaw -= (e.clientX - lastX) * 0.0085
      pitch = Math.max(-1.25, Math.min(1.25, pitch + (e.clientY - lastY) * 0.0085))
      lastX = e.clientX
      lastY = e.clientY
      updateCamera()
    }
    const onPointerUp = (e: PointerEvent) => {
      dragging = false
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
      renderer.setSize(w, h)
    })
    resizeObserver.observe(host)

    let simTime = 0
    let prev = performance.now()
    let raf = 0

    const renderFrame = (now: number) => {
      raf = requestAnimationFrame(renderFrame)
      const dt = Math.min(0.1, (now - prev) / 1000)
      prev = now
      const {
        paused: isPaused,
        splitEnabled: isSplit,
        splitRatio: ratio,
        config: cfg,
        trail: trailCfg,
        walking: isWalking,
      } = stateRef.current
      if (!isPaused) simTime += dt
      if (overlayMatRef.current) {
        overlayMatRef.current.uniforms.uTime.value = simTime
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
    raf = requestAnimationFrame(renderFrame)

    return () => {
      cancelAnimationFrame(raf)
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

    if (blockKind === 'grass') {
      blockMesh.material = [
        new THREE.MeshLambertMaterial({ map: tex.grassSide }),
        new THREE.MeshLambertMaterial({ map: tex.grassSide }),
        new THREE.MeshLambertMaterial({ map: tex.grassTop }),
        new THREE.MeshLambertMaterial({ map: tex.dirt }),
        new THREE.MeshLambertMaterial({ map: tex.grassSide }),
        new THREE.MeshLambertMaterial({ map: tex.grassSide }),
      ]
    } else if (blockKind === 'stone') {
      blockMesh.material = new THREE.MeshLambertMaterial({ map: tex.stone })
    } else if (blockKind === 'leaves') {
      blockMesh.material = new THREE.MeshLambertMaterial({
        map: tex.leaves,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      })
    } else {
      blockMesh.material = new THREE.MeshLambertMaterial({ map: tex.plank })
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
      {splitEnabled && (
        <>
          <div className="split-line" style={{ left: `${splitRatio * 100}%` }} />
          <div className="split-label" style={{ left: 16 }}>原版高亮</div>
          <div className="split-label" style={{ right: 16 }}>Block Selection Pro</div>
        </>
      )}
    </div>
  )
}
