/**
 * Chụp khung 3D cho AI xem (lệnh view_snapshot): dựng camera tạm theo hướng chọn, vẽ một khung hình,
 * chép ra canvas 2D ngay trong cùng lượt (không cần preserveDrawingBuffer), rồi vẽ lại góc người dùng.
 * Ánh sáng, vật liệu, tông màu dùng đúng như khung 3D đang hiện.
 */
import * as THREE from 'three'
import { bounds, type Model3, type Vec3 } from '@core/model3d'

export type SnapView = 'current' | 'iso' | 'top' | 'front' | 'back' | 'left' | 'right'

const DIRS: Record<Exclude<SnapView, 'current'>, Vec3> = {
  iso: [0.55, -0.8, 0.6], top: [0, 0, 1], front: [0, -1, 0.1], back: [0, 1, 0.1], left: [-1, 0, 0.1], right: [1, 0, 0.1]
}

/** Khung bao (mm) của một số mặt, hoặc cả mô hình. */
export function boundsOf(m: Model3, faceIds?: string[]): { min: Vec3; max: Vec3 } | null {
  if (!faceIds?.length) return bounds(m)
  const fs = faceIds.filter((id) => m.faces[id])
  const vs = new Set(fs.flatMap((id) => [m.faces[id]!.loop, ...(m.faces[id]!.holes ?? [])].flat()))
  return bounds({ ...m, faces: Object.fromEntries(fs.map((id) => [id, m.faces[id]!])), vertices: Object.fromEntries([...vs].map((v) => [v, m.vertices[v]!])) })
}

export function snapshot(
  t: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; hide: THREE.Object3D[] },
  m: Model3, view: SnapView, width: number, faceIds?: string[]
): string {
  const cam = t.camera.clone()
  if (view !== 'current') {
    const b = boundsOf(m, faceIds)
    const c = b ? new THREE.Vector3(...b.min).add(new THREE.Vector3(...b.max)).multiplyScalar(0.0005) : new THREE.Vector3()
    const size = b ? Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 1000 : 4
    const dir = new THREE.Vector3(...DIRS[view]).normalize()
    const dist = Math.max(1, (size / 2 / Math.tan((cam.fov * Math.PI) / 360)) * 1.15)
    if (view === 'top') cam.up.set(0, 1, 0)
    else cam.up.set(0, 0, 1)
    cam.position.copy(c.clone().add(dir.multiplyScalar(dist)))
    cam.near = Math.max(0.01, dist / 200); cam.far = dist * 20 + 100
    cam.lookAt(c)
    cam.updateProjectionMatrix()
  }
  const was = t.hide.map((o) => o.visible)
  t.hide.forEach((o) => { o.visible = false })
  try {
    t.renderer.render(t.scene, cam)
    const src = t.renderer.domElement
    const w = Math.round(Math.min(1600, Math.max(256, width)))
    const h = Math.max(1, Math.round((w * src.height) / Math.max(1, src.width)))
    const out = document.createElement('canvas')
    out.width = w; out.height = h
    out.getContext('2d')!.drawImage(src, 0, 0, w, h)
    return out.toDataURL('image/png')
  } finally {
    t.hide.forEach((o, i) => { o.visible = was[i]! })
    t.renderer.render(t.scene, t.camera)
  }
}
