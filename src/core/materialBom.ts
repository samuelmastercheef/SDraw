/**
 * Bảng thống kê vật liệu từ mô hình 3D: mỗi thành phần (nhóm) đo theo khung bao thành Dài × Rộng × Dày,
 * gộp các chi tiết giống nhau (cùng vai trò, vật liệu, kích thước) thành một dòng có số lượng,
 * rồi cộng theo vật liệu (diện tích, mét dài, ước số tấm ván). Dùng cho bảng kê trên bản vẽ,
 * tệp Excel/CSV gửi xưởng và lệnh AI material_bom.
 */
import { faceArea, faceList, faceLoops, type Model3, type Vec3 } from './model3d'
import { partSkill } from './partSkills'

export interface BomPart {
  /** STT sau khi gộp */
  index: number
  name: string
  role?: string
  roleLabel?: string
  /** Tên vật liệu (hoặc mã màu #rrggbb khi chỉ đổ màu) */
  material: string
  /** Mã màu / mã vật liệu thật (Material3.code) */
  code?: string
  /** Ký hiệu chú thích trên bản vẽ (MAT-01...) */
  tag: string
  /** Kích thước một chi tiết theo khung bao, mm, L ≥ W ≥ T */
  L: number
  W: number
  T: number
  qty: number
  /** Cách tính theo skill thành phần */
  unit: 'm²' | 'cái' | 'm'
  /** Khối lượng của cả dòng theo đơn vị trên */
  amount: number
  /** Các nhóm gốc */
  groupIds: string[]
}

export interface MaterialSum {
  tag: string
  material: string
  code?: string
  color?: string
  /** Số chi tiết */
  pieces: number
  /** Tổng diện tích tấm (L × W), m² */
  area: number
  /** Tổng mét dài các chi tiết tính theo chiều dài */
  length: number
  /** Ước số tấm ván 1220 × 2440 (hao hụt 15%), chỉ với chi tiết dạng tấm */
  sheets?: number
}

export interface MaterialBom {
  parts: BomPart[]
  materials: MaterialSum[]
  /** Tổng số chi tiết */
  pieces: number
}

/** Tấm ván chuẩn 1220 × 2440 mm và tỉ lệ hao hụt khi cắt. */
export const SHEET_AREA_M2 = 1.22 * 2.44
export const WASTE = 0.15
/** Chi tiết dày tới mức này (mm) được coi là tấm, tính vào số tấm ván. */
const PANEL_MAX_T = 40

const r0 = (v: number) => Math.round(v)
const r3 = (v: number) => Math.round(v * 1000) / 1000

function boxOf(m: Model3, faces: string[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const id of faces) for (const v of faceLoops(m.faces[id]!).flat()) {
    const p = m.vertices[v]!
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!) }
  }
  return { min, max }
}

/** Vật liệu chủ đạo của một tập mặt (theo diện tích). */
function mainPaint(m: Model3, faces: string[]): { key: string; name: string; code?: string; color?: string } {
  const area = new Map<string, number>()
  for (const id of faces) {
    const f = m.faces[id]!
    const key = f.material ? `m:${f.material}` : f.color ? `c:${f.color}` : 'none'
    area.set(key, (area.get(key) ?? 0) + faceArea(m, f))
  }
  const key = [...area.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none'
  if (key.startsWith('m:')) {
    const mat = m.materials?.[key.slice(2)]
    if (mat) return { key, name: mat.name, color: mat.color, ...(mat.code ? { code: mat.code } : {}) }
  }
  if (key.startsWith('c:')) return { key, name: `Màu ${key.slice(2)}`, color: key.slice(2) }
  return { key: 'none', name: 'Chưa gán vật liệu' }
}

/** Bỏ số thứ tự cuối tên ("Chân 3" → "Chân") để gộp các chi tiết giống nhau. */
const baseName = (s: string) => s.replace(/\s+\d+$/, '').trim() || s

export function materialBom(m: Model3): MaterialBom {
  const by = new Map<string, string[]>()
  const loose: string[] = []
  for (const f of faceList(m)) {
    if (f.group && m.groups[f.group]) by.set(f.group, [...(by.get(f.group) ?? []), f.id])
    else loose.push(f.id)
  }
  interface Raw { gid: string; name: string; role?: string; paint: ReturnType<typeof mainPaint>; L: number; W: number; T: number }
  const raws: Raw[] = []
  for (const [gid, faces] of by) {
    const g = m.groups[gid]!
    const { min, max } = boxOf(m, faces)
    const [L, W, T] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(r0).sort((a, b) => b - a) as [number, number, number]
    raws.push({ gid, name: g.name, ...(g.role ? { role: g.role } : {}), paint: mainPaint(m, faces), L, W, T })
  }
  if (loose.length) {
    const { min, max } = boxOf(m, loose)
    const [L, W, T] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(r0).sort((a, b) => b - a) as [number, number, number]
    raws.push({ gid: '', name: 'Hình rời (chưa gom nhóm)', paint: mainPaint(m, loose), L, W, T })
  }

  // Chú thích vật liệu: vật liệu dùng nhiều diện tích đứng trước
  const matArea = new Map<string, number>()
  for (const r of raws) matArea.set(r.paint.key, (matArea.get(r.paint.key) ?? 0) + r.L * r.W)
  const tags = new Map([...matArea.entries()].sort((a, b) => b[1] - a[1]).map(([k], i) => [k, `MAT-${String(i + 1).padStart(2, '0')}`]))

  // Gộp chi tiết giống nhau
  const rows = new Map<string, BomPart>()
  for (const r of raws) {
    const sk = partSkill(r.role)
    // Giữ tên riêng của tấm ("Tủ áo: Đáy"), chỉ dùng nhãn vai trò khi nhóm chưa có tên riêng
    const name = /^(Nhóm|Thành phần|Phần)\b/i.test(r.name) && sk ? sk.label : baseName(r.name)
    const key = [name, r.role ?? '', r.paint.key, r.L, r.W, r.T].join('|')
    const unit: BomPart['unit'] = sk?.bom === 'count' ? 'cái' : sk?.bom === 'length' ? 'm' : 'm²'
    const one = unit === 'cái' ? 1 : unit === 'm' ? r.L / 1000 : (r.L * r.W) / 1e6
    const row = rows.get(key)
    if (row) { row.qty++; row.amount = r3(row.amount + one); if (r.gid) row.groupIds.push(r.gid); continue }
    rows.set(key, {
      index: 0, name, ...(r.role ? { role: r.role, roleLabel: sk?.label ?? r.role } : {}),
      material: r.paint.name, ...(r.paint.code ? { code: r.paint.code } : {}), tag: tags.get(r.paint.key)!,
      L: r.L, W: r.W, T: r.T, qty: 1, unit, amount: r3(one), groupIds: r.gid ? [r.gid] : []
    })
  }
  const parts = [...rows.values()].sort((a, b) => a.tag.localeCompare(b.tag) || b.L * b.W - a.L * a.W)
  parts.forEach((p, i) => { p.index = i + 1 })

  const sums = new Map<string, MaterialSum & { panel: number }>()
  for (const r of raws) {
    const tag = tags.get(r.paint.key)!
    const s = sums.get(tag) ?? { tag, material: r.paint.name, ...(r.paint.code ? { code: r.paint.code } : {}), ...(r.paint.color ? { color: r.paint.color } : {}), pieces: 0, area: 0, length: 0, panel: 0 }
    const sk = partSkill(r.role)
    s.pieces++
    if (sk?.bom === 'length') s.length += r.L / 1000
    else if (sk?.bom !== 'count') {
      s.area += (r.L * r.W) / 1e6
      if (r.T <= PANEL_MAX_T) s.panel += (r.L * r.W) / 1e6
    }
    sums.set(tag, s)
  }
  const materials: MaterialSum[] = [...sums.values()].sort((a, b) => a.tag.localeCompare(b.tag)).map(({ panel, ...s }) => ({
    ...s, area: r3(s.area), length: r3(s.length), ...(panel > 0 ? { sheets: Math.max(1, Math.ceil((panel * (1 + WASTE)) / SHEET_AREA_M2)) } : {})
  }))
  return { parts, materials, pieces: raws.length }
}

const csvCell = (v: string | number | undefined) => {
  const s = v === undefined ? '' : String(v)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt): bảng chi tiết rồi bảng tổng theo vật liệu. */
export function bomToCsv(b: MaterialBom, title = ''): string {
  const lines: string[][] = []
  if (title) lines.push([`Bảng thống kê vật liệu: ${title}`])
  lines.push(['STT', 'Tên chi tiết', 'Vật liệu', 'Ký hiệu', 'Mã màu', 'Dài (mm)', 'Rộng (mm)', 'Dày (mm)', 'SL', 'Khối lượng', 'Đơn vị'])
  for (const p of b.parts) lines.push([String(p.index), p.name, p.material, p.tag, p.code ?? '', String(p.L), String(p.W), String(p.T), String(p.qty), String(p.amount), p.unit])
  lines.push([])
  lines.push(['Ký hiệu', 'Vật liệu', 'Mã màu', 'Số chi tiết', 'Diện tích (m²)', 'Mét dài (m)', 'Ước số tấm 1220×2440'])
  for (const s of b.materials) lines.push([s.tag, s.material, s.code ?? '', String(s.pieces), String(s.area), String(s.length), s.sheets === undefined ? '' : String(s.sheets)])
  return '﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Tóm tắt cho AI đọc. */
export function bomSummary(b: MaterialBom): string {
  if (!b.parts.length) return 'Mô hình chưa có chi tiết nào'
  const mats = b.materials.map((s) => `${s.tag} ${s.material}${s.code ? ` (${s.code})` : ''}: ${s.pieces} chi tiết${s.area ? `, ${s.area} m²` : ''}${s.length ? `, ${s.length} m dài` : ''}${s.sheets ? `, ~${s.sheets} tấm ván` : ''}`)
  return `${b.pieces} chi tiết, ${b.parts.length} dòng sau khi gộp.\n${mats.join('\n')}`
}
