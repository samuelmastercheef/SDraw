// SPDX-License-Identifier: MIT
/**
 * SDraw Asset v1: chuẩn mở cho model nội thất có thành phần.
 * Một tệp glTF 2.0 nhị phân (.glb) bình thường, mở được ở mọi phần mềm đọc glTF, cộng thêm phần mở rộng gốc
 * `SDRAW_asset` mô tả sản phẩm: loại, kích thước thật (mm), từng thành phần (nút, vai trò, vật liệu, mã màu, khối lượng),
 * các phương án màu, tác giả và giấy phép. Phần mở rộng chỉ nằm trong extensionsUsed, không bắt buộc,
 * nên phần mềm không biết SDraw vẫn hiển thị được model.
 *
 * Tệp này cố ý không phụ thuộc phần còn lại của S Draw để tách ra thành gói @sdraw/asset (MIT).
 * Đặc tả: docs/sdraw-asset-v1.md, lược đồ: docs/sdraw-asset-v1.schema.json.
 * "SDraw" và huy hiệu "SDraw Asset Compatible" là nhãn hiệu; dùng chuẩn thì tự do, dùng huy hiệu theo mục "Nhãn hiệu" trong đặc tả.
 */
import { unzipStore, zipStore } from './zip'

export const SDRAW_ASSET_EXT = 'SDRAW_asset'
export const SDRAW_ASSET_VERSION = '1.0'
export const SDRAW_PACK_EXT = '.sdrawpack'

export type AssetBomUnit = 'm²' | 'cái' | 'm'

/** Vật liệu theo kiểu S Draw (không kèm ảnh vân nhúng, ảnh vân đã có trong glTF). */
export interface AssetMaterial {
  id: string
  name: string
  color: string
  pattern?: string
  size: number
  roughness?: number
  metalness?: number
  bump?: number
  transmission?: number
  ior?: number
  clearcoat?: number
  clearcoatRoughness?: number
  sheen?: number
  code?: string
  /** Nguồn và giấy phép của vân (vd "Poly Haven, CC0") */
  credit?: string
}

export interface AssetPart {
  /** Chỉ số nút trong glTF */
  node: number
  /** Id ổn định của thành phần trong tệp (dùng cho phương án màu) */
  id: string
  name: string
  /** Vai trò: canh, ngan-keo, chan, mat-ban... (danh sách mở, chữ thường, gạch nối) */
  role?: string
  color?: string
  material?: AssetMaterial
  bom?: { qty: number; unit: AssetBomUnit }
}

export interface AssetVariant {
  id: string
  name: string
  /** Theo id thành phần */
  paints: Record<string, { color?: string; material?: AssetMaterial }>
}

export interface SdrawAsset {
  version: string
  id: string
  name: string
  /** Loại sản phẩm: wardrobe, dining-table, sofa... */
  category?: string
  units: 'mm'
  dimensions: { width: number; depth: number; height: number }
  parts: AssetPart[]
  variants?: AssetVariant[]
  tags?: string[]
  author?: string
  license?: string
  source?: string
  /** Phần mềm tạo, vd "S Draw 3.16.0" */
  generator: string
  /** Thời điểm tạo, ISO 8601 */
  created: string
}

export interface AssetCheck {
  ok: boolean
  errors: string[]
  warnings: string[]
}

const HEX = /^#[0-9a-fA-F]{6}$/
const ROLE = /^[a-z0-9-]{1,40}$/
const ID = /^[A-Za-z0-9._:-]{1,80}$/
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown, max = 200): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= max
const pos = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

function checkMaterial(x: unknown, where: string, errors: string[]): void {
  if (!isObj(x)) { errors.push(`${where}: vật liệu phải là đối tượng`); return }
  if (!str(x['id'], 80)) errors.push(`${where}: thiếu id vật liệu`)
  if (!str(x['name'])) errors.push(`${where}: thiếu tên vật liệu`)
  if (typeof x['color'] !== 'string' || !HEX.test(x['color'])) errors.push(`${where}: màu phải dạng #rrggbb`)
  if (!pos(x['size'])) errors.push(`${where}: size (mm một ô vân) phải là số dương`)
  for (const k of ['roughness', 'metalness', 'bump', 'transmission', 'clearcoat', 'clearcoatRoughness', 'sheen']) {
    const v = x[k]
    if (v !== undefined && !(typeof v === 'number' && v >= 0 && v <= 1)) errors.push(`${where}: ${k} phải trong 0..1`)
  }
  const ior = x['ior']
  if (ior !== undefined && !(typeof ior === 'number' && ior >= 1 && ior <= 2.5)) errors.push(`${where}: ior phải trong 1..2.5`)
  if (x['code'] !== undefined && !str(x['code'], 60)) errors.push(`${where}: code tối đa 60 ký tự`)
  if (x['credit'] !== undefined && !str(x['credit'], 120)) errors.push(`${where}: credit tối đa 120 ký tự`)
}

/** Kiểm tra một khối SDRAW_asset. nodeCount: số nút glTF để kiểm tra chỉ số nút (nếu biết). */
export function validateAsset(x: unknown, nodeCount?: number): AssetCheck {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(x)) return { ok: false, errors: ['SDRAW_asset phải là đối tượng'], warnings }
  const v = x['version']
  if (typeof v !== 'string' || !/^\d+\.\d+$/.test(v)) errors.push('version phải dạng "1.0"')
  else if (v.split('.')[0] !== SDRAW_ASSET_VERSION.split('.')[0]) errors.push(`Không hỗ trợ phiên bản ${v} (đọc được ${SDRAW_ASSET_VERSION.split('.')[0]}.x)`)
  if (typeof x['id'] !== 'string' || !ID.test(x['id'])) errors.push('id thiếu hoặc có ký tự lạ')
  if (!str(x['name'])) errors.push('name thiếu')
  if (x['units'] !== 'mm') errors.push('units phải là "mm"')
  const d = x['dimensions']
  if (!isObj(d) || !pos(d['width']) || !pos(d['depth']) || !pos(d['height'])) errors.push('dimensions cần width, depth, height (mm, số dương)')
  else if (Math.max(d['width'] as number, d['depth'] as number, d['height'] as number) > 50000) warnings.push('Kích thước trên 50 m, kiểm tra lại đơn vị (phải là mm)')
  if (!str(x['generator'])) errors.push('generator thiếu')
  if (typeof x['created'] !== 'string' || Number.isNaN(Date.parse(x['created']))) errors.push('created phải là thời điểm ISO 8601')
  if (x['category'] !== undefined && !(typeof x['category'] === 'string' && ROLE.test(x['category']))) errors.push('category chỉ gồm chữ thường, số, gạch nối')
  if (x['license'] === undefined) warnings.push('Chưa ghi giấy phép (license), người khác không biết được dùng thế nào')
  if (x['author'] === undefined) warnings.push('Chưa ghi tác giả (author)')
  const tags = x['tags']
  if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => str(t, 40)))) errors.push('tags phải là danh sách chuỗi ngắn')
  const ids = new Set<string>()
  const parts = x['parts']
  if (!Array.isArray(parts)) errors.push('parts phải là danh sách')
  else {
    if (!parts.length) warnings.push('Không có thành phần nào')
    const nodes = new Set<number>()
    parts.forEach((p, i) => {
      const w = `parts[${i}]`
      if (!isObj(p)) { errors.push(`${w}: phải là đối tượng`); return }
      const n = p['node']
      if (!(typeof n === 'number' && Number.isInteger(n) && n >= 0)) errors.push(`${w}: node phải là số nguyên không âm`)
      else {
        if (nodeCount !== undefined && n >= nodeCount) errors.push(`${w}: node ${n} không có trong glTF`)
        if (nodes.has(n)) errors.push(`${w}: node ${n} bị dùng hai lần`)
        nodes.add(n)
      }
      if (typeof p['id'] !== 'string' || !ID.test(p['id'])) errors.push(`${w}: id thiếu hoặc có ký tự lạ`)
      else if (ids.has(p['id'])) errors.push(`${w}: id "${p['id']}" bị trùng`)
      else ids.add(p['id'])
      if (!str(p['name'])) errors.push(`${w}: name thiếu`)
      if (p['role'] !== undefined && !(typeof p['role'] === 'string' && ROLE.test(p['role']))) errors.push(`${w}: role chỉ gồm chữ thường, số, gạch nối`)
      if (p['role'] === undefined) warnings.push(`${w}: chưa có vai trò`)
      if (p['color'] !== undefined && !(typeof p['color'] === 'string' && HEX.test(p['color']))) errors.push(`${w}: color phải dạng #rrggbb`)
      if (p['material'] !== undefined) checkMaterial(p['material'], w, errors)
      const b = p['bom']
      if (b !== undefined && !(isObj(b) && typeof b['qty'] === 'number' && b['qty'] >= 0 && ['m²', 'cái', 'm'].includes(b['unit'] as string))) errors.push(`${w}: bom cần qty (số) và unit (m², cái, m)`)
    })
  }
  const variants = x['variants']
  if (variants !== undefined) {
    if (!Array.isArray(variants)) errors.push('variants phải là danh sách')
    else variants.forEach((v, i) => {
      const w = `variants[${i}]`
      if (!isObj(v) || !str(v['id'], 80) || !str(v['name']) || !isObj(v['paints'])) { errors.push(`${w}: cần id, name, paints`); return }
      for (const [pid, paint] of Object.entries(v['paints'] as Record<string, unknown>)) {
        if (!ids.has(pid)) warnings.push(`${w}: thành phần "${pid}" không có trong parts`)
        if (!isObj(paint)) { errors.push(`${w}.${pid}: phải là đối tượng`); continue }
        if (paint['color'] !== undefined && !(typeof paint['color'] === 'string' && HEX.test(paint['color']))) errors.push(`${w}.${pid}: color phải dạng #rrggbb`)
        if (paint['material'] !== undefined) checkMaterial(paint['material'], `${w}.${pid}`, errors)
      }
    })
  }
  return { ok: errors.length === 0, errors, warnings }
}

/** Đọc JSON của tệp .glb (không đụng tới dữ liệu nhị phân). */
export function readGlbJson(glb: Uint8Array): Record<string, unknown> {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  if (glb.length < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('Không phải tệp .glb')
  const len = dv.getUint32(12, true)
  if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + len > glb.length) throw new Error('Tệp .glb thiếu phần JSON')
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))) as Record<string, unknown>
}

/** Lấy và kiểm tra SDRAW_asset trong tệp .glb. asset là undefined nếu tệp không theo chuẩn SDraw. */
export function readAsset(glb: Uint8Array): { asset?: SdrawAsset; check: AssetCheck } {
  const json = readGlbJson(glb)
  const ext = isObj(json['extensions']) ? json['extensions'][SDRAW_ASSET_EXT] : undefined
  if (ext === undefined) return { check: { ok: false, errors: ['Tệp không có phần mở rộng SDRAW_asset'], warnings: [] } }
  const nodes = Array.isArray(json['nodes']) ? json['nodes'].length : 0
  const check = validateAsset(ext, nodes)
  const used = Array.isArray(json['extensionsUsed']) ? json['extensionsUsed'] : []
  if (!used.includes(SDRAW_ASSET_EXT)) check.warnings.push('extensionsUsed chưa ghi SDRAW_asset')
  if (Array.isArray(json['extensionsRequired']) && json['extensionsRequired'].includes(SDRAW_ASSET_EXT)) check.warnings.push('SDRAW_asset không nên nằm trong extensionsRequired')
  return { ...(check.ok ? { asset: ext as SdrawAsset } : {}), check }
}

/** Gói .sdrawpack: zip gồm model.glb, manifest.json (bản sao SDRAW_asset để đọc nhanh) và thumbnail.png (tuỳ chọn). */
export function packAsset(glb: Uint8Array, asset: SdrawAsset, thumbnail?: Uint8Array): Uint8Array {
  const enc = new TextEncoder()
  return zipStore([
    { name: 'manifest.json', data: enc.encode(JSON.stringify({ format: 'sdraw-asset-pack', ...asset }, null, 2)) },
    { name: 'model.glb', data: glb },
    ...(thumbnail ? [{ name: 'thumbnail.png', data: thumbnail }] : [])
  ])
}

export function unpackAsset(pack: Uint8Array): { glb: Uint8Array; asset?: SdrawAsset; thumbnail?: Uint8Array; check: AssetCheck } {
  const files = unzipStore(pack)
  const glb = files.get('model.glb')
  if (!glb) throw new Error('Gói thiếu model.glb')
  const r = readAsset(glb)
  const thumb = files.get('thumbnail.png')
  if (!files.has('manifest.json')) r.check.warnings.push('Gói thiếu manifest.json')
  return { glb, ...(r.asset ? { asset: r.asset } : {}), ...(thumb ? { thumbnail: thumb } : {}), check: r.check }
}
