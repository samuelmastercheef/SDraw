/**
 * Dữ liệu cho luồng "Tạo sản phẩm" 5 bước (chọn loại → chọn cỡ → chia mặt trước → chọn màu → gửi khách/xưởng):
 * loại sản phẩm theo phòng, cỡ có sẵn hay dùng ở Việt Nam, đổ màu theo bộ phận.
 * Thuần, dùng chung cho giao diện, Chat và cổng MCP.
 */
import { blockDef, blockParams, blocksByRoom, presetParams as blockPreset, ROOMS } from './blocks'
import { defaultFront, hasFront, type FrontLayout } from './front'
import { MATERIAL_LIBRARY } from './materials'
import { faceList, type Material3, type Model3 } from './model3d'
import { modelSkill, paintParts, partSkill } from './partSkills'

export interface ProductType {
  block: string
  label: string
  room: string
  hint: string
}

/** Nhóm phòng hiện ở bước 1 (bỏ kiến trúc và khối thiết bị dàn cảnh). */
export const PRODUCT_ROOMS: readonly string[] = ROOMS.filter((r) => r !== 'Kiến trúc' && r !== 'Thiết bị')

/** Loại sản phẩm ở bước 1: mọi block nội thất của thư viện, theo nhóm phòng. */
export function productTypes(): ProductType[] {
  return PRODUCT_ROOMS.flatMap((room) => blocksByRoom(room).map((b) => ({ block: b.id, label: b.label, room, hint: b.hint })))
}
/** Bản tĩnh lúc nạp (cho lệnh AI); gói mở rộng đăng ký thêm block thì gọi productTypes(). */
export const PRODUCT_TYPES: ProductType[] = productTypes()
export const productType = (block: string): ProductType | undefined => productTypes().find((t) => t.block === block)

/** Thông số của cỡ có sẵn (tên trong BlockDef.presets); bỏ trống thì lấy cỡ đầu (cỡ phổ biến), không có cỡ thì mặc định. */
export function presetParams(block: string, name?: string): Record<string, number> {
  const def = blockDef(block)
  if (!def) throw new Error(`Không có loại sản phẩm "${block}"`)
  if (name) {
    const p = blockPreset(def, name)
    if (!p) throw new Error(`Không có cỡ "${name}" cho ${def.label}. Có: ${(def.presets ?? []).map((x) => x.name).join('; ') || 'không có'}`)
    return p
  }
  return blockParams(def, def.presets?.[0]?.params ?? {})
}

/** Cách chia mặt trước mặc định ứng với thông số (tủ, kệ); loại khác trả undefined. */
export const startFront = (block: string, params: Record<string, number>): FrontLayout | undefined => (hasFront(block) ? defaultFront(block, params) : undefined)

// ---------- Màu theo bộ phận ----------

/** Thứ tự bộ phận khi chọn màu (người dùng nhìn thấy). */
const ROLE_ORDER = ['canh', 'ngan-keo', 'kinh', 'mat-ban', 'mat-da', 'hong', 'than', 'ke', 'vach-hau', 'khung', 'dau-giuong', 'nem', 'tua-lung', 'tay-vin', 'mat-ngoi', 'chan', 'chan-de', 'tay-nam', 'thanh-treo']

/** Các bộ phận (vai trò) có trong nhóm, kèm vật liệu hiện tại và vật liệu hợp. */
export function paintRoles(m: Model3, groupIds: string[]): { role: string; label: string; material?: string; choices: string[]; count: number }[] {
  const set = new Set(groupIds)
  const by = new Map<string, { mats: Map<string, number>; count: number }>()
  for (const g of groupIds) {
    const role = m.groups[g]?.role
    if (!role) continue
    const e = by.get(role) ?? { mats: new Map(), count: 0 }
    e.count++
    by.set(role, e)
  }
  for (const f of faceList(m)) {
    if (!f.group || !set.has(f.group) || !f.material) continue
    const role = m.groups[f.group]?.role
    const e = role ? by.get(role) : undefined
    if (e) e.mats.set(f.material, (e.mats.get(f.material) ?? 0) + 1)
  }
  return [...by.entries()]
    .sort((a, b) => (ROLE_ORDER.indexOf(a[0]) + 1 || 99) - (ROLE_ORDER.indexOf(b[0]) + 1 || 99))
    .map(([role, e]) => {
      const sk = partSkill(role)
      const material = [...e.mats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      const choices = [...new Set([...(sk?.materials ?? []), ...(material && (MATERIAL_LIBRARY.some((x) => x.id === material) || m.materials?.[material]) ? [material] : [])])]
      return { role, label: sk?.label ?? role, count: e.count, choices, ...(material ? { material } : {}) }
    })
}

/** Vật liệu theo vai trò: id vật liệu thư viện, hoặc vật liệu riêng (màu lấy từ ảnh). */
export type PaintMap = Record<string, string | Material3>
export const paintId = (v: string | Material3 | undefined): string | undefined => (typeof v === 'string' ? v : v?.id)

/** Đổ vật liệu theo vai trò cho các nhóm của sản phẩm: paints = {vai trò: id vật liệu hoặc vật liệu}. */
export function applyPaints(m: Model3, groupIds: string[], paints: PaintMap): Model3 {
  let out = m
  for (const [role, mat] of Object.entries(paints)) {
    const gs = groupIds.filter((g) => out.groups[g]?.role === role)
    if (gs.length) out = paintParts(out, gs, { material: mat })
  }
  return out
}

/** Phương án màu phối sẵn của loại sản phẩm (theo skill loại model). */
export function paintSchemes(block: string): { name: string; paints: Record<string, string> }[] {
  return modelSkill(blockDef(block)?.productSkill)?.schemes ?? []
}
