import { blockDef, blockParams, type BlockValues } from './blocks'
import { sketchProduct } from './products'
import { sketchSize, type SketchDoc } from './shapes'

/**
 * Khối 3D của một mẫu phác thảo có thông số, toạ độ cục bộ của món:
 * x: sang phải 0..rộng, y: như bản vẽ (lưng ở y nhỏ, mặt trước ở y lớn), z: lên trên từ sàn. Đơn vị mm.
 * Lấy từ cùng block với Dựng 3D (products.ts), nên xem trước, plugin SketchUp và mô hình 3D luôn khớp nhau.
 */
export interface Part {
  name: string
  kind: 'box' | 'ellipse'
  x: number
  y: number
  z: number
  w: number
  d: number
  h: number
  /** Vai trò thành phần (PART_SKILLS) và vật liệu mặc định (MATERIAL_LIBRARY) */
  role?: string
  mat?: string
}

const r = Math.round

/** null nếu loại này chưa có dựng 3D (plugin dùng khối hộp thay thế). */
export function partsFor(doc: SketchDoc): Part[] | null {
  const prod = sketchProduct({ ...doc, manualEdits: false })
  const def = prod ? blockDef(prod.block) : undefined
  if (!prod || !def) return null
  const ps = def.parts(blockParams(def, prod.params) as BlockValues).filter((p) => p.w >= 1 && p.d >= 1 && p.h >= 1)
  const minX = Math.min(...ps.map((p) => p.x)), maxF = Math.max(...ps.map((p) => p.f + p.d))
  return ps.map((p) => ({
    name: p.name.includes(':') ? p.name.slice(p.name.indexOf(':') + 1).trim() : p.name,
    kind: p.shape === 'ellipse' ? 'ellipse' : 'box',
    x: r(p.x - minX), y: r(maxF - (p.f + p.d)), z: r(p.z), w: r(p.w), d: r(p.d), h: r(p.h),
    ...(p.role ? { role: p.role } : {}), ...(p.mat ? { mat: p.mat } : {})
  }) satisfies Part)
}

/** Co giãn các khối theo kích thước món trong bố cục (rộng, sâu, cao). */
export function fitParts(parts: Part[], doc: SketchDoc, w: number, d: number, h: number): Part[] {
  const s = sketchSize(doc)
  const sx = s.w > 0 ? w / s.w : 1
  const sy = s.d > 0 ? d / s.d : 1
  const sz = doc.heightMm > 0 ? h / doc.heightMm : 1
  return parts.map((p) => ({ ...p, x: r(p.x * sx), y: r(p.y * sy), z: r(p.z * sz), w: r(p.w * sx), d: r(p.d * sy), h: r(p.h * sz) }))
}
