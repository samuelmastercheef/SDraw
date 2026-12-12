/**
 * Khung xem 3D nhỏ cho màn Tạo sản phẩm: vật liệu thật (PBR), ánh sáng phòng, bóng đổ, kéo chuột trái để xoay.
 * Không có công cụ dựng hình; chụp ảnh và render nhanh dùng chung cảnh này.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { edges, faceList, faceTriangles, type Model3 } from '@core/model3d'
import { bumpOf, faceTrianglesUV, pbrSafeColor } from '@core/materials'
import { DEFAULT_FACE_COLOR } from '@core/model3dIo'
import { normalFor, roughnessFor, textureFor } from './materialTex'
import type { RenderView } from './QuickRender'

export interface PreviewHandle {
  /** Ảnh PNG (data URL) của khung xem hiện tại, nền trắng */
  snapshot(): { src: string; aspect: number } | null
  view(): RenderView | null
}

type Three = { draw: () => void; renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; group: THREE.Group; sun: THREE.DirectionalLight; env: THREE.Texture }

function disposeGroup(g: THREE.Group) {
  g.children.forEach((c) => {
    (c as THREE.Mesh).geometry?.dispose()
    const cm = (c as THREE.Mesh).material
    if (cm) (Array.isArray(cm) ? cm : [cm]).forEach((x) => x.dispose())
  })
  g.clear()
}

/** Dựng lưới three.js cho mô hình (vật liệu thật). */
function fill(g: THREE.Group, m: Model3, lines: boolean) {
  disposeGroup(g)
  const meshOpts = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }
  const byMat = new Map<string, { pos: number[]; uv: number[] }>()
  const pos: number[] = [], col: number[] = []
  for (const f of faceList(m)) {
    const mat = f.material ? m.materials?.[f.material] : undefined
    if (mat) {
      let b = byMat.get(mat.id)
      if (!b) { b = { pos: [], uv: [] }; byMat.set(mat.id, b) }
      for (const { tri, uv } of faceTrianglesUV(m, f, mat.size)) tri.forEach((p, i) => { b!.pos.push(...p); b!.uv.push(uv[i]![0], uv[i]![1]) })
      continue
    }
    const c = new THREE.Color(pbrSafeColor(f.color ?? DEFAULT_FACE_COLOR))
    for (const tri of faceTriangles(m, f)) for (const p of tri) { pos.push(...p); col.push(c.r, c.g, c.b) }
  }
  if (pos.length) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...meshOpts, vertexColors: true, roughness: 0.8 }))
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
  }
  for (const [id, b] of byMat) {
    const mat = m.materials![id]!
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
    geo.computeVertexNormals()
    const normalMap = normalFor(mat), roughnessMap = roughnessFor(mat), k = bumpOf(mat)
    const material = new THREE.MeshPhysicalMaterial({
      ...meshOpts, map: textureFor(mat), roughness: mat.roughness ?? 0.8, metalness: mat.metalness ?? 0,
      ...(normalMap ? { normalMap, normalScale: new THREE.Vector2(k * 2, k * 2) } : {}), ...(roughnessMap ? { roughnessMap } : {}),
      transmission: mat.transmission ?? 0, ior: mat.ior ?? 1.5, thickness: mat.transmission ? 0.006 : 0,
      clearcoat: mat.clearcoat ?? 0, clearcoatRoughness: mat.clearcoatRoughness ?? 0.1,
      sheen: mat.sheen ?? 0, sheenRoughness: 0.6, sheenColor: new THREE.Color(pbrSafeColor(mat.color)).multiplyScalar(mat.sheen ?? 0)
    })
    const mesh = new THREE.Mesh(geo, material)
    mesh.castShadow = !mat.transmission
    mesh.receiveShadow = true
    g.add(mesh)
  }
  if (lines) {
    const arr: number[] = []
    for (const [a, b] of edges(m)) arr.push(...m.vertices[a]!, ...m.vertices[b]!)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3))
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#1d2733', transparent: true, opacity: 0.25 })))
  }
}

export const ProductPreview = forwardRef<PreviewHandle, { model: Model3; label?: string }>(function ProductPreview({ model, label }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const three = useRef<Three | null>(null)
  const framedKey = useRef('')

  useEffect(() => {
    const el = host.current
    if (!el) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-label', label ?? 'Xem trước 3D')
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#f3f5f7')
    const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200)
    camera.up.set(0, 0, 1)
    const controls = new OrbitControls(camera, renderer.domElement)
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04).texture
    room.dispose(); pmrem.dispose()
    scene.environment = env
    const hemi = new THREE.HemisphereLight('#ffffff', '#8a9aa6', 0.15)
    const sun = new THREE.DirectionalLight('#ffffff', 1.8)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.02
    scene.add(hemi, sun, sun.target)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.2 }))
    ground.position.z = -0.0005
    ground.receiveShadow = true
    scene.add(ground)
    const group = new THREE.Group(); group.scale.setScalar(0.001); scene.add(group)
    // Chỉ vẽ khi xoay hoặc đổi hình (không chạy vòng lặp liên tục, nhẹ máy)
    let raf = 0
    const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderer.render(scene, camera) }) }
    controls.addEventListener('change', draw)
    three.current = { draw, renderer, scene, camera, controls, group, sun, env }
    const resize = () => {
      const w = el.clientWidth, h = Math.max(el.clientHeight, 240)
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      draw()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    return () => {
      ro.disconnect(); cancelAnimationFrame(raf); controls.removeEventListener('change', draw); controls.dispose(); disposeGroup(group); env.dispose(); renderer.dispose(); renderer.domElement.remove()
      three.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = three.current
    if (!t) return
    fill(t.group, model, true)
    const box = new THREE.Box3().setFromObject(t.group)
    if (box.isEmpty()) return
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
    const r = Math.max(0.4, size.length() / 2)
    t.sun.target.position.copy(c)
    t.sun.position.copy(c).add(new THREE.Vector3(0.35, -0.6, 0.8).normalize().multiplyScalar(r * 3))
    const cam = t.sun.shadow.camera
    cam.left = cam.bottom = -r * 1.3; cam.right = cam.top = r * 1.3; cam.near = 0.01; cam.far = r * 6
    cam.updateProjectionMatrix()
    // Đặt lại góc nhìn khi khung bao đổi nhiều (đổi loại, đổi cỡ), giữ góc người dùng xoay khi chỉ đổi màu
    const key = [size.x, size.y, size.z].map((v) => Math.round(v * 20)).join(',')
    t.draw()
    if (key === framedKey.current) return
    framedKey.current = key
    const dist = r / Math.sin((t.camera.fov * Math.PI) / 360) * 1.05
    t.controls.target.copy(c)
    t.camera.position.copy(c).add(new THREE.Vector3(0.55, -1, 0.45).normalize().multiplyScalar(dist))
    t.camera.near = dist / 100; t.camera.far = dist * 20
    t.camera.updateProjectionMatrix()
    t.controls.update()
    t.draw()
  }, [model])
  // Vân, pháp tuyến nạp bất đồng bộ: vẽ lại thêm vài lần sau khi đổi hình
  useEffect(() => { const ids = [200, 800].map((ms) => setTimeout(() => three.current?.draw(), ms)); return () => ids.forEach(clearTimeout) }, [model])

  useImperativeHandle(ref, () => ({
    snapshot: () => {
      const t = three.current
      if (!t) return null
      const bg = t.scene.background
      t.scene.background = new THREE.Color('#ffffff')
      t.renderer.render(t.scene, t.camera)
      const el = t.renderer.domElement
      const src = el.toDataURL('image/png')
      t.scene.background = bg
      return { src, aspect: el.width / el.height }
    },
    view: () => {
      const t = three.current
      if (!t) return null
      const el = t.renderer.domElement
      return { model: t.group, camera: t.camera, target: t.controls.target.clone(), width: el.clientWidth, height: el.clientHeight }
    }
  }), [])

  return <div ref={host} className="product-preview" />
})
