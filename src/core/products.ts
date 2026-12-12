/**
 * Sản phẩm nội thất dựng theo thông số: một lõi chung cho Phác thảo, Thư viện block, Chat và cổng MCP.
 * - Mọi lối vào đều dựng bằng block (blocks.ts), nên mỗi tấm có vai trò và vật liệu đúng ngay từ đầu.
 * - Sản phẩm giữ thông số trong mô hình (Model3.products): sửa Rộng/Sâu/Cao/số cánh là dựng lại tại chỗ, giữ màu đã đổ.
 * - Kiểm tra kích thước theo thói quen dùng phổ biến (cảnh báo mềm, có gợi ý sửa), cho người không chuyên.
 */
import { blockDef, blockParams, blockSize, placeBlock, type BlockValues } from './blocks'
import { clampBed, clampChair, clampShelf, clampTable, clampWardrobe, type TableKind } from './furniture'
import { setFaceMaterial } from './materials'
import { faceBounds } from './components'
import { asFront, frontFrame, frontIssues, FRONT_REPLACES, type FrontLayout } from './front'
import { deleteFaces, faceList, setFaceColor, type Material3, type Model3, type Product3, type Vec3 } from './model3d'
import { paramsFromSketch } from './sofa'
import { lobanCung, lobanGood, lobanNearest } from './loban'
import { tvSize } from './blocksAppliance'
import type { SketchDoc } from './shapes'

/** Dày ván cánh tủ (mm): phác thảo tủ áo tính sâu gồm cả cánh, block tính sâu thân tủ. */
const DOOR_T = 18

/** Bản phác thảo có thông số → block và thông số block. null: vẽ tự do hoặc loại chưa có block. */
export function sketchProduct(doc: SketchDoc): { block: string; params: Record<string, number> } | null {
  if (doc.manualEdits) return null
  switch (doc.category) {
    case 'Tủ quần áo': {
      const p = clampWardrobe(doc.params)
      return { block: 'tu-ao', params: { width: p['width']!, depth: p['depth']! - DOOR_T, height: p['height']!, doors: p['doors']! } }
    }
    case 'Kệ sách': {
      const p = clampShelf(doc.params)
      // Phác thảo đếm số tầng (khoang), block đếm số đợt giữa nóc và đáy
      return { block: 'ke-sach', params: { width: p['width']!, depth: p['depth']!, height: p['height']!, shelves: Math.max(1, p['shelves']! - 1) } }
    }
    case 'Giường': {
      const p = clampBed(doc.params)
      return { block: 'giuong', params: { width: p['width']!, length: p['depth']!, headboard: p['height']! } }
    }
    case 'Bàn': {
      const kind = (doc.kind === 'round' || doc.kind === 'oval' ? doc.kind : 'rect') as TableKind
      const p = clampTable(kind, doc.params)
      return { block: 'ban-an', params: { width: p['width']!, depth: p['depth']!, height: p['height']!, leg: p['leg']!, inset: p['inset']!, shape: kind === 'round' ? 1 : kind === 'oval' ? 2 : 0 } }
    }
    case 'Ghế': {
      const p = clampChair(doc.params)
      return { block: 'ghe-an', params: { width: p['width']!, depth: p['depth']!, height: p['height']!, seatHeight: p['seatHeight']!, back: p['back']!, leg: p['leg']! } }
    }
    case 'Sofa': {
      const p = paramsFromSketch(doc)
      return { block: 'sofa', params: { width: p.width, depth: p.depth, height: p.height, seats: p.seats, arm: p.arm, back: p.back, shape: p.kind === 'L' ? 1 : 0, chaise: p.kind === 'L' ? p.chaise : 1600 } }
    }
    default: return null
  }
}

/** Phần tên bộ phận sau dấu ":" ("Tủ áo: Cánh 1" → "Cánh 1"), dùng để giữ màu khi dựng lại. */
export const partKey = (name: string): string => (name.includes(':') ? name.slice(name.indexOf(':') + 1) : name).trim()

export interface BuiltProduct { model: Model3; productId: string; groupIds: string[]; params: Record<string, number>; size: { w: number; d: number; h: number }; front?: FrontLayout }

function groupsBox(m: Model3, groupIds: string[]): { min: Vec3; max: Vec3 } | null {
  const set = new Set(groupIds)
  return faceBounds(m, faceList(m).filter((f) => f.group && set.has(f.group)).map((f) => f.id))
}

function tag(m: Model3, p: Product3): Model3 {
  const groups = { ...m.groups }
  for (const g of p.groups) if (groups[g]) groups[g] = { ...groups[g]!, product: p.id }
  const box = groupsBox({ ...m, groups }, p.groups)
  const prod: Product3 = { ...p, ...(box ? { ref: box.min.map((v) => Math.round(v * 100) / 100) as Vec3 } : {}) }
  return { ...m, groups, products: { ...(m.products ?? {}), [p.id]: prod } }
}

/** Dựng một sản phẩm theo block và ghi lại thông số. at: góc trái phía sau (mm); rotation: độ. */
export function buildProduct(m: Model3, block: string, raw: Record<string, unknown> = {}, at: Vec3 = [0, 0, 0], rotation = 0, name?: string, source?: string): BuiltProduct {
  const def = blockDef(block)
  if (!def) throw new Error(`Không có loại sản phẩm "${block}"`)
  const custom = name?.trim() ? name.trim().slice(0, 60) : undefined
  const label = custom ?? def.label
  const r = placeBlock(m, block, raw, at, rotation, custom)
  const productId = `p${r.model.seq}`
  let model: Model3 = { ...r.model, seq: r.model.seq + 1 }
  if (def.productSkill && !model.productSkill) model = { ...model, productSkill: def.productSkill }
  model = tag(model, { id: productId, block, name: label, params: r.params, at, rotation, groups: r.groupIds, ...(source ? { source } : {}), ...(r.front ? { front: r.front } : {}) })
  return { model, productId, groupIds: r.groupIds, params: r.params, size: r.size, ...(r.front ? { front: r.front } : {}) }
}

/** Các nhóm còn thuộc sản phẩm (bỏ nhóm đã xoá, bản chép của nhóm không tính). */
export function productGroups(m: Model3, id: string): string[] {
  const p = m.products?.[id]
  return p ? p.groups.filter((g) => m.groups[g]?.product === id) : []
}

/** Sản phẩm chứa nhóm này (nếu có). */
export function productOfGroup(m: Model3, groupId: string): Product3 | undefined {
  const pid = m.groups[groupId]?.product
  const p = pid ? m.products?.[pid] : undefined
  return p && p.groups.includes(groupId) ? p : undefined
}

export function productList(m: Model3): Product3[] {
  return Object.values(m.products ?? {}).filter((p) => productGroups(m, p.id).length > 0)
}

/** Bỏ các sản phẩm không còn nhóm nào (sau khi xoá). */
export function pruneProducts(m: Model3): Model3 {
  if (!m.products) return m
  const keep = Object.fromEntries(Object.entries(m.products).filter(([id]) => productGroups(m, id).length > 0))
  if (Object.keys(keep).length === Object.keys(m.products).length) return m
  const { products: _p, ...rest } = m
  return Object.keys(keep).length ? { ...rest, products: keep } : rest
}

type Paint = { material?: Material3; color?: string }

/**
 * Sửa thông số sản phẩm rồi dựng lại tại chỗ. Màu và vật liệu đã đổ được giữ theo tên bộ phận,
 * bộ phận mới (thêm cánh, thêm đợt) lấy màu của bộ phận cùng vai trò.
 * patch.front: cách chia mặt trước mới; null là bỏ cách chia, dựng lại theo số cánh, số đợt.
 */
export function updateProduct(m: Model3, id: string, patch: Record<string, unknown> = {}, name?: string): BuiltProduct {
  const p = m.products?.[id]
  if (!p) throw new Error('Không thấy sản phẩm này trong mô hình')
  const def = blockDef(p.block)
  if (!def) throw new Error(`Không có loại sản phẩm "${p.block}"`)
  const live = productGroups(m, id)
  const byKey = new Map<string, Paint>(), byRole = new Map<string, Paint>()
  const liveSet = new Set(live)
  const faces = faceList(m).filter((f) => f.group && liveSet.has(f.group))
  for (const f of faces) {
    const g = m.groups[f.group!]!
    const paint: Paint = f.material && m.materials?.[f.material] ? { material: m.materials[f.material]! } : f.color ? { color: f.color } : {}
    if (!paint.material && !paint.color) continue
    const key = partKey(g.name)
    if (!byKey.has(key)) byKey.set(key, paint)
    if (g.role && !byRole.has(g.role)) byRole.set(g.role, paint)
  }
  // Món đã bị dời bằng công cụ Di chuyển: dựng lại ở chỗ mới
  const box = live.length ? groupsBox(m, live) : null
  const shift: Vec3 = box && p.ref ? [box.min[0] - p.ref[0], box.min[1] - p.ref[1], box.min[2] - p.ref[2]] : [0, 0, 0]
  const at: Vec3 = [p.at[0] + shift[0], p.at[1] + shift[1], p.at[2] + shift[2]]
  const label = name?.trim() ? name.trim().slice(0, 60) : p.name
  let model = deleteFaces(m, faces.map((f) => f.id))
  const front = 'front' in patch ? (patch['front'] === null ? undefined : asFront(patch['front'])) : p.front
  if ('front' in patch && patch['front'] !== null && !front) throw new Error('Cách chia mặt trước không hợp lệ')
  const { front: _f, ...nums } = patch
  const r = placeBlock(model, p.block, { ...p.params, ...nums, ...(front ? { front } : {}) }, at, p.rotation, label === def.label ? undefined : label)
  model = r.model
  for (const g of r.groupIds) {
    const grp = model.groups[g]!
    const paint = byKey.get(partKey(grp.name)) ?? (grp.role ? byRole.get(grp.role) : undefined)
    if (!paint) continue
    const ids = faceList(model).filter((f) => f.group === g).map((f) => f.id)
    model = paint.material ? setFaceMaterial(model, ids, paint.material) : setFaceColor(model, ids, paint.color)
  }
  const { front: _old, ...rest } = p
  model = tag(model, { ...rest, name: label, params: r.params, at, groups: r.groupIds, ...(r.front ? { front: r.front } : {}) })
  return { model, productId: id, groupIds: r.groupIds, params: r.params, size: r.size, ...(r.front ? { front: r.front } : {}) }
}

// ---------- Kiểm tra kích thước ----------

export interface ProductIssue {
  /** Thông số liên quan */
  key: string
  message: string
  /** Giá trị gợi ý sửa (bấm "Sửa theo chuẩn") */
  fix?: Record<string, number>
}

const MATTRESS_W = [900, 1000, 1200, 1400, 1500, 1600, 1800, 2000, 2200]
const MATTRESS_L = [1900, 2000, 2200]
const nearest = (list: number[], v: number): number => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))

/**
 * Kích thước khác thói quen dùng phổ biến (công thái học, cỡ nệm, độ võng ván). Chỉ là cảnh báo:
 * người dùng vẫn giữ được số của mình.
 */
export function productIssues(block: string, raw: Record<string, number>, front?: FrontLayout): ProductIssue[] {
  const def = blockDef(block)
  if (!def) return []
  const p = blockParams(def, raw)
  const out: ProductIssue[] = []
  // Đã chia mặt trước: kiểm tra theo từng khoang thay cho số cánh, số đợt
  const frame = front ? frontFrame(block, p) : null
  if (front && frame) {
    const base = productIssues(block, raw).filter((i) => !FRONT_REPLACES.includes(i.key) && !(i.key === 'width' && (block === 'ke-sach' || block === 'tu-bep-tren')))
    const fi = frontIssues(frame, front, block === 'tu-bep-tren' ? p['elevation'] ?? 0 : 0).filter((i) => !(i.column === -1 && base.some((b) => b.key === 'depth')))
    return [...base, ...fi.map((i) => ({ key: 'front', message: i.message }))]
  }
  const v = (k: string): number => p[k] ?? 0
  switch (block) {
    case 'tu-ao': {
      if (v('depth') < 550) out.push({ key: 'depth', message: `Thân tủ sâu ${v('depth')} mm: dưới 550 mm thì móc áo chạm cánh. Nên 560–600 mm.`, fix: { depth: 580 } })
      if (v('topBox') > 0 && v('topBox') < 250) out.push({ key: 'topBox', message: `Tủ nóc cao ${v('topBox')} mm thấp quá nên chưa dựng. Tủ nóc thường cao 400–600 mm, hoặc để 0 nếu không cần.`, fix: { topBox: 0 } })
      if (v('doorType') === 1) {
        const m = Math.max(2, v('doors')), pw = v('width') / m
        if (pw > 1000) out.push({ key: 'doors', message: `Mỗi cánh lùa rộng khoảng ${Math.round(pw)} mm: trên 1000 mm cánh nặng, khó đẩy. Nên chia ${Math.ceil(v('width') / 900)} cánh.`, fix: { doors: Math.min(6, Math.ceil(v('width') / 900)) } })
        break
      }
      const dw = v('width') / v('doors')
      if (dw > 600) out.push({ key: 'doors', message: `Mỗi cánh rộng ${Math.round(dw)} mm: trên 600 mm cánh dễ xệ bản lề. Nên chia ${Math.ceil(v('width') / 600)} cánh.`, fix: { doors: Math.ceil(v('width') / 600) } })
      if (dw < 300) out.push({ key: 'doors', message: `Mỗi cánh chỉ rộng ${Math.round(dw)} mm, khó lấy đồ. Nên chia ${Math.max(1, Math.floor(v('width') / 450))} cánh.`, fix: { doors: Math.max(1, Math.floor(v('width') / 450)) } })
      break
    }
    case 'ke-sach': case 'tu-bep-tren': {
      const span = block === 'tu-bep-tren' && v('width') - 36 > 900 ? (v('width') - 54) / 2 : v('width') - 36
      if (span > 900) out.push({ key: 'width', message: `Đợt dài ${span} mm: ván 18 mm dài quá 900 mm sẽ võng khi chất sách. Nên thêm vách giữa hoặc chia hai kệ.` })
      if (block === 'ke-sach' && v('depth') < 250) out.push({ key: 'depth', message: `Kệ sâu ${v('depth')} mm hơi nông cho sách khổ lớn. Nên 280–350 mm.`, fix: { depth: 300 } })
      break
    }
    case 'giuong': {
      if (!MATTRESS_W.includes(v('width'))) out.push({ key: 'width', message: `Nệm rộng ${v('width')} mm không phải cỡ bán sẵn. Cỡ gần nhất: ${nearest(MATTRESS_W, v('width'))} mm.`, fix: { width: nearest(MATTRESS_W, v('width')) } })
      if (!MATTRESS_L.includes(v('length'))) out.push({ key: 'length', message: `Nệm dài ${v('length')} mm không phải cỡ bán sẵn. Cỡ gần nhất: ${nearest(MATTRESS_L, v('length'))} mm.`, fix: { length: nearest(MATTRESS_L, v('length')) } })
      break
    }
    case 'ban-an': {
      if (v('height') < 720 || v('height') > 770) out.push({ key: 'height', message: `Bàn ăn cao ${v('height')} mm. Cao thoải mái để ngồi ăn là 730–760 mm.`, fix: { height: 750 } })
      if (v('shape') !== 1 && v('depth') < 750) out.push({ key: 'depth', message: `Bàn sâu ${v('depth')} mm: dưới 750 mm thì ngồi hai bên đối diện bị chật.`, fix: { depth: 800 } })
      break
    }
    case 'ghe-an': {
      if (v('seatHeight') < 420 || v('seatHeight') > 480) out.push({ key: 'seatHeight', message: `Mặt ngồi cao ${v('seatHeight')} mm. Ghế ăn đi với bàn 750 mm nên cao 440–460 mm.`, fix: { seatHeight: 450 } })
      break
    }
    case 'sofa': {
      if (v('depth') < 800) out.push({ key: 'depth', message: `Sofa sâu ${v('depth')} mm: ngồi hơi nông. Nên 850–1000 mm.`, fix: { depth: 900 } })
      // Phần văng giữa: trừ tay vịn hoặc phần chữ L, U ở hai đầu
      const run = v('shape') === 2 ? v('width') - 2 * v('depth') : v('shape') === 1 ? v('width') - v('arm') - v('depth') : v('width') - 2 * v('arm')
      const seat = run / v('seats'), fitSeats = Math.max(1, Math.floor(run / 600))
      if (seat < 550) out.push({ key: 'seats', message: `Mỗi chỗ ngồi rộng ${Math.round(seat)} mm, chật. Nên ${fitSeats} chỗ.`, fix: { seats: fitSeats } })
      break
    }
    case 'ban-lam-viec': {
      if (v('depth') < 550) out.push({ key: 'depth', message: `Bàn làm việc sâu ${v('depth')} mm: đặt màn hình sẽ gần mắt. Nên 600–700 mm.`, fix: { depth: 650 } })
      break
    }
    case 'tu-bep-duoi': case 'tu-chau': case 'tu-goc-bep': {
      if (v('height') < 820 || v('height') > 920) out.push({ key: 'height', message: `Mặt bếp cao ${v('height')} mm. Thường 850–900 mm tuỳ chiều cao người nấu.`, fix: { height: 860 } })
      if (block === 'tu-chau' && v('sinks') === 1 && v('width') < 900) out.push({ key: 'width', message: `Chậu hai hố cần tủ rộng từ 900 mm, tủ đang rộng ${v('width')} mm.`, fix: { width: 1000 } })
      break
    }
    case 'tu-giay': {
      if (v('depth') < 320) out.push({ key: 'depth', message: `Tủ giày sâu ${v('depth')} mm: giày nam cỡ 43 dài khoảng 300 mm. Nên sâu 330–380 mm, hoặc làm đợt nghiêng.`, fix: { depth: 350 } })
      const dw = v('width') / v('doors')
      if (dw > 600) out.push({ key: 'doors', message: `Mỗi cánh rộng ${Math.round(dw)} mm: trên 600 mm cánh dễ xệ bản lề. Nên chia ${Math.ceil(v('width') / 600)} cánh.`, fix: { doors: Math.min(4, Math.ceil(v('width') / 600)) } })
      break
    }
    case 'ban-tra': {
      const side = v('shape') === 1 && v('width') <= 600
      if (!side && (v('height') < 350 || v('height') > 480)) out.push({ key: 'height', message: `Bàn trà cao ${v('height')} mm. Bàn trà nên thấp ngang mặt đệm sofa, khoảng 380–450 mm.`, fix: { height: 420 } })
      if (side && (v('height') < 450 || v('height') > 600)) out.push({ key: 'height', message: `Bàn góc cao ${v('height')} mm. Bàn góc sofa nên ngang tay vịn, khoảng 500–600 mm.`, fix: { height: 550 } })
      break
    }
    case 'tu-dau-giuong': {
      const top = v('mount') === 1 ? v('elevation') + v('height') : v('height')
      if (top < 400 || top > 650) out.push({ key: 'height', message: `Mặt tủ đầu giường cao ${top} mm. Nên ngang mặt nệm, thường 450–600 mm.`, fix: v('mount') === 1 ? { height: 300, elevation: 220 } : { height: 500 } })
      break
    }
    case 'ban-trang-diem': {
      if (v('height') < 720 || v('height') > 770) out.push({ key: 'height', message: `Bàn trang điểm cao ${v('height')} mm. Ngồi ghế đôn 450 mm thì bàn cao 730–760 mm là vừa.`, fix: { height: 750 } })
      break
    }
    case 'tu-lavabo': {
      if (v('elevation') < 800 || v('elevation') > 870) out.push({ key: 'elevation', message: `Mặt lavabo cao ${v('elevation')} mm. Người lớn rửa mặt thoải mái ở 800–860 mm.`, fix: { elevation: 830 } })
      if (v('basins') === 1 && v('width') < 1000) out.push({ key: 'width', message: `Hai chậu cần tủ rộng từ 1000 mm (thoải mái là 1200 mm), tủ đang rộng ${v('width')} mm.`, fix: { width: 1200 } })
      break
    }
    case 'tu-kich-tran': {
      if (v('func') !== 2 && v('depth') < 560) out.push({ key: 'depth', message: `Lò âm và tủ lạnh âm cần thân tủ sâu từ 560 mm, tủ đang sâu ${v('depth')} mm.`, fix: { depth: 600 } })
      if (v('func') !== 2 && v('width') < 600) out.push({ key: 'width', message: `Lò âm, tủ lạnh âm chuẩn rộng 560–600 mm nên tủ cần rộng 600 mm.`, fix: { width: 600 } })
      break
    }
    case 'dao-bep': {
      if (v('overhang') > 0 && v('overhang') < 250) out.push({ key: 'overhang', message: `Mặt đá nhô ${v('overhang')} mm: ngồi ghế bar cần 250–300 mm để để chân.`, fix: { overhang: 300 } })
      const body = v('depth') - v('overhang') - 38
      if (body < 450) out.push({ key: 'overhang', message: `Thân đảo chỉ còn sâu ${body} mm, chứa đồ ít. Nên để thân sâu từ 450 mm.`, fix: { overhang: Math.max(0, v('depth') - 488) } })
      if (v('height') < 850 || v('height') > 920) out.push({ key: 'height', message: `Đảo bếp cao ${v('height')} mm. Thường bằng mặt bếp, 850–900 mm.`, fix: { height: 900 } })
      break
    }
    case 'ban-tho': case 'ban-tho-treo': {
      const keys: [string, string][] = block === 'ban-tho' ? [['width', 'Rộng'], ['depth', 'Sâu'], ['height', 'Cao']] : [['width', 'Rộng'], ['depth', 'Sâu']]
      const def2 = def
      for (const [k, label] of keys) {
        if (lobanGood(v(k))) continue
        const pr = def2.params.find((x) => x.key === k)!
        const n = lobanNearest(v(k), pr.min, pr.max)
        out.push({ key: k, message: `${label} ${v(k)} mm ${lobanCung(v(k)).good ? `nằm sát mép cung ${lobanCung(v(k)).name}` : `rơi cung ${lobanCung(v(k)).name} (cung xấu)`} trên thước Lỗ Ban 38,8 cm. Số gần nhất ở cung tốt: ${n} mm (cung ${lobanCung(n).name}).`, fix: { [k]: n } })
      }
      break
    }
    case 'tivi': {
      if (v('mount') !== 0) break
      const { h } = tvSize(v('inch')), mid = v('elevation') + h / 2
      if (mid < 800 || mid > 1300) out.push({ key: 'elevation', message: `Tâm màn hình cao ${Math.round(mid)} mm. Ngồi sofa xem thoải mái khi tâm màn hình ở khoảng 1000–1100 mm.`, fix: { elevation: Math.max(300, Math.round((1050 - h / 2) / 10) * 10) } })
      break
    }
    case 'don': {
      if (v('height') < 380 || v('height') > 460) out.push({ key: 'height', message: `Đôn cao ${v('height')} mm. Đôn dùng gác chân hay ngồi thêm nên ngang mặt đệm sofa, khoảng 400–450 mm.`, fix: { height: 420 } })
      break
    }
    case 'ke-treo': {
      if (v('width') - 36 > 900) out.push({ key: 'width', message: `Kệ treo dài ${v('width')} mm: ván dài quá 900 mm giữa hai điểm bắt sẽ võng. Nên thêm ke đỡ giữa hoặc chia hai kệ.` })
      break
    }
    case 'giuong-tang': {
      const gap = v('height') - 950
      if (gap < 750) out.push({ key: 'height', message: `Từ nệm dưới lên gầm tầng trên chỉ còn ${gap} mm, trẻ ngồi dậy dễ cụng đầu. Nên từ 800 mm, tức giường cao khoảng 1750 mm.`, fix: { height: 1750 } })
      break
    }
    case 'ban-chu-l': {
      if (v('depth') < 550) out.push({ key: 'depth', message: `Mặt bàn sâu ${v('depth')} mm: đặt màn hình sẽ gần mắt. Nên 600–700 mm.`, fix: { depth: 600 } })
      break
    }
    case 'tu-guong': {
      const mid = v('elevation') + v('height') / 2
      if (mid < 1450 || mid > 1700) out.push({ key: 'elevation', message: `Tâm gương cao ${Math.round(mid)} mm. Gương phòng tắm nên có tâm ngang tầm mắt, khoảng 1500–1650 mm.`, fix: { elevation: Math.min(1400, Math.max(1000, Math.round((1575 - v('height') / 2) / 10) * 10)) } })
      break
    }
    case 'quay-bar': {
      if (v('height') < 1000 || v('height') > 1100) out.push({ key: 'height', message: `Quầy bar cao ${v('height')} mm. Quầy đi với ghế bar thường cao 1000–1100 mm.`, fix: { height: 1050 } })
      break
    }
    case 'ghe-bar': {
      const sh = v('seatHeight'), okLow = sh >= 620 && sh <= 680, okHigh = sh >= 720 && sh <= 780
      if (!okLow && !okHigh) {
        const fix = Math.abs(sh - 650) < Math.abs(sh - 750) ? 650 : 750
        out.push({ key: 'seatHeight', message: `Mặt ngồi cao ${sh} mm không khớp quầy nào. Quầy bếp 900 mm đi với ghế 620–680 mm, quầy bar 1050 mm đi với ghế 720–780 mm.`, fix: { seatHeight: fix } })
      }
      break
    }
    case 'bep-tron-bo': {
      if (v('height') < 820 || v('height') > 920) out.push({ key: 'height', message: `Mặt bếp cao ${v('height')} mm. Thường 850–900 mm tuỳ chiều cao người nấu.`, fix: { height: 860 } })
      const corners = (v('layout') >= 1 ? 900 : 0) + (v('layout') === 2 ? 900 : 0)
      const main = v('width') - corners
      if (main < 1600) out.push({ key: 'width', message: `Dãy chính chỉ còn ${main} mm sau tủ góc, không đủ đặt cả chậu rửa 800 mm và bếp nấu 800 mm. Nên dài từ ${1600 + corners} mm.`, fix: { width: Math.min(4500, 1600 + corners) } })
      break
    }
    case 'cau-thang': {
      if (v('width') < 800) out.push({ key: 'width', message: `Vế thang rộng ${v('width')} mm, hai người tránh nhau hay khiêng đồ sẽ chật. Nhà ở nên rộng từ 900 mm.`, fix: { width: 900 } })
      break
    }
  }
  return out
}

/** Mọi gợi ý sửa gộp lại thành một bản vá thông số. */
export function issuesFix(issues: ProductIssue[]): Record<string, number> {
  return Object.assign({}, ...issues.map((i) => i.fix ?? {})) as Record<string, number>
}

/** Thông số và khung bao của sản phẩm, để hiện trong bảng và cho AI đọc. */
export function productSummary(m: Model3, id: string): { product: Product3; label: string; size: { w: number; d: number; h: number }; issues: ProductIssue[] } | null {
  const p = m.products?.[id]
  const def = p ? blockDef(p.block) : undefined
  if (!p || !def) return null
  return { product: p, label: def.label, size: blockSize(def, blockParams(def, p.params), p.front), issues: productIssues(p.block, p.params, p.front) }
}

/** Thông số block để món có khung bao rộng w, sâu d (mm) như trong bố cục phòng. */
export function sizeParams(block: string, params: Record<string, number>, w: number, d: number): Record<string, number> {
  const out = { ...params }
  switch (block) {
    case 'giuong': out['width'] = w - 60; out['length'] = d - 140; break
    case 'tu-ao': out['width'] = w; out['depth'] = d - DOOR_T; break
    case 'sofa': out['width'] = w; if ((params['shape'] ?? 0) >= 1) out['chaise'] = d; else out['depth'] = d; break
    case 'ban-an': out['width'] = w; out['depth'] = params['shape'] === 1 ? w : d; break
    default: out['width'] = w; if ('depth' in params) out['depth'] = d
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(v)]))
}

/**
 * Dựng món trong bố cục phòng thành sản phẩm thật (thay cho khối hộp) khi mẫu có phác thảo theo thông số.
 * c: tâm đáy món (mm), w × d: khung bao trong bố cục, rotDeg: góc xoay quanh trục đứng qua tâm.
 */
export function buildPlaced(m: Model3, sketch: SketchDoc, c: Vec3, w: number, d: number, rotDeg: number, name?: string): BuiltProduct | null {
  const prod = sketchProduct(sketch)
  const def = prod ? blockDef(prod.block) : undefined
  if (!prod || !def) return null
  const params = blockParams(def, sizeParams(prod.block, prod.params, w, d))
  // Khung thân món (không tính tay nắm nhô ra) nằm giữa ô của món trong bố cục
  const body = def.parts(params as BlockValues).filter((p) => p.role !== 'tay-nam' && p.w >= 1 && p.d >= 1)
  const size = { w: Math.max(...body.map((p) => p.x + p.w)) - Math.min(...body.map((p) => p.x)), d: Math.max(...body.map((p) => p.f + p.d)) - Math.min(...body.map((p) => p.f)) }
  // Góc trái phía sau khi chưa xoay, rồi xoay quanh tâm món: placeBlock xoay quanh góc này nên kết quả là xoay quanh tâm
  const a0: Vec3 = [c[0] - size.w / 2, c[1] + size.d / 2, c[2]]
  const rad = (rotDeg * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad)
  const at: Vec3 = [c[0] + (a0[0] - c[0]) * cs - (a0[1] - c[1]) * sn, c[1] + (a0[0] - c[0]) * sn + (a0[1] - c[1]) * cs, c[2]]
  return buildProduct(m, prod.block, params, at, rotDeg, name ?? sketch.name)
}
