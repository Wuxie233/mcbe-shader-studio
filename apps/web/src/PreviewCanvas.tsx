import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { borderMask, faceCoordFromPosition, palette } from '@studio/glsl'
import type { BlockSelectionConfig } from '@studio/schema'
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
  const cover = config.mode === 'border' ? 0 : config.coverOpacity
  const blend = config.mode === 'border' ? 'alpha' : config.coverBlend
  const useCutout = cutoutTexture !== null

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

  const fragmentShader = `
    uniform float uTime;
    ${useCutout ? 'uniform sampler2D uCutoutTex;' : ''}
    varying vec3 vPos;
    varying vec2 vUv;
    ${palette(config)}
    ${border ? faceCoordFromPosition + '\n' + borderMask : ''}
    void main() {
      ${border
        ? `vec2 face = studio_faceCoordFromPosition(vPos);
      float edge = studio_borderMask(face, ${config.borderWidthPx.toFixed(4)}, ${config.borderSoftness.toFixed(4)});
      ${cutoutBlock}
      float borderVal = edge * ${config.borderOpacity.toFixed(4)};`
        : 'float borderVal = 0.0;'}
      ${useCutout ? 'if (texture2D(uCutoutTex, vUv).a < 0.5) discard;' : ''}
      vec3 col = studio_palette(vPos, uTime);
      float alpha = borderVal + (1.0 - borderVal) * ${cover.toFixed(4)};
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
  blockKind,
  crackStage,
  paused,
  splitEnabled,
  splitRatio,
}: PreviewCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const stateRef = useRef({ config, blockKind, crackStage, paused, splitEnabled, splitRatio })
  stateRef.current = { config, blockKind, crackStage, paused, splitEnabled, splitRatio }

  const overlayMatRef = useRef<THREE.ShaderMaterial | null>(null)
  const blockMeshRef = useRef<THREE.Mesh | null>(null)
  const overlayMeshRef = useRef<THREE.Mesh | null>(null)
  const vanillaOverlayMeshRef = useRef<THREE.Mesh | null>(null)
  const crackMeshRef = useRef<THREE.Mesh | null>(null)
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
      const { paused: isPaused, splitEnabled: isSplit, splitRatio: ratio, config: cfg } = stateRef.current
      if (!isPaused) simTime += dt
      if (overlayMatRef.current) {
        overlayMatRef.current.uniforms.uTime.value = simTime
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
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
    }
  }, [])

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
